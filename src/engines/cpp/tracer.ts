import { fixedDecimal, isUnsigned, integerOperation } from './numeric';
import { detectVisualizationViews } from './views';
import { exact, integer, compareBigInt, gcd, wrapIntegerType } from './integers';
import { MemoryLimit, TraceBudget, normalizeLimits } from '../limits';
import type {
  CallGraphNode,
  CompactCallFrame,
  FunctionRange,
  InteractiveExchange,
  KeyframeSnapshot,
  MutationRecord,
  NarrationEvent,
  PrimitiveRole,
  StepEventType,
  StdinRequestInfo,
  TracePayload,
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
  StructDecl,
  StructFieldDecl,
  StructMethodDecl,
  TypeSpec,
} from './ast';
import { tokenizeCpp } from './lexer';
import { CppParser } from './parser';


const INT_BASE_TYPES = new Set([
  'unsigned int', 'unsigned long', 'unsigned long long', 'unsigned short',
  'int', 'long', 'long long', 'short', 'size_t', 'int32_t', 'int64_t', 'uint32_t', 'uint64_t', 'ptrdiff_t',
]);

const STREAM_TYPES = new Set(['stringstream', 'istringstream', 'ostringstream']);

interface LValueRef {
  varName: string;
  indices: number[];
  get: () => number;
  set: (vid: number) => void;
}

type EvalResult =
  | { kind: 'vid'; vid: number }
  | { kind: 'iterator'; ref: LValueRef; index: number; isReverse?: boolean }
  | { kind: 'stream'; ref: LValueRef; ok: boolean }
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

