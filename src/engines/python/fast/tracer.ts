import { parseVizDirectives } from '../../directives';
import {
  MemoryLimit,
  normalizeLimits,
  TraceBudget,
  type TraceLimits,
} from '../../limits';
import type {
  CallGraphNode,
  CompileDiagnostic,
  CompactCallFrame,
  DetectedView,
  FunctionRange,
  InteractiveExchange,
  KeyframeSnapshot,
  MutationRecord,
  NarrationEvent,
  PrimitiveRole,
  RuntimeDiagnostic,
  StepEventType,
  TracePayload,
  TraceStep,
  TraceValue,
  ViewType,
} from '../../../types/trace';
import {
  KEYFRAME_INTERVAL,
  ValuePoolBuilder,
  cloneFrame,
  computeStepDiff,
  formatTraceValueShort,
  getArrayLength,
  readArrayElements,
} from '../../../types/traceHelpers';
import type { Expr, ModuleNode, Stmt } from './ast';
import { FastPythonFallbackError, PySyntaxError, StdinWaitError } from './errors';
import { parsePython } from './parser';
import {
  PyRuntimeError,
  PySystemExit,
  StepLimitExceeded,
  pyRepr,
  pyTypeName,
  type PyVal,
} from './runtime';
import { PythonFastVm, type VmFrame } from './vm';

const MAX_CONTAINER_ITEMS = 128;
const MAX_DEPTH = 4;

function inferRole(name: string): PrimitiveRole {
  if (name === 'i' || name === 'j' || name === 'k' || name === 'idx' || name === 'step') {
    return 'loop_counter';
  }
  if (
    name === 'l' ||
    name === 'r' ||
    name === 'lo' ||
    name === 'hi' ||
    name === 'low' ||
    name === 'high' ||
    name === 'mid' ||
    name === 'left' ||
    name === 'right' ||
    name === 'ptr'
  ) {
    return 'pointer_index';
  }
  if (
    /^(sum|ans|best|res|total|cnt|count|max|min)/.test(name)
  ) {
    return 'accumulator';
  }
  if (/^(ok|flag|found|vis|is_)/.test(name)) {
    return 'flag';
  }
  return 'general';
}

function shouldKeepVar(name: string, val: PyVal): boolean {
  if (name.startsWith('__') || name.startsWith('_visualmania')) return false;
  switch (val.kind) {
    case 'function':
    case 'builtin':
    case 'bound_method':
    case 'staticmethod':
    case 'classmethod':
    case 'class':
    case 'module':
      return false;
    default:
      return true;
  }
}

interface AstAnalysis {
  functionRanges: Record<string, FunctionRange>;
  heapqVarNames: Set<string>;
  memoReturnLines: Set<number>;
}

