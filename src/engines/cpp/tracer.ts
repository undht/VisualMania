import type {
  CallGraphNode,
  CompactCallFrame,
  DetectedView,
  FunctionRange,
  InteractiveExchange,
  KeyframeSnapshot,
  MutationRecord,
  NarrationEvent,
  PrimitiveRole,
  StepEventType,
  TracePayload,
  VizDirective,
} from '../../types/trace';
import {
  KEYFRAME_INTERVAL,
  ValuePoolBuilder,
  cloneFrame,
  computeStepDiff,
  formatTraceValueShort,
  getArrayElementAt,
  getArrayLength,
  readArrayElements,
} from '../../types/traceHelpers';
import { parseVizDirectives } from '../directives';
import type {
  ExprNode,
  FunctionDecl,
  InitListExpr,
  LambdaExpr,
  StmtNode,
  StructFieldDecl,
  TypeSpec,
} from './ast';
import { tokenizeCpp } from './lexer';
import { CppParser } from './parser';

const DEFAULT_MAX_STEPS = 2500;

interface LValueRef {
  varName: string;
  indices: number[];
  get: () => number;
  set: (vid: number) => void;
}

type EvalResult =
  | { kind: 'vid'; vid: number }
  | { kind: 'iterator'; ref: LValueRef; index: number }
  | { kind: 'comparator'; mode: 'greater' | 'fn' | 'lambda'; fnName?: string; lambda?: LambdaExpr };

type ExecSignal =
  | { type: 'break' }
  | { type: 'continue' }
  | { type: 'return'; vid: number }
  | null;

function inferPrimitiveRole(name: string): PrimitiveRole {
  if (/^(i|j|k|idx|step)$/.test(name)) return 'loop_counter';
  if (/^(l|r|lo|hi|low|high|mid|left|right|ptr)$/.test(name)) return 'pointer_index';
  if (/^(sum|ans|best|res|total|cnt|count|max|min)/.test(name)) return 'accumulator';
  if (/^(ok|flag|found|vis|is)/.test(name)) return 'flag';
  return 'general';
}

function is2DArrayType(typeSpec: TypeSpec): boolean {
  return typeSpec.base === 'vector' && typeSpec.args?.[0]?.base === 'vector';
}

function extractInnerElementBase(containerTypeName: string): string | undefined {
  const lt = containerTypeName.indexOf('<');
  if (lt === -1) return undefined;
  let i = lt + 1;
  while (i < containerTypeName.length && containerTypeName[i] === ' ') i++;
  let name = '';
  while (i < containerTypeName.length && /[a-zA-Z0-9_]/.test(containerTypeName[i])) {
    name += containerTypeName[i++];
  }
  return name || undefined;
}

export interface CppTraceOptions {
  maxSteps?: number;
}