function extractTemplateArgs(cppType: string): string[] {
  const lt = cppType.indexOf('<');
  const gt = cppType.lastIndexOf('>');
  if (lt === -1 || gt <= lt) return [];
  const out: string[] = [];
  let depth = 0;
  let start = lt + 1;
  for (let i = lt + 1; i < gt; i++) {
    const ch = cppType[i];
    if (ch === '<') depth++;
    else if (ch === '>') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cppType.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = cppType.slice(start, gt).trim();
  if (tail) out.push(tail);
  return out;
}

function extractMapValueTypeName(mapTypeName: string): string | undefined {
  const lt = mapTypeName.indexOf('<');
  const gt = mapTypeName.lastIndexOf('>');
  if (lt === -1 || gt <= lt) return undefined;
  let depth = 0;
  for (let i = lt + 1; i < gt; i++) {
    const ch = mapTypeName[i];
    if (ch === '<') depth++;
    else if (ch === '>') depth--;
    else if (ch === ',' && depth === 0) {
      return mapTypeName.slice(i + 1, gt).trim() || undefined;
    }
  }
  return undefined;
}

function toNumericVal(p: { typeName: string; value: number | string | boolean }): number {
  if (p.typeName === 'char' && typeof p.value === 'string') {
    return p.value.length > 0 ? p.value.charCodeAt(0) : 0;
  }
  if (typeof p.value === 'boolean') return p.value ? 1 : 0;
  return Number(p.value);
}

export interface CppTraceOptions {
  maxSteps?: number;
  memoryMiB?: number;
  strictIntOverflow?: boolean;
  outputOnly?: boolean;
  interactiveStdin?: boolean;
}

export function executeCppTrace(
  sourceCode: string,
  stdinText = '',
  options: CppTraceOptions = {}
): TracePayload {
  const startMs = performance.now();
  const { maxSteps, memoryMiB } = normalizeLimits(options);
  const budget = new TraceBudget(memoryMiB);
  let memoryLimit = false;
  let boolAlpha = false;
  let floatFixed = false;
  let floatPrecision: number | null = null;
  let fillChar = ' ';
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
  const structDefMap = new Map<string, StructDecl>();
  for (const s of ast.structs) {
    structMap.set(s.name, s.fields);
    structDefMap.set(s.name, s);
  }

  interface StructSelfContext {
    structName: string;
    fields: Record<string, number>;
    shadowed: Set<string>;
  }

  const findStructMethod = (
    structName: string,
    methodName: string,
    argCount?: number
  ): StructMethodDecl | undefined => {
    const def = structDefMap.get(structName);
    if (!def) return undefined;
    if (argCount !== undefined) {
      const exactMatch = def.methods.find((m) => m.name === methodName && m.params.length === argCount);
      if (exactMatch) return exactMatch;
    }
    return def.methods.find((m) => m.name === methodName);
  };

  const extractHeapComparator = (cppType: string): string | undefined => {
    const tArgs = extractTemplateArgs(cppType);
    const third = tArgs[2];
    if (!third) return undefined;
    const def = structDefMap.get(third);
    if (def && def.methods.some((m) => m.name === 'operator()')) {
      return third;
    }
    return undefined;
  };

  let callStructMethod!: (
    structName: string,
    method: StructMethodDecl,
    selfRef: LValueRef | null,
    selfVid: number | null,
    argVids: number[],
    callSiteLine: number | null
  ) => number;
  let callStructCtor!: (
    structName: string,
    ctor: StructMethodDecl,
    fields: Record<string, number>,
    argVids: number[],
    callSiteLine: number | null
  ) => number;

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

  const pool = new ValuePoolBuilder(budget);
  const globals: Record<string, number> = {};
  const callStack: CompactCallFrame[] = [];
  const callGraphNodes: Record<string, CallGraphNode> = {};
  const steps: TracePayload['steps'] = [];
  const keyframes: Record<number, KeyframeSnapshot> = {};
  const seenVarVids = new Map<string, number>();
  const seenStringVids = new Map<string, number>();

  let prevGlobals: Record<string, number> = {};
  let prevStack: CompactCallFrame[] = [];
  let frameCounter = 0;
  let dynamicStdin = stdinText.replace(/\r\n/g, '\n');
  let stdinPos = 0;
  let stdinEof = false;
  const interactiveStdin = Boolean(options.interactiveStdin);
  let activeLine = 1;
  let activeReadTarget: string | undefined;
  let stdinRequest: StdinRequestInfo | undefined;
  const pauseForInput = (expectedType: string): never => {
    stdinRequest = {
      line: activeLine,
      targetName: activeReadTarget,
      expectedType,
    };
    throw { isWaitingForInput: true };
  };
  let stdoutSoFar = '';
  let truncated = false;
  let suppressSnapshots = 0;

  let cRandState = 1;
  let rdSeedCounter = 0;
  const mtStates = new Map<string, number>();
  const distStates = new Map<string, { lo: number; hi: number; isReal: boolean }>();
  const streamStates = new Map<string, { text: string; pos: number; eof: boolean; fail: boolean }>();
  const lambdaVars = new Map<string, { lambda: LambdaExpr; capturedFrameIdx: number }>();
  const lambdaCaptures = new Map<string, number>();
  const structSelfStack: Array<StructSelfContext | null> = [];

  const nextMt32 = (key: string): number => {
    let t = ((mtStates.get(key) ?? 5489) + 0x6d2b79f5) | 0;
    mtStates.set(key, t);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };

  const getStreamKey = (varName: string): string => {
    const f = callStack.length > 0 ? callStack[callStack.length - 1] : null;
    if (f && (Object.prototype.hasOwnProperty.call(f.locals, varName) || Object.prototype.hasOwnProperty.call(f.args, varName))) {
      return `${f.frameId}:${varName}`;
    }
    return `global:${varName}`;
  };

  const getStreamState = (varName: string) => {
    const key = getStreamKey(varName);
    let st = streamStates.get(key);
    if (!st) {
      st = { text: '', pos: 0, eof: false, fail: false };
      streamStates.set(key, st);
    }
    return st;
  };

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
      } else if (val.typeName === 'string' && String(val.value).length > 0) {
        seenStringVids.set(name, vid);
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
    if (INT_BASE_TYPES.has(base)) {
      return pool.allocPrimitive(0, base, role);
    }
    if (base === 'double' || base === 'float') return pool.allocPrimitive(0.0, base, role);
    if (base === 'bool') return pool.allocPrimitive(false, 'bool', role);
    if (base === 'char') return pool.allocPrimitive('\0', 'char', role);
    if (base === 'string') return pool.allocPrimitive('', 'string', role);
    if (base === 'random_device') return pool.allocPrimitive('deterministic', 'random_device', role);
    if (base === 'mt19937' || base === 'mt19937_64') return pool.allocPrimitive(5489, base, role);
    if (base === 'uniform_int_distribution' || base === 'uniform_real_distribution') {
      return pool.allocPrimitive('[0..1]', typeSpec.cppType, role);
    }
    if (STREAM_TYPES.has(base)) return pool.allocPrimitive('', base, role);
    if (base === 'vector') {
      return pool.allocArray(typeSpec.cppType, [], 0, is2DArrayType(typeSpec));
    }
    if (base === 'stack' || base === 'queue' || base === 'deque') {
      return pool.allocStlLinear(base, typeSpec.cppType, []);
    }
    if (base === 'priority_queue') {
      const thirdArg = typeSpec.args?.[2];
      const isMin = thirdArg
        ? thirdArg.base === 'greater'
        : extractTemplateArgs(typeSpec.cppType)[2]?.startsWith('greater') ?? false;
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
      budget.check(width * 2);
      return pool.allocBitset(typeSpec.cppType, width, '0'.repeat(width));
    }
    if (structMap.has(base)) {
      return constructStructVid(base, null, 1);
    }
    return pool.allocPrimitive(0, base, role);
  };

  const defaultVidForMapValue = (mapTypeName: string): number => {
    const valType = extractMapValueTypeName(mapTypeName);
    if (!valType) return pool.allocPrimitive(0, 'int');
    if (valType === 'string') return pool.allocPrimitive('', 'string');
    if (valType === 'char') return pool.allocPrimitive('\0', 'char');
    if (valType === 'bool') return pool.allocPrimitive(false, 'bool');
    if (valType === 'double' || valType === 'float') return pool.allocPrimitive(0.0, valType);
    if (valType.startsWith('map<') || valType.startsWith('unordered_map<')) {
      const container = valType.startsWith('unordered_map<') ? 'unordered_map' : 'map';
      return pool.allocStlAssociative(container, valType, []);
    }
    if (valType.startsWith('set<') || valType.startsWith('multiset<') || valType.startsWith('unordered_set<')) {
      const container = valType.startsWith('unordered_set<')
        ? 'unordered_set'
        : valType.startsWith('multiset<')
        ? 'multiset'
        : 'set';
      return pool.allocStlAssociative(container, valType, []);
    }
    if (valType.startsWith('vector<')) {
      return pool.allocArray(valType, [], 0, valType.includes('vector<vector<'));
    }
    return pool.allocPrimitive(0, INT_BASE_TYPES.has(valType) ? valType : 'int');
  };

  const coerceScalarVid = (vid: number, targetBase: string, role: PrimitiveRole = 'general'): number => {
    const v = pool.get(vid);
    if (v.kind !== 'primitive') return vid;
    if (targetBase === 'auto') return vid;
    if (INT_BASE_TYPES.has(targetBase)) {
      let value: number | string;
      if (INT_BASE_TYPES.has(v.typeName)) {
        value = options.strictIntOverflow || isUnsigned(targetBase) || isUnsigned(v.typeName)
          ? exact(wrapIntegerType(integer(v.value), targetBase))
          : (v.value as number | string);
      } else {
        const num = Math.trunc(toNumericVal(v));
        if (!Number.isFinite(num)) {
          value = 0;
        } else {
          const big = BigInt(num);
          value = exact(options.strictIntOverflow || isUnsigned(targetBase) ? wrapIntegerType(big, targetBase) : big);
        }
      }
      return pool.allocPrimitive(value, targetBase, role);
    }
    if (targetBase === 'double' || targetBase === 'float') {
      return pool.allocPrimitive(toNumericVal(v), targetBase, role);
    }
    if (targetBase === 'bool') {
      return pool.allocPrimitive(v.value !== '0' && Boolean(v.value), 'bool', role);
    }
    if (targetBase === 'char') {
      const ch =
        v.typeName === 'char'
          ? String(v.value ?? '\0')
          : typeof v.value === 'number'
          ? String.fromCharCode(Math.trunc(v.value) & 0xff)
          : String(v.value ?? '')[0] ?? '\0';
      return pool.allocPrimitive(ch, 'char', role);
    }
    if (targetBase === 'string') {
      return pool.allocPrimitive(String(v.value ?? ''), 'string', role);
    }
    return vid;
  };

  const constructStructVid = (
    structName: string,
    evalArgs: number[] | null,
    line: number
  ): number => {
    const fieldDefs = structMap.get(structName) ?? [];
    const fields: Record<string, number> = {};
    for (const f of fieldDefs) {
      fields[f.name] = f.defaultExpr
        ? expectVid(evalExpr(f.defaultExpr), line)
        : defaultVidForType(f.typeSpec);
    }
    const argCount = evalArgs ? evalArgs.length : 0;
    const ctor = findStructMethod(structName, structName, argCount);
    if (ctor?.isCtor && ctor.params.length === argCount) {
      return callStructCtor(structName, ctor, fields, evalArgs ?? [], line);
    }
    if (evalArgs && evalArgs.length > 0) {
      fieldDefs.forEach((f, idx) => {
        if (evalArgs[idx] !== undefined) {
          fields[f.name] = coerceScalarVid(evalArgs[idx], f.typeSpec.base);
        }
      });
    }
    return pool.allocStruct(structName, fields);
  };

  const isTruthyVid = (vid: number): boolean => {
    const val = pool.get(vid);
    if (!val) return false;
    if (val.kind === 'primitive') {
      if (INT_BASE_TYPES.has(val.typeName) && typeof val.value === 'string') {
        return val.value !== '0';
      }
      return Boolean(val.value);
    }
    if (val.kind === 'bitset') return val.bits.includes('1');
    return true;
  };

  const compareVids = (aVid: number, bVid: number, line = 1): number => {
    const a = pool.get(aVid);
    const b = pool.get(bVid);
    if (a.kind === 'primitive' && b.kind === 'primitive') {
      if (INT_BASE_TYPES.has(a.typeName) && INT_BASE_TYPES.has(b.typeName)) {
        return compareBigInt(integer(a.value), integer(b.value));
      }
      if (typeof a.value === 'number' && typeof b.value === 'number') {
        return a.value - b.value;
      }
      if (typeof a.value === 'boolean' && typeof b.value === 'boolean') {
        return Number(a.value) - Number(b.value);
      }
      const left = String(a.value);
      const right = String(b.value);
      return left === right ? 0 : left < right ? -1 : 1;
    }
    if (a.kind === 'pair' && b.kind === 'pair') {
      const firstCmp = compareVids(a.firstVid, b.firstVid, line);
      if (firstCmp !== 0) return firstCmp;
      return compareVids(a.secondVid, b.secondVid, line);
    }
    if (a.kind === 'struct' && b.kind === 'struct' && a.typeName === b.typeName) {
      const opLt = findStructMethod(a.typeName, 'operator<', 1);
      if (opLt) {
        suppressSnapshots++;
        try {
          const ltRes = callStructMethod(a.typeName, opLt, null, aVid, [bVid], line);
          if (isTruthyVid(ltRes)) return -1;
          const gtRes = callStructMethod(a.typeName, opLt, null, bVid, [aVid], line);
          if (isTruthyVid(gtRes)) return 1;
          return 0;
        } finally {
          suppressSnapshots--;
        }
      }
    }
    return formatTraceValueShort(pool.toPool(), aVid).localeCompare(
      formatTraceValueShort(pool.toPool(), bVid)
    );
  };

  const hasLowerHeapPriority = (
    aVid: number,
    bVid: number,
    isMinHeap: boolean,
    cmpStructName?: string,
    line = 1
  ): boolean => {
    if (cmpStructName) {
      const opCall = findStructMethod(cmpStructName, 'operator()', 2);
      if (opCall) {
        suppressSnapshots++;
        try {
          const cmpSelfVid = constructStructVid(cmpStructName, null, line);
          const resVid = callStructMethod(cmpStructName, opCall, null, cmpSelfVid, [aVid, bVid], line);
          return isTruthyVid(resVid);
        } finally {
          suppressSnapshots--;
        }
      }
    }
    const cmp = compareVids(aVid, bVid, line);
    return isMinHeap ? cmp > 0 : cmp < 0;
  };

  const heapPushVids = (
    nodeVids: readonly number[],
    itemVid: number,
    isMinHeap: boolean,
    cmpStructName?: string,
    line = 1
  ): number[] => {
    const next = [...nodeVids, itemVid];
    let idx = next.length - 1;
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      if (!hasLowerHeapPriority(next[parent], next[idx], isMinHeap, cmpStructName, line)) break;
      const tmp = next[idx];
      next[idx] = next[parent];
      next[parent] = tmp;
      idx = parent;
    }
    return next;
  };

  const heapPopVids = (
    nodeVids: readonly number[],
    isMinHeap: boolean,
    cmpStructName?: string,
    line = 1
  ): number[] => {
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
      if (l < n && hasLowerHeapPriority(next[best], next[l], isMinHeap, cmpStructName, line)) {
        best = l;
      }
      if (r < n && hasLowerHeapPriority(next[best], next[r], isMinHeap, cmpStructName, line)) {
        best = r;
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
    let idx = callStack.length - 1;
    const visited = new Set<number>();
    while (idx >= 0 && idx < callStack.length && !visited.has(idx)) {
      visited.add(idx);
      const f = callStack[idx];
      if (Object.prototype.hasOwnProperty.call(f.locals, name)) return { scope: f.locals, name };
      if (Object.prototype.hasOwnProperty.call(f.args, name)) return { scope: f.args, name };
      const nextCap = lambdaCaptures.get(f.frameId);
      if (nextCap === undefined) break;
      idx = nextCap;
    }
    if (Object.prototype.hasOwnProperty.call(globals, name)) return { scope: globals, name };
    return null;
  };

  let outputSteps = 0;
  let lastEvent: { line: number; eventType: StepEventType } | undefined;
  const snapshotStep = (
    line: number,
    eventType: StepEventType,
    narration: NarrationEvent,
    mutations: MutationRecord[] = [],
    stdoutDelta = '',
    milestone?: 'call' | 'return' | 'output'
  ) => {
    if (suppressSnapshots > 0) return;

    if ((options.outputOnly ? outputSteps : steps.length) >= maxSteps) {
      truncated = true;
      throw { isStepLimit: true };
    }
    if (options.outputOnly) {
      budget.charge(2 * stdoutDelta.length);
      outputSteps++;
      lastEvent = { line, eventType };
      return;
    }
    const stepIndex = steps.length;

    const diff = computeStepDiff(prevGlobals, prevStack, globals, callStack);
    if (stepIndex % KEYFRAME_INTERVAL === 0) {
      keyframes[stepIndex] = {
        stepIndex,
        globals: { ...globals },
        callStack: callStack.map(cloneFrame),
      };
    }

    const step: TracePayload["steps"][number] = {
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
    };
    budget.record(step);
    if (keyframes[stepIndex]) budget.record(keyframes[stepIndex]);
    if (stepIndex > 0) steps[stepIndex - 1].nextLine = line;
    steps.push(step);

    prevGlobals = { ...globals };
    prevStack = callStack.map(cloneFrame);
  };

  const readTokenFromBuffer = (
    buf: string,
    pos: number,
    typeName: string
  ): { ok: boolean; value: number | string | boolean | null; nextPos: number; hitEof: boolean } => {
    let p = pos;
    while (p < buf.length && /\s/.test(buf[p])) p++;
    if (p >= buf.length) return { ok: false, value: null, nextPos: p, hitEof: true };

    if (typeName === 'char') {
      const ch = buf[p++];
      return { ok: true, value: ch, nextPos: p, hitEof: false };
    }

    const start = p;
    while (p < buf.length && !/\s/.test(buf[p])) p++;
    const token = buf.slice(start, p);

    if (typeName === 'string') return { ok: true, value: token, nextPos: p, hitEof: false };
    if (typeName === 'double' || typeName === 'float') {
      const num = parseFloat(token);
      if (Number.isNaN(num)) return { ok: false, value: null, nextPos: start, hitEof: false };
      return { ok: true, value: num, nextPos: p, hitEof: false };
    }
    if (typeName === 'bool') {
      return { ok: true, value: token !== '0' && token !== 'false', nextPos: p, hitEof: false };
    }
    if (/^[+-]?\d+$/.test(token)) return { ok: true, value: exact(isUnsigned(typeName) ? wrapIntegerType(BigInt(token), typeName) : BigInt(token)), nextPos: p, hitEof: false };
    const num = parseInt(token, 10);
    if (Number.isNaN(num)) return { ok: false, value: null, nextPos: start, hitEof: false };
    return { ok: true, value: num, nextPos: p, hitEof: false };
  };

  const readFromStdinForType = (typeName: string): { ok: boolean; value: number | string | boolean | null } => {
    const res = readTokenFromBuffer(dynamicStdin, stdinPos, typeName);
    if (interactiveStdin && res.hitEof) {
      pauseForInput(typeName);
    }
    stdinPos = res.nextPos;
    if (res.hitEof) stdinEof = true;
    return { ok: res.ok, value: res.value };
  };

  const expectVid = (res: EvalResult, line: number): number => {
    if (res.kind === 'stream') {
      return pool.allocPrimitive(res.ok, 'bool');
    }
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
    if (
      expectedBase === 'string' ||
      expectedBase === 'char' ||
      expectedBase === 'bool' ||
      expectedBase === 'double' ||
      expectedBase === 'float' ||
      (expectedBase && INT_BASE_TYPES.has(expectedBase))
    ) {
      if (initList.items.length === 0) return defaultVidForType(expectedTypeSpec);
      const v0 =
        initList.items[0].kind === 'InitList'
          ? coerceInitList(initList.items[0], expectedBase, expectedTypeSpec, pendingMutations)
          : expectVid(evalExpr(initList.items[0], pendingMutations), initList.line);
      return coerceScalarVid(v0, expectedBase);
    }

    if (expectedBase === 'map' || expectedBase === 'unordered_map') {
      const keyType = expectedTypeSpec?.args?.[0];
      const valType = expectedTypeSpec?.args?.[1];
      const entries: Array<{ keyVid: number; valueVid: number }> = [];
      for (const it of initList.items) {
        let keyVid: number;
        let valVid: number;
        if (it.kind === 'InitList' && it.items.length >= 2) {
          keyVid =
            it.items[0].kind === 'InitList'
              ? coerceInitList(it.items[0], keyType?.base, keyType, pendingMutations)
              : expectVid(evalExpr(it.items[0], pendingMutations), it.line);
          if (keyType) keyVid = coerceScalarVid(keyVid, keyType.base);
          valVid =
            it.items[1].kind === 'InitList'
              ? coerceInitList(it.items[1], valType?.base, valType, pendingMutations)
              : expectVid(evalExpr(it.items[1], pendingMutations), it.line);
          if (valType) valVid = coerceScalarVid(valVid, valType.base);
        } else {
          const pVid = expectVid(evalExpr(it, pendingMutations), initList.line);
          const pVal = pool.get(pVid);
          if (pVal.kind === 'pair') {
            keyVid = pVal.firstVid;
            valVid = pVal.secondVid;
          } else {
            keyVid = pVid;
            valVid = defaultVidForType(valType);
          }
        }
        const kStr = formatTraceValueShort(pool.toPool(), keyVid);
        const existing = entries.findIndex(
          (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
        );
        if (existing >= 0) entries[existing].valueVid = valVid;
        else entries.push({ keyVid, valueVid: valVid });
      }
      if (expectedBase === 'map') {
        entries.sort((a, b) => compareVids(a.keyVid, b.keyVid));
      }
      return pool.allocStlAssociative(
        expectedBase,
        expectedTypeSpec?.cppType || expectedBase,
        entries
      );
    }

    if (expectedBase === 'set' || expectedBase === 'multiset' || expectedBase === 'unordered_set') {
      const elemType = expectedTypeSpec?.args?.[0];
      const entries: Array<{ keyVid: number }> = [];
      for (const it of initList.items) {
        let keyVid =
          it.kind === 'InitList'
            ? coerceInitList(it, elemType?.base, elemType, pendingMutations)
            : expectVid(evalExpr(it, pendingMutations), initList.line);
        if (elemType) keyVid = coerceScalarVid(keyVid, elemType.base);
        const kStr = formatTraceValueShort(pool.toPool(), keyVid);
        if (
          expectedBase === 'multiset' ||
          !entries.some((e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr)
        ) {
          entries.push({ keyVid });
        }
      }
      if (expectedBase !== 'unordered_set') {
        entries.sort((a, b) => compareVids(a.keyVid, b.keyVid));
      }
      return pool.allocStlAssociative(
        expectedBase,
        expectedTypeSpec?.cppType || expectedBase,
        entries
      );
    }

    if (expectedBase && structMap.has(expectedBase)) {
      const fieldDefs = structMap.get(expectedBase)!;
      const fields: Record<string, number> = {};
      fieldDefs.forEach((f, idx) => {
        const astItem = initList.items[idx];
        if (!astItem) {
          fields[f.name] = f.defaultExpr
            ? expectVid(evalExpr(f.defaultExpr, pendingMutations), initList.line)
            : defaultVidForType(f.typeSpec);
        } else if (astItem.kind === 'InitList') {
          fields[f.name] = coerceInitList(astItem, f.typeSpec.base, f.typeSpec, pendingMutations);
        } else {
          const rawVid = expectVid(evalExpr(astItem, pendingMutations), initList.line);
          fields[f.name] = coerceScalarVid(rawVid, f.typeSpec.base);
        }
      });
      return pool.allocStruct(expectedBase, fields);
    }

    const itemVids = initList.items.map((it) => {
      const raw =
        it.kind === 'InitList'
          ? coerceInitList(it, expectedTypeSpec?.args?.[0]?.base, expectedTypeSpec?.args?.[0], pendingMutations)
          : expectVid(evalExpr(it, pendingMutations), initList.line);
      return expectedTypeSpec?.args?.[0]
        ? coerceScalarVid(raw, expectedTypeSpec.args[0].base)
        : raw;
    });

    if (expectedBase === 'pair' || (!expectedBase && itemVids.length === 2)) {
      const v0 = itemVids[0] !== undefined ? pool.get(itemVids[0]) : undefined;
      const v1 = itemVids[1] !== undefined ? pool.get(itemVids[1]) : undefined;
      const t0 = v0?.kind === 'primitive' ? v0.typeName : v0?.typeName || 'int';
      const t1 = v1?.kind === 'primitive' ? v1.typeName : v1?.typeName || 'int';
      const hasExplicitArgs = Boolean(expectedTypeSpec && expectedTypeSpec.args.length > 0);
      const typeName = hasExplicitArgs ? expectedTypeSpec!.cppType : `pair<${t0}, ${t1}>`;
      if (expectedBase === 'pair' || (expectedTypeSpec && expectedTypeSpec.base === 'pair')) {
        return pool.allocPair(
          typeName,
          itemVids[0] ?? pool.allocPrimitive(0, 'int'),
          itemVids[1] ?? pool.allocPrimitive(0, 'int')
        );
      }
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
        const defaultValVid = defaultVidForMapValue(container.typeName);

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
      if (expr.object.kind === 'Ident' && expr.object.name === 'this') {
        const ctx = structSelfStack[structSelfStack.length - 1];
        if (!ctx || !Object.prototype.hasOwnProperty.call(ctx.fields, expr.member)) {
          throw { line: expr.line, message: `Unknown member 'this->${expr.member}'` };
        }
        const field = expr.member;
        return {
          varName: `this->${field}`,
          indices: [],
          get: () => ctx.fields[field],
          set: (newVid: number) => {
            ctx.fields[field] = newVid;
            const activeFrame = callStack[callStack.length - 1];
            if (activeFrame && !ctx.shadowed.has(field)) {
              activeFrame.locals[field] = newVid;
            }
          },
        };
      }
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

      const targetLabel = ref.indices.length > 0 ? `${ref.varName}[${ref.indices.join('][')}]` : ref.varName;
      if (typeof targetExpr.line === 'number') activeLine = targetExpr.line;
      activeReadTarget = targetLabel;
      let readRes: { ok: boolean; value: number | string | boolean | null };
      try {
        readRes = readFromStdinForType(typeName);
      } finally {
        activeReadTarget = undefined;
      }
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
      arraySizes?: Array<ExprNode | null>;
    },
    targetScope: Record<string, number>,
    line: number,
    mutations: MutationRecord[]
  ) => {
    const role = inferPrimitiveRole(decl.name);
    let vid = defaultVidForType(typeSpec, role);

    const dimsExprs = decl.arraySizes && decl.arraySizes.length > 0
      ? decl.arraySizes
      : decl.arraySize
      ? [decl.arraySize]
      : [];

    if (dimsExprs.length > 0) {
      const dims = dimsExprs.map((s) => {
        if (!s) return null;
        const szVid = expectVid(evalExpr(s), line);
        const szVal = pool.get(szVid);
        return szVal.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(szVal))) : 0;
      });
      if (dims[0] === null && decl.init?.kind === 'InitList') {
        dims[0] = decl.init.items.length;
      }

      const buildCArray = (dimIdx: number, initNode: InitListExpr | null): number => {
        const sz = dims[dimIdx] ?? (initNode ? initNode.items.length : 0);
        budget.check(sz * 16);
        const suffix = dims.slice(dimIdx).map((d) => `[${d ?? 0}]`).join('');
        if (dimIdx === dims.length - 1) {
          const elemVids: number[] = [];
          for (let k = 0; k < sz; k++) {
            const it = initNode?.items[k];
            if (!it) {
              elemVids.push(defaultVidForType(typeSpec));
            } else if (it.kind === 'InitList') {
              elemVids.push(coerceInitList(it, typeSpec.base, typeSpec, mutations));
            } else {
              elemVids.push(coerceScalarVid(expectVid(evalExpr(it, mutations), line), typeSpec.base));
            }
          }
          return pool.allocArray(`${typeSpec.cppType}${suffix}`, elemVids, sz, false);
        }
        const rows: number[] = [];
        for (let k = 0; k < sz; k++) {
          const it = initNode?.items[k];
          rows.push(buildCArray(dimIdx + 1, it && it.kind === 'InitList' ? it : null));
        }
        return pool.allocArray(`${typeSpec.cppType}${suffix}`, rows, sz, dims.length - dimIdx === 2);
      };

      vid = buildCArray(0, decl.init?.kind === 'InitList' ? decl.init : null);
    } else if (decl.ctorArgs) {
      const evalArgs = decl.ctorArgs.map((a) => expectVid(evalExpr(a), line));
      if (typeSpec.base === 'vector') {
        const cntVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
        const elemType = typeSpec.args?.[0] || {
          base: 'int',
          args: [],
          isRef: false,
          isConst: false,
          cppType: 'int',
        };
        const fillVid =
          evalArgs[1] !== undefined
            ? coerceScalarVid(evalArgs[1], elemType.base)
            : defaultVidForType(elemType);
        budget.check(count * 16);
        const elemVids = Array.from({ length: count }, () => fillVid);
        vid = pool.allocArray(typeSpec.cppType, elemVids, count, is2DArrayType(typeSpec));
      } else if (typeSpec.base === 'string') {
        if (evalArgs.length >= 2) {
          const cntVal = pool.get(evalArgs[0]);
          const chVal = pool.get(evalArgs[1]);
          const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
          const ch = chVal?.kind === 'primitive' ? String(chVal.value ?? '')[0] ?? '' : '';
          budget.check(count * 2);
          vid = pool.allocPrimitive(ch.repeat(count), 'string', role);
        } else if (evalArgs.length === 1) {
          vid = coerceScalarVid(evalArgs[0], 'string', role);
        }
      } else if (typeSpec.base === 'mt19937' || typeSpec.base === 'mt19937_64') {
        const argVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        const seed = (argVal?.kind === 'primitive' ? Math.trunc(toNumericVal(argVal)) : 5489) >>> 0;
        mtStates.set(decl.name, seed);
        vid = pool.allocPrimitive(seed, typeSpec.base, role);
      } else if (typeSpec.base === 'uniform_int_distribution' || typeSpec.base === 'uniform_real_distribution') {
        const a0 = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        const a1 = evalArgs[1] !== undefined ? pool.get(evalArgs[1]) : null;
        const lo = a0?.kind === 'primitive' ? toNumericVal(a0) : 0;
        const hi = a1?.kind === 'primitive' ? toNumericVal(a1) : 1;
        distStates.set(decl.name, { lo, hi, isReal: typeSpec.base === 'uniform_real_distribution' });
        vid = pool.allocPrimitive(`[${lo}..${hi}]`, typeSpec.cppType, role);
      } else if (STREAM_TYPES.has(typeSpec.base)) {
        const a0 = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        const initText = a0?.kind === 'primitive' ? String(a0.value ?? '') : '';
        const framePrefix = callStack.length > 0 ? callStack[callStack.length - 1].frameId : 'global';
        streamStates.set(`${framePrefix}:${decl.name}`, {
          text: initText,
          pos: 0,
          eof: false,
          fail: false,
        });
        vid = pool.allocPrimitive(initText, typeSpec.base, role);
      } else if (typeSpec.base === 'bitset') {
        const width = typeSpec.sizeArg ?? 8;
        budget.check(width * 2);
        const argVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
        if (argVal?.kind === 'primitive' && argVal.typeName === 'string' && typeof argVal.value === 'string') {
          vid = pool.allocBitset(typeSpec.cppType, width, argVal.value);
        } else if (argVal?.kind === 'primitive') {
          const bin = BigInt.asUintN(width, integer(argVal.value)).toString(2);
          vid = pool.allocBitset(typeSpec.cppType, width, bin);
        }
      } else if (typeSpec.base === 'pair') {
        vid = pool.allocPair(
          typeSpec.cppType,
          evalArgs[0] ?? defaultVidForType(typeSpec.args?.[0]),
          evalArgs[1] ?? defaultVidForType(typeSpec.args?.[1])
        );
      } else if (structMap.has(typeSpec.base)) {
        if (
          evalArgs.length === 1 &&
          pool.get(evalArgs[0]).kind === 'struct' &&
          (pool.get(evalArgs[0]) as { typeName: string }).typeName === typeSpec.base
        ) {
          vid = evalArgs[0];
        } else {
          vid = constructStructVid(typeSpec.base, evalArgs, line);
        }
      } else if (evalArgs.length === 1) {
        const v = pool.get(evalArgs[0]);
        if (v.kind === 'primitive') {
          vid = coerceScalarVid(evalArgs[0], typeSpec.base, role);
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
        if (evalRes.kind === 'comparator' && evalRes.mode === 'lambda' && evalRes.lambda) {
          lambdaVars.set(decl.name, {
            lambda: evalRes.lambda,
            capturedFrameIdx: callStack.length - 1,
          });
          vid = pool.allocPrimitive('<lambda>', 'lambda', role);
        } else if (evalRes.kind === 'iterator') {
          vid = pool.allocPrimitive(evalRes.index, 'int', role);
        } else if (evalRes.kind === 'vid') {
          const v = pool.get(evalRes.vid);
          if (v.kind === 'primitive') {
            vid = coerceScalarVid(evalRes.vid, typeSpec.base, role);
          } else {
            vid = evalRes.vid;
          }
        }
      }
    } else if (STREAM_TYPES.has(typeSpec.base)) {
      const framePrefix = callStack.length > 0 ? callStack[callStack.length - 1].frameId : 'global';
      streamStates.set(`${framePrefix}:${decl.name}`, {
        text: '',
        pos: 0,
        eof: false,
        fail: false,
      });
    } else if (typeSpec.base === 'mt19937' || typeSpec.base === 'mt19937_64') {
      mtStates.set(decl.name, 5489);
    } else if (typeSpec.base === 'uniform_int_distribution' || typeSpec.base === 'uniform_real_distribution') {
      distStates.set(decl.name, { lo: 0, hi: 1, isReal: typeSpec.base === 'uniform_real_distribution' });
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
          const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
          const elemType = expr.typeSpec.args?.[0];
          const fillVid =
            evalArgs[1] !== undefined
              ? elemType
                ? coerceScalarVid(evalArgs[1], elemType.base)
                : evalArgs[1]
              : defaultVidForType(elemType);
          budget.check(count * 16);
          const elemVids = Array.from({ length: count }, () => fillVid);
          return {
            kind: 'vid',
            vid: pool.allocArray(expr.typeSpec.cppType, elemVids, count, is2DArrayType(expr.typeSpec)),
          };
        }
        if (expr.typeSpec.base === 'string') {
          if (evalArgs.length >= 2) {
            const cntVal = pool.get(evalArgs[0]);
            const chVal = pool.get(evalArgs[1]);
            const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
            const ch = chVal?.kind === 'primitive' ? String(chVal.value ?? '')[0] ?? '' : '';
            budget.check(count * 2);
            return { kind: 'vid', vid: pool.allocPrimitive(ch.repeat(count), 'string') };
          }
          if (evalArgs.length === 1) {
            return { kind: 'vid', vid: coerceScalarVid(evalArgs[0], 'string') };
          }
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
          budget.check(width * 2);
          const argVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
          const bits =
            argVal?.kind === 'primitive' && argVal.typeName === 'string' && typeof argVal.value === 'string'
              ? argVal.value
              : argVal?.kind === 'primitive'
              ? BigInt.asUintN(width, integer(argVal.value)).toString(2)
              : '0';
          return { kind: 'vid', vid: pool.allocBitset(expr.typeSpec.cppType, width, bits) };
        }
        if (structMap.has(expr.typeSpec.base)) {
          if (
            evalArgs.length === 1 &&
            pool.get(evalArgs[0]).kind === 'struct' &&
            (pool.get(evalArgs[0]) as { typeName: string }).typeName === expr.typeSpec.base
          ) {
            return { kind: 'vid', vid: evalArgs[0] };
          }
          return { kind: 'vid', vid: constructStructVid(expr.typeSpec.base, evalArgs, expr.line) };
        }
        if (evalArgs.length === 1) {
          const v = pool.get(evalArgs[0]);
          if (v.kind === 'primitive') {
            return { kind: 'vid', vid: coerceScalarVid(evalArgs[0], expr.typeSpec.base) };
          }
          return { kind: 'vid', vid: evalArgs[0] };
        }
        return { kind: 'vid', vid: defaultVidForType(expr.typeSpec) };
      }

      case 'Ident': {
        if (expr.name === '__greater_cmp__') return { kind: 'comparator', mode: 'greater' };
        if (expr.name === 'endl') return { kind: 'vid', vid: pool.allocPrimitive('\n', 'string') };
        if (expr.name === 'flush' || expr.name === 'fixed' || expr.name === 'defaultfloat' || expr.name === 'boolalpha' || expr.name === 'noboolalpha') return { kind: 'vid', vid: pool.allocPrimitive('', 'string') };
        if (expr.name === 'NULL' || expr.name === 'nullptr') return { kind: 'vid', vid: pool.allocPrimitive(0, 'int') };
        if (expr.name === 'INT_MAX') return { kind: 'vid', vid: pool.allocPrimitive(2147483647, 'int') };
        if (expr.name === 'INT_MIN') return { kind: 'vid', vid: pool.allocPrimitive(-2147483648, 'int') };
        if (expr.name === 'LLONG_MAX') return { kind: 'vid', vid: pool.allocPrimitive('9223372036854775807', 'long long') };
        if (expr.name === 'LLONG_MIN') return { kind: 'vid', vid: pool.allocPrimitive('-9223372036854775808', 'long long') };
        const lam = lambdaVars.get(expr.name);
        if (lam) return { kind: 'comparator', mode: 'lambda', lambda: lam.lambda, fnName: expr.name };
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
        if (expr.object.kind === 'Ident' && expr.object.name === 'this') {
          const ctx = structSelfStack[structSelfStack.length - 1];
          if (ctx && Object.prototype.hasOwnProperty.call(ctx.fields, expr.member)) {
            return { kind: 'vid', vid: ctx.fields[expr.member] };
          }
          throw { line: expr.line, message: `Unknown member 'this->${expr.member}'` };
        }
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
          const oldVal = toNumericVal(curr);
          const nextNum = expr.op === '++' ? oldVal + 1 : oldVal - 1;
          const nextVid =
            curr.typeName === 'char'
              ? pool.allocPrimitive(String.fromCharCode(nextNum & 0xff), 'char', curr.role)
              : pool.allocPrimitive(
                  INT_BASE_TYPES.has(curr.typeName)
                    ? exact(
                        options.strictIntOverflow || isUnsigned(curr.typeName)
                          ? wrapIntegerType(integer(curr.value, expr.line) + (expr.op === '++' ? 1n : -1n), curr.typeName)
                          : integer(curr.value, expr.line) + (expr.op === '++' ? 1n : -1n)
                      )
                    : nextNum,
                  curr.typeName,
                  curr.role
                );
          ref.set(nextVid);
          const label = ref.indices.length ? `${ref.varName}[${ref.indices.join('][')}]` : ref.varName;
          pendingMutations.push({
            path: label,
            variableName: ref.varName,
            indices: ref.indices,
            action: 'update',
            oldSummary: formatTraceValueShort(pool.toPool(), currVid),
            newSummary: formatTraceValueShort(pool.toPool(), nextVid),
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
          if (INT_BASE_TYPES.has(v.typeName) && ['-', '+', '~'].includes(expr.op)) {
            const n = integer(v.value, expr.line);
            const raw = expr.op === '-' ? -n : expr.op === '~' ? ~n : n;
            const res = options.strictIntOverflow || isUnsigned(v.typeName) ? wrapIntegerType(raw, v.typeName) : raw;
            return { kind: 'vid', vid: pool.allocPrimitive(exact(res), v.typeName) };
          }
          const n = toNumericVal(v);
          if (expr.op === '-') return { kind: 'vid', vid: pool.allocPrimitive(-n, v.typeName === 'char' ? 'int' : v.typeName) };
          if (expr.op === '+') return { kind: 'vid', vid: pool.allocPrimitive(+n, v.typeName === 'char' ? 'int' : v.typeName) };
          if (expr.op === '~') return { kind: 'vid', vid: pool.allocPrimitive(~Math.trunc(n), 'int') };
        }
        return { kind: 'vid', vid: vVid };
      }

      case 'BinaryExpr': {
        if (expr.op === ',') {
          evalExpr(expr.left, pendingMutations);
          return evalExpr(expr.right, pendingMutations);
        }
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

        // Stream extraction: ss >> target
        if (expr.op === '>>') {
          let streamRef: LValueRef | null = null;
          let prevOk = true;
          if (lRes.kind === 'stream') {
            streamRef = lRes.ref;
            prevOk = lRes.ok;
          } else if (lRes.kind === 'vid') {
            const lvObj = pool.get(lRes.vid);
            if (lvObj.kind === 'primitive' && STREAM_TYPES.has(lvObj.typeName)) {
              streamRef = resolveLValue(expr.left);
            }
          }
          if (streamRef) {
            if (!prevOk) return { kind: 'stream', ref: streamRef, ok: false };
            const st = getStreamState(streamRef.varName);
            const targetRef = resolveLValue(expr.right);
            const currVid = targetRef.get();
            const currVal = pool.get(currVid);
            const oldSummary = formatTraceValueShort(pool.toPool(), currVid);
            const tName = currVal.kind === 'primitive' ? currVal.typeName : 'int';
            const tRole = currVal.kind === 'primitive' ? currVal.role : inferPrimitiveRole(targetRef.varName);
            const readRes = readTokenFromBuffer(st.text, st.pos, tName);
            st.pos = readRes.nextPos;
            if (readRes.hitEof) st.eof = true;
            if (!readRes.ok || readRes.value === null) {
              st.fail = true;
              return { kind: 'stream', ref: streamRef, ok: false };
            }
            const nextVid = pool.allocPrimitive(readRes.value, tName, tRole);
            targetRef.set(nextVid);
            const curStreamVal = pool.get(streamRef.get());
            if (curStreamVal.kind === 'primitive') {
              streamRef.set(pool.allocPrimitive(st.text.slice(st.pos), curStreamVal.typeName, curStreamVal.role));
            }
            const label = targetRef.indices.length
              ? `${targetRef.varName}[${targetRef.indices.join('][')}]`
              : targetRef.varName;
            pendingMutations.push({
              path: label,
              variableName: targetRef.varName,
              indices: targetRef.indices,
              action: 'update',
              oldSummary,
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'stream', ref: streamRef, ok: true };
          }
        }

        // Stream insertion: ss << val
        if (expr.op === '<<') {
          let streamRef: LValueRef | null = null;
          if (lRes.kind === 'stream') {
            streamRef = lRes.ref;
          } else if (lRes.kind === 'vid') {
            const lvObj = pool.get(lRes.vid);
            if (lvObj.kind === 'primitive' && STREAM_TYPES.has(lvObj.typeName)) {
              streamRef = resolveLValue(expr.left);
            }
          }
          if (streamRef) {
            const rVid = expectVid(evalExpr(expr.right, pendingMutations), expr.line);
            const rv = pool.get(rVid);
            const chunk = rv.kind === 'primitive' ? String(rv.value) : formatTraceValueShort(pool.toPool(), rVid);
            const st = getStreamState(streamRef.varName);
            st.text += chunk;
            const curStreamVal = pool.get(streamRef.get());
            if (curStreamVal.kind === 'primitive') {
              streamRef.set(pool.allocPrimitive(st.text, curStreamVal.typeName, curStreamVal.role));
            }
            return { kind: 'stream', ref: streamRef, ok: true };
          }
        }

        const rRes = evalExpr(expr.right, pendingMutations);

        // Iterator arithmetic: it + k, it - k, it1 - it2
        if (lRes.kind === 'iterator' && rRes.kind === 'iterator' && expr.op === '-') {
          return { kind: 'vid', vid: pool.allocPrimitive(lRes.index - rRes.index, 'int') };
        }
        if (lRes.kind === 'iterator' && rRes.kind === 'vid' && (expr.op === '+' || expr.op === '-')) {
          const rVal = pool.get(rRes.vid);
          const offset = rVal.kind === 'primitive' ? Math.trunc(toNumericVal(rVal)) : 0;
          return {
            kind: 'iterator',
            ref: lRes.ref,
            index: expr.op === '+' ? lRes.index + offset : lRes.index - offset,
            isReverse: lRes.isReverse,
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
          const sh = Math.min(l.width, Math.max(0, Math.trunc(toNumericVal(r))));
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

        if (
          l.kind === 'struct' &&
          r.kind === 'struct' &&
          l.typeName === r.typeName &&
          ['<', '>', '<=', '>=', '==', '!=', '+', '-', '*'].includes(expr.op)
        ) {
          const opMethod = findStructMethod(l.typeName, `operator${expr.op}`, 1);
          if (opMethod) {
            suppressSnapshots++;
            try {
              return {
                kind: 'vid',
                vid: callStructMethod(l.typeName, opMethod, null, lVid, [rVid], expr.line),
              };
            } finally {
              suppressSnapshots--;
            }
          }
        }

        const lv = l.kind === 'primitive' ? l.value : 0;
        const rv = r.kind === 'primitive' ? r.value : 0;
        const lType = l.kind === 'primitive' ? l.typeName : 'int';
        const rType = r.kind === 'primitive' ? r.typeName : 'int';
        const isFloat = lType === 'double' || lType === 'float' || rType === 'double' || rType === 'float';
        const lNum = l.kind === 'primitive' ? toNumericVal(l) : 0;
        const rNum = r.kind === 'primitive' ? toNumericVal(r) : 0;
        const isStrCmp = lType === 'string' || rType === 'string';
        if (l.kind === 'primitive' && r.kind === 'primitive' && INT_BASE_TYPES.has(lType) && INT_BASE_TYPES.has(rType)) {
          const { value: result, type: resType } = integerOperation(expr.op,
            integer(l.value, expr.line), lType, integer(r.value, expr.line), rType, expr.line);
          return {
            kind: 'vid',
            vid: typeof result === 'boolean'
              ? pool.allocPrimitive(result, 'bool')
              : pool.allocPrimitive(
                  exact(options.strictIntOverflow ? wrapIntegerType(result, resType) : result),
                  resType
                ),
          };
        }

        switch (expr.op) {
          case '+':
            if (lType === 'string' || rType === 'string') {
              return { kind: 'vid', vid: pool.allocPrimitive(String(lv) + String(rv), 'string') };
            }
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(lNum + rNum, isFloat ? 'double' : 'int'),
            };
          case '-':
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(lNum - rNum, isFloat ? 'double' : 'int'),
            };
          case '*':
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(lNum * rNum, isFloat ? 'double' : 'int'),
            };
          case '/': {
            if (rNum === 0) throw { line: expr.line, message: 'Division by zero (SIGFPE)' };
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(
                isFloat ? lNum / rNum : Math.trunc(lNum / rNum),
                isFloat ? 'double' : 'int'
              ),
            };
          }
          case '%': {
            if (rNum === 0) throw { line: expr.line, message: 'Modulo by zero (SIGFPE)' };
            return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(lNum) % Math.trunc(rNum), 'int') };
          }
          case '==': return { kind: 'vid', vid: pool.allocPrimitive(isStrCmp ? String(lv) === String(rv) : lNum === rNum, 'bool') };
          case '!=': return { kind: 'vid', vid: pool.allocPrimitive(isStrCmp ? String(lv) !== String(rv) : lNum !== rNum, 'bool') };
          case '<': return { kind: 'vid', vid: pool.allocPrimitive(isStrCmp ? String(lv) < String(rv) : lNum < rNum, 'bool') };
          case '<=': return { kind: 'vid', vid: pool.allocPrimitive(isStrCmp ? String(lv) <= String(rv) : lNum <= rNum, 'bool') };
          case '>': return { kind: 'vid', vid: pool.allocPrimitive(isStrCmp ? String(lv) > String(rv) : lNum > rNum, 'bool') };
          case '>=': return { kind: 'vid', vid: pool.allocPrimitive(isStrCmp ? String(lv) >= String(rv) : lNum >= rNum, 'bool') };
          case '&': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(lNum) & Math.trunc(rNum), 'int') };
          case '|': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(lNum) | Math.trunc(rNum), 'int') };
          case '^': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(lNum) ^ Math.trunc(rNum), 'int') };
          case '<<': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(lNum) << Math.trunc(rNum), 'int') };
          case '>>': return { kind: 'vid', vid: pool.allocPrimitive(Math.trunc(lNum) >> Math.trunc(rNum), 'int') };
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
            nextVid = coerceScalarVid(rhsVid, oldObj.typeName, oldObj.role);
          }
        } else if (expr.op === '+=' && oldObj.kind === 'primitive' && oldObj.typeName === 'string') {
          const rStr =
            rhsObj.kind === 'primitive'
              ? rhsObj.typeName === 'char'
                ? String(rhsObj.value ?? '')
                : String(rhsObj.value)
              : formatTraceValueShort(pool.toPool(), rhsVid);
          nextVid = pool.allocPrimitive(String(oldObj.value) + rStr, 'string', oldObj.role);
        } else if (oldObj.kind === 'primitive' && rhsObj.kind === 'primitive' &&
                   INT_BASE_TYPES.has(oldObj.typeName) && INT_BASE_TYPES.has(rhsObj.typeName)) {
          const { value: result, type } = integerOperation(expr.op.slice(0, -1),
            integer(oldObj.value, expr.line), oldObj.typeName, integer(rhsObj.value, expr.line), rhsObj.typeName, expr.line);
          const big = BigInt(result);
          nextVid = pool.allocPrimitive(
            exact(options.strictIntOverflow || isUnsigned(type) || isUnsigned(oldObj.typeName) ? wrapIntegerType(big, oldObj.typeName) : big),
            oldObj.typeName,
            oldObj.role
          );
        } else if (oldObj.kind === 'primitive' && rhsObj.kind === 'primitive') {
          const a = toNumericVal(oldObj);
          const b = toNumericVal(rhsObj);
          let res = a;
          if (expr.op === '+=') res = a + b;
          else if (expr.op === '-=') res = a - b;
          else if (expr.op === '*=') res = a * b;
          else if (expr.op === '/=') {
            if (b === 0) throw { line: expr.line, message: 'Division by zero (SIGFPE)' };
            res = oldObj.typeName === 'double' || oldObj.typeName === 'float' ? a / b : Math.trunc(a / b);
          } else if (expr.op === '%=') {
            if (!Math.trunc(b)) throw { line: expr.line, message: 'Modulo by zero (SIGFPE)' };
            res = Math.trunc(a) % Math.trunc(b);
          }
          else if (expr.op === '&=') res = Math.trunc(a) & Math.trunc(b);
          else if (expr.op === '|=') res = Math.trunc(a) | Math.trunc(b);
          else if (expr.op === '^=') res = Math.trunc(a) ^ Math.trunc(b);
          else if (expr.op === '<<=') res = Math.trunc(a) << Math.trunc(b);
          else if (expr.op === '>>=') res = Math.trunc(a) >> Math.trunc(b);
          nextVid =
            oldObj.typeName === 'char'
              ? pool.allocPrimitive(String.fromCharCode(Math.trunc(res) & 0xff), 'char', oldObj.role)
              : pool.allocPrimitive(res, oldObj.typeName, oldObj.role);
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
        const m = expr.method;
        if (expr.object.kind === 'Ident' && expr.object.name === 'cin') {
          const evalArgs = expr.args.map((a) => expectVid(evalExpr(a, pendingMutations), expr.line));
          if (m === 'ignore') {
            const count = evalArgs[0] !== undefined ? Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any))) : 1;
            const delim =
              evalArgs[1] !== undefined
                ? String((pool.get(evalArgs[1]) as { value?: unknown })?.value ?? '')[0]
                : undefined;
            let skipped = 0;
            while (skipped < count && stdinPos < dynamicStdin.length) {
              const ch = dynamicStdin[stdinPos++];
              skipped++;
              if (delim !== undefined && ch === delim) break;
            }
            if (count > 0 && skipped === 0 && stdinPos >= dynamicStdin.length) {
              stdinEof = true;
            }
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'eof' || m === 'fail') {
            return { kind: 'vid', vid: pool.allocPrimitive(stdinEof, 'bool') };
          }
          if (m === 'good') {
            return { kind: 'vid', vid: pool.allocPrimitive(!stdinEof, 'bool') };
          }
          if (m === 'clear') {
            stdinEof = false;
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'peek') {
            const code = stdinPos < dynamicStdin.length ? dynamicStdin.charCodeAt(stdinPos) : -1;
            return { kind: 'vid', vid: pool.allocPrimitive(code, 'int') };
          }
          throw { line: expr.line, message: `Unsupported method '.${m}()' on 'cin'` };
        }

        if (expr.object.kind === 'Ident' && expr.object.name === 'this') {
          const ctx = structSelfStack[structSelfStack.length - 1];
          if (!ctx) throw { line: expr.line, message: `'this' used outside struct method` };
          const evalArgs = expr.args.map((a) =>
            a.kind === 'InitList'
              ? coerceInitList(a, undefined, undefined, pendingMutations)
              : expectVid(evalExpr(a, pendingMutations), expr.line)
          );
          const method = findStructMethod(ctx.structName, m, evalArgs.length);
          if (!method) {
            throw { line: expr.line, message: `Unsupported method 'this->${m}()' on '${ctx.structName}'` };
          }
          const thisRef: LValueRef = {
            varName: 'this',
            indices: [],
            get: () => pool.allocStruct(ctx.structName, ctx.fields),
            set: (nv) => {
              const st = pool.get(nv);
              if (st.kind === 'struct') {
                Object.assign(ctx.fields, st.fields);
                const activeFrame = callStack[callStack.length - 1];
                if (activeFrame) {
                  for (const [k, v] of Object.entries(st.fields)) {
                    if (!ctx.shadowed.has(k)) activeFrame.locals[k] = v;
                  }
                }
              }
            },
          };
          return {
            kind: 'vid',
            vid: callStructMethod(ctx.structName, method, thisRef, thisRef.get(), evalArgs, expr.line),
          };
        }

        const isLValueTarget =
          expr.object.kind === 'Ident' ||
          expr.object.kind === 'IndexExpr' ||
          expr.object.kind === 'MemberExpr';
        const ref: LValueRef | null = isLValueTarget ? resolveLValue(expr.object) : null;
        const objVid = ref ? ref.get() : expectVid(evalExpr(expr.object, pendingMutations), expr.line);
        const obj = pool.get(objVid);
        const innerElemBase = 'typeName' in obj ? extractInnerElementBase(obj.typeName) : undefined;
        const evalArgs = expr.args.map((a) =>
          a.kind === 'InitList'
            ? coerceInitList(a, innerElemBase, undefined, pendingMutations)
            : expectVid(evalExpr(a, pendingMutations), expr.line)
        );
        if (!ref) {
          if (obj.kind === 'struct') {
            const method = findStructMethod(obj.typeName, m, evalArgs.length);
            if (method) {
              return {
                kind: 'vid',
                vid: callStructMethod(obj.typeName, method, null, objVid, evalArgs, expr.line),
              };
            }
          }
          throw { line: expr.line, message: `Unsupported method '.${m}()' on temporary expression` };
        }

        if (obj.kind === 'primitive' && STREAM_TYPES.has(obj.typeName)) {
          const st = getStreamState(ref.varName);
          if (m === 'str') {
            if (evalArgs.length === 0) {
              return { kind: 'vid', vid: pool.allocPrimitive(st.text, 'string') };
            }
            const arg0 = pool.get(evalArgs[0]);
            const nextText = arg0.kind === 'primitive' ? String(arg0.value ?? '') : '';
            st.text = nextText;
            st.pos = 0;
            st.eof = false;
            st.fail = false;
            ref.set(pool.allocPrimitive(nextText, obj.typeName, obj.role));
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'clear') {
            st.eof = false;
            st.fail = false;
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'eof' || m === 'fail') {
            return { kind: 'vid', vid: pool.allocPrimitive(st.eof || st.fail, 'bool') };
          }
        }

        if (obj.kind === 'primitive' && obj.typeName === 'string') {
          const s = String(obj.value);
          if (m === 'size' || m === 'length') return { kind: 'vid', vid: pool.allocPrimitive(s.length, 'size_t') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(s.length === 0, 'bool') };
          if (m === 'begin') return { kind: 'iterator', ref, index: 0 };
          if (m === 'end') return { kind: 'iterator', ref, index: s.length };
          if (m === 'rbegin') return { kind: 'iterator', ref, index: 0, isReverse: true };
          if (m === 'rend') return { kind: 'iterator', ref, index: s.length, isReverse: true };
          if (m === 'front') return { kind: 'vid', vid: pool.allocPrimitive(s[0] ?? '\0', 'char') };
          if (m === 'back') return { kind: 'vid', vid: pool.allocPrimitive(s[s.length - 1] ?? '\0', 'char') };
          if (m === 'clear') {
            ref.set(pool.allocPrimitive('', 'string', obj.role));
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'find') {
            const sub = String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            const from = evalArgs[1] !== undefined ? Math.trunc(toNumericVal(pool.get(evalArgs[1]) as any)) : 0;
            return { kind: 'vid', vid: pool.allocPrimitive(s.indexOf(sub, from), 'int') };
          }
          if (m === 'insert') {
            const posRaw = evalArgs[0] !== undefined ? Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any)) : 0;
            const pos = Math.max(0, Math.min(s.length, posRaw));
            let ins = '';
            if (evalArgs.length >= 3) {
              const cnt = Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[1]) as any)));
              const ch = String((pool.get(evalArgs[2]) as { value?: unknown })?.value ?? '')[0] ?? '';
              budget.check(cnt * 2);
              ins = ch.repeat(cnt);
            } else if (evalArgs.length === 2) {
              ins = String((pool.get(evalArgs[1]) as { value?: unknown })?.value ?? '');
            }
            const nextStr = s.slice(0, pos) + ins + s.slice(pos);
            const nextVid = pool.allocPrimitive(nextStr, 'string', obj.role);
            ref.set(nextVid);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'update',
              oldSummary: formatTraceValueShort(pool.toPool(), objVid),
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: nextVid };
          }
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
            const start = a0.kind === 'primitive' ? Math.trunc(toNumericVal(a0)) : 0;
            const a1 = evalArgs[1] !== undefined ? pool.get(evalArgs[1]) : null;
            const len = a1?.kind === 'primitive' ? Math.trunc(toNumericVal(a1)) : s.length;
            return { kind: 'vid', vid: pool.allocPrimitive(s.slice(start, start + len), 'string') };
          }
        }

        if (obj.kind === 'array') {
          const objLen = getArrayLength(obj);
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(objLen, 'size_t') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(objLen === 0, 'bool') };
          if (m === 'begin') return { kind: 'iterator', ref, index: 0 };
          if (m === 'end') return { kind: 'iterator', ref, index: objLen };
          if (m === 'rbegin') return { kind: 'iterator', ref, index: 0, isReverse: true };
          if (m === 'rend') return { kind: 'iterator', ref, index: objLen, isReverse: true };
          if (m === 'back') return { kind: 'vid', vid: getArrayElementAt(obj, objLen - 1)! };
          if (m === 'front') return { kind: 'vid', vid: getArrayElementAt(obj, 0)! };
          if (m === 'push_back' || m === 'emplace_back') {
            let itemVid: number;
            if (m === 'emplace_back' && innerElemBase && structMap.has(innerElemBase)) {
              const firstVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : undefined;
              itemVid =
                evalArgs.length === 1 && firstVal?.kind === 'struct' && firstVal.typeName === innerElemBase
                  ? evalArgs[0]
                  : constructStructVid(innerElemBase, evalArgs, expr.line);
            } else if (m === 'emplace_back' && evalArgs.length === 2) {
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
            budget.check(sz * 16);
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
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.elementVids.length, 'size_t') };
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
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.heapNodeVids.length, 'size_t') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.heapNodeVids.length === 0, 'bool') };
          if (m === 'top') {
            if (obj.heapNodeVids.length === 0) {
              throw { line: expr.line, message: `Called .top() on empty priority_queue '${ref.varName}'` };
            }
            return { kind: 'vid', vid: obj.heapNodeVids[0] };
          }
          const cmpStructName = extractHeapComparator(obj.typeName);
          if (m === 'push' || m === 'emplace') {
            let itemVid: number;
            if (m === 'emplace' && innerElemBase && structMap.has(innerElemBase)) {
              const firstVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : undefined;
              itemVid =
                evalArgs.length === 1 && firstVal?.kind === 'struct' && firstVal.typeName === innerElemBase
                  ? evalArgs[0]
                  : constructStructVid(innerElemBase, evalArgs, expr.line);
            } else {
              itemVid = evalArgs.length === 2 ? pool.allocPair('pair', evalArgs[0], evalArgs[1]) : evalArgs[0];
            }
            const nextNodes = heapPushVids(obj.heapNodeVids, itemVid, obj.isMinHeap, cmpStructName, expr.line);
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
            const nextNodes = heapPopVids(obj.heapNodeVids, obj.isMinHeap, cmpStructName, expr.line);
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
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.entries.length, 'size_t') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.entries.length === 0, 'bool') };
          if (m === 'begin') return { kind: 'iterator', ref, index: 0 };
          if (m === 'end') return { kind: 'iterator', ref, index: obj.entries.length };
          if (m === 'clear') {
            ref.set(pool.allocStlAssociative(obj.container, obj.typeName, []));
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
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
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.width, 'size_t') };
          if (m === 'count') {
            const ones = obj.bits.split('').filter((b) => b === '1').length;
            return { kind: 'vid', vid: pool.allocPrimitive(ones, 'int') };
          }
          if (m === 'to_string') return { kind: 'vid', vid: pool.allocPrimitive(obj.bits, 'string') };
          if (m === 'to_ulong') return { kind: 'vid', vid: pool.allocPrimitive(exact(BigInt('0b' + (obj.bits || '0'))), 'long long') };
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

        if (obj.kind === 'struct') {
          const method = findStructMethod(obj.typeName, m, evalArgs.length);
          if (method) {
            return {
              kind: 'vid',
              vid: callStructMethod(obj.typeName, method, ref, objVid, evalArgs, expr.line),
            };
          }
        }

        throw { line: expr.line, message: `Unsupported method '.${m}()' on '${ref.varName}'` };
      }

      case 'CallExpr': {
        const name = expr.callee;

        if (name === 'getline' && expr.args.length >= 2) {
          const streamExpr = expr.args[0];
          const targetRef = resolveLValue(expr.args[1]);
          const delim =
            expr.args[2] !== undefined
              ? String((pool.get(expectVid(evalExpr(expr.args[2], pendingMutations), expr.line)) as { value?: unknown })?.value ?? '\n')[0] || '\n'
              : '\n';
          const oldVid = targetRef.get();
          const oldSummary = formatTraceValueShort(pool.toPool(), oldVid);
          const oldVal = pool.get(oldVid);
          const role = oldVal.kind === 'primitive' ? oldVal.role : inferPrimitiveRole(targetRef.varName);

          if (streamExpr.kind === 'Ident' && streamExpr.name === 'cin') {
            const delimIdx = stdinPos < dynamicStdin.length ? dynamicStdin.indexOf(delim, stdinPos) : -1;
            if (interactiveStdin && (stdinPos >= dynamicStdin.length || delimIdx < 0)) {
              activeLine = expr.line;
              activeReadTarget = targetRef.varName;
              try {
                pauseForInput('line');
              } finally {
                activeReadTarget = undefined;
              }
            }
            if (stdinPos >= dynamicStdin.length) {
              stdinEof = true;
              const nextVid = pool.allocPrimitive('', 'string', role);
              targetRef.set(nextVid);
              return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
            }
            let extracted: string;
            if (delimIdx >= 0) {
              extracted = dynamicStdin.slice(stdinPos, delimIdx);
              stdinPos = delimIdx + 1;
            } else {
              extracted = dynamicStdin.slice(stdinPos);
              stdinPos = dynamicStdin.length;
              stdinEof = true;
            }
            const nextVid = pool.allocPrimitive(extracted, 'string', role);
            targetRef.set(nextVid);
            pendingMutations.push({
              path: targetRef.varName,
              variableName: targetRef.varName,
              indices: targetRef.indices,
              action: 'update',
              oldSummary,
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: pool.allocPrimitive(true, 'bool') };
          }

          if (streamExpr.kind === 'Ident') {
            const st = getStreamState(streamExpr.name);
            if (st.pos >= st.text.length) {
              st.eof = true;
              st.fail = true;
              targetRef.set(pool.allocPrimitive('', 'string', role));
              return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
            }
            const delimIdx = st.text.indexOf(delim, st.pos);
            let extracted: string;
            if (delimIdx >= 0) {
              extracted = st.text.slice(st.pos, delimIdx);
              st.pos = delimIdx + 1;
            } else {
              extracted = st.text.slice(st.pos);
              st.pos = st.text.length;
              st.eof = true;
            }
            const nextVid = pool.allocPrimitive(extracted, 'string', role);
            targetRef.set(nextVid);
            pendingMutations.push({
              path: targetRef.varName,
              variableName: targetRef.varName,
              indices: targetRef.indices,
              action: 'update',
              oldSummary,
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: pool.allocPrimitive(true, 'bool') };
          }
          throw { line: expr.line, message: 'getline() requires cin or stringstream' };
        }

        const evalRes = expr.args.map((a) => evalExpr(a, pendingMutations));

        const directLambda = lambdaVars.get(name);
        if (directLambda) {
          const argVids: number[] = [];
          const boundAliases: Array<{ paramName: string; entry: { lambda: LambdaExpr; capturedFrameIdx: number } }> = [];
          evalRes.forEach((r, idx) => {
            if (r.kind === 'comparator' && r.mode === 'lambda' && r.lambda) {
              const pName = directLambda.lambda.params[idx]?.name;
              if (pName) {
                const cap = (r.fnName ? lambdaVars.get(r.fnName)?.capturedFrameIdx : undefined) ?? directLambda.capturedFrameIdx;
                boundAliases.push({ paramName: pName, entry: { lambda: r.lambda, capturedFrameIdx: cap } });
              }
              argVids.push(pool.allocPrimitive('<lambda>', 'lambda'));
            } else {
              argVids.push(expectVid(r, expr.line));
            }
          });
          const prevAliases = boundAliases.map((b) => [b.paramName, lambdaVars.get(b.paramName)] as const);
          for (const b of boundAliases) lambdaVars.set(b.paramName, b.entry);
          try {
            return {
              kind: 'vid',
              vid: callLambda(directLambda.lambda, argVids, expr.line, directLambda.capturedFrameIdx, name),
            };
          } finally {
            for (const [k, prev] of prevAliases) {
              if (prev) lambdaVars.set(k, prev);
              else lambdaVars.delete(k);
            }
          }
        }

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
          const isRev = Boolean(beginIt.isReverse);
          const s = isRev
            ? Math.max(0, allElems.length - endIt.index)
            : Math.max(0, beginIt.index);
          const e = isRev
            ? Math.min(allElems.length, allElems.length - beginIt.index)
            : Math.min(allElems.length, endIt.index);
          const slice = allElems.slice(s, e);
          const cmpArg = evalRes[2];

          const baseComparator = (aVid: number, bVid: number): number => {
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
                if (isTruthyVid(resVid)) return -1;
                const revVid = callUserFunction(fn, [bVid, aVid], expr.line);
                return isTruthyVid(revVid) ? 1 : 0;
              } finally {
                suppressSnapshots--;
              }
            }
            if (cmpArg.kind === 'comparator' && cmpArg.mode === 'lambda' && cmpArg.lambda) {
              suppressSnapshots++;
              try {
                const resVid = callLambda(cmpArg.lambda, [aVid, bVid], expr.line);
                if (isTruthyVid(resVid)) return -1;
                const revVid = callLambda(cmpArg.lambda, [bVid, aVid], expr.line);
                return isTruthyVid(revVid) ? 1 : 0;
              } finally {
                suppressSnapshots--;
              }
            }
            if (cmpArg.kind === 'vid') {
              const cmpObj = pool.get(cmpArg.vid);
              if (cmpObj.kind === 'struct') {
                const opCall = findStructMethod(cmpObj.typeName, 'operator()', 2);
                if (opCall) {
                  suppressSnapshots++;
                  try {
                    const resVid = callStructMethod(
                      cmpObj.typeName,
                      opCall,
                      null,
                      cmpArg.vid,
                      [aVid, bVid],
                      expr.line
                    );
                    if (isTruthyVid(resVid)) return -1;
                    const revVid = callStructMethod(
                      cmpObj.typeName,
                      opCall,
                      null,
                      cmpArg.vid,
                      [bVid, aVid],
                      expr.line
                    );
                    return isTruthyVid(revVid) ? 1 : 0;
                  } finally {
                    suppressSnapshots--;
                  }
                }
              }
            }
            return compareVids(aVid, bVid);
          };

          slice.sort((a, b) => (isRev ? baseComparator(b, a) : baseComparator(a, b)));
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
          const targetVid = beginIt.ref.get();
          const target = pool.get(targetVid);
          if (target.kind === 'primitive' && target.typeName === 'string') {
            const str = String(target.value);
            const isRev = Boolean(beginIt.isReverse);
            const s = isRev ? Math.max(0, str.length - endIt.index) : Math.max(0, beginIt.index);
            const e = isRev ? Math.min(str.length, str.length - beginIt.index) : Math.min(str.length, endIt.index);
            const nextStr = str.slice(0, s) + str.slice(s, e).split('').reverse().join('') + str.slice(e);
            const nextVid = pool.allocPrimitive(nextStr, 'string', target.role);
            beginIt.ref.set(nextVid);
            pendingMutations.push({
              path: beginIt.ref.varName,
              variableName: beginIt.ref.varName,
              indices: beginIt.ref.indices,
              action: 'update',
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (target.kind !== 'array') throw { line: expr.line, message: 'reverse() target is not an array or string' };
          const allElems = readArrayElements(target);
          const isRev = Boolean(beginIt.isReverse);
          const s = isRev ? Math.max(0, allElems.length - endIt.index) : Math.max(0, beginIt.index);
          const e = isRev ? Math.min(allElems.length, allElems.length - beginIt.index) : Math.min(allElems.length, endIt.index);
          const slice = allElems.slice(s, e).reverse();
          const nextElems = [
            ...allElems.slice(0, s),
            ...slice,
            ...allElems.slice(e),
          ];
          const nextVid = pool.allocArray(target.typeName, nextElems, target.capacity, target.is2D);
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

        if (name === 'shuffle' && evalRes.length >= 2) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'shuffle() expects array/vector iterators' };
          }
          const arrVid = beginIt.ref.get();
          const arr = pool.get(arrVid);
          if (arr.kind !== 'array') throw { line: expr.line, message: 'shuffle() target is not an array' };
          const allElems = [...readArrayElements(arr)];
          const s = Math.max(0, beginIt.index);
          const e = Math.min(allElems.length, endIt.index);
          const genKey = expr.args[2]?.kind === 'Ident' ? expr.args[2].name : '__shuffle__';
          for (let i = e - 1; i > s; i--) {
            const j = s + (nextMt32(genKey) % (i - s + 1));
            const tmp = allElems[i];
            allElems[i] = allElems[j];
            allElems[j] = tmp;
          }
          const nextVid = pool.allocArray(arr.typeName, allElems, arr.capacity, arr.is2D);
          beginIt.ref.set(nextVid);
          pendingMutations.push({
            path: beginIt.ref.varName,
            variableName: beginIt.ref.varName,
            indices: beginIt.ref.indices,
            action: 'update',
            newSummary: formatTraceValueShort(pool.toPool(), nextVid),
          });
          return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
        }

        if (name === 'count' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const targetVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'count() expects iterators' };
          }
          const container = pool.get(beginIt.ref.get());
          const targetSummary = formatTraceValueShort(pool.toPool(), targetVid);
          let cnt = 0;
          if (container.kind === 'array') {
            const elems = readArrayElements(container);
            const s = Math.max(0, beginIt.index);
            const e = Math.min(elems.length, endIt.index);
            for (let i = s; i < e; i++) {
              if (compareVids(elems[i], targetVid) === 0) cnt++;
            }
          } else if (container.kind === 'stl_associative') {
            const s = Math.max(0, beginIt.index);
            const e = Math.min(container.entries.length, endIt.index);
            for (let i = s; i < e; i++) {
              if (formatTraceValueShort(pool.toPool(), container.entries[i].keyVid) === targetSummary) cnt++;
            }
          } else if (container.kind === 'primitive' && container.typeName === 'string') {
            const str = String(container.value);
            const tVal = pool.get(targetVid);
            const ch = tVal.kind === 'primitive' ? String(tVal.value ?? '')[0] ?? '' : '';
            const s = Math.max(0, beginIt.index);
            const e = Math.min(str.length, endIt.index);
            for (let i = s; i < e; i++) {
              if (str[i] === ch) cnt++;
            }
          }
          return { kind: 'vid', vid: pool.allocPrimitive(cnt, 'int') };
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
          if (
            (a.kind === 'primitive' && b.kind === 'primitive') ||
            (a.kind === 'struct' && b.kind === 'struct' && a.typeName === b.typeName)
          ) {
            return {
              kind: 'vid',
              vid: compareVids(evalVids[0], evalVids[1], expr.line) <= 0 ? evalVids[0] : evalVids[1],
            };
          }
        }
        if (name === 'max' && evalVids.length === 2) {
          const a = pool.get(evalVids[0]);
          const b = pool.get(evalVids[1]);
          if (
            (a.kind === 'primitive' && b.kind === 'primitive') ||
            (a.kind === 'struct' && b.kind === 'struct' && a.typeName === b.typeName)
          ) {
            return {
              kind: 'vid',
              vid: compareVids(evalVids[0], evalVids[1], expr.line) >= 0 ? evalVids[0] : evalVids[1],
            };
          }
        }
        if (name === 'abs' && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          if (a.kind === 'primitive') {
            const n = INT_BASE_TYPES.has(a.typeName) ? integer(a.value, expr.line) : null;
            return { kind: 'vid', vid: pool.allocPrimitive(n === null ? Math.abs(Number(a.value)) : exact(n < 0n ? -n : n), a.typeName) };
          }
        }
        if ((name === '__builtin_popcount' || name === '__builtin_popcountll') && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          let n = a.kind === 'primitive' ? BigInt.asUintN(name.endsWith('ll') ? 64 : 32, integer(a.value, expr.line)) : 0n;
          let cnt = 0;
          while (n) {
            cnt += Number(n & 1n);
            n >>= 1n;
          }
          return { kind: 'vid', vid: pool.allocPrimitive(cnt, 'int') };
        }
        if (name === 'gcd' && evalVids.length === 2) {
          const av = pool.get(evalVids[0]);
          const bv = pool.get(evalVids[1]);
          if (av.kind !== 'primitive' || bv.kind !== 'primitive') throw { line: expr.line, message: 'gcd expects integers' };
          const result = gcd(integer(av.value, expr.line), integer(bv.value, expr.line));
          return { kind: 'vid', vid: pool.allocPrimitive(exact(result), 'long long') };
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

        if (name === 'time' && evalVids.length <= 1) {
          return { kind: 'vid', vid: pool.allocPrimitive(1700000000, 'long long') };
        }
        if (name === 'srand' && evalVids.length === 1) {
          const s = pool.get(evalVids[0]);
          cRandState = ((s.kind === 'primitive' ? Math.trunc(toNumericVal(s)) : 1) >>> 0) || 1;
          return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
        }
        if (name === 'rand' && evalVids.length === 0) {
          cRandState = (Math.imul(cRandState, 1103515245) + 12345) & 0x7fffffff;
          return { kind: 'vid', vid: pool.allocPrimitive(cRandState, 'int') };
        }
        if ((name === 'setw' || name === 'setprecision' || name === 'setfill') && evalVids.length === 1) {
          return { kind: 'vid', vid: pool.allocPrimitive('', 'string') };
        }
        if ((name === 'tolower' || name === 'toupper') && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          const ch =
            a.kind === 'primitive'
              ? typeof a.value === 'string'
                ? a.value[0] ?? '\0'
                : String.fromCharCode(Math.trunc(Number(a.value)) & 0xff)
              : '\0';
          const out = name === 'tolower' ? ch.toLowerCase() : ch.toUpperCase();
          return { kind: 'vid', vid: pool.allocPrimitive(out, 'char') };
        }
        if (
          ['isalpha', 'isdigit', 'isalnum', 'islower', 'isupper', 'isspace'].includes(name) &&
          evalVids.length === 1
        ) {
          const a = pool.get(evalVids[0]);
          const ch =
            a.kind === 'primitive'
              ? typeof a.value === 'string'
                ? a.value[0] ?? '\0'
                : String.fromCharCode(Math.trunc(Number(a.value)) & 0xff)
              : '\0';
          const ok =
            name === 'isalpha'
              ? /[A-Za-z]/.test(ch)
              : name === 'isdigit'
              ? /[0-9]/.test(ch)
              : name === 'isalnum'
              ? /[A-Za-z0-9]/.test(ch)
              : name === 'islower'
              ? /[a-z]/.test(ch)
              : name === 'isupper'
              ? /[A-Z]/.test(ch)
              : /\s/.test(ch);
          return { kind: 'vid', vid: pool.allocPrimitive(ok ? 1 : 0, 'int') };
        }

        const fnDecl = funcMap[name];
        if (fnDecl) {
          if (suppressSnapshots === 0 && callStack.length > 0) {
            const prevStep = lastEvent ?? steps[steps.length - 1];
            if (!prevStep || prevStep.line !== expr.line || prevStep.eventType === 'return') {
              snapshotStep(expr.line, 'line', { key: 'narr.exprPlain' });
            }
          }
          return { kind: 'vid', vid: callUserFunction(fnDecl, evalVids, expr.line) };
        }

        const callableVar = lookupVar(name);
        if (callableVar) {
          const v = pool.get(callableVar.scope[name]);
          if (v.kind === 'struct') {
            const opCall = findStructMethod(v.typeName, 'operator()', evalVids.length);
            if (opCall) {
              const varRef: LValueRef = {
                varName: name,
                indices: [],
                get: () => callableVar.scope[name],
                set: (nv) => {
                  callableVar.scope[name] = nv;
                  trackVarVid(name, nv);
                },
              };
              return {
                kind: 'vid',
                vid: callStructMethod(v.typeName, opCall, varRef, callableVar.scope[name], evalVids, expr.line),
              };
            }
          }
          if (v.kind === 'primitive') {
            if (v.typeName === 'random_device') {
              const seeds = [42, 1337, 271828, 314159];
              const seedVal = seeds[rdSeedCounter % seeds.length] + rdSeedCounter;
              rdSeedCounter++;
              return { kind: 'vid', vid: pool.allocPrimitive(seedVal, 'int') };
            }
            if (v.typeName === 'mt19937' || v.typeName === 'mt19937_64') {
              return { kind: 'vid', vid: pool.allocPrimitive(nextMt32(name), 'int') };
            }
            const distInfo = distStates.get(name);
            if (distInfo) {
              const genName = expr.args[0]?.kind === 'Ident' ? expr.args[0].name : '__dist__';
              const r = nextMt32(genName);
              if (distInfo.isReal) {
                const val = distInfo.lo + (r / 4294967296) * (distInfo.hi - distInfo.lo);
                return { kind: 'vid', vid: pool.allocPrimitive(val, 'double') };
              }
              const span = Math.max(1, Math.trunc(distInfo.hi) - Math.trunc(distInfo.lo) + 1);
              const val = Math.trunc(distInfo.lo) + (r % span);
              return { kind: 'vid', vid: pool.allocPrimitive(val, 'int') };
            }
          }
        }

        throw { line: expr.line, message: `Unknown function '${name}()'` };
      }
    }
  };

  const execStmt = (stmt: StmtNode): ExecSignal => {
    if ('line' in stmt && typeof stmt.line === 'number') {
      activeLine = stmt.line;
    }
    switch (stmt.kind) {
      case 'EmptyStmt':
        if (stmt.isFastIO) {
          snapshotStep(stmt.line, 'line', { key: 'narr.fastIo' });
        } else if (stmt.isFlush) {
          pendingUnflushed = false;
        }
        return null;

      case 'Block': {
        const scope = callStack.length > 0 ? callStack[callStack.length - 1].locals : globals;
        const shadowed = new Map<string, number | undefined>();
        try {
          for (const s of stmt.statements) {
            const names = s.kind === 'VarDecl' ? s.declarators.map(d => d.name)
              : s.kind === 'StructuredBindingStmt' ? s.bindings : [];
            for (const name of names) {
              if (!shadowed.has(name)) shadowed.set(name, Object.hasOwn(scope, name) ? scope[name] : undefined);
            }
            const sig = execStmt(s);
            if (sig) return sig;
          }
          return null;
        } finally {
          for (const [k, prevVid] of shadowed.entries()) {
            if (prevVid === undefined) delete scope[k];
            else scope[k] = prevVid;
          }
        }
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
        let pendingWidth = 0;
        for (const item of stmt.items) {
          if (item.kind === 'Ident' && ['boolalpha', 'noboolalpha'].includes(item.name)) {
            boolAlpha = item.name === 'boolalpha';
            continue;
          }
          if (item.kind === 'Ident' && (item.name === 'endl' || item.name === 'flush')) {
            hasFlush = true;
          }
          if (item.kind === 'Ident' && item.name === 'fixed') {
            floatFixed = true;
            continue;
          }
          if (item.kind === 'Ident' && item.name === 'defaultfloat') {
            floatFixed = false;
            floatPrecision = null;
            continue;
          }
          if (item.kind === 'CallExpr' && item.callee === 'setprecision' && item.args.length >= 1) {
            const pVid = expectVid(evalExpr(item.args[0], muts), stmt.line);
            const pVal = pool.get(pVid);
            const pNum = pVal.kind === 'primitive' ? Math.trunc(toNumericVal(pVal)) : 6;
            floatPrecision = Math.max(0, Math.min(20, pNum));
            continue;
          }
          if (item.kind === 'CallExpr' && item.callee === 'setfill' && item.args.length >= 1) {
            const fVid = expectVid(evalExpr(item.args[0], muts), stmt.line);
            const fVal = pool.get(fVid);
            const ch = fVal.kind === 'primitive' ? String(fVal.value ?? ' ') : ' ';
            fillChar = ch.length > 0 ? ch[0] : ' ';
            continue;
          }
          if (item.kind === 'CallExpr' && item.callee === 'setw' && item.args.length >= 1) {
            const wVid = expectVid(evalExpr(item.args[0], muts), stmt.line);
            const wVal = pool.get(wVid);
            pendingWidth = wVal.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(wVal))) : 0;
            continue;
          }
          const vid = expectVid(evalExpr(item, muts), stmt.line);
          const v = pool.get(vid);
          let piece = '';
          if (v.kind === 'primitive') {
            if (v.typeName === 'bool' && !boolAlpha) {
              piece = String(Number(v.value));
            } else if ((v.typeName === 'double' || v.typeName === 'float') && typeof v.value === 'number' && Number.isFinite(v.value)) {
              if (floatFixed) {
                piece = fixedDecimal(v.value, floatPrecision ?? 6);
              } else if (floatPrecision !== null) {
                piece = Number(v.value.toPrecision(Math.max(1, floatPrecision))).toString();
              } else {
                piece = String(v.value);
              }
            } else {
              piece = String(v.value);
            }
          } else if (v.kind === 'bitset') piece = v.bits;
          else piece = formatTraceValueShort(pool.toPool(), vid);
          if (pendingWidth > 0) {
            budget.check(pendingWidth * 2);
            piece = piece.padStart(pendingWidth, fillChar);
            pendingWidth = 0;
          }
          delta += piece;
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
        const activeBranch = passed ? stmt.thenBranch : stmt.elseBranch;
        const isInlineSimpleBranch =
          muts.length === 0 &&
          activeBranch != null &&
          activeBranch.line === stmt.line &&
          (activeBranch.kind === 'ExprStmt' ||
            activeBranch.kind === 'CoutStmt' ||
            activeBranch.kind === 'CinStmt' ||
            activeBranch.kind === 'ReturnStmt' ||
            activeBranch.kind === 'BreakStmt' ||
            activeBranch.kind === 'ContinueStmt' ||
            activeBranch.kind === 'VarDecl');
        if (!isInlineSimpleBranch) {
          snapshotStep(
            stmt.line,
            'line',
            { key: passed ? 'narr.ifTrue' : 'narr.ifFalse' },
            muts
          );
        }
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
        const scope = callStack.length > 0 ? callStack[callStack.length - 1].locals : globals;
        const shadowed = new Map<string, number | undefined>();
        if (stmt.init?.kind === 'VarDecl') {
          for (const d of stmt.init.declarators) shadowed.set(d.name, scope[d.name]);
        }
        try {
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
        } finally {
          for (const [k, prevVid] of shadowed.entries()) {
            if (prevVid === undefined) delete scope[k];
            else scope[k] = prevVid;
          }
        }
      }

      case 'RangeForStmt': {
        let iterRef: LValueRef | null = null;
        if (stmt.typeSpec.isRef && !stmt.typeSpec.isConst && !stmt.bindings) {
          try {
            iterRef = resolveLValue(stmt.iterable);
          } catch {
            iterRef = null;
          }
        }
        const iterVid = iterRef ? iterRef.get() : expectVid(evalExpr(stmt.iterable), stmt.line);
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
        const loopVars = stmt.bindings && stmt.bindings.length >= 2 ? stmt.bindings : [stmt.varName];
        const shadowed = new Map<string, number | undefined>(loopVars.map(name => [name, scope[name]]));

        try {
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
            let sig: ExecSignal = null;
            try {
              sig = execStmt(stmt.body);
            } finally {
              if (iterRef) {
                const updatedVid = scope[stmt.varName];
                const curContainer = pool.get(iterRef.get());
                if (curContainer.kind === 'primitive' && curContainer.typeName === 'string') {
                  const curStr = String(curContainer.value);
                  const chVal = pool.get(updatedVid);
                  const ch = chVal.kind === 'primitive' ? String(chVal.value ?? '')[0] ?? '\0' : '\0';
                  const nextStr = curStr.slice(0, idx) + ch + curStr.slice(idx + 1);
                  iterRef.set(pool.allocPrimitive(nextStr, 'string', curContainer.role));
                } else if (curContainer.kind === 'array' && idx < getArrayLength(curContainer)) {
                  iterRef.set(pool.cloneWithArraySet(iterRef.get(), idx, updatedVid));
                }
              }
            }
            if (sig) {
              if (sig.type === 'break') break;
              if (sig.type === 'continue') continue;
              return sig;
            }
          }
          return null;
        } finally {
          for (const [k, prevVid] of shadowed.entries()) {
            if (prevVid === undefined) delete scope[k];
            else scope[k] = prevVid;
          }
        }
      }

      case 'BreakStmt':
        snapshotStep(stmt.line, 'line', { key: 'narr.break' });
        return { type: 'break' };

      case 'ContinueStmt':
        snapshotStep(stmt.line, 'line', { key: 'narr.continue' });
        return { type: 'continue' };

      case 'ReturnStmt': {
        const activeFrame = callStack[callStack.length - 1];
        if (suppressSnapshots === 0) {
          const prevStep = lastEvent ?? steps[steps.length - 1];
          if (!prevStep || prevStep.line !== stmt.line) {
            snapshotStep(stmt.line, 'line', { key: 'narr.exprPlain' });
          }
        }
        const muts: MutationRecord[] = [];
        const isVoid = !stmt.value;
        const retVid = stmt.value
          ? expectVid(evalExpr(stmt.value, muts), stmt.line)
          : pool.allocPrimitive('void', 'void');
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

        const activeArgsSummary = Object.entries(activeFrame.args)
          .map(([k, v]) => `${k}=${formatTraceValueShort(pool.toPool(), v)}`)
          .join(', ');
        const fnWithArgs = activeArgsSummary
          ? `${activeFrame.functionName}(${activeArgsSummary})`
          : `${activeFrame.functionName}()`;
        snapshotStep(
          stmt.line,
          'return',
          isVoid
            ? { key: 'narr.returnVoid', params: { fn: activeFrame.functionName } }
            : {
                key: 'narr.returnVal',
                params: {
                  fn: fnWithArgs,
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

  const callLambda = (
    lambda: LambdaExpr,
    argVids: number[],
    callSiteLine: number,
    capturedFrameIdx = callStack.length - 1,
    fnLabel = 'lambda'
  ): number => {
    const frameId = `f_${++frameCounter}`;
    const parentFrame = callStack.length > 0 ? callStack[callStack.length - 1] : null;
    const argsObj: Record<string, number> = {};
    lambda.params.forEach((p, idx) => {
      const vid = argVids[idx] ?? defaultVidForType(p.typeSpec);
      argsObj[p.name] = vid;
      if (suppressSnapshots === 0) trackVarVid(p.name, vid);
    });
    if (capturedFrameIdx >= 0) {
      lambdaCaptures.set(frameId, capturedFrameIdx);
    }
    const argsSummary = lambda.params
      .map((p) => `${p.name}=${formatTraceValueShort(pool.toPool(), argsObj[p.name])}`)
      .join(', ');
    if (suppressSnapshots === 0) {
      callGraphNodes[frameId] = {
        frameId,
        parentFrameId: parentFrame ? parentFrame.frameId : null,
        functionName: fnLabel,
        argsSummary,
        createdAtStep: steps.length,
        returnedAtStep: null,
        returnValueSummary: undefined,
        outcome: 'normal',
      };
    }
    callStack.push({
      frameId,
      functionName: fnLabel,
      callSiteLine,
      args: argsObj,
      locals: {},
    });
    if (suppressSnapshots === 0) {
      snapshotStep(
        lambda.line,
        'call',
        { key: 'narr.call', params: { fn: fnLabel, args: argsSummary } },
        [],
        '',
        'call'
      );
    }
    let sig: ExecSignal = null;
    try {
      sig = execStmt(lambda.body);
    } finally {
      const retVid = sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
      if (suppressSnapshots === 0) {
        const cg = callGraphNodes[frameId];
        if (cg) {
          cg.returnedAtStep = steps.length;
          const retObj = pool.get(retVid);
          cg.returnValueSummary =
            retObj.kind === 'primitive' && retObj.typeName === 'void'
              ? 'void'
              : formatTraceValueShort(pool.toPool(), retVid);
        }
        if (!sig || sig.type !== 'return') {
          snapshotStep(
            lambda.body.endLine,
            'return',
            { key: 'narr.fnFinished', params: { fn: fnLabel, args: argsSummary } },
            [],
            '',
            'return'
          );
        }
      }
      callStack.pop();
      lambdaCaptures.delete(frameId);
    }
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

  callStructMethod = (
    structName,
    method,
    selfRef,
    selfVid,
    argVids,
    callSiteLine
  ) => {
    const frameId = `f_${++frameCounter}`;
    const parentFrame = callStack.length > 0 ? callStack[callStack.length - 1] : null;
    const argsObj: Record<string, number> = {};
    method.params.forEach((p, idx) => {
      const vid = argVids[idx] ?? defaultVidForType(p.typeSpec, inferPrimitiveRole(p.name));
      argsObj[p.name] = vid;
      if (suppressSnapshots === 0) trackVarVid(p.name, vid);
    });

    const selfFields: Record<string, number> = {};
    if (selfVid !== null) {
      const selfObj = pool.get(selfVid);
      if (selfObj.kind === 'struct') {
        Object.assign(selfFields, selfObj.fields);
      }
    }
    const shadowed = new Set<string>(Object.keys(argsObj));
    const localsObj: Record<string, number> = {};
    for (const [k, v] of Object.entries(selfFields)) {
      if (!shadowed.has(k)) localsObj[k] = v;
    }

    const fnLabel = `${structName}::${method.name}`;
    const argsSummary = method.params
      .map((p) => `${p.name}=${formatTraceValueShort(pool.toPool(), argsObj[p.name])}`)
      .join(', ');

    if (suppressSnapshots === 0) {
      callGraphNodes[frameId] = {
        frameId,
        parentFrameId: parentFrame ? parentFrame.frameId : null,
        functionName: fnLabel,
        argsSummary,
        createdAtStep: steps.length,
        returnedAtStep: null,
        returnValueSummary: undefined,
        outcome: 'normal',
      };
    }

    callStack.push({
      frameId,
      functionName: fnLabel,
      callSiteLine,
      args: argsObj,
      locals: localsObj,
    });
    structSelfStack.push({
      structName,
      fields: selfFields,
      shadowed,
    });

    let sig: ExecSignal = null;
    try {
      if (suppressSnapshots === 0) {
        snapshotStep(
          method.line,
          'call',
          { key: 'narr.call', params: { fn: fnLabel, args: argsSummary } },
          [],
          '',
          'call'
        );
      }
      sig = execStmt(method.body);
      if (selfRef && !method.isConst) {
        const updatedFields: Record<string, number> = { ...selfFields };
        for (const k of Object.keys(selfFields)) {
          updatedFields[k] = shadowed.has(k) ? selfFields[k] : localsObj[k];
        }
        selfRef.set(pool.allocStruct(structName, updatedFields));
      }
      if (suppressSnapshots === 0) {
        const retVid = sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
        const cg = callGraphNodes[frameId];
        if (cg && cg.returnedAtStep === null) {
          cg.returnedAtStep = steps.length;
          const retObj = pool.get(retVid);
          cg.returnValueSummary =
            retObj.kind === 'primitive' && retObj.typeName === 'void'
              ? 'void'
              : formatTraceValueShort(pool.toPool(), retVid);
          const hasChildren = Object.values(callGraphNodes).some((n) => n.parentFrameId === frameId);
          if (!hasChildren) cg.outcome = 'base_case';
        }
        if (!sig || sig.type !== 'return') {
          snapshotStep(
            method.endLine || method.line,
            'return',
            { key: 'narr.fnFinished', params: { fn: fnLabel, args: argsSummary } },
            [],
            '',
            'return'
          );
        }
      }
    } finally {
      structSelfStack.pop();
      callStack.pop();
    }
    return sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
  };

  callStructCtor = (
    structName,
    ctor,
    fields,
    argVids,
    callSiteLine
  ) => {
    const frameId = `f_${++frameCounter}`;
    const argsObj: Record<string, number> = {};
    ctor.params.forEach((p, idx) => {
      const vid = argVids[idx] ?? defaultVidForType(p.typeSpec, inferPrimitiveRole(p.name));
      argsObj[p.name] = vid;
    });
    const selfFields: Record<string, number> = { ...fields };
    const shadowed = new Set<string>(Object.keys(argsObj));
    const localsObj: Record<string, number> = {};
    const fieldSpecMap = new Map((structMap.get(structName) ?? []).map((f) => [f.name, f.typeSpec]));

    callStack.push({
      frameId,
      functionName: `${structName}::${ctor.name}`,
      callSiteLine,
      args: argsObj,
      locals: localsObj,
    });
    structSelfStack.push({
      structName,
      fields: selfFields,
      shadowed,
    });
    try {
      for (const initItem of ctor.ctorInits ?? []) {
        const rawVid = expectVid(evalExpr(initItem.expr), ctor.line);
        const fSpec = fieldSpecMap.get(initItem.field);
        const coerced = fSpec ? coerceScalarVid(rawVid, fSpec.base) : rawVid;
        selfFields[initItem.field] = coerced;
        if (!shadowed.has(initItem.field)) {
          localsObj[initItem.field] = coerced;
        }
      }
      for (const [k, v] of Object.entries(selfFields)) {
        if (!shadowed.has(k) && !Object.prototype.hasOwnProperty.call(localsObj, k)) {
          localsObj[k] = v;
        }
      }
      if (ctor.body.statements.length > 0) {
        execStmt(ctor.body);
      }
      const finalFields: Record<string, number> = { ...selfFields };
      for (const k of Object.keys(selfFields)) {
        finalFields[k] = shadowed.has(k) ? selfFields[k] : localsObj[k];
      }
      return pool.allocStruct(structName, finalFields);
    } finally {
      structSelfStack.pop();
      callStack.pop();
    }
  };

  let runtimeError: TracePayload['runtimeError'] = null;
  try {
    budget.charge(2 * (sourceCode.length + stdinText.length));
    for (const g of ast.globals) {
      for (const d of g.declarators) {
        initVarDeclarator(g.typeSpec, d, globals, g.line, []);
      }
    }
    callUserFunction(funcMap.main, [], null);
  } catch (err: unknown) {
    const e = err as { isStepLimit?: boolean; isWaitingForInput?: boolean; line?: number; message?: string };
    if (err instanceof MemoryLimit) {
      memoryLimit = truncated = true;
      delete keyframes[steps.length];
    } else if (!e?.isStepLimit && !e?.isWaitingForInput) {
      runtimeError = {
        stepIndex: steps.length,
        line: e?.line || 1,
        signal: 'RUNTIME_ERR',
        message: e?.message || String(err),
      };
    }
  }

  const mutated2DVars = new Set<string>();
  for (const s of steps) {
    for (const m of s.mutations) {
      if (m.indices.length >= 2) mutated2DVars.add(m.variableName);
    }
  }

  const detectedViews = options.outputOnly ? [] : detectVisualizationViews(
    directives,
    callGraphNodes,
    seenVarVids,
    seenStringVids,
    pool,
    mutated2DVars
  );

  return {
    schemaVersion: '2.0.0',
    language: 'cpp',
    status: stdinRequest ? 'waiting_for_input' : memoryLimit ? 'memory_limit_exceeded' : runtimeError ? 'runtime_error' : truncated ? 'step_limit_exceeded' : 'ok',
    sourceCode,
    stdin: stdinText,
    fullStdout: stdoutSoFar,
    runtimeError,
    ...(stdinRequest ? { stdinRequest } : {}),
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
    valuePool: options.outputOnly ? [] : pool.toPool(),
    keyframes,
    steps,
    interactiveLog: interactiveMode ? interactiveLog : undefined,
  };
}