function analyzeModuleAst(mod: ModuleNode): AstAnalysis {
  const functionRanges: Record<string, FunctionRange> = {};
  const heapqVarNames = new Set<string>();
  const memoReturnLines = new Set<number>();

  const HEAP_FNS = new Set(['heappush', 'heappop', 'heapify', 'heappushpop', 'heapreplace']);

  const visitExpr = (e: Expr | null | undefined, line: number): void => {
    if (!e) return;
    switch (e.kind) {
      case 'CallExpr': {
        let fnName: string | null = null;
        if (e.func.kind === 'AttrExpr' && e.func.value.kind === 'NameExpr' && e.func.value.id === 'heapq') {
          fnName = e.func.attr;
        } else if (e.func.kind === 'NameExpr') {
          fnName = e.func.id;
        }
        if (fnName && HEAP_FNS.has(fnName) && e.args[0]?.kind === 'pos' && e.args[0].value.kind === 'NameExpr') {
          heapqVarNames.add(e.args[0].value.id);
        }
        visitExpr(e.func, line);
        for (const a of e.args) visitExpr(a.value, line);
        break;
      }
      case 'UnaryExpr':
        visitExpr(e.operand, line);
        break;
      case 'BinaryExpr':
        visitExpr(e.left, line);
        visitExpr(e.right, line);
        break;
      case 'BoolOpExpr':
        for (const v of e.values) visitExpr(v, line);
        break;
      case 'CompareExpr':
        visitExpr(e.left, line);
        for (const c of e.comparators) visitExpr(c, line);
        break;
      case 'IfExpExpr':
        visitExpr(e.test, line);
        visitExpr(e.body, line);
        visitExpr(e.orelse, line);
        break;
      case 'NamedExpr':
        visitExpr(e.value, line);
        break;
      case 'LambdaExpr':
        visitExpr(e.body, line);
        break;
      case 'AttrExpr':
        visitExpr(e.value, line);
        break;
      case 'SubscriptExpr':
        visitExpr(e.value, line);
        visitExpr(e.slice, line);
        break;
      case 'SliceExpr':
        visitExpr(e.lower, line);
        visitExpr(e.upper, line);
        visitExpr(e.step, line);
        break;
      case 'ListExpr':
      case 'TupleExpr':
      case 'SetExpr':
        for (const el of e.elts) visitExpr(el, line);
        break;
      case 'DictExpr':
        for (const ent of e.entries) {
          visitExpr(ent.key, line);
          visitExpr(ent.value, line);
        }
        break;
      case 'StarredExpr':
        visitExpr(e.value, line);
        break;
      case 'JoinedStrExpr':
        for (const p of e.parts) if (p.kind === 'fmt') visitExpr(p.expr, line);
        break;
      case 'ListCompExpr':
      case 'SetCompExpr':
      case 'GenExpExpr':
        visitExpr(e.elt, line);
        for (const c of e.clauses) {
          visitExpr(c.iter, line);
          for (const cond of c.ifs) visitExpr(cond, line);
        }
        break;
      case 'DictCompExpr':
        visitExpr(e.key, line);
        visitExpr(e.value, line);
        for (const c of e.clauses) {
          visitExpr(c.iter, line);
          for (const cond of c.ifs) visitExpr(cond, line);
        }
        break;
      case 'YieldExpr':
        visitExpr(e.value, line);
        break;
      default:
        break;
    }
  };

  const visitStmts = (stmts: readonly Stmt[]): void => {
    for (const s of stmts) {
      switch (s.kind) {
        case 'FunctionDefStmt':
          functionRanges[s.name] = { startLine: s.line, endLine: s.endLine };
          visitStmts(s.body);
          break;
        case 'ClassDefStmt':
          visitStmts(s.body);
          break;
        case 'ExprStmt':
          visitExpr(s.value, s.line);
          break;
        case 'AssignStmt':
          visitExpr(s.value, s.line);
          break;
        case 'AugAssignStmt':
          visitExpr(s.value, s.line);
          break;
        case 'AnnAssignStmt':
          visitExpr(s.value, s.line);
          break;
        case 'ReturnStmt':
          if (s.value) {
            visitExpr(s.value, s.line);
            if (s.value.kind === 'SubscriptExpr' && s.value.value.kind === 'NameExpr') {
              const lname = s.value.value.id.toLowerCase();
              if (lname.includes('memo') || lname.includes('dp') || lname.includes('cache')) {
                memoReturnLines.add(s.line);
              }
            } else if (
              s.value.kind === 'CallExpr' &&
              s.value.func.kind === 'AttrExpr' &&
              s.value.func.attr === 'get' &&
              s.value.func.value.kind === 'NameExpr'
            ) {
              const lname = s.value.func.value.id.toLowerCase();
              if (lname.includes('memo') || lname.includes('dp') || lname.includes('cache')) {
                memoReturnLines.add(s.line);
              }
            }
          }
          break;
        case 'AssertStmt':
          visitExpr(s.test, s.line);
          visitExpr(s.msg, s.line);
          break;
        case 'RaiseStmt':
          visitExpr(s.exc, s.line);
          visitExpr(s.cause, s.line);
          break;
        case 'IfStmt':
          visitExpr(s.test, s.line);
          visitStmts(s.body);
          visitStmts(s.orelse);
          break;
        case 'WhileStmt':
          visitExpr(s.test, s.line);
          visitStmts(s.body);
          visitStmts(s.orelse);
          break;
        case 'ForStmt':
          visitExpr(s.iter, s.line);
          visitStmts(s.body);
          visitStmts(s.orelse);
          break;
        case 'WithStmt':
          for (const it of s.items) visitExpr(it.contextExpr, s.line);
          visitStmts(s.body);
          break;
        case 'TryStmt':
          visitStmts(s.body);
          for (const h of s.handlers) visitStmts(h.body);
          visitStmts(s.orelse);
          visitStmts(s.finalbody);
          break;
        default:
          break;
      }
    }
  };

  visitStmts(mod.body);
  return { functionRanges, heapqVarNames, memoReturnLines };
}

function computeMutations(
  pool: readonly TraceValue[],
  prevVars: Record<string, number>,
  currVars: Record<string, number>
): MutationRecord[] {
  const muts: MutationRecord[] = [];
  for (const [name, currVid] of Object.entries(currVars)) {
    if (!(name in prevVars)) {
      muts.push({
        path: name,
        variableName: name,
        indices: [],
        action: 'init',
        newSummary: formatTraceValueShort(pool, currVid),
      });
      continue;
    }
    const prevVid = prevVars[name];
    if (prevVid === currVid) continue;

    const pv = pool[prevVid];
    const cv = pool[currVid];

    if (pv?.kind === 'array' && cv?.kind === 'array') {
      const pe = readArrayElements(pv);
      const ce = readArrayElements(cv);
      if (ce.length > pe.length) {
        muts.push({
          path: name,
          variableName: name,
          indices: [ce.length - 1],
          action: 'push',
          newSummary: formatTraceValueShort(pool, currVid),
        });
        continue;
      }
      if (ce.length < pe.length) {
        muts.push({
          path: name,
          variableName: name,
          indices: [],
          action: 'pop',
          oldSummary: formatTraceValueShort(pool, prevVid),
          newSummary: `size=${ce.length}`,
        });
        continue;
      }

      const changed: number[] = [];
      for (let i = 0; i < ce.length; i++) {
        if (pe[i] !== ce[i]) changed.push(i);
      }

      if (changed.length === 1) {
        const rIdx = changed[0];
        const pChild = pool[pe[rIdx]];
        const cChild = pool[ce[rIdx]];
        if (pChild?.kind === 'array' && cChild?.kind === 'array') {
          const pSub = readArrayElements(pChild);
          const cSub = readArrayElements(cChild);
          if (pSub.length === cSub.length) {
            const subChanged: number[] = [];
            for (let j = 0; j < cSub.length; j++) {
              if (pSub[j] !== cSub[j]) subChanged.push(j);
            }
            if (subChanged.length === 1) {
              const cIdx = subChanged[0];
              muts.push({
                path: `${name}[${rIdx}][${cIdx}]`,
                variableName: name,
                indices: [rIdx, cIdx],
                action: 'update',
                oldSummary: formatTraceValueShort(pool, pSub[cIdx]),
                newSummary: formatTraceValueShort(pool, cSub[cIdx]),
              });
              continue;
            }
          }
        }
        muts.push({
          path: `${name}[${rIdx}]`,
          variableName: name,
          indices: [rIdx],
          action: 'update',
          oldSummary: formatTraceValueShort(pool, pe[rIdx]),
          newSummary: formatTraceValueShort(pool, ce[rIdx]),
        });
        continue;
      }

      muts.push({
        path: name,
        variableName: name,
        indices: changed.slice(0, 8),
        action: 'update',
        oldSummary: formatTraceValueShort(pool, prevVid),
        newSummary: formatTraceValueShort(pool, currVid),
      });
      continue;
    }

    muts.push({
      path: name,
      variableName: name,
      indices: [],
      action: 'update',
      oldSummary: formatTraceValueShort(pool, prevVid),
      newSummary: formatTraceValueShort(pool, currVid),
    });
  }
  return muts;
}