export function executeCppTrace(
  sourceCode: string,
  stdinText = '',
  options: CppTraceOptions = {}
): TracePayload {
  const startMs = performance.now();
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  const directives = parseVizDirectives(sourceCode);

  let ast;
  try {
    const tokens = tokenizeCpp(sourceCode);
    const parser = new CppParser(tokens);
    ast = parser.parseProgram();
  } catch (err: unknown) {
    const e = err as { line?: number; column?: number; message?: string };
    return {
      schemaVersion: '2.0.0',
      language: 'cpp',
      status: 'compile_error',
      sourceCode,
      stdin: stdinText,
      fullStdout: '',
      compileErrors: [
        {
          line: e?.line || 1,
          column: e?.column || 1,
          severity: 'error',
          message: e?.message || String(err),
        },
      ],
      metadata: {
        totalSteps: 0,
        truncated: false,
        executionTimeMs: 0,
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

  const structMap = new Map<string, StructFieldDecl[]>();
  for (const s of ast.structs) {
    structMap.set(s.name, s.fields);
  }

  const funcMap: Record<string, FunctionDecl> = {};
  const functionRanges: Record<string, FunctionRange> = {};
  for (const fn of ast.functions) {
    if (fn.kind === 'FunctionDecl') {
      funcMap[fn.name] = fn;
      functionRanges[fn.name] = { startLine: fn.line, endLine: fn.endLine || fn.line };
    }
  }

  if (!funcMap.main) {
    return {
      schemaVersion: '2.0.0',
      language: 'cpp',
      status: 'compile_error',
      sourceCode,
      stdin: stdinText,
      fullStdout: '',
      compileErrors: [
        {
          line: 1,
          column: 1,
          severity: 'error',
          message: "Missing 'int main()' entry function.",
        },
      ],
      metadata: {
        totalSteps: 0,
        truncated: false,
        executionTimeMs: 0,
        interactiveMode: false,
      },
      directives,
      detectedViews: [],
      callGraphNodes: {},
      functionRanges,
      keyframeInterval: KEYFRAME_INTERVAL,
      valuePool: [],
      keyframes: {},
      steps: [],
    };
  }

  const pool = new ValuePoolBuilder();
  const globals: Record<string, number> = {};
  const callStack: CompactCallFrame[] = [];
  const callGraphNodes: Record<string, CallGraphNode> = {};
  const steps: TracePayload['steps'] = [];
  const keyframes: Record<number, KeyframeSnapshot> = {};
  const seenVarVids = new Map<string, number>();

  let prevGlobals: Record<string, number> = {};
  let prevStack: CompactCallFrame[] = [];
  let frameCounter = 0;
  let dynamicStdin = stdinText;
  let stdinPos = 0;
  let stdoutSoFar = '';
  let truncated = false;
  let suppressSnapshots = 0;

  const interactiveDir = directives.find((d) => d.type === 'interactive');
  const interactiveMode = Boolean(interactiveDir);
  const interactiveSecret = Number(interactiveDir?.options?.secret ?? 42);
  const interactiveMaxQueries = Number(interactiveDir?.options?.max_queries ?? 10);
  const interactiveLog: InteractiveExchange[] = [];
  let interactiveQueryCount = 0;
  let pendingInteractiveOut = '';
  let pendingUnflushed = false;

  const trackVarVid = (name: string, vid: number) => {
    const val = pool.get(vid);
    if (!val) return;
    if (val.kind === 'primitive') {
      if (/^(mask|bitmask)$/i.test(name)) {
        seenVarVids.set(name, vid);
      }
      return;
    }
    const prevVid = seenVarVids.get(name);
    if (prevVid === undefined) {
      seenVarVids.set(name, vid);
      return;
    }
    const prevVal = pool.get(prevVid);
    if (val.kind === 'array' && prevVal.kind === 'array') {
      if (getArrayLength(val) >= getArrayLength(prevVal)) {
        seenVarVids.set(name, vid);
      }
      return;
    }
    seenVarVids.set(name, vid);
  };

  const defaultVidForType = (typeSpec?: TypeSpec, role: PrimitiveRole = 'general'): number => {
    if (!typeSpec) return pool.allocPrimitive(0, 'int', role);
    const base = typeSpec.base;
    if (base === 'int' || base === 'long' || base === 'long long' || base === 'short') {
      return pool.allocPrimitive(0, base, role);
    }
    if (base === 'double' || base === 'float') return pool.allocPrimitive(0.0, base, role);
    if (base === 'bool') return pool.allocPrimitive(false, 'bool', role);
    if (base === 'char') return pool.allocPrimitive('\0', 'char', role);
    if (base === 'string') return pool.allocPrimitive('', 'string', role);
    if (base === 'vector') {
      return pool.allocArray(typeSpec.cppType, [], 0, is2DArrayType(typeSpec));
    }
    if (base === 'stack' || base === 'queue' || base === 'deque') {
      return pool.allocStlLinear(base, typeSpec.cppType, []);
    }
    if (base === 'priority_queue') {
      const isMin = typeSpec.cppType.includes('greater');
      return pool.allocStlHeap('priority_queue', typeSpec.cppType, isMin, []);
    }
    if (
      base === 'map' ||
      base === 'set' ||
      base === 'multiset' ||
      base === 'unordered_map' ||
      base === 'unordered_set'
    ) {
      return pool.allocStlAssociative(base, typeSpec.cppType, []);
    }
    if (base === 'pair') {
      return pool.allocPair(
        typeSpec.cppType,
        defaultVidForType(typeSpec.args?.[0]),
        defaultVidForType(typeSpec.args?.[1])
      );
    }
    if (base === 'bitset') {
      const width = typeSpec.sizeArg ?? 8;
      return pool.allocBitset(typeSpec.cppType, width, '0'.repeat(width));
    }
    if (structMap.has(base)) {
      const fields: Record<string, number> = {};
      for (const f of structMap.get(base)!) {
        fields[f.name] = f.defaultExpr
          ? expectVid(evalExpr(f.defaultExpr), 1)
          : defaultVidForType(f.typeSpec);
      }
      return pool.allocStruct(base, fields);
    }
    return pool.allocPrimitive(0, base, role);
  };

  const isTruthyVid = (vid: number): boolean => {
    const val = pool.get(vid);
    if (!val) return false;
    if (val.kind === 'primitive') return Boolean(val.value);
    if (val.kind === 'bitset') return val.bits.includes('1');
    return true;
  };

  const compareVids = (aVid: number, bVid: number): number => {
    const a = pool.get(aVid);
    const b = pool.get(bVid);
    if (a.kind === 'primitive' && b.kind === 'primitive') {
      if (typeof a.value === 'number' && typeof b.value === 'number') {
        return a.value - b.value;
      }
      if (typeof a.value === 'boolean' && typeof b.value === 'boolean') {
        return Number(a.value) - Number(b.value);
      }
      return String(a.value).localeCompare(String(b.value));
    }
    if (a.kind === 'pair' && b.kind === 'pair') {
      const firstCmp = compareVids(a.firstVid, b.firstVid);
      if (firstCmp !== 0) return firstCmp;
      return compareVids(a.secondVid, b.secondVid);
    }
    return formatTraceValueShort(pool.toPool(), aVid).localeCompare(
      formatTraceValueShort(pool.toPool(), bVid)
    );
  };

  const heapPushVids = (nodeVids: readonly number[], itemVid: number, isMinHeap: boolean): number[] => {
    const next = [...nodeVids, itemVid];
    let idx = next.length - 1;
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      const cmp = compareVids(next[idx], next[parent]);
      const shouldSwap = isMinHeap ? cmp < 0 : cmp > 0;
      if (!shouldSwap) break;
      const tmp = next[idx];
      next[idx] = next[parent];
      next[parent] = tmp;
      idx = parent;
    }
    return next;
  };

  const heapPopVids = (nodeVids: readonly number[], isMinHeap: boolean): number[] => {
    if (nodeVids.length === 0) return [];
    const next = [...nodeVids];
    const last = next.pop()!;
    if (next.length === 0) return [];
    next[0] = last;
    let idx = 0;
    const n = next.length;
    while (true) {
      let best = idx;
      const l = 2 * idx + 1;
      const r = 2 * idx + 2;
      if (l < n) {
        const cmpL = compareVids(next[l], next[best]);
        if (isMinHeap ? cmpL < 0 : cmpL > 0) best = l;
      }
      if (r < n) {
        const cmpR = compareVids(next[r], next[best]);
        if (isMinHeap ? cmpR < 0 : cmpR > 0) best = r;
      }
      if (best === idx) break;
      const tmp = next[idx];
      next[idx] = next[best];
      next[best] = tmp;
      idx = best;
    }
    return next;
  };

  const lookupVar = (name: string): { scope: Record<string, number>; name: string } | null => {
    if (callStack.length > 0) {
      const f = callStack[callStack.length - 1];
      if (Object.prototype.hasOwnProperty.call(f.locals, name)) return { scope: f.locals, name };
      if (Object.prototype.hasOwnProperty.call(f.args, name)) return { scope: f.args, name };
    }
    if (Object.prototype.hasOwnProperty.call(globals, name)) return { scope: globals, name };
    return null;
  };

  const snapshotStep = (
    line: number,
    eventType: StepEventType,
    narration: NarrationEvent,
    mutations: MutationRecord[] = [],
    stdoutDelta = '',
    milestone?: 'call' | 'return' | 'output'
  ) => {
    if (suppressSnapshots > 0) return;

    if (steps.length >= maxSteps) {
      truncated = true;
      throw { isStepLimit: true };
    }
    const stepIndex = steps.length;
    if (stepIndex > 0) {
      steps[stepIndex - 1].nextLine = line;
    }

    const diff = computeStepDiff(prevGlobals, prevStack, globals, callStack);
    if (stepIndex % KEYFRAME_INTERVAL === 0) {
      keyframes[stepIndex] = {
        stepIndex,
        globals: { ...globals },
        callStack: callStack.map(cloneFrame),
      };
    }

    steps.push({
      stepIndex,
      line,
      nextLine: null,
      eventType,
      diff,
      mutations: mutations.map((m) => ({ ...m })),
      io: {
        stdinCharsConsumed: stdinPos,
        stdoutLen: stdoutSoFar.length,
        stdoutDelta,
      },
      narration,
      milestone,
    });

    prevGlobals = { ...globals };
    prevStack = callStack.map(cloneFrame);
  };

  const readFromStdinForType = (typeName: string): { ok: boolean; value: number | string | boolean | null } => {
    while (stdinPos < dynamicStdin.length && /\s/.test(dynamicStdin[stdinPos])) {
      stdinPos++;
    }
    if (stdinPos >= dynamicStdin.length) return { ok: false, value: null };

    if (typeName === 'char') {
      const ch = dynamicStdin[stdinPos++];
      return { ok: true, value: ch };
    }

    const start = stdinPos;
    while (stdinPos < dynamicStdin.length && !/\s/.test(dynamicStdin[stdinPos])) {
      stdinPos++;
    }
    const token = dynamicStdin.slice(start, stdinPos);

    if (typeName === 'string') return { ok: true, value: token };
    if (typeName === 'double' || typeName === 'float') {
      const num = parseFloat(token);
      if (Number.isNaN(num)) return { ok: false, value: null };
      return { ok: true, value: num };
    }
    if (typeName === 'bool') {
      return { ok: true, value: token !== '0' && token !== 'false' };
    }
    const num = parseInt(token, 10);
    if (Number.isNaN(num)) return { ok: false, value: null };
    return { ok: true, value: num };
  };

  const expectVid = (res: EvalResult, line: number): number => {
    if (res.kind !== 'vid') {
      throw { line, message: `Expected value expression, got ${res.kind}` };
    }
    return res.vid;
  };

  const coerceInitList = (
    initList: InitListExpr,
    expectedBase?: string,
    expectedTypeSpec?: TypeSpec,
    pendingMutations: MutationRecord[] = []
  ): number => {
    const itemVids = initList.items.map((it) =>
      it.kind === 'InitList'
        ? coerceInitList(it, expectedTypeSpec?.args?.[0]?.base, expectedTypeSpec?.args?.[0], pendingMutations)
        : expectVid(evalExpr(it, pendingMutations), initList.line)
    );

    if (expectedBase === 'pair' || (!expectedBase && itemVids.length === 2)) {
      const t0 = itemVids[0] !== undefined ? pool.get(itemVids[0]).kind : 'int';
      const t1 = itemVids[1] !== undefined ? pool.get(itemVids[1]).kind : 'int';
      const typeName = expectedTypeSpec?.cppType || `pair<${t0}, ${t1}>`;
      if (expectedBase === 'pair' || (expectedTypeSpec && expectedTypeSpec.base === 'pair')) {
        return pool.allocPair(
          typeName,
          itemVids[0] ?? pool.allocPrimitive(0, 'int'),
          itemVids[1] ?? pool.allocPrimitive(0, 'int')
        );
      }
    }

    if (expectedBase && structMap.has(expectedBase)) {
      const fieldDefs = structMap.get(expectedBase)!;
      const fields: Record<string, number> = {};
      fieldDefs.forEach((f, idx) => {
        fields[f.name] =
          itemVids[idx] !== undefined ? itemVids[idx] : defaultVidForType(f.typeSpec);
      });
      return pool.allocStruct(expectedBase, fields);
    }

    if (expectedBase === 'vector' || !expectedBase) {
      return pool.allocArray(
        expectedTypeSpec?.cppType || 'vector<auto>',
        itemVids,
        itemVids.length,
        expectedTypeSpec ? is2DArrayType(expectedTypeSpec) : false
      );
    }

    return pool.allocArray(expectedTypeSpec?.cppType || 'vector<auto>', itemVids, itemVids.length);
  };

  const resolveLValue = (expr: ExprNode): LValueRef => {
    if (expr.kind === 'Ident') {
      const found = lookupVar(expr.name);
      if (!found) throw { line: expr.line, message: `Undeclared identifier '${expr.name}'` };
      return {
        varName: expr.name,
        indices: [],
        get: () => found.scope[expr.name],
        set: (vid: number) => {
          found.scope[expr.name] = vid;
          trackVarVid(expr.name, vid);
        },
      };
    }

    if (expr.kind === 'IndexExpr') {
      const parentRef = resolveLValue(expr.object);
      const parentVid = parentRef.get();
      const container = pool.get(parentVid);
      const idxVid = expectVid(evalExpr(expr.index), expr.line);
      const idxVal = pool.get(idxVid);

      if (container.kind === 'array') {
        const len = getArrayLength(container);
        const idx = idxVal.kind === 'primitive' ? Math.trunc(Number(idxVal.value)) : -1;
        if (idx < 0 || idx >= len) {
          throw {
            line: expr.line,
            message: `Index ${idx} out of bounds for '${parentRef.varName}' (size ${len})`,
          };
        }
        return {
          varName: parentRef.varName,
          indices: [...parentRef.indices, idx],
          get: () => getArrayElementAt(container, idx)!,
          set: (childVid: number) => {
            const nextParentVid = pool.cloneWithArraySet(parentRef.get(), idx, childVid);
            parentRef.set(nextParentVid);
          },
        };
      }

      if (container.kind === 'primitive' && container.typeName === 'string') {
        const str = String(container.value);
        const idx = idxVal.kind === 'primitive' ? Math.trunc(Number(idxVal.value)) : -1;
        if (idx < 0 || idx >= str.length) {
          throw {
            line: expr.line,
            message: `String index ${idx} out of bounds for '${parentRef.varName}'`,
          };
        }
        return {
          varName: parentRef.varName,
          indices: [...parentRef.indices, idx],
          get: () => pool.allocPrimitive(str[idx], 'char'),
          set: (charVid: number) => {
            const cVal = pool.get(charVid);
            const ch = cVal.kind === 'primitive' ? String(cVal.value ?? '')[0] || '\0' : '\0';
            const updated = str.slice(0, idx) + ch + str.slice(idx + 1);
            parentRef.set(pool.allocPrimitive(updated, 'string', container.role));
          },
        };
      }

      if (container.kind === 'bitset') {
        const idx = idxVal.kind === 'primitive' ? Math.trunc(Number(idxVal.value)) : -1;
        if (idx < 0 || idx >= container.width) {
          throw {
            line: expr.line,
            message: `Bitset index ${idx} out of range [0..${container.width - 1}]`,
          };
        }
        const strPos = container.width - 1 - idx;
        return {
          varName: parentRef.varName,
          indices: [...parentRef.indices, idx],
          get: () => pool.allocPrimitive(container.bits[strPos] === '1' ? 1 : 0, 'int'),
          set: (bitVid: number) => {
            const bit = isTruthyVid(bitVid) ? '1' : '0';
            const curr = pool.get(parentRef.get());
            if (curr.kind !== 'bitset') return;
            const nextBits = curr.bits.slice(0, strPos) + bit + curr.bits.slice(strPos + 1);
            parentRef.set(pool.allocBitset(curr.typeName, curr.width, nextBits));
          },
        };
      }

      if (container.kind === 'stl_associative') {
        const keyStr = formatTraceValueShort(pool.toPool(), idxVid);
        const existingIdx = container.entries.findIndex(
          (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === keyStr
        );
        const defaultValVid = pool.allocPrimitive(0, 'int');

        return {
          varName: parentRef.varName,
          indices: [...parentRef.indices, existingIdx >= 0 ? existingIdx : container.entries.length],
          get: () => {
            const cur = pool.get(parentRef.get());
            if (cur.kind !== 'stl_associative') return defaultValVid;
            const found = cur.entries.find(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === keyStr
            );
            if (found && found.valueVid !== undefined) return found.valueVid;
            // Reading map[missingKey] inserts default value in C++
            const nextEntries = [...cur.entries, { keyVid: idxVid, valueVid: defaultValVid }];
            if (!cur.container.startsWith('unordered_')) {
              nextEntries.sort((a, b) => compareVids(a.keyVid, b.keyVid));
            }
            parentRef.set(pool.allocStlAssociative(cur.container, cur.typeName, nextEntries));
            return defaultValVid;
          },
          set: (newValVid: number) => {
            const cur = pool.get(parentRef.get());
            if (cur.kind !== 'stl_associative') return;
            const idxInEntries = cur.entries.findIndex(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === keyStr
            );
            const nextEntries = cur.entries.map((e) => ({ ...e }));
            if (idxInEntries >= 0) {
              nextEntries[idxInEntries].valueVid = newValVid;
            } else {
              nextEntries.push({ keyVid: idxVid, valueVid: newValVid });
              if (!cur.container.startsWith('unordered_')) {
                nextEntries.sort((a, b) => compareVids(a.keyVid, b.keyVid));
              }
            }
            parentRef.set(pool.allocStlAssociative(cur.container, cur.typeName, nextEntries));
          },
        };
      }

      throw { line: expr.line, message: `Cannot index into '${parentRef.varName}'` };
    }

    if (expr.kind === 'MemberExpr') {
      const parentRef = resolveLValue(expr.object);
      const parentVid = parentRef.get();
      const parentVal = pool.get(parentVid);

      if (parentVal.kind === 'pair' && (expr.member === 'first' || expr.member === 'second')) {
        const field = expr.member;
        return {
          varName: parentRef.varName,
          indices: parentRef.indices,
          get: () => {
            const p = pool.get(parentRef.get());
            if (p.kind !== 'pair') return parentVal.firstVid;
            return field === 'first' ? p.firstVid : p.secondVid;
          },
          set: (newVid: number) => {
            parentRef.set(pool.cloneWithPairSet(parentRef.get(), field, newVid));
          },
        };
      }

      if (parentVal.kind === 'struct' && Object.prototype.hasOwnProperty.call(parentVal.fields, expr.member)) {
        const field = expr.member;
        return {
          varName: parentRef.varName,
          indices: parentRef.indices,
          get: () => {
            const st = pool.get(parentRef.get());
            if (st.kind !== 'struct') return parentVal.fields[field];
            return st.fields[field];
          },
          set: (newVid: number) => {
            parentRef.set(pool.cloneWithStructSet(parentRef.get(), field, newVid));
          },
        };
      }

      throw { line: expr.line, message: `Unknown member '.${expr.member}' on '${parentRef.varName}'` };
    }

    throw { line: expr.line, message: 'Invalid assignment target' };
  };

  const execCinTargets = (
    targets: ExprNode[],
    mutations: MutationRecord[]
  ): { ok: boolean; readLogs: string[] } => {
    const readLogs: string[] = [];
    for (const targetExpr of targets) {
      const ref = resolveLValue(targetExpr);
      const currVid = ref.get();
      const currVal = pool.get(currVid);
      const oldSummary = formatTraceValueShort(pool.toPool(), currVid);
      const typeName = currVal.kind === 'primitive' ? currVal.typeName : 'int';
      const role = currVal.kind === 'primitive' ? currVal.role : inferPrimitiveRole(ref.varName);

      const readRes = readFromStdinForType(typeName);
      if (!readRes.ok || readRes.value === null) {
        return { ok: false, readLogs };
      }

      const nextVid = pool.allocPrimitive(readRes.value, typeName, role);
      ref.set(nextVid);
      const label = ref.indices.length > 0 ? `${ref.varName}[${ref.indices.join('][')}]` : ref.varName;
      const newSummary = formatTraceValueShort(pool.toPool(), nextVid);
      readLogs.push(`${label} = ${newSummary}`);
      mutations.push({
        path: label,
        variableName: ref.varName,
        indices: ref.indices,
        action: 'update',
        oldSummary,
        newSummary,
      });
    }
    return { ok: true, readLogs };
  };

  const initVarDeclarator = (
    typeSpec: TypeSpec,
    decl: {
      name: string;
      init: ExprNode | InitListExpr | null;
      ctorArgs: ExprNode[] | null;
      arraySize: ExprNode | null;
    },
    targetScope: Record<string, number>,
    line: number,
    mutations: MutationRecord[]
  ) => {
    const role = inferPrimitiveRole(decl.name);
    let vid = defaultVidForType(typeSpec, role);

    if (decl.arraySize) {
      const szVid = expectVid(evalExpr(decl.arraySize), line);
      const szVal = pool.get(szVid);
      const sz = szVal.kind === 'primitive' ? Math.max(0, Math.trunc(Number(szVal.value))) : 0;
      const elemVids = Array.from({ length: sz }, () => defaultVidForType(typeSpec));
      vid = pool.allocArray(`${typeSpec.cppType}[${sz}]`, elemVids, sz);
    } else if (decl.ctorArgs) {
      const evalArgs = decl.ctorArgs.map((a) => expectVid(evalExpr(a), line));
      if (typeSpec.base === 'vector') {
        const cntVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(Number(cntVal.value))) : 0;
        const elemType = typeSpec.args?.[0] || {
          base: 'int',
          args: [],
          isRef: false,
          isConst: false,
          cppType: 'int',
        };
        const fillVid = evalArgs[1] !== undefined ? evalArgs[1] : defaultVidForType(elemType);
        const elemVids = Array.from({ length: count }, () => fillVid);
        vid = pool.allocArray(typeSpec.cppType, elemVids, count, is2DArrayType(typeSpec));
      } else if (typeSpec.base === 'bitset') {
        const width = typeSpec.sizeArg ?? 8;
        const argVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        if (argVal?.kind === 'primitive' && typeof argVal.value === 'string') {
          vid = pool.allocBitset(typeSpec.cppType, width, argVal.value);
        } else if (argVal?.kind === 'primitive') {
          const bin = (Math.trunc(Number(argVal.value)) >>> 0).toString(2);
          vid = pool.allocBitset(typeSpec.cppType, width, bin);
        }
      } else if (typeSpec.base === 'pair') {
        vid = pool.allocPair(
          typeSpec.cppType,
          evalArgs[0] ?? defaultVidForType(typeSpec.args?.[0]),
          evalArgs[1] ?? defaultVidForType(typeSpec.args?.[1])
        );
      } else if (evalArgs.length === 1) {
        const v = pool.get(evalArgs[0]);
        if (v.kind === 'primitive') {
          vid = pool.allocPrimitive(v.value, typeSpec.base === 'auto' ? v.typeName : typeSpec.base, role);
        } else {
          vid = evalArgs[0];
        }
      }
    } else if (decl.init) {
      if (decl.init.kind === 'InitList') {
        if (typeSpec.base === 'vector' || typeSpec.base === 'auto') {
          const elemType = typeSpec.args?.[0];
          const elems = decl.init.items.map((it) =>
            it.kind === 'InitList'
              ? coerceInitList(it, elemType?.base, elemType, mutations)
              : expectVid(evalExpr(it, mutations), line)
          );
          vid = pool.allocArray(
            typeSpec.base === 'vector' ? typeSpec.cppType : `${typeSpec.cppType}[]`,
            elems,
            elems.length,
            is2DArrayType(typeSpec)
          );
        } else {
          vid = coerceInitList(decl.init, typeSpec.base, typeSpec, mutations);
        }
      } else {
        const evalRes = evalExpr(decl.init, mutations);
        if (evalRes.kind === 'iterator') {
          vid = pool.allocPrimitive(evalRes.index, 'int', role);
        } else if (evalRes.kind === 'vid') {
          const v = pool.get(evalRes.vid);
          if (v.kind === 'primitive') {
            const targetType = typeSpec.base === 'auto' ? v.typeName : typeSpec.base;
            const coerced =
              targetType === 'int' || targetType === 'long long'
                ? Math.trunc(Number(v.value))
                : v.value;
            vid = pool.allocPrimitive(coerced, targetType, role);
          } else {
            vid = evalRes.vid;
          }
        }
      }
    }

    targetScope[decl.name] = vid;
    trackVarVid(decl.name, vid);
    mutations.push({
      path: decl.name,
      variableName: decl.name,
      indices: [],
      action: 'init',
      newSummary: formatTraceValueShort(pool.toPool(), vid),
    });
  };

  const evalExpr = (expr: ExprNode, pendingMutations: MutationRecord[] = []): EvalResult => {
    switch (expr.kind) {
      case 'Literal':
        return { kind: 'vid', vid: pool.allocPrimitive(expr.value, expr.cppType) };

      case 'InitList':
        return { kind: 'vid', vid: coerceInitList(expr, undefined, undefined, pendingMutations) };

      case 'LambdaExpr':
        return { kind: 'comparator', mode: 'lambda', lambda: expr };

      case 'TypeCtorExpr': {
        const evalArgs = expr.args ? expr.args.map((a) => expectVid(evalExpr(a, pendingMutations), expr.line)) : [];
        if (expr.initList) {
          return {
            kind: 'vid',
            vid: coerceInitList(expr.initList, expr.typeSpec.base, expr.typeSpec, pendingMutations),
          };
        }
        if (expr.typeSpec.base === 'vector') {
          const cntVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
          const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(Number(cntVal.value))) : 0;
          const elemType = expr.typeSpec.args?.[0];
          const fillVid = evalArgs[1] !== undefined ? evalArgs[1] : defaultVidForType(elemType);
          const elemVids = Array.from({ length: count }, () => fillVid);
          return {
            kind: 'vid',
            vid: pool.allocArray(expr.typeSpec.cppType, elemVids, count, is2DArrayType(expr.typeSpec)),
          };
        }
        if (expr.typeSpec.base === 'pair') {
          return {
            kind: 'vid',
            vid: pool.allocPair(
              expr.typeSpec.cppType,
              evalArgs[0] ?? defaultVidForType(expr.typeSpec.args?.[0]),
              evalArgs[1] ?? defaultVidForType(expr.typeSpec.args?.[1])
            ),
          };
        }
        if (expr.typeSpec.base === 'bitset') {
          const width = expr.typeSpec.sizeArg ?? 8;
          const argVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
          const bits =
            argVal?.kind === 'primitive' && typeof argVal.value === 'string'
              ? argVal.value
              : argVal?.kind === 'primitive'
              ? (Math.trunc(Number(argVal.value)) >>> 0).toString(2)
              : '0';
          return { kind: 'vid', vid: pool.allocBitset(expr.typeSpec.cppType, width, bits) };
        }
        if (evalArgs.length === 1) {
          const v = pool.get(evalArgs[0]);
          if (v.kind === 'primitive') {
            const val =
              expr.typeSpec.base === 'int' || expr.typeSpec.base === 'long long'
                ? Math.trunc(Number(v.value))
                : expr.typeSpec.base === 'double'
                ? Number(v.value)
                : v.value;
            return { kind: 'vid', vid: pool.allocPrimitive(val, expr.typeSpec.base) };
          }
          return { kind: 'vid', vid: evalArgs[0] };
        }
        return { kind: 'vid', vid: defaultVidForType(expr.typeSpec) };
      }

      case 'Ident': {
        if (expr.name === '__greater_cmp__') return { kind: 'comparator', mode: 'greater' };
        if (expr.name === 'endl') return { kind: 'vid', vid: pool.allocPrimitive('\n', 'string') };
        if (expr.name === 'flush') return { kind: 'vid', vid: pool.allocPrimitive('', 'string') };
        if (expr.name === 'INT_MAX') return { kind: 'vid', vid: pool.allocPrimitive(2147483647, 'int') };
        if (expr.name === 'INT_MIN') return { kind: 'vid', vid: pool.allocPrimitive(-2147483648, 'int') };
        const found = lookupVar(expr.name);
        if (found) return { kind: 'vid', vid: found.scope[expr.name] };
        if (funcMap[expr.name]) return { kind: 'comparator', mode: 'fn', fnName: expr.name };
        throw { line: expr.line, message: `Undeclared variable '${expr.name}'` };
      }

      case 'CinExpr': {
        const res = execCinTargets(expr.targets, pendingMutations);
        return { kind: 'vid', vid: pool.allocPrimitive(res.ok, 'bool') };
      }

      case 'IndexExpr': {
        const ref = resolveLValue(expr);
        return { kind: 'vid', vid: ref.get() };
      }

      case 'MemberExpr': {
        const r = evalExpr(expr.object, pendingMutations);
        const objVid = expectVid(r, expr.line);
        const obj = pool.get(objVid);
        if (obj.kind === 'pair') {
          if (expr.member === 'first') return { kind: 'vid', vid: obj.firstVid };
          if (expr.member === 'second') return { kind: 'vid', vid: obj.secondVid };
        }
        if (obj.kind === 'struct' && Object.prototype.hasOwnProperty.call(obj.fields, expr.member)) {
          return { kind: 'vid', vid: obj.fields[expr.member] };
        }
        throw { line: expr.line, message: `Unknown member '.${expr.member}'` };
      }

      case 'UnaryExpr': {
        if (expr.op === '*') {
          const opRes = evalExpr(expr.operand, pendingMutations);
          if (opRes.kind === 'iterator') {
            const arr = pool.get(opRes.ref.get());
            if (arr.kind === 'array' && opRes.index >= 0 && opRes.index < getArrayLength(arr)) {
              return { kind: 'vid', vid: getArrayElementAt(arr, opRes.index)! };
            }
            throw { line: expr.line, message: 'Dereferenced end() or out-of-range iterator' };
          }
        }
        if (expr.op === '++' || expr.op === '--') {
          const ref = resolveLValue(expr.operand);
          const currVid = ref.get();
          const curr = pool.get(currVid);
          if (curr.kind !== 'primitive') {
            throw { line: expr.line, message: `Cannot apply '${expr.op}' to non-primitive` };
          }
          const oldVal = Number(curr.value);
          const nextNum = expr.op === '++' ? oldVal + 1 : oldVal - 1;
          const nextVid = pool.allocPrimitive(nextNum, curr.typeName, curr.role);
          ref.set(nextVid);
          const label = ref.indices.length ? `${ref.varName}[${ref.indices.join('][')}]` : ref.varName;
          pendingMutations.push({
            path: label,
            variableName: ref.varName,
            indices: ref.indices,
            action: 'update',
            oldSummary: String(oldVal),
            newSummary: String(nextNum),
          });
          return { kind: 'vid', vid: expr.prefix ? nextVid : currVid };
        }
        const vVid = expectVid(evalExpr(expr.operand, pendingMutations), expr.line);
        const v = pool.get(vVid);
        if (expr.op === '!') return { kind: 'vid', vid: pool.allocPrimitive(!isTruthyVid(vVid), 'bool') };
        if (v.kind === 'bitset' && expr.op === '~') {
          const flipped = v.bits
            .split('')
            .map((b) => (b === '1' ? '0' : '1'))
            .join('');
          return { kind: 'vid', vid: pool.allocBitset(v.typeName, v.width, flipped) };
        }
        if (v.kind === 'primitive') {
          if (expr.op === '-') return { kind: 'vid', vid: pool.allocPrimitive(-Number(v.value), v.typeName) };
          if (expr.op === '+') return { kind: 'vid', vid: pool.allocPrimitive(+Number(v.value), v.typeName) };
          if (expr.op === '~') return { kind: 'vid', vid: pool.allocPrimitive(~Math.trunc(Number(v.value)), 'int') };
        }
        return { kind: 'vid', vid: vVid };
      }

      case 'BinaryExpr': {
        if (expr.op === '&&') {
          const lVid = expectVid(evalExpr(expr.left, pendingMutations), expr.line);
          if (!isTruthyVid(lVid)) return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
          const rVid = expectVid(evalExpr(expr.right, pendingMutations), expr.line);
          return { kind: 'vid', vid: pool.allocPrimitive(isTruthyVid(rVid), 'bool') };
        }
        if (expr.op === '||') {
          const lVid = expectVid(evalExpr(expr.left, pendingMutations), expr.line);
          if (isTruthyVid(lVid)) return { kind: 'vid', vid: pool.allocPrimitive(true, 'bool') };
          const rVid = expectVid(evalExpr(expr.right, pendingMutations), expr.line);
          return { kind: 'vid', vid: pool.allocPrimitive(isTruthyVid(rVid), 'bool') };
        }

        const lRes = evalExpr(expr.left, pendingMutations);
        const rRes = evalExpr(expr.right, pendingMutations);

        // Iterator arithmetic: it + k, it - k, it1 - it2
        if (lRes.kind === 'iterator' && rRes.kind === 'iterator' && expr.op === '-') {
          return { kind: 'vid', vid: pool.allocPrimitive(lRes.index - rRes.index, 'int') };
        }
        if (lRes.kind === 'iterator' && rRes.kind === 'vid' && (expr.op === '+' || expr.op === '-')) {
          const rVal = pool.get(rRes.vid);
          const offset = rVal.kind === 'primitive' ? Math.trunc(Number(rVal.value)) : 0;
          return {
            kind: 'iterator',
            ref: lRes.ref,
            index: expr.op === '+' ? lRes.index + offset : lRes.index - offset,
          };
        }

        const lVid = expectVid(lRes, expr.line);
        const rVid = expectVid(rRes, expr.line);
        const l = pool.get(lVid);
        const r = pool.get(rVid);

        // Bitset bitwise operators
        if (l.kind === 'bitset' && r.kind === 'bitset' && ['&', '|', '^'].includes(expr.op)) {
          const w = Math.max(l.width, r.width);
          const aBits = l.bits.padStart(w, '0');
          const bBits = r.bits.padStart(w, '0');
          let out = '';
          for (let i = 0; i < w; i++) {
            const a = aBits[i] === '1' ? 1 : 0;
            const b = bBits[i] === '1' ? 1 : 0;
            const res = expr.op === '&' ? a & b : expr.op === '|' ? a | b : a ^ b;
            out += res ? '1' : '0';
          }
          return { kind: 'vid', vid: pool.allocBitset(l.typeName, w, out) };
        }
        if (l.kind === 'bitset' && r.kind === 'primitive' && (expr.op === '<<' || expr.op === '>>')) {
          const sh = Math.max(0, Math.trunc(Number(r.value)));
          const bits =
            expr.op === '<<'
              ? (l.bits + '0'.repeat(sh)).slice(-l.width)
              : ('0'.repeat(sh) + l.bits).slice(0, l.width);
          return { kind: 'vid', vid: pool.allocBitset(l.typeName, l.width, bits) };
        }

        if (l.kind === 'pair' && r.kind === 'pair') {
          const cmp = compareVids(lVid, rVid);
          if (expr.op === '==') return { kind: 'vid', vid: pool.allocPrimitive(cmp === 0, 'bool') };
          if (expr.op === '!=') return { kind: 'vid', vid: pool.allocPrimitive(cmp !== 0, 'bool') };
          if (expr.op === '<') return { kind: 'vid', vid: pool.allocPrimitive(cmp < 0, 'bool') };
          if (expr.op === '<=') return { kind: 'vid', vid: pool.allocPrimitive(cmp <= 0, 'bool') };
          if (expr.op === '>') return { kind: 'vid', vid: pool.allocPrimitive(cmp > 0, 'bool') };
          if (expr.op === '>=') return { kind: 'vid', vid: pool.allocPrimitive(cmp >= 0, 'bool') };
        }

        const lv = l.kind === 'primitive' ? l.value : 0;
        const rv = r.kind === 'primitive' ? r.value : 0;
        const lType = l.kind === 'primitive' ? l.typeName : 'int';
        const rType = r.kind === 'primitive' ? r.typeName : 'int';
        const isFloat = lType === 'double' || lType === 'float' || rType === 'double' || rType === 'float';

        switch (expr.op) {
          case '+':
            if (lType === 'string' || rType === 'string') {
              return { kind: 'vid', vid: pool.allocPrimitive(String(lv) + String(rv), 'string') };
            }
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(Number(lv) + Number(rv), isFloat ? 'double' : 'int'),
            };
          case '-':
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(Number(lv) - Number(rv), isFloat ? 'double' : 'int'),
            };
          case '*':
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(Number(lv) * Number(rv), isFloat ? 'double' : 'int'),
            };
          case '/': {
            const denom = Number(rv);
            if (denom === 0) throw { line: expr.line, message: 'Division by zero (SIGFPE)' };
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(
                isFloat ? Number(lv) / denom : Math.trunc(Number(lv) / denom),
                isFloat ? 'double' : 'int'
              ),
            };
          }
          case '%': {
            const denom = Number(rv);
            if (denom === 0) throw { line: expr.line, message: 'Modulo by zero (SIGFPE)' };
            return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(Number(lv)) % Math.trunc(denom), 'int') };
          }
          case '==': return { kind: 'vid', vid: pool.allocPrimitive(lv === rv, 'bool') };
          case '!=': return { kind: 'vid', vid: pool.allocPrimitive(lv !== rv, 'bool') };
          case '<': return { kind: 'vid', vid: pool.allocPrimitive(lv < rv, 'bool') };
          case '<=': return { kind: 'vid', vid: pool.allocPrimitive(lv <= rv, 'bool') };
          case '>': return { kind: 'vid', vid: pool.allocPrimitive(lv > rv, 'bool') };
          case '>=': return { kind: 'vid', vid: pool.allocPrimitive(lv >= rv, 'bool') };
          case '&': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(Number(lv)) & Math.trunc(Number(rv)), 'int') };
          case '|': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(Number(lv)) | Math.trunc(Number(rv)), 'int') };
          case '^': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(Number(lv)) ^ Math.trunc(Number(rv)), 'int') };
          case '<<': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(Number(lv)) << Math.trunc(Number(rv)), 'int') };
          case '>>': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(Number(lv)) >> Math.trunc(Number(rv)), 'int') };
          default:
            throw { line: expr.line, message: `Unsupported operator '${expr.op}'` };
        }
      }

      case 'TernaryExpr': {
        const cVid = expectVid(evalExpr(expr.cond, pendingMutations), expr.line);
        return isTruthyVid(cVid)
          ? evalExpr(expr.thenExpr, pendingMutations)
          : evalExpr(expr.elseExpr, pendingMutations);
      }

      case 'AssignExpr': {
        const ref = resolveLValue(expr.left);
        const oldVid = ref.get();
        const oldObj = pool.get(oldVid);
        const oldSummary = formatTraceValueShort(pool.toPool(), oldVid);
        const rhsVid =
          expr.right.kind === 'InitList' && oldObj.kind === 'struct'
            ? coerceInitList(expr.right, oldObj.typeName, undefined, pendingMutations)
            : expr.right.kind === 'InitList' && oldObj.kind === 'pair'
            ? coerceInitList(expr.right, 'pair', undefined, pendingMutations)
            : expectVid(evalExpr(expr.right, pendingMutations), expr.line);
        const rhsObj = pool.get(rhsVid);

        let nextVid = rhsVid;
        if (expr.op === '=') {
          if (rhsObj.kind === 'primitive' && oldObj.kind === 'primitive') {
            const val =
              oldObj.typeName === 'int' || oldObj.typeName === 'long long'
                ? Math.trunc(Number(rhsObj.value))
                : rhsObj.value;
            nextVid = pool.allocPrimitive(val, oldObj.typeName, oldObj.role);
          }
        } else if (expr.op === '+=' && oldObj.kind === 'primitive' && oldObj.typeName === 'string') {
          const rStr = rhsObj.kind === 'primitive' ? String(rhsObj.value) : formatTraceValueShort(pool.toPool(), rhsVid);
          nextVid = pool.allocPrimitive(String(oldObj.value) + rStr, 'string', oldObj.role);
        } else if (oldObj.kind === 'primitive' && rhsObj.kind === 'primitive') {
          const a = Number(oldObj.value);
          const b = Number(rhsObj.value);
          let res = a;
          if (expr.op === '+=') res = a + b;
          else if (expr.op === '-=') res = a - b;
          else if (expr.op === '*=') res = a * b;
          else if (expr.op === '/=') {
            if (b === 0) throw { line: expr.line, message: 'Division by zero (SIGFPE)' };
            res = oldObj.typeName === 'double' ? a / b : Math.trunc(a / b);
          } else if (expr.op === '%=') res = Math.trunc(a) % Math.trunc(b);
          else if (expr.op === '&=') res = Math.trunc(a) & Math.trunc(b);
          else if (expr.op === '|=') res = Math.trunc(a) | Math.trunc(b);
          else if (expr.op === '^=') res = Math.trunc(a) ^ Math.trunc(b);
          else if (expr.op === '<<=') res = Math.trunc(a) << Math.trunc(b);
          else if (expr.op === '>>=') res = Math.trunc(a) >> Math.trunc(b);
          nextVid = pool.allocPrimitive(res, oldObj.typeName, oldObj.role);
        }

        ref.set(nextVid);
        const label = ref.indices.length ? `${ref.varName}[${ref.indices.join('][')}]` : ref.varName;
        pendingMutations.push({
          path: label,
          variableName: ref.varName,
          indices: ref.indices,
          action: 'update',
          oldSummary,
          newSummary: formatTraceValueShort(pool.toPool(), nextVid),
        });
        return { kind: 'vid', vid: nextVid };
      }

      case 'MethodCallExpr': {
        const ref = resolveLValue(expr.object);
        const objVid = ref.get();
        const obj = pool.get(objVid);
        const m = expr.method;
        const innerElemBase = 'typeName' in obj ? extractInnerElementBase(obj.typeName) : undefined;
        const evalArgs = expr.args.map((a) =>
          a.kind === 'InitList'
            ? coerceInitList(a, innerElemBase, undefined, pendingMutations)
            : expectVid(evalExpr(a, pendingMutations), expr.line)
        );

        if (obj.kind === 'primitive' && obj.typeName === 'string') {
          const s = String(obj.value);
          if (m === 'size' || m === 'length') return { kind: 'vid', vid: pool.allocPrimitive(s.length, 'int') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(s.length === 0, 'bool') };
          if (m === 'push_back') {
            const arg0 = pool.get(evalArgs[0]);
            const ch = arg0.kind === 'primitive' ? String(arg0.value ?? '')[0] || '' : '';
            const nextVid = pool.allocPrimitive(s + ch, 'string', obj.role);
            ref.set(nextVid);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'push',
              oldSummary: formatTraceValueShort(pool.toPool(), objVid),
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'pop_back') {
            const nextVid = pool.allocPrimitive(s.slice(0, -1), 'string', obj.role);
            ref.set(nextVid);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'pop',
              oldSummary: formatTraceValueShort(pool.toPool(), objVid),
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'substr') {
            const a0 = pool.get(evalArgs[0]);
            const start = a0.kind === 'primitive' ? Math.trunc(Number(a0.value)) : 0;
            const a1 = evalArgs[1] !== undefined ? pool.get(evalArgs[1]) : null;
            const len = a1?.kind === 'primitive' ? Math.trunc(Number(a1.value)) : s.length;
            return { kind: 'vid', vid: pool.allocPrimitive(s.slice(start, start + len), 'string') };
          }
        }

        if (obj.kind === 'array') {
          const objLen = getArrayLength(obj);
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(objLen, 'int') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(objLen === 0, 'bool') };
          if (m === 'begin') return { kind: 'iterator', ref, index: 0 };
          if (m === 'end') return { kind: 'iterator', ref, index: objLen };
          if (m === 'back') return { kind: 'vid', vid: getArrayElementAt(obj, objLen - 1)! };
          if (m === 'front') return { kind: 'vid', vid: getArrayElementAt(obj, 0)! };
          if (m === 'push_back' || m === 'emplace_back') {
            let itemVid: number;
            if (m === 'emplace_back' && evalArgs.length === 2) {
              itemVid = pool.allocPair('pair<auto, auto>', evalArgs[0], evalArgs[1]);
            } else {
              itemVid = evalArgs[0];
            }
            const nextVid = pool.cloneWithArrayPush(objVid, itemVid);
            ref.set(nextVid);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [...ref.indices, objLen],
              action: 'push',
              newSummary: `push_back(${formatTraceValueShort(pool.toPool(), itemVid)})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'pop_back') {
            const poppedVid = getArrayElementAt(obj, objLen - 1);
            const nextVid = pool.cloneWithArrayPop(objVid);
            ref.set(nextVid);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'pop',
              oldSummary: formatTraceValueShort(pool.toPool(), poppedVid),
              newSummary: `size=${objLen - 1}`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'clear') {
            ref.set(pool.allocArray(obj.typeName, [], obj.capacity, obj.is2D));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'update',
              newSummary: 'clear()',
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'resize' || m === 'assign') {
            const szVal = pool.get(evalArgs[0]);
            const sz = szVal.kind === 'primitive' ? Math.max(0, Math.trunc(Number(szVal.value))) : 0;
            const fillVid = evalArgs[1] !== undefined ? evalArgs[1] : pool.allocPrimitive(0, 'int');
            const nextElems = Array.from({ length: sz }, (_, i) =>
              m === 'resize' && i < objLen ? getArrayElementAt(obj, i)! : fillVid
            );
            ref.set(pool.allocArray(obj.typeName, nextElems, Math.max(sz, obj.capacity), obj.is2D));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'update',
              newSummary: `${m}(${sz})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
        }

        if (obj.kind === 'stl_linear') {
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.elementVids.length, 'int') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.elementVids.length === 0, 'bool') };
          if (m === 'top' || m === 'back') {
            if (obj.elementVids.length === 0) {
              throw { line: expr.line, message: `Called .${m}() on empty ${obj.container} '${ref.varName}'` };
            }
            return { kind: 'vid', vid: obj.elementVids[obj.elementVids.length - 1] };
          }
          if (m === 'front') {
            if (obj.elementVids.length === 0) {
              throw { line: expr.line, message: `Called .front() on empty ${obj.container} '${ref.varName}'` };
            }
            return { kind: 'vid', vid: obj.elementVids[0] };
          }
          if (m === 'push' || m === 'push_back' || m === 'emplace' || m === 'emplace_back') {
            const itemVid = evalArgs.length === 2 ? pool.allocPair('pair', evalArgs[0], evalArgs[1]) : evalArgs[0];
            const nextElems = [...obj.elementVids, itemVid];
            ref.set(pool.allocStlLinear(obj.container, obj.typeName, nextElems));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [nextElems.length - 1],
              action: 'push',
              newSummary: `push(${formatTraceValueShort(pool.toPool(), itemVid)})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'push_front') {
            const itemVid = evalArgs[0];
            const nextElems = [itemVid, ...obj.elementVids];
            ref.set(pool.allocStlLinear(obj.container, obj.typeName, nextElems));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [0],
              action: 'push',
              newSummary: `push_front(${formatTraceValueShort(pool.toPool(), itemVid)})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'pop' || m === 'pop_back' || m === 'pop_front') {
            if (obj.elementVids.length === 0) {
              throw { line: expr.line, message: `Called .${m}() on empty ${obj.container} '${ref.varName}'` };
            }
            const isFront = m === 'pop_front' || (m === 'pop' && obj.container === 'queue');
            const poppedVid = isFront ? obj.elementVids[0] : obj.elementVids[obj.elementVids.length - 1];
            const nextElems = isFront ? obj.elementVids.slice(1) : obj.elementVids.slice(0, -1);
            ref.set(pool.allocStlLinear(obj.container, obj.typeName, nextElems));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'pop',
              oldSummary: formatTraceValueShort(pool.toPool(), poppedVid),
              newSummary: `size=${nextElems.length}`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
        }

        if (obj.kind === 'stl_heap') {
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.heapNodeVids.length, 'int') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.heapNodeVids.length === 0, 'bool') };
          if (m === 'top') {
            if (obj.heapNodeVids.length === 0) {
              throw { line: expr.line, message: `Called .top() on empty priority_queue '${ref.varName}'` };
            }
            return { kind: 'vid', vid: obj.heapNodeVids[0] };
          }
          if (m === 'push' || m === 'emplace') {
            const itemVid = evalArgs.length === 2 ? pool.allocPair('pair', evalArgs[0], evalArgs[1]) : evalArgs[0];
            const nextNodes = heapPushVids(obj.heapNodeVids, itemVid, obj.isMinHeap);
            ref.set(pool.allocStlHeap(obj.container, obj.typeName, obj.isMinHeap, nextNodes));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [0],
              action: 'push',
              newSummary: `push(${formatTraceValueShort(pool.toPool(), itemVid)})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'pop') {
            if (obj.heapNodeVids.length === 0) {
              throw { line: expr.line, message: `Called .pop() on empty priority_queue '${ref.varName}'` };
            }
            const poppedVid = obj.heapNodeVids[0];
            const nextNodes = heapPopVids(obj.heapNodeVids, obj.isMinHeap);
            ref.set(pool.allocStlHeap(obj.container, obj.typeName, obj.isMinHeap, nextNodes));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [0],
              action: 'pop',
              oldSummary: formatTraceValueShort(pool.toPool(), poppedVid),
              newSummary: `size=${nextNodes.length}`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
        }

        if (obj.kind === 'stl_associative') {
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.entries.length, 'int') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.entries.length === 0, 'bool') };
          if (m === 'count') {
            const kStr = formatTraceValueShort(pool.toPool(), evalArgs[0]);
            const cnt = obj.entries.filter(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
            ).length;
            return { kind: 'vid', vid: pool.allocPrimitive(cnt, 'int') };
          }
          if (m === 'insert') {
            const keyVid = evalArgs[0];
            const kStr = formatTraceValueShort(pool.toPool(), keyVid);
            const nextEntries = obj.entries.map((e) => ({ ...e }));
            if (
              obj.container === 'multiset' ||
              !nextEntries.some((e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr)
            ) {
              nextEntries.push({ keyVid });
              if (!obj.container.startsWith('unordered_')) {
                nextEntries.sort((a, b) => compareVids(a.keyVid, b.keyVid));
              }
            }
            ref.set(pool.allocStlAssociative(obj.container, obj.typeName, nextEntries));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'insert',
              newSummary: `insert(${kStr})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'erase') {
            const kStr = formatTraceValueShort(pool.toPool(), evalArgs[0]);
            const idx = obj.entries.findIndex(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
            );
            const nextEntries = obj.entries.filter((_, i) => i !== idx);
            ref.set(pool.allocStlAssociative(obj.container, obj.typeName, nextEntries));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'erase',
              newSummary: `erase(${kStr})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
        }

        if (obj.kind === 'bitset') {
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.width, 'int') };
          if (m === 'count') {
            const ones = obj.bits.split('').filter((b) => b === '1').length;
            return { kind: 'vid', vid: pool.allocPrimitive(ones, 'int') };
          }
          if (m === 'to_string') return { kind: 'vid', vid: pool.allocPrimitive(obj.bits, 'string') };
          if (m === 'to_ulong') return { kind: 'vid', vid: pool.allocPrimitive(parseInt(obj.bits || '0', 2), 'long long') };
          if (m === 'test') {
            const iVal = pool.get(evalArgs[0]);
            const idx = iVal.kind === 'primitive' ? Math.trunc(Number(iVal.value)) : -1;
            const pos = obj.width - 1 - idx;
            return { kind: 'vid', vid: pool.allocPrimitive(pos >= 0 && pos < obj.width ? obj.bits[pos] === '1' : false, 'bool') };
          }
          if (m === 'set' || m === 'reset' || m === 'flip') {
            let nextBits: string;
            if (evalArgs.length === 0) {
              if (m === 'set') nextBits = '1'.repeat(obj.width);
              else if (m === 'reset') nextBits = '0'.repeat(obj.width);
              else nextBits = obj.bits.split('').map((b) => (b === '1' ? '0' : '1')).join('');
            } else {
              const iVal = pool.get(evalArgs[0]);
              const idx = iVal.kind === 'primitive' ? Math.trunc(Number(iVal.value)) : 0;
              const pos = obj.width - 1 - idx;
              if (pos < 0 || pos >= obj.width) {
                throw { line: expr.line, message: `Bitset index ${idx} out of range` };
              }
              const ch =
                m === 'set'
                  ? evalArgs[1] !== undefined
                    ? isTruthyVid(evalArgs[1])
                      ? '1'
                      : '0'
                    : '1'
                  : m === 'reset'
                  ? '0'
                  : obj.bits[pos] === '1'
                  ? '0'
                  : '1';
              nextBits = obj.bits.slice(0, pos) + ch + obj.bits.slice(pos + 1);
            }
            ref.set(pool.allocBitset(obj.typeName, obj.width, nextBits));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'update',
              oldSummary: obj.bits,
              newSummary: nextBits,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
        }

        throw { line: expr.line, message: `Unsupported method '.${m}()' on '${ref.varName}'` };
      }

      case 'CallExpr': {
        const name = expr.callee;
        const evalRes = expr.args.map((a) => evalExpr(a, pendingMutations));

        if (name === 'sort' && evalRes.length >= 2) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'sort() expects array/vector iterators' };
          }
          const arrVid = beginIt.ref.get();
          const arr = pool.get(arrVid);
          if (arr.kind !== 'array') throw { line: expr.line, message: 'sort() target is not an array' };
          const allElems = readArrayElements(arr);
          const s = Math.max(0, beginIt.index);
          const e = Math.min(allElems.length, endIt.index);
          const slice = allElems.slice(s, e);
          const cmpArg = evalRes[2];

          const comparator = (aVid: number, bVid: number): number => {
            if (!cmpArg) return compareVids(aVid, bVid);
            if (cmpArg.kind === 'comparator' && cmpArg.mode === 'greater') {
              return compareVids(bVid, aVid);
            }
            if (cmpArg.kind === 'comparator' && cmpArg.mode === 'fn' && cmpArg.fnName) {
              const fn = funcMap[cmpArg.fnName];
              if (!fn) return compareVids(aVid, bVid);
              suppressSnapshots++;
              try {
                const resVid = callUserFunction(fn, [aVid, bVid], expr.line);
                return isTruthyVid(resVid) ? -1 : 1;
              } finally {
                suppressSnapshots--;
              }
            }
            if (cmpArg.kind === 'comparator' && cmpArg.mode === 'lambda' && cmpArg.lambda) {
              suppressSnapshots++;
              try {
                const resVid = callLambda(cmpArg.lambda, [aVid, bVid], expr.line);
                return isTruthyVid(resVid) ? -1 : 1;
              } finally {
                suppressSnapshots--;
              }
            }
            return compareVids(aVid, bVid);
          };

          slice.sort(comparator);
          const nextElems = [
            ...allElems.slice(0, s),
            ...slice,
            ...allElems.slice(e),
          ];
          const nextVid = pool.allocArray(arr.typeName, nextElems, arr.capacity, arr.is2D);
          beginIt.ref.set(nextVid);
          pendingMutations.push({
            path: beginIt.ref.varName,
            variableName: beginIt.ref.varName,
            indices: [],
            action: 'sort',
            newSummary: formatTraceValueShort(pool.toPool(), nextVid),
          });
          return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
        }

        if (name === 'reverse' && evalRes.length >= 2) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'reverse() expects iterators' };
          }
          const arrVid = beginIt.ref.get();
          const arr = pool.get(arrVid);
          if (arr.kind !== 'array') throw { line: expr.line, message: 'reverse() target is not an array' };
          const allElems = readArrayElements(arr);
          const s = Math.max(0, beginIt.index);
          const e = Math.min(allElems.length, endIt.index);
          const slice = allElems.slice(s, e).reverse();
          const nextElems = [
            ...allElems.slice(0, s),
            ...slice,
            ...allElems.slice(e),
          ];
          const nextVid = pool.allocArray(arr.typeName, nextElems, arr.capacity, arr.is2D);
          beginIt.ref.set(nextVid);
          pendingMutations.push({
            path: beginIt.ref.varName,
            variableName: beginIt.ref.varName,
            indices: [],
            action: 'update',
            newSummary: formatTraceValueShort(pool.toPool(), nextVid),
          });
          return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
        }

        if ((name === 'lower_bound' || name === 'upper_bound') && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const targetVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: `${name}() expects iterators` };
          }
          const arr = pool.get(beginIt.ref.get());
          if (arr.kind !== 'array') throw { line: expr.line, message: `${name}() target is not an array` };
          let lo = Math.max(0, beginIt.index);
          let hi = Math.min(getArrayLength(arr), endIt.index);
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            const cmp = compareVids(getArrayElementAt(arr, mid)!, targetVid);
            if (name === 'lower_bound' ? cmp < 0 : cmp <= 0) {
              lo = mid + 1;
            } else {
              hi = mid;
            }
          }
          return { kind: 'iterator', ref: beginIt.ref, index: lo };
        }

        const evalVids = evalRes.map((r) => expectVid(r, expr.line));

        if (name === 'min' && evalVids.length === 2) {
          const a = pool.get(evalVids[0]);
          const b = pool.get(evalVids[1]);
          if (a.kind === 'primitive' && b.kind === 'primitive') {
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(Math.min(Number(a.value), Number(b.value)), a.typeName),
            };
          }
        }
        if (name === 'max' && evalVids.length === 2) {
          const a = pool.get(evalVids[0]);
          const b = pool.get(evalVids[1]);
          if (a.kind === 'primitive' && b.kind === 'primitive') {
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(Math.max(Number(a.value), Number(b.value)), a.typeName),
            };
          }
        }
        if (name === 'abs' && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          if (a.kind === 'primitive') {
            return { kind: 'vid', vid: pool.allocPrimitive(Math.abs(Number(a.value)), a.typeName) };
          }
        }
        if (name === '__builtin_popcount' && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          let n = a.kind === 'primitive' ? Math.trunc(Number(a.value)) >>> 0 : 0;
          let cnt = 0;
          while (n) {
            cnt += n & 1;
            n >>>= 1;
          }
          return { kind: 'vid', vid: pool.allocPrimitive(cnt, 'int') };
        }
        if (name === 'gcd' && evalVids.length === 2) {
          const av = pool.get(evalVids[0]);
          const bv = pool.get(evalVids[1]);
          let a = Math.abs(av.kind === 'primitive' ? Math.trunc(Number(av.value)) : 0);
          let b = Math.abs(bv.kind === 'primitive' ? Math.trunc(Number(bv.value)) : 0);
          while (b !== 0) {
            const t = a % b;
            a = b;
            b = t;
          }
          return { kind: 'vid', vid: pool.allocPrimitive(a, 'int') };
        }
        if (name === 'to_string' && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          return {
            kind: 'vid',
            vid: pool.allocPrimitive(a.kind === 'primitive' ? String(a.value) : formatTraceValueShort(pool.toPool(), evalVids[0]), 'string'),
          };
        }
        if ((name === 'stoi' || name === 'stoll') && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          const parsed = parseInt(a.kind === 'primitive' ? String(a.value) : '0', 10) || 0;
          return { kind: 'vid', vid: pool.allocPrimitive(parsed, name === 'stoll' ? 'long long' : 'int') };
        }
        if (name === 'swap' && expr.args.length === 2) {
          const refA = resolveLValue(expr.args[0]);
          const refB = resolveLValue(expr.args[1]);
          const aVid = refA.get();
          const bVid = refB.get();
          refA.set(bVid);
          refB.set(aVid);
          pendingMutations.push({
            path: `${refA.varName}<->${refB.varName}`,
            variableName: refA.varName,
            indices: refA.indices,
            action: 'swap',
            newSummary: 'swapped',
          });
          return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
        }
        if (name === 'make_pair' && evalVids.length === 2) {
          const a = pool.get(evalVids[0]);
          const b = pool.get(evalVids[1]);
          const ta = a.kind === 'primitive' ? a.typeName : 'auto';
          const tb = b.kind === 'primitive' ? b.typeName : 'auto';
          return {
            kind: 'vid',
            vid: pool.allocPair(`pair<${ta}, ${tb}>`, evalVids[0], evalVids[1]),
          };
        }

        const fnDecl = funcMap[name];
        if (!fnDecl) throw { line: expr.line, message: `Unknown function '${name}()'` };
        return { kind: 'vid', vid: callUserFunction(fnDecl, evalVids, expr.line) };
      }
    }
  };

  const execStmt = (stmt: StmtNode): ExecSignal => {
    switch (stmt.kind) {
      case 'EmptyStmt':
        if (stmt.isFastIO) {
          snapshotStep(stmt.line, 'line', { key: 'narr.fastIo' });
        } else if (stmt.isFlush) {
          pendingUnflushed = false;
        }
        return null;

      case 'Block': {
        for (const s of stmt.statements) {
          const sig = execStmt(s);
          if (sig) return sig;
        }
        return null;
      }

      case 'VarDecl': {
        const scope = callStack.length > 0 ? callStack[callStack.length - 1].locals : globals;
        const muts: MutationRecord[] = [];
        for (const d of stmt.declarators) {
          initVarDeclarator(stmt.typeSpec, d, scope, stmt.line, muts);
        }
        const summary = muts.map((m) => `${m.variableName} = ${m.newSummary}`).join(', ');
        snapshotStep(stmt.line, 'line', { key: 'narr.init', params: { summary } }, muts);
        return null;
      }

      case 'StructuredBindingStmt': {
        const scope = callStack.length > 0 ? callStack[callStack.length - 1].locals : globals;
        const muts: MutationRecord[] = [];
        const initVid = expectVid(evalExpr(stmt.init, muts), stmt.line);
        const initVal = pool.get(initVid);
        let boundVids: number[] = [];
        if (initVal.kind === 'pair') {
          boundVids = [initVal.firstVid, initVal.secondVid];
        } else if (initVal.kind === 'struct') {
          boundVids = Object.values(initVal.fields);
        } else if (initVal.kind === 'array') {
          boundVids = [...readArrayElements(initVal)];
        }
        stmt.bindings.forEach((bName, idx) => {
          const bVid = boundVids[idx] ?? pool.allocPrimitive(0, 'int');
          scope[bName] = bVid;
          muts.push({
            path: bName,
            variableName: bName,
            indices: [],
            action: 'init',
            newSummary: formatTraceValueShort(pool.toPool(), bVid),
          });
        });
        const summary = muts.map((m) => `${m.variableName} = ${m.newSummary}`).join(', ');
        snapshotStep(stmt.line, 'line', { key: 'narr.init', params: { summary } }, muts);
        return null;
      }

      case 'ExprStmt': {
        const muts: MutationRecord[] = [];
        evalExpr(stmt.expr, muts);
        const summary = muts
          .map((m) => (m.oldSummary ? `${m.path}: ${m.oldSummary} -> ${m.newSummary}` : `${m.path}: ${m.newSummary}`))
          .join(', ');
        snapshotStep(
          stmt.line,
          'line',
          muts.length > 0
            ? { key: 'narr.expr', params: { summary } }
            : { key: 'narr.exprPlain' },
          muts
        );
        return null;
      }

      case 'CinStmt': {
        const muts: MutationRecord[] = [];
        const res = execCinTargets(stmt.targets, muts);
        snapshotStep(
          stmt.line,
          'io_read',
          res.ok
            ? { key: 'narr.cinRead', params: { summary: res.readLogs.join(', ') } }
            : { key: 'narr.cinEof' },
          muts
        );
        return null;
      }

      case 'CoutStmt': {
        const muts: MutationRecord[] = [];
        let delta = '';
        let hasFlush = false;
        for (const item of stmt.items) {
          if (item.kind === 'Ident' && (item.name === 'endl' || item.name === 'flush')) {
            hasFlush = true;
          }
          const vid = expectVid(evalExpr(item, muts), stmt.line);
          const v = pool.get(vid);
          if (v.kind === 'primitive') delta += String(v.value);
          else if (v.kind === 'bitset') delta += v.bits;
          else delta += formatTraceValueShort(pool.toPool(), vid);
        }
        stdoutSoFar += delta;
        snapshotStep(
          stmt.line,
          'io_write',
          { key: 'narr.cout', params: { text: JSON.stringify(delta) } },
          muts,
          delta,
          'output'
        );

        if (interactiveMode) {
          if (!hasFlush) pendingUnflushed = true;
          else pendingUnflushed = false;

          pendingInteractiveOut += delta;
          const lines = pendingInteractiveOut.split('\n');
          pendingInteractiveOut = lines.pop() ?? '';
          const stepIdx = steps.length - 1;

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            const qMatch = line.match(/^\?\s*(-?\d+)/);
            if (qMatch) {
              interactiveQueryCount++;
              const guess = Number(qMatch[1]);
              interactiveLog.push({
                stepIndex: stepIdx,
                direction: 'program',
                text: line,
                queryIndex: interactiveQueryCount,
                missingFlush: pendingUnflushed,
              });
              const resp =
                interactiveQueryCount > interactiveMaxQueries
                  ? 'QLE'
                  : guess < interactiveSecret
                  ? '>'
                  : guess > interactiveSecret
                  ? '<'
                  : '=';
              dynamicStdin +=
                (dynamicStdin && !dynamicStdin.endsWith('\n') ? '\n' : '') + resp + '\n';
              interactiveLog.push({
                stepIndex: stepIdx,
                direction: 'judge',
                text: resp,
                queryIndex: interactiveQueryCount,
                verdict: interactiveQueryCount > interactiveMaxQueries ? 'QLE' : undefined,
              });
              continue;
            }

            const aMatch = line.match(/^!\s*(-?\d+)/);
            if (aMatch) {
              const ansGuess = Number(aMatch[1]);
              interactiveLog.push({
                stepIndex: stepIdx,
                direction: 'program',
                text: line,
                queryIndex: interactiveQueryCount,
                missingFlush: pendingUnflushed,
              });
              const verdict: 'AC' | 'WA' | 'QLE' =
                interactiveQueryCount > interactiveMaxQueries
                  ? 'QLE'
                  : ansGuess === interactiveSecret
                  ? 'AC'
                  : 'WA';
              interactiveLog.push({
                stepIndex: stepIdx,
                direction: 'judge',
                text:
                  verdict === 'AC'
                    ? 'Accepted'
                    : verdict === 'QLE'
                    ? 'Query Limit Exceeded'
                    : 'Wrong Answer',
                queryIndex: interactiveQueryCount,
                verdict,
              });
            }
          }
        }
        return null;
      }

      case 'IfStmt': {
        const muts: MutationRecord[] = [];
        const condVid = expectVid(evalExpr(stmt.cond, muts), stmt.line);
        const passed = isTruthyVid(condVid);
        snapshotStep(
          stmt.line,
          'line',
          { key: passed ? 'narr.ifTrue' : 'narr.ifFalse' },
          muts
        );
        if (passed) return execStmt(stmt.thenBranch);
        if (stmt.elseBranch) return execStmt(stmt.elseBranch);
        return null;
      }

      case 'WhileStmt': {
        while (true) {
          const muts: MutationRecord[] = [];
          const condVid = expectVid(evalExpr(stmt.cond, muts), stmt.line);
          const passed = isTruthyVid(condVid);
          snapshotStep(
            stmt.line,
            'line',
            { key: passed ? 'narr.whileTrue' : 'narr.whileFalse' },
            muts
          );
          if (!passed) break;
          const sig = execStmt(stmt.body);
          if (sig) {
            if (sig.type === 'break') break;
            if (sig.type === 'continue') continue;
            return sig;
          }
        }
        return null;
      }

      case 'DoWhileStmt': {
        while (true) {
          const sig = execStmt(stmt.body);
          if (sig) {
            if (sig.type === 'break') break;
            if (sig.type === 'return') return sig;
          }
          const muts: MutationRecord[] = [];
          const condVid = expectVid(evalExpr(stmt.cond, muts), stmt.line);
          const passed = isTruthyVid(condVid);
          snapshotStep(
            stmt.line,
            'line',
            { key: passed ? 'narr.whileTrue' : 'narr.whileFalse' },
            muts
          );
          if (!passed) break;
        }
        return null;
      }

      case 'ForStmt': {
        if (stmt.init) execStmt(stmt.init);
        while (true) {
          if (stmt.cond) {
            const muts: MutationRecord[] = [];
            const condVid = expectVid(evalExpr(stmt.cond, muts), stmt.line);
            const passed = isTruthyVid(condVid);
            snapshotStep(
              stmt.line,
              'line',
              { key: passed ? 'narr.forCheckTrue' : 'narr.forCheckFalse' },
              muts
            );
            if (!passed) break;
          }
          const sig = execStmt(stmt.body);
          if (sig) {
            if (sig.type === 'break') break;
            if (sig.type === 'return') return sig;
          }
          if (stmt.update) {
            const upMuts: MutationRecord[] = [];
            evalExpr(stmt.update, upMuts);
            const summary = upMuts.map((m) => `${m.path}: ${m.oldSummary} -> ${m.newSummary}`).join(', ');
            snapshotStep(
              stmt.line,
              'line',
              { key: 'narr.forUpdate', params: { summary: summary || 'step' } },
              upMuts
            );
          }
        }
        return null;
      }

      case 'RangeForStmt': {
        const iterVid = expectVid(evalExpr(stmt.iterable), stmt.line);
        const iterObj = pool.get(iterVid);
        let itemVids: number[] = [];
        if (iterObj.kind === 'primitive' && iterObj.typeName === 'string') {
          itemVids = String(iterObj.value)
            .split('')
            .map((ch) => pool.allocPrimitive(ch, 'char'));
        } else if (iterObj.kind === 'array') {
          itemVids = [...readArrayElements(iterObj)];
        } else if (iterObj.kind === 'stl_linear') {
          itemVids = [...iterObj.elementVids];
        } else if (iterObj.kind === 'stl_associative') {
          itemVids = iterObj.entries.map((e) =>
            e.valueVid !== undefined
              ? pool.allocPair('pair', e.keyVid, e.valueVid)
              : e.keyVid
          );
        }

        const scope = callStack[callStack.length - 1].locals;
        for (let idx = 0; idx < itemVids.length; idx++) {
          const itemVid = itemVids[idx];
          const muts: MutationRecord[] = [];
          if (stmt.bindings && stmt.bindings.length >= 2) {
            const itemVal = pool.get(itemVid);
            if (itemVal.kind === 'pair') {
              scope[stmt.bindings[0]] = itemVal.firstVid;
              scope[stmt.bindings[1]] = itemVal.secondVid;
            } else if (itemVal.kind === 'struct') {
              const vals = Object.values(itemVal.fields);
              stmt.bindings.forEach((bName, bIdx) => {
                if (vals[bIdx] !== undefined) scope[bName] = vals[bIdx];
              });
            } else if (itemVal.kind === 'array') {
              stmt.bindings.forEach((bName, bIdx) => {
                const el = getArrayElementAt(itemVal, bIdx);
                if (el !== undefined) {
                  scope[bName] = el;
                }
              });
            }
          } else {
            scope[stmt.varName] = itemVid;
          }
          const valStr = formatTraceValueShort(pool.toPool(), itemVid);
          muts.push({
            path: stmt.varName,
            variableName: stmt.varName,
            indices: [],
            action: 'update',
            newSummary: valStr,
          });
          snapshotStep(
            stmt.line,
            'line',
            { key: 'narr.rangeFor', params: { var: stmt.varName, val: valStr, idx } },
            muts
          );
          const sig = execStmt(stmt.body);
          if (sig) {
            if (sig.type === 'break') break;
            if (sig.type === 'continue') continue;
            return sig;
          }
        }
        return null;
      }

      case 'BreakStmt':
        snapshotStep(stmt.line, 'line', { key: 'narr.break' });
        return { type: 'break' };

      case 'ContinueStmt':
        snapshotStep(stmt.line, 'line', { key: 'narr.continue' });
        return { type: 'continue' };

      case 'ReturnStmt': {
        const muts: MutationRecord[] = [];
        const isVoid = !stmt.value;
        const retVid = stmt.value
          ? expectVid(evalExpr(stmt.value, muts), stmt.line)
          : pool.allocPrimitive('void', 'void');
        const activeFrame = callStack[callStack.length - 1];
        activeFrame.returnValueVid = retVid;

        if (suppressSnapshots === 0) {
          const meta = callGraphNodes[activeFrame.frameId];
          if (meta) {
            meta.returnedAtStep = steps.length;
            meta.returnValueSummary = isVoid ? 'void' : formatTraceValueShort(pool.toPool(), retVid);
            const hasChildren = Object.values(callGraphNodes).some(
              (n) => n.parentFrameId === activeFrame.frameId
            );
            if (!hasChildren) {
              const isMemoReturn =
                stmt.value?.kind === 'IndexExpr' &&
                stmt.value.object.kind === 'Ident' &&
                /memo|dp|cache/i.test(stmt.value.object.name);
              meta.outcome = isMemoReturn ? 'memo_hit' : 'base_case';
            }
          }
        }

        snapshotStep(
          stmt.line,
          'return',
          isVoid
            ? { key: 'narr.returnVoid', params: { fn: activeFrame.functionName } }
            : {
                key: 'narr.returnVal',
                params: {
                  fn: activeFrame.functionName,
                  val: formatTraceValueShort(pool.toPool(), retVid),
                },
              },
          muts,
          '',
          'return'
        );
        return { type: 'return', vid: retVid };
      }
    }
  };

  const callLambda = (lambda: LambdaExpr, argVids: number[], callSiteLine: number): number => {
    const frameId = `f_${++frameCounter}`;
    const argsObj: Record<string, number> = {};
    lambda.params.forEach((p, idx) => {
      argsObj[p.name] = argVids[idx] ?? defaultVidForType(p.typeSpec);
    });
    callStack.push({
      frameId,
      functionName: 'lambda',
      callSiteLine,
      args: argsObj,
      locals: {},
    });
    const sig = execStmt(lambda.body);
    callStack.pop();
    return sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
  };

  const callUserFunction = (
    fnDecl: FunctionDecl,
    argVids: number[],
    callSiteLine: number | null
  ): number => {
    const frameId = `f_${++frameCounter}`;
    const parentFrame = callStack.length > 0 ? callStack[callStack.length - 1] : null;

    const argsObj: Record<string, number> = {};
    fnDecl.params.forEach((p, idx) => {
      const vid = argVids[idx] ?? defaultVidForType(p.typeSpec, inferPrimitiveRole(p.name));
      argsObj[p.name] = vid;
      trackVarVid(p.name, vid);
    });

    const argsSummary = fnDecl.params
      .map((p) => `${p.name}=${formatTraceValueShort(pool.toPool(), argsObj[p.name])}`)
      .join(', ');

    if (suppressSnapshots === 0) {
      callGraphNodes[frameId] = {
        frameId,
        parentFrameId: parentFrame ? parentFrame.frameId : null,
        functionName: fnDecl.name,
        argsSummary,
        createdAtStep: steps.length,
        returnedAtStep: null,
        returnValueSummary: undefined,
        outcome: 'normal',
      };
    }

    const frame: CompactCallFrame = {
      frameId,
      functionName: fnDecl.name,
      callSiteLine,
      args: argsObj,
      locals: {},
    };

    callStack.push(frame);
    snapshotStep(
      fnDecl.line,
      'call',
      { key: 'narr.call', params: { fn: fnDecl.name, args: argsSummary } },
      [],
      '',
      'call'
    );

    const sig = execStmt(fnDecl.body);

    if (!sig || sig.type !== 'return') {
      if (suppressSnapshots === 0) {
        const meta = callGraphNodes[frameId];
        if (meta && meta.returnedAtStep === null) {
          meta.returnedAtStep = steps.length;
          meta.returnValueSummary = 'void';
          const hasChildren = Object.values(callGraphNodes).some((n) => n.parentFrameId === frameId);
          if (!hasChildren) meta.outcome = 'base_case';
        }
      }
      snapshotStep(
        fnDecl.endLine || fnDecl.line,
        'return',
        { key: 'narr.fnFinished', params: { fn: fnDecl.name, args: argsSummary } },
        [],
        '',
        'return'
      );
    }

    callStack.pop();
    return sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
  };

  let runtimeError: TracePayload['runtimeError'] = null;
  try {
    for (const g of ast.globals) {
      for (const d of g.declarators) {
        initVarDeclarator(g.typeSpec, d, globals, g.line, []);
      }
    }
    callUserFunction(funcMap.main, [], null);
  } catch (err: unknown) {
    const e = err as { isStepLimit?: boolean; line?: number; message?: string };
    if (!e?.isStepLimit) {
      runtimeError = {
        stepIndex: steps.length,
        line: e?.line || 1,
        signal: 'RUNTIME_ERR',
        message: e?.message || String(err),
      };
    }
  }

  const detectedViews = detectVisualizationViews(directives, callGraphNodes, seenVarVids, pool);

  return {
    schemaVersion: '2.0.0',
    language: 'cpp',
    status: runtimeError ? 'runtime_error' : truncated ? 'step_limit_exceeded' : 'ok',
    sourceCode,
    stdin: stdinText,
    fullStdout: stdoutSoFar,
    runtimeError,
    metadata: {
      totalSteps: steps.length,
      truncated,
      executionTimeMs: Math.round(performance.now() - startMs),
      interactiveMode,
    },
    directives,
    detectedViews,
    callGraphNodes,
    functionRanges,
    keyframeInterval: KEYFRAME_INTERVAL,
    valuePool: pool.toPool(),
    keyframes,
    steps,
    interactiveLog: interactiveMode ? interactiveLog : undefined,
  };
}

function detectVisualizationViews(
  directives: VizDirective[],
  callGraphNodes: Record<string, CallGraphNode>,
  seenVarVids: Map<string, number>,
  pool: ValuePoolBuilder
): DetectedView[] {
  const views: DetectedView[] = [];
  const usedTargets = new Set<string>();

  const AUXILIARY_OPTION_KEYS = ['dist', 'visited', 'lazy', 'rank', 'size', 'mst', 'indeg', 'rows', 'cols'];

  for (const dir of directives) {
    views.push({
      id: dir.id,
      type: dir.type,
      confidence: 1.0,
      primaryVars: [dir.targetVar],
      options: dir.options || {},
      title: dir.targetVar,
    });
    usedTargets.add(dir.targetVar);
    for (const k of AUXILIARY_OPTION_KEYS) {
      const optVal = dir.options?.[k];
      if (typeof optVal === 'string') usedTargets.add(optVal);
    }
  }

  const hasHeroDirective = directives.some((d) =>
    d.type === 'graph' || d.type === 'dp_table' || d.type === 'segment_tree' || d.type === 'ufds'
  );

  if (!hasHeroDirective) {
    const recursiveFns = new Set<string>();
    for (const node of Object.values(callGraphNodes)) {
      if (node.parentFrameId && callGraphNodes[node.parentFrameId]?.functionName === node.functionName) {
        recursiveFns.add(node.functionName);
      }
    }
    for (const fnName of recursiveFns) {
      if (!usedTargets.has(fnName)) {
        views.push({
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

  for (const [name, vid] of seenVarVids.entries()) {
    if (usedTargets.has(name)) continue;
    const val = pool.get(vid);
    if (!val) continue;
    if (val.kind === 'array') {
      if (val.is2D && /^(dp|lcs|grid)$/i.test(name)) {
        views.push({
          id: `auto_dp_${name}`,
          type: 'dp_table',
          confidence: 0.92,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (val.is2D && /^(adj|graph|g)$/i.test(name)) {
        views.push({
          id: `auto_graph_${name}`,
          type: 'graph',
          confidence: 0.92,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (!val.is2D && /^(parent|par|dsu)$/i.test(name)) {
        views.push({
          id: `auto_ufds_${name}`,
          type: 'ufds',
          confidence: 0.9,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (!val.is2D && /^(bit|fenwick)$/i.test(name)) {
        views.push({
          id: `auto_bit_${name}`,
          type: 'segment_tree',
          confidence: 0.9,
          primaryVars: [name],
          options: { mode: 'fenwick' },
          title: name,
        });
      } else if (!val.is2D && /^(is_prime|sieve|primes?)$/i.test(name)) {
        views.push({
          id: `auto_sieve_${name}`,
          type: 'math_sieve',
          confidence: 0.9,
          primaryVars: [name],
          options: { mode: 'sieve' },
          title: name,
        });
      } else {
        views.push({
          id: `auto_arr_${name}`,
          type: 'array_pointers',
          confidence: 0.85,
          primaryVars: [name],
          options: {},
          title: name,
        });
      }
      usedTargets.add(name);
    } else if (val.kind === 'primitive' && /^(mask|bitmask)$/i.test(name)) {
      views.push({
        id: `auto_mask_${name}`,
        type: 'bitmask',
        confidence: 0.88,
        primaryVars: [name],
        options: {},
        title: name,
      });
      usedTargets.add(name);
    } else if (
      val.kind === 'stl_linear' ||
      val.kind === 'stl_heap' ||
      val.kind === 'stl_associative' ||
      val.kind === 'bitset'
    ) {
      views.push({
        id: `auto_stl_${name}`,
        type: 'stl_container',
        confidence: 0.9,
        primaryVars: [name],
        options: {},
        title: name,
      });
      usedTargets.add(name);
    }
  }

  return views;
}