const GRID_VAR_NAMES = new Set([
  'maze', 'board', 'tablero', 'bosque', 'forest', 'mapa', 'map',
  'cuadricula', 'grid', 'campo', 'field', 'laberinto', 'lab',
  'matriz', 'matrix', 'mat', 'terreno', 'ciudad', 'city',
  'isla', 'island', 'plano', 'canvas', 'mundo', 'world',
  'sala', 'room', 'nivel', 'level', 'arena', 'juego', 'game',
]);
const NUMERIC_MAZE_NAMES = new Set(['maze', 'board', 'laberinto', 'tablero']);
const NON_GRID_VAR_NAMES = new Set([
  'word', 'words', 'palabra', 'palabras', 'name', 'names',
  'nombre', 'nombres', 'str', 'strs', 'string', 'strings',
  'dict', 'diccionario', 'key', 'keys', 'queries', 'cmd', 'cmds',
  'command', 'commands', 'token', 'tokens', 'line', 'lines',
  'linea', 'lineas', 'ans', 'res', 'result', 'out', 'output', 'trie',
]);
const GRID_SYMBOLS = new Set(['#', '.', '@', '*', '+', '-', '_', '?']);
const SIEVE_NAMES = new Set(['is_prime', 'sieve', 'criba', 'prime', 'primes', 'primo', 'primos']);

function isCharGridArray(
  vname: string,
  arrNode: Extract<TraceValue, { kind: 'array' }>,
  pool: readonly TraceValue[],
  mutated2dVars: Set<string>
): boolean {
  const lname = vname.toLowerCase();
  if (NON_GRID_VAR_NAMES.has(lname)) return false;
  const rowVids = readArrayElements(arrNode);
  if (rowVids.length === 0) return false;
  const isNamed = GRID_VAR_NAMES.has(lname);
  const firstRow = pool[rowVids[0]];
  if (!firstRow) return false;

  if (firstRow.kind === 'primitive' && firstRow.typeName === 'str') {
    const rows: string[] = [];
    for (const rvId of rowVids) {
      const rv = pool[rvId];
      if (!rv || rv.kind !== 'primitive' || rv.typeName !== 'str') return false;
      rows.push(String(rv.value ?? ''));
    }
    const nonEmpty = rows.filter((r) => r.length > 0);
    if (nonEmpty.length === 0) return isNamed;
    const cols = nonEmpty[0].length;
    if (!nonEmpty.every((r) => r.length === cols)) return false;
    if (isNamed) return cols >= 1 && (rows.length >= 2 || cols >= 2);
    if (nonEmpty.length < 2 || cols < 2) return false;
    if (mutated2dVars.has(vname)) return true;

    const distinct = new Set<string>();
    let hasSym = false;
    let allDigits = true;
    let allUpperOrSym = true;
    let hasLower = false;
    for (const r of nonEmpty) {
      for (const ch of r) {
        distinct.add(ch);
        if (GRID_SYMBOLS.has(ch)) hasSym = true;
        if (ch < '0' || ch > '9') allDigits = false;
        if (ch >= 'a' && ch <= 'z') {
          hasLower = true;
          allUpperOrSym = false;
        } else if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || GRID_SYMBOLS.has(ch) || ch === ' ')) {
          allUpperOrSym = false;
        }
      }
    }
    if (hasSym) return true;
    if (allDigits && distinct.size <= 10) return true;
    if (allUpperOrSym && !hasLower && distinct.size <= 8 && nonEmpty.length * cols >= 6) return true;
    return false;
  }

  if (firstRow.kind === 'array') {
    let nonEmptyRows = 0;
    let maxCols = 0;
    for (const rvId of rowVids) {
      const rv = pool[rvId];
      if (!rv || rv.kind !== 'array') return false;
      const cellVids = readArrayElements(rv);
      if (cellVids.length > 0) {
        nonEmptyRows++;
        if (cellVids.length > maxCols) maxCols = cellVids.length;
      }
      for (const cvId of cellVids) {
        const cv = pool[cvId];
        if (!cv || cv.kind !== 'primitive' || cv.typeName !== 'str' || String(cv.value ?? '').length > 1) {
          return false;
        }
      }
    }
    if (nonEmptyRows === 0) return isNamed;
    return isNamed || (nonEmptyRows >= 2 && maxCols >= 2);
  }

  return false;
}

export function executeFastPythonTrace(
  sourceCode: string,
  stdinText: string,
  limits?: Partial<TraceLimits>,
  options?: { outputOnly?: boolean; interactiveStdinMode?: boolean; eofClosed?: boolean }
): TracePayload {
  const startMs = performance.now();
  const normalized = normalizeLimits(limits);
  const budget = new TraceBudget(normalized.memoryMiB);
  const directives = parseVizDirectives(sourceCode);
  const sourceLines = sourceCode.split('\n');

  let mod: ModuleNode;
  try {
    mod = parsePython(sourceCode);
  } catch (err) {
    if (err instanceof FastPythonFallbackError) throw err;
    const compileErrors: CompileDiagnostic[] =
      err instanceof PySyntaxError
        ? [{ line: err.line, column: err.column, severity: 'error', message: err.message }]
        : [{ line: 1, column: 1, severity: 'error', message: String(err) }];
    return {
      schemaVersion: '2.0.0',
      language: 'python',
      status: 'compile_error',
      sourceCode,
      stdin: stdinText,
      fullStdout: '',
      compileErrors,
      metadata: {
        totalSteps: 0,
        truncated: false,
        executionTimeMs: Math.round(performance.now() - startMs),
        interactiveMode: false,
      },
      directives,
      detectedViews: [],
      callGraphNodes: {},
      functionRanges: {},
      keyframeInterval: KEYFRAME_INTERVAL,
      valuePool: [],
      keyframes: {},
      steps: [],
    };
  }

  const { functionRanges, heapqVarNames, memoReturnLines } = analyzeModuleAst(mod);
  const stackVarNames = new Set<string>();
  for (const d of directives) {
    if (d.type === 'stl_container' && d.options?.container === 'stack') {
      stackVarNames.add(d.targetVar);
    }
  }

  const heapqObjIds = new Set<number>();
  const poolBuilder = new ValuePoolBuilder(budget);
  const poolArr = poolBuilder.toPool();
  const previousLists = new WeakMap<object, number>();

  const serializePyVal = (
    val: PyVal,
    varName = '',
    depth = 0,
    seenIds: Set<number> = new Set()
  ): number => {
    const role = varName ? inferRole(varName) : 'general';

    if (val.kind === 'none') return poolBuilder.allocPrimitive('None', 'NoneType', role);
    if (val.kind === 'bool') return poolBuilder.allocPrimitive(val.value, 'bool', role);
    if (val.kind === 'int') {
      const v = val.value;
      const safe = v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v.toString();
      return poolBuilder.allocPrimitive(safe, 'int', role);
    }
    if (val.kind === 'float') {
      if (Number.isNaN(val.value)) return poolBuilder.allocPrimitive('nan', 'float', role);
      if (val.value === Infinity) return poolBuilder.allocPrimitive('inf', 'float', role);
      if (val.value === -Infinity) return poolBuilder.allocPrimitive('-inf', 'float', role);
      return poolBuilder.allocPrimitive(val.value, 'float', role);
    }
    if (val.kind === 'str') return poolBuilder.allocPrimitive(val.value, 'str', role);

    const objId = 'objId' in val ? val.objId : 0;
    if (depth >= MAX_DEPTH || (objId > 0 && seenIds.has(objId))) {
      return poolBuilder.allocPrimitive(pyRepr(val).slice(0, 48), pyTypeName(val), role);
    }

    const nextSeen = objId > 0 ? new Set([...seenIds, objId]) : seenIds;

    if (val.kind === 'list') {
      if (heapqObjIds.has(val.objId) || (depth === 0 && heapqVarNames.has(varName))) {
        const nodeVids = val.items
          .slice(0, MAX_CONTAINER_ITEMS)
          .map((x) => serializePyVal(x, '', depth + 1, nextSeen));
        return poolBuilder.allocStlHeap('heapq', 'heapq', true, nodeVids);
      }
      if (depth === 0 && stackVarNames.has(varName)) {
        const elemVids = val.items
          .slice(0, MAX_CONTAINER_ITEMS)
          .map((x) => serializePyVal(x, '', depth + 1, nextSeen));
        return poolBuilder.allocStlLinear('stack', 'list (stack)', elemVids);
      }
      const elemVids = val.items
        .slice(0, MAX_CONTAINER_ITEMS)
        .map((x) => serializePyVal(x, '', depth + 1, nextSeen));
      const is2D = val.items.length > 0 && val.items[0].kind === 'list';
      // Compare serialized children so nested mutations are visible even when the
      // Python list keeps its identity. Share untouched chunks on single-cell edits.
      const previous = previousLists.get(val);
      const old = previous === undefined ? undefined : poolArr[previous];
      if (previous !== undefined && old?.kind === 'array' && old.is2D === is2D &&
          old.capacity === val.items.length && getArrayLength(old) === elemVids.length) {
        const before = readArrayElements(old);
        const first = elemVids.findIndex((id, i) => id !== before[i]);
        if (first < 0) return previous;
        if (!elemVids.some((id, i) => i !== first && id !== before[i])) {
          const next = poolBuilder.cloneWithArraySet(previous, first, elemVids[first]);
          previousLists.set(val, next);
          return next;
        }
      }
      const next = poolBuilder.allocArray('list', elemVids, val.items.length, is2D);
      previousLists.set(val, next);
      return next;
    }

    if (val.kind === 'deque') {
      const elemVids = val.items
        .slice(0, MAX_CONTAINER_ITEMS)
        .map((x) => serializePyVal(x, '', depth + 1, nextSeen));
      return poolBuilder.allocStlLinear('deque', 'deque', elemVids);
    }

    if (val.kind === 'dict') {
      const entries: Array<{ keyVid: number; valueVid: number }> = [];
      let count = 0;
      for (const ent of val.entries.values()) {
        if (count++ >= MAX_CONTAINER_ITEMS) break;
        entries.push({
          keyVid: serializePyVal(ent.key, '', depth + 1, nextSeen),
          valueVid: serializePyVal(ent.value, '', depth + 1, nextSeen),
        });
      }
      return poolBuilder.allocStlAssociative('dict', val.subtype, entries);
    }

    if (val.kind === 'set') {
      const rawItems = Array.from(val.entries.values()).slice(0, MAX_CONTAINER_ITEMS);
      rawItems.sort((a, b) => {
        const ta = pyTypeName(a);
        const tb = pyTypeName(b);
        if (ta !== tb) return ta < tb ? -1 : 1;
        const ra = pyRepr(a);
        const rb = pyRepr(b);
        return ra < rb ? -1 : ra > rb ? 1 : 0;
      });
      const entries = rawItems.map((it) => ({
        keyVid: serializePyVal(it, '', depth + 1, nextSeen),
      }));
      return poolBuilder.allocStlAssociative('set', val.frozen ? 'frozenset' : 'set', entries);
    }

    if (val.kind === 'tuple') {
      if (val.items.length === 2) {
        return poolBuilder.allocPair(
          'tuple',
          serializePyVal(val.items[0], '', depth + 1, nextSeen),
          serializePyVal(val.items[1], '', depth + 1, nextSeen)
        );
      }
      const elemVids = val.items
        .slice(0, MAX_CONTAINER_ITEMS)
        .map((x) => serializePyVal(x, '', depth + 1, nextSeen));
      return poolBuilder.allocArray('tuple', elemVids, val.items.length, false);
    }

    if (val.kind === 'instance') {
      const fields: Record<string, number> = {};
      let count = 0;
      for (const [k, fv] of val.attrs) {
        if (count >= MAX_CONTAINER_ITEMS) break;
        if (k.startsWith('_')) continue;
        if (fv.kind === 'function' || fv.kind === 'builtin' || fv.kind === 'bound_method') continue;
        fields[k] = serializePyVal(fv, k, depth + 1, nextSeen);
        count++;
      }
      return poolBuilder.allocStruct(val.cls.name, fields);
    }

    return poolBuilder.allocPrimitive(pyRepr(val).slice(0, 48), pyTypeName(val), role);
  };

  const callGraphNodes: Record<string, CallGraphNode> = {};
  const parentHasChildren = new Set<string>();
  const steps: TraceStep[] = [];
  const keyframes: Record<number, KeyframeSnapshot> = {};
  const seenVarVids = new Map<string, number>();
  const pendingLineByFrame = new Map<string, number | null>();
  const returnVidByFrame = new Map<string, number>();

  let prevGlobals: Record<string, number> = {};
  let prevStack: CompactCallFrame[] = [];
  let prevActiveVars: Record<string, number> = {};
  let prevStdinConsumed = 0;
  let truncated = false;
  let memoHitCounter = 0;

  const interactiveDir = directives.find((d) => d.type === 'interactive');
  const interactiveMode = interactiveDir !== undefined;
  const secretOption = interactiveDir?.options.secret;
  const maxQueriesOption = interactiveDir?.options.max_queries;
  const parsedInteractiveSecret =
    typeof secretOption === 'number'
      ? secretOption
      : typeof secretOption === 'string' && /^-?\d+$/.test(secretOption.trim())
      ? Number(secretOption)
      : 42;
  const parsedInteractiveMaxQ =
    typeof maxQueriesOption === 'number'
      ? maxQueriesOption
      : typeof maxQueriesOption === 'string' && /^\d+$/.test(maxQueriesOption.trim())
      ? Number(maxQueriesOption)
      : 10;
  const interactiveSecret =
    Number.isFinite(parsedInteractiveSecret) && Number.isInteger(parsedInteractiveSecret)
      ? parsedInteractiveSecret
      : 42;
  const interactiveMaxQ =
    Number.isFinite(parsedInteractiveMaxQ) &&
    Number.isInteger(parsedInteractiveMaxQ) &&
    parsedInteractiveMaxQ >= 0
      ? parsedInteractiveMaxQ
      : 10;
  const interactiveLog: InteractiveExchange[] = [];
  let interBuf = '';
  let interQueries = 0;

  let vm!: PythonFastVm;

  const snapshotVars = (): {
    gVids: Record<string, number>;
    cStack: CompactCallFrame[];
    activeVars: Record<string, number>;
  } => {
    const gVids: Record<string, number> = {};
    for (const [k, v] of vm.moduleEnv.vars) {
      if (!shouldKeepVar(k, v)) continue;
      const vid = serializePyVal(v, k);
      gVids[k] = vid;
      const node = poolArr[vid];
      if (node && (node.kind !== 'primitive' || k.toLowerCase() === 'mask' || k.toLowerCase() === 'bitmask')) {
        const prevV = seenVarVids.get(k);
        const prevNode = prevV !== undefined ? poolArr[prevV] : undefined;
        if (
          prevNode === undefined ||
          node.kind !== 'array' ||
          prevNode.kind !== 'array' ||
          getArrayLength(node) >= getArrayLength(prevNode)
        ) {
          seenVarVids.set(k, vid);
        }
      }
    }

    const cStack: CompactCallFrame[] = [];
    for (const frame of vm.activeFrames) {
      const argSet = new Set(frame.argNames);
      const argsVids: Record<string, number> = {};
      const localsVids: Record<string, number> = {};
      for (const [k, v] of frame.env.vars) {
        if (!shouldKeepVar(k, v)) continue;
        const vid = serializePyVal(v, k);
        if (argSet.has(k)) argsVids[k] = vid;
        else localsVids[k] = vid;
        const node = poolArr[vid];
        if (node && node.kind !== 'primitive') {
          seenVarVids.set(k, vid);
        }
      }
      const cf: CompactCallFrame = {
        frameId: frame.frameId,
        functionName: frame.functionName,
        callSiteLine: frame.callSiteLine,
        args: argsVids,
        locals: localsVids,
      };
      const retVid = returnVidByFrame.get(frame.frameId);
      if (retVid !== undefined) cf.returnValueVid = retVid;
      cStack.push(cf);
    }

    const activeVars: Record<string, number> = { ...gVids };
    if (cStack.length > 0) {
      const top = cStack[cStack.length - 1];
      Object.assign(activeVars, top.args, top.locals);
    }
    return { gVids, cStack, activeVars };
  };

  let outputSteps = 0;
  const emitStep = (
    lineNo: number,
    eventType: StepEventType,
    narration: { key: string; params?: Record<string, string | number> },
    milestone?: 'call' | 'return' | 'output',
    stdoutDelta = ''
  ): void => {
    if ((options?.outputOnly ? outputSteps : steps.length) >= normalized.maxSteps) {
      truncated = true;
      throw new StepLimitExceeded();
    }

    if (options?.outputOnly) {
      budget.charge(2 * stdoutDelta.length);
      outputSteps++;
      return;
    }
    const { gVids, cStack, activeVars } = snapshotVars();
    const muts = computeMutations(poolArr, prevActiveVars, activeVars);
    const diff = computeStepDiff(prevGlobals, prevStack, gVids, cStack);

    const stepIndex = steps.length;
    if (stepIndex % KEYFRAME_INTERVAL === 0) {
      const kf: KeyframeSnapshot = {
        stepIndex,
        globals: { ...gVids },
        callStack: cStack.map(cloneFrame),
      };
      keyframes[stepIndex] = kf;
      budget.record(kf);
    }

    const step: TraceStep = {
      stepIndex,
      line: lineNo,
      nextLine: null,
      eventType,
      diff,
      mutations: muts,
      io: {
        stdinCharsConsumed: vm.stdin.consumed,
        stdoutLen: vm.stdout.units,
        stdoutDelta,
      },
      narration,
      ...(milestone ? { milestone } : {}),
    };
    budget.record(step);
    if (stepIndex > 0) {
      steps[stepIndex - 1].nextLine = lineNo;
    }
    steps.push(step);

    prevGlobals = gVids;
    prevStack = cStack;
    prevActiveVars = activeVars;
    prevStdinConsumed = vm.stdin.consumed;
  };

  const emitPostLine = (lineNo: number): void => {
    const stdoutDelta = vm.stdout.popDelta();
    const stdinDelta = vm.stdin.consumed - prevStdinConsumed;

    if (stdoutDelta) {
      emitStep(
        lineNo,
        'io_write',
        { key: 'narr.cout', params: { text: JSON.stringify(stdoutDelta) } },
        'output',
        stdoutDelta
      );
      if (interactiveMode) {
        const stepIdx = steps.length - 1;
        interBuf += stdoutDelta;
        const lines = interBuf.split('\n');
        const missingFlush = vm.stdout.unflushed;
        const trailing = lines.pop() ?? '';
        if (!missingFlush && trailing.trim()) {
          lines.push(trailing);
          interBuf = '';
        } else {
          interBuf = trailing;
        }
        for (const rawLn of lines) {
          const ln = rawLn.trim();
          if (!ln) continue;
          if (ln.startsWith('?')) {
            const parts = ln.slice(1).trim().split(/\s+/);
            const guess = Number(parts[0]);
            if (!parts[0] || !Number.isFinite(guess)) continue;
            interQueries++;
            const qIdx = interQueries;
            interactiveLog.push({
              stepIndex: stepIdx,
              direction: 'program',
              text: ln,
              queryIndex: qIdx,
              missingFlush,
            });
            let resp = '=';
            let verdict: 'QLE' | undefined;
            if (qIdx > interactiveMaxQ) {
              resp = 'QLE';
              verdict = 'QLE';
            } else if (guess < interactiveSecret) {
              resp = '>';
            } else if (guess > interactiveSecret) {
              resp = '<';
            }
            if (!vm.stdin.interactive) {
              vm.stdin.appendText(resp + '\n');
              interactiveLog.push({
                stepIndex: stepIdx,
                direction: 'judge',
                text: resp,
                queryIndex: qIdx,
                ...(verdict ? { verdict } : {}),
              });
            }
          } else if (ln.startsWith('!')) {
            const parts = ln.slice(1).trim().split(/\s+/);
            const ansGuess = Number(parts[0]);
            if (!parts[0] || !Number.isFinite(ansGuess)) continue;
            const qIdx = interQueries;
            interactiveLog.push({
              stepIndex: stepIdx,
              direction: 'program',
              text: ln,
              queryIndex: qIdx,
              missingFlush,
            });
            if (!vm.stdin.interactive) {
              let verdict: 'AC' | 'WA' | 'QLE';
              let jTxt: string;
              if (qIdx > interactiveMaxQ) {
                verdict = 'QLE';
                jTxt = 'Query Limit Exceeded';
              } else if (ansGuess === interactiveSecret) {
                verdict = 'AC';
                jTxt = 'Accepted';
              } else {
                verdict = 'WA';
                jTxt = 'Wrong Answer';
              }
              interactiveLog.push({
                stepIndex: stepIdx,
                direction: 'judge',
                text: jTxt,
                queryIndex: qIdx,
                verdict,
              });
            }
          }
        }
      }
      return;
    }

    if (options?.outputOnly) {
      emitStep(lineNo, stdinDelta > 0 ? 'io_read' : 'line', { key: 'narr.pyExec' });
      return;
    }
    if (stdinDelta > 0) {
      const { activeVars } = snapshotVars();
      const muts = computeMutations(poolArr, prevActiveVars, activeVars);
      const summary = muts.map((m) => `${m.path} = ${m.newSummary}`).join(', ') || 'stdin';
      emitStep(lineNo, 'io_read', { key: 'narr.cinRead', params: { summary } });
      return;
    }

    const { activeVars } = snapshotVars();
    const muts = computeMutations(poolArr, prevActiveVars, activeVars);
    if (muts.length > 0) {
      if (muts.every((m) => m.action === 'init')) {
        const summary = muts.map((m) => `${m.variableName} = ${m.newSummary}`).join(', ');
        emitStep(lineNo, 'line', { key: 'narr.init', params: { summary } });
      } else {
        const summary = muts
          .map((m) =>
            m.oldSummary ? `${m.path}: ${m.oldSummary} -> ${m.newSummary}` : `${m.path}: ${m.newSummary}`
          )
          .join(', ');
        emitStep(lineNo, 'line', { key: 'narr.expr', params: { summary } });
      }
      return;
    }

    const codeTxt =
      lineNo >= 1 && lineNo <= sourceLines.length ? sourceLines[lineNo - 1].trim() : '';
    emitStep(lineNo, 'line', { key: 'narr.pyExec', params: { code: codeTxt } });
  };

  let currentExecLine = 1;
  let pendingInput: { line: number; targetName: string } | undefined;

  vm = new PythonFastVm(stdinText, budget, {
    onHeapList: (objId) => {
      heapqObjIds.add(objId);
    },
    onCall: (frame: VmFrame) => {
      pendingLineByFrame.set(frame.frameId, null);
      const argsSummary = frame.argNames
        .filter((a) => frame.env.vars.has(a))
        .map((a) => {
          const vid = serializePyVal(frame.env.vars.get(a)!, a);
          return `${a}=${formatTraceValueShort(poolArr, vid)}`;
        })
        .join(', ');

      if (frame.parentFrameId !== null) {
        parentHasChildren.add(frame.parentFrameId);
      }
      callGraphNodes[frame.frameId] = {
        frameId: frame.frameId,
        parentFrameId: frame.parentFrameId,
        functionName: frame.functionName,
        argsSummary,
        createdAtStep: steps.length,
        returnedAtStep: null,
        outcome: 'normal',
      };

      emitStep(
        frame.currentLine,
        'call',
        { key: 'narr.call', params: { fn: frame.functionName, args: argsSummary } },
        'call'
      );
    },
    onLine: (line: number, frame: VmFrame) => {
      currentExecLine = line;
      const prevLn = pendingLineByFrame.get(frame.frameId) ?? null;
      if (prevLn !== null) {
        emitPostLine(prevLn);
      }
      pendingLineByFrame.set(frame.frameId, line);
    },
    onReturn: (frame: VmFrame, retVal: PyVal, line: number) => {
      const prevLn = pendingLineByFrame.get(frame.frameId) ?? null;
      pendingLineByFrame.delete(frame.frameId);
      if (frame.isModule) {
        if (prevLn !== null) emitPostLine(prevLn);
        return;
      }
      const retLine = prevLn ?? line;
      const retVid = serializePyVal(retVal, '');
      const retShort = formatTraceValueShort(poolArr, retVid);
      returnVidByFrame.set(frame.frameId, retVid);

      const cg = callGraphNodes[frame.frameId];
      if (cg) {
        cg.returnedAtStep = steps.length;
        cg.returnValueSummary = retVal.kind === 'none' ? 'void' : retShort;
        if (!parentHasChildren.has(frame.frameId)) {
          cg.outcome = memoReturnLines.has(retLine) ? 'memo_hit' : 'base_case';
        }
      }

      const narr: NarrationEvent =
        retVal.kind === 'none'
          ? { key: 'narr.returnVoid', params: { fn: frame.functionName } }
          : { key: 'narr.returnVal', params: { fn: `${frame.functionName}()`, val: retShort } };
      emitStep(retLine, 'return', narr, 'return');
      returnVidByFrame.delete(frame.frameId);
    },
    onPopFrame: (frame: VmFrame) => {
      pendingLineByFrame.delete(frame.frameId);
      returnVidByFrame.delete(frame.frameId);
    },
    onMemoHit: (fnName, parentFrameId, _callSiteLine, _fnLine, args, retVal) => {
      const hitId = `m_${++memoHitCounter}`;
      const argsSummary = Object.entries(args)
        .map(([k, v]) => `${k}=${formatTraceValueShort(poolArr, serializePyVal(v, k))}`)
        .join(', ');
      const retVid = serializePyVal(retVal, '');
      if (parentFrameId !== null) parentHasChildren.add(parentFrameId);
      callGraphNodes[hitId] = {
        frameId: hitId,
        parentFrameId,
        functionName: fnName,
        argsSummary,
        createdAtStep: steps.length,
        returnedAtStep: steps.length,
        returnValueSummary: retVal.kind === 'none' ? 'void' : formatTraceValueShort(poolArr, retVid),
        outcome: 'memo_hit',
      };
    },
  },
  { interactiveMode: Boolean(options?.interactiveStdinMode), eofClosed: Boolean(options?.eofClosed) }
  );

  let memoryLimit = false;
  let runtimeError: RuntimeDiagnostic | null = null;

  try {
    budget.charge(2 * (sourceCode.length + stdinText.length));
    vm.run(mod);
  } catch (err) {
    if (err instanceof FastPythonFallbackError) {
      throw err;
    }
    if (err instanceof StdinWaitError) {
      pendingInput = {
        line: vm.stdin.currentLine || currentExecLine || 1,
        targetName: 'stdin',
      };
    } else if (err instanceof MemoryLimit || err instanceof RangeError) {
      memoryLimit = true;
      truncated = true;
      delete keyframes[steps.length];
    } else if (err instanceof StepLimitExceeded) {
      truncated = true;
    } else if (err instanceof PySystemExit) {
      const isOkExit =
        err.code.kind === 'none' || (err.code.kind === 'int' && err.code.value === 0n);
      if (!isOkExit) {
        runtimeError = {
          stepIndex: steps.length,
          line: err.line || 1,
          signal: 'SystemExit',
          message: err.message,
        };
      }
    } else if (err instanceof PyRuntimeError) {
      runtimeError = {
        stepIndex: steps.length,
        line: err.line || 1,
        signal: err.exc.excType,
        message: err.message,
      };
    } else {
      runtimeError = {
        stepIndex: steps.length,
        line: 1,
        signal: 'RuntimeError',
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // View auto-detection aligned identically with tracer.py
  const detectedViews: DetectedView[] = [];
  const usedTargets = new Set<string>();
  const auxKeys = [
    'dist', 'visited', 'vis', 'lazy', 'rank', 'size', 'mst', 'indeg',
    'rows', 'cols', 'left', 'right', 'next', 'end', 'is_end',
  ];

  for (const d of directives) {
    if (!d.targetVar) continue;
    detectedViews.push({
      id: d.id,
      type: d.type,
      confidence: 1.0,
      primaryVars: [d.targetVar],
      options: d.options,
      title: d.targetVar,
    });
    usedTargets.add(d.targetVar);
    for (const ak of auxKeys) {
      const ov = d.options[ak];
      if (typeof ov === 'string') usedTargets.add(ov);
    }
  }

  const hasHeroDirective = directives.some((d) =>
    ['graph', 'dp_table', 'segment_tree', 'ufds', 'grid_maze', 'tree_list', 'trie'].includes(d.type)
  );
  if (!hasHeroDirective) {
    const recursiveFns = new Set<string>();
    for (const cg of Object.values(callGraphNodes)) {
      const pid = cg.parentFrameId;
      if (pid && callGraphNodes[pid]?.functionName === cg.functionName) {
        recursiveFns.add(cg.functionName);
      }
    }
    for (const fnName of Array.from(recursiveFns).sort()) {
      if (!usedTargets.has(fnName)) {
        detectedViews.push({
          id: `auto_rec_${fnName}`,
          type: 'recursion_tree',
          confidence: 0.98,
          primaryVars: [fnName],
          options: {},
          title: `${fnName}()`,
        });
        usedTargets.add(fnName);
      }
    }
  }

  const mutated2dVars = new Set<string>();
  for (const st of steps) {
    for (const m of st.mutations) {
      if (m.indices.length >= 2) mutated2dVars.add(m.variableName);
    }
  }

  for (const [varName, vid] of seenVarVids) {
    if (usedTargets.has(varName)) continue;
    const node = poolArr[vid];
    if (!node) continue;

    if (node.kind === 'array') {
      const lname = varName.toLowerCase();
      const is2D = Boolean(node.is2D);
      let vtype: ViewType;
      let vopts: Record<string, string | number | boolean | string[]> = {};
      let conf = 0.85;

      if (is2D && lname === 'trie') {
        vtype = 'trie';
        conf = 0.94;
      } else if (
        isCharGridArray(varName, node, poolArr, mutated2dVars) ||
        (is2D && NUMERIC_MAZE_NAMES.has(lname))
      ) {
        vtype = 'grid_maze';
        conf = 0.93;
      } else if (is2D && (lname === 'dp' || lname === 'lcs' || lname === 'grid')) {
        vtype = 'dp_table';
        conf = 0.92;
      } else if (is2D && (lname === 'adj' || lname === 'graph' || lname === 'g')) {
        vtype = 'graph';
        conf = 0.92;
      } else if (!is2D && (lname === 'parent' || lname === 'par' || lname === 'dsu')) {
        vtype = 'ufds';
        conf = 0.9;
      } else if (!is2D && (lname === 'bit' || lname === 'fenwick')) {
        vtype = 'segment_tree';
        vopts = { mode: 'fenwick' };
        conf = 0.9;
      } else if (!is2D && SIEVE_NAMES.has(lname)) {
        vtype = 'math_sieve';
        vopts = { mode: 'sieve' };
        conf = 0.9;
      } else {
        vtype = 'array_pointers';
      }

      detectedViews.push({
        id: `auto_arr_${varName}`,
        type: vtype,
        confidence: conf,
        primaryVars: [varName],
        options: vopts,
        title: varName,
      });
      usedTargets.add(varName);
    } else if (node.kind === 'primitive' && (varName.toLowerCase() === 'mask' || varName.toLowerCase() === 'bitmask')) {
      detectedViews.push({
        id: `auto_mask_${varName}`,
        type: 'bitmask',
        confidence: 0.88,
        primaryVars: [varName],
        options: {},
        title: varName,
      });
      usedTargets.add(varName);
    } else if (node.kind === 'stl_linear' || node.kind === 'stl_heap' || node.kind === 'stl_associative') {
      detectedViews.push({
        id: `auto_stl_${varName}`,
        type: 'stl_container',
        confidence: 0.9,
        primaryVars: [varName],
        options: {},
        title: varName,
      });
      usedTargets.add(varName);
    }
  }

  const status: TracePayload['status'] = pendingInput
    ? 'waiting_for_input'
    :  memoryLimit
    ? 'memory_limit_exceeded'
    : runtimeError !== null
    ? 'runtime_error'
    : truncated
    ? 'step_limit_exceeded'
    : 'ok';

  return {
    schemaVersion: '2.0.0',
    language: 'python',
    status,
    ...(pendingInput ? { stdinRequest: pendingInput } : {}),
    sourceCode,
    stdin: stdinText,
    fullStdout: vm.stdout.full,
    runtimeError,
    metadata: {
      totalSteps: outputSteps || steps.length,
      truncated,
      executionTimeMs: Math.round(performance.now() - startMs),
      interactiveMode,
    },
    directives,
    detectedViews,
    callGraphNodes,
    functionRanges,
    keyframeInterval: KEYFRAME_INTERVAL,
    valuePool: poolArr,
    keyframes,
    steps,
    ...(interactiveMode ? { interactiveLog } : {}),
  };
}
