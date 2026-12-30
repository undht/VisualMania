import { fixedDecimal, isUnsigned, integerOperation } from './numeric';
import { detectVisualizationViews } from './views';
import { exact, integer, compareBigInt, gcd, wrapIntegerType } from './integers';
import { MemoryLimit, TraceBudget, normalizeLimits } from '../limits';
import type {
  AccessOperation,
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
  TraceAccessEvent,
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
  'int', 'long', 'long long', 'short', 'size_t', 'ssize_t', 'streamsize',
  'int8_t', 'uint8_t', 'int16_t', 'uint16_t', 'int32_t', 'int64_t', 'uint32_t', 'uint64_t', 'ptrdiff_t',
]);

const PROMOTABLE_INT_TYPES = new Set([...INT_BASE_TYPES, 'char', 'bool']);

const STREAM_TYPES = new Set(['stringstream', 'istringstream', 'ostringstream']);

interface StreamState {
  text: string;
  pos: number;
  eof: boolean;
  fail: boolean;
  boolAlpha?: boolean;
  floatFixed?: boolean;
  floatPrecision?: number | null;
  fillChar?: string;
  pendingWidth?: number;
}

interface LValueRef {
  varName: string;
  baseName?: string;
  memberPath?: string[];
  ownerFrameId?: string;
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
  const args = extractTemplateArgs(containerTypeName);
  if (args.length === 0) return undefined;
  const first = args[0].trim();
  return first || undefined;
}

function parseCppTypeString(raw: string): TypeSpec {
  const trimmed = raw.trim();
  const lt = trimmed.indexOf('<');
  const gt = trimmed.lastIndexOf('>');
  if (lt !== -1 && gt > lt) {
    const base = trimmed.slice(0, lt).trim();
    const rawArgs = extractTemplateArgs(trimmed);
    if (base === 'bitset' && rawArgs.length === 1 && /^\d+$/.test(rawArgs[0])) {
      return {
        base,
        args: [],
        sizeArg: Number(rawArgs[0]),
        isRef: false,
        isConst: false,
        cppType: trimmed,
      };
    }
    return {
      base,
      args: rawArgs.map((a) => parseCppTypeString(a)),
      isRef: false,
      isConst: false,
      cppType: trimmed,
    };
  }
  return {
    base: trimmed,
    args: [],
    isRef: false,
    isConst: false,
    cppType: trimmed,
  };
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
    selfRef: LValueRef | null;
    isConst: boolean;
    ownerFrameId?: string;
    ownerPath?: string[];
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
      const defaultMatch = def.methods.find((m) => {
        if (m.name !== methodName) return false;
        const req = m.params.filter((p) => !p.defaultExpr).length;
        return argCount >= req && argCount <= m.params.length;
      });
      if (defaultMatch) return defaultMatch;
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
    callSiteLine: number | null,
    argRefs?: Array<LValueRef | null>
  ) => number;
  let callStructCtor!: (
    structName: string,
    ctor: StructMethodDecl,
    fields: Record<string, number>,
    argVids: number[],
    callSiteLine: number | null,
    argRefs?: Array<LValueRef | null>
  ) => number;

  const funcMap: Record<string, FunctionDecl[]> = {};
  const functionRanges: Record<string, FunctionRange> = {};
  for (const fn of ast.functions) {
    if (fn.kind === 'FunctionDecl') {
      if (!funcMap[fn.name]) funcMap[fn.name] = [];
      funcMap[fn.name].push(fn);
      functionRanges[fn.name] = { startLine: fn.line, endLine: fn.endLine || fn.line };
    }
  }

  const findFunction = (name: string, argCount?: number): FunctionDecl | undefined => {
    const list = funcMap[name];
    if (!list || list.length === 0) return undefined;
    if (argCount !== undefined) {
      const exact = list.find((f) => f.params.length === argCount);
      if (exact) return exact;
      const withDefaults = list.find((f) => {
        const req = f.params.filter((p) => !p.defaultExpr).length;
        return argCount >= req && argCount <= f.params.length;
      });
      if (withDefaults) return withDefaults;
    }
    return list[0];
  };

  if (!funcMap.main || funcMap.main.length === 0) {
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
  let stdinFail = false;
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

  const MAX_STEP_ACCESSES = 32;
  let stepAccesses: TraceAccessEvent[] = [];
  let stepAccessKeys = new Set<string>();
  let activeAccessOp: AccessOperation = 'read';

  const formatAccessTarget = (ref: { varName: string; baseName?: string; memberPath?: string[] }): string => {
    if (ref.memberPath && ref.memberPath.length > 0 && ref.baseName) {
      return `${ref.baseName}.${ref.memberPath.join('.')}`;
    }
    return ref.varName;
  };

  const recordAccess = (
    target: string,
    op: AccessOperation,
    frameId?: string,
    indices?: number[],
    range?: [number, number],
    valueSummary?: string
  ) => {
    if (options.outputOnly || suppressSnapshots > 0) return;
    if (!target || target.startsWith('__') || target === 'this') return;
    if (stepAccesses.length >= MAX_STEP_ACCESSES) return;
    const idxKey = indices && indices.length > 0 ? indices.join(',') : '';
    const rangeKey = range ? `${range[0]}..${range[1]}` : '';
    const key = `${op}|${frameId ?? ''}|${target}|${idxKey}|${rangeKey}`;
    if (stepAccessKeys.has(key)) return;
    stepAccessKeys.add(key);
    const ev: TraceAccessEvent = {
      target,
      op,
      ...(frameId !== undefined ? { frameId } : {}),
      ...(indices && indices.length > 0 ? { indices: [...indices] } : {}),
      ...(range ? { range: [range[0], range[1]] } : {}),
      ...(valueSummary !== undefined ? { valueSummary } : {}),
    };
    stepAccesses.push(ev);
  };

  const recordRefAccess = (
    ref: LValueRef,
    op: AccessOperation = activeAccessOp,
    explicitIndices?: number[],
    range?: [number, number],
    vidForSummary?: number
  ) => {
    if (options.outputOnly || suppressSnapshots > 0) return;
    const idx = explicitIndices ?? ref.indices;
    const target = formatAccessTarget(ref);
    const vid = vidForSummary ?? ref.get();
    const val = pool.get(vid);
    const isCompositeOrIndexed =
      idx.length > 0 ||
      range !== undefined ||
      val.kind !== 'primitive' ||
      val.typeName === 'string';
    if (op === 'read' && !isCompositeOrIndexed) return;
    const summary = val.kind === 'primitive' ? formatTraceValueShort(pool.toPool(), vid) : undefined;
    recordAccess(target, op, ref.ownerFrameId, idx, range, summary);
  };

  let cRandState = 1;
  let rdSeedCounter = 0;
  const mtStates = new Map<string, number>();
  const distStates = new Map<string, { lo: number; hi: number; isReal: boolean }>();
  const streamStates = new Map<string, StreamState>();
  const staticLocalVars = new Map<string, { vid: number }>();
  const lambdaVars = new Map<string, { lambda: LambdaExpr; capturedFrameIdx: number }>();
  const lambdaCaptures = new Map<string, number>();
  const structSelfStack: Array<StructSelfContext | null> = [];
  const frameRefBindings = new Map<string, Map<string, LValueRef>>();
  const globalRefBindings = new Map<string, LValueRef>();
  const iteratorVars = new Map<string, { ref: LValueRef; index: number; isReverse?: boolean }>();

  const isLValueExpr = (e: ExprNode): boolean =>
    e.kind === 'Ident' ||
    e.kind === 'IndexExpr' ||
    e.kind === 'MemberExpr' ||
    (e.kind === 'MethodCallExpr' && (e.method === 'back' || e.method === 'front' || e.method === 'at'));

  const getActiveRefMap = (): Map<string, LValueRef> => {
    if (callStack.length === 0) return globalRefBindings;
    const fid = callStack[callStack.length - 1].frameId;
    let map = frameRefBindings.get(fid);
    if (!map) {
      map = new Map<string, LValueRef>();
      frameRefBindings.set(fid, map);
    }
    return map;
  };

  const getIterKey = (name: string): string => {
    const f = callStack.length > 0 ? callStack[callStack.length - 1] : null;
    if (f && (Object.prototype.hasOwnProperty.call(f.locals, name) || Object.prototype.hasOwnProperty.call(f.args, name))) {
      return `${f.frameId}:${name}`;
    }
    return `global:${name}`;
  };

  const toAliasTarget = (ref: LValueRef): { frameId?: string; path: string[] } => {
    const root = ref.baseName ?? ref.varName.split('.')[0];
    const path = ref.memberPath ? [root, ...ref.memberPath] : [root];
    return {
      ...(ref.ownerFrameId !== undefined ? { frameId: ref.ownerFrameId } : {}),
      path,
    };
  };

  const nextMt32 = (key: string): number => {
    let t = ((mtStates.get(key) ?? 5489) + 0x6d2b79f5) | 0;
    mtStates.set(key, t);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };

  const getStreamStateKey = (ref: LValueRef): string => {
    const idxPart = ref.indices.length > 0 ? `[${ref.indices.join('][')}]` : '';
    return `${ref.ownerFrameId ?? 'global'}:${formatAccessTarget(ref)}${idxPart}`;
  };

  const getStreamStateForRef = (ref: LValueRef): StreamState => {
    const key = getStreamStateKey(ref);
    let st = streamStates.get(key);
    if (!st) {
      const val = pool.get(ref.get());
      const initText = val?.kind === 'primitive' && STREAM_TYPES.has(val.typeName) ? String(val.value ?? '') : '';
      st = { text: initText, pos: 0, eof: false, fail: false };
      streamStates.set(key, st);
    }
    return st;
  };

  const interactiveDir = directives.find((d) => d.type === 'interactive');
  const interactiveMode = Boolean(interactiveDir);
  const secretOption = interactiveDir?.options?.secret;
  const maxQueriesOption = interactiveDir?.options?.max_queries;
  const parsedInteractiveSecret =
    typeof secretOption === 'number'
      ? secretOption
      : typeof secretOption === 'string' && /^-?\d+$/.test(secretOption.trim())
      ? Number(secretOption)
      : 42;
  const parsedInteractiveMaxQueries =
    typeof maxQueriesOption === 'number'
      ? maxQueriesOption
      : typeof maxQueriesOption === 'string' && /^\d+$/.test(maxQueriesOption.trim())
      ? Number(maxQueriesOption)
      : 10;
  const interactiveSecret =
    Number.isFinite(parsedInteractiveSecret) && Number.isInteger(parsedInteractiveSecret)
      ? parsedInteractiveSecret
      : 42;
  const interactiveMaxQueries =
    Number.isFinite(parsedInteractiveMaxQueries) &&
    Number.isInteger(parsedInteractiveMaxQueries) &&
    parsedInteractiveMaxQueries >= 0
      ? parsedInteractiveMaxQueries
      : 10;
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

  const defaultVidForType = (typeSpec?: TypeSpec, role: PrimitiveRole = 'general', line = 1): number => {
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
    if (base === 'array') {
      const sz = typeSpec.sizeArg ?? 0;
      budget.check(sz * 16);
      const elemType = typeSpec.args?.[0];
      const elems = Array.from({ length: sz }, () => defaultVidForType(elemType, 'general', line));
      return pool.allocArray(typeSpec.cppType, elems, sz, elemType?.base === 'array' || elemType?.base === 'vector');
    }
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
        defaultVidForType(typeSpec.args?.[0], 'general', line),
        defaultVidForType(typeSpec.args?.[1], 'general', line)
      );
    }
    if (base === 'bitset') {
      const width = typeSpec.sizeArg ?? 8;
      budget.check(width * 2);
      return pool.allocBitset(typeSpec.cppType, width, '0'.repeat(width));
    }
    if (structMap.has(base)) {
      return constructStructVid(base, null, line);
    }
    return pool.allocPrimitive(0, base, role);
  };

  const defaultVidForMapValue = (mapTypeName: string, line = 1): number => {
    const valType = extractMapValueTypeName(mapTypeName);
    if (!valType) return pool.allocPrimitive(0, 'int');
    return defaultVidForType(parseCppTypeString(valType), 'general', line);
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
    if (STREAM_TYPES.has(targetBase)) {
      return pool.allocPrimitive(String(v.value ?? ''), targetBase, role);
    }
    return vid;
  };

  const constructStructVid = (
    structName: string,
    evalArgs: number[] | null,
    line: number,
    argRefs?: Array<LValueRef | null>
  ): number => {
    const fieldDefs = structMap.get(structName) ?? [];
    const fields: Record<string, number> = {};
    for (const f of fieldDefs) {
      if (f.arraySizes && f.arraySizes.length > 0) {
        const dims = f.arraySizes.map((s) => {
          if (!s) return 0;
          const szVid = expectVid(evalExpr(s), line);
          const szVal = pool.get(szVid);
          return szVal.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(szVal))) : 0;
        });
        const buildFieldArr = (dimIdx: number): number => {
          const sz = dims[dimIdx] ?? 0;
          budget.check(sz * 16);
          const suffix = dims.slice(dimIdx).map((d) => `[${d}]`).join('');
          if (dimIdx === dims.length - 1) {
            const elems = Array.from({ length: sz }, () => defaultVidForType(f.typeSpec, 'general', line));
            return pool.allocArray(`${f.typeSpec.cppType}${suffix}`, elems, sz, false);
          }
          const rows = Array.from({ length: sz }, () => buildFieldArr(dimIdx + 1));
          return pool.allocArray(`${f.typeSpec.cppType}${suffix}`, rows, sz, dims.length - dimIdx === 2);
        };
        fields[f.name] = buildFieldArr(0);
      } else if (f.defaultExpr) {
        if (f.defaultExpr.kind === 'InitList') {
          fields[f.name] = coerceInitList(f.defaultExpr, f.typeSpec.base, f.typeSpec);
        } else {
          const rawVid = expectVid(evalExpr(f.defaultExpr), line);
          fields[f.name] = coerceScalarVid(rawVid, f.typeSpec.base);
        }
      } else {
        fields[f.name] = defaultVidForType(f.typeSpec, 'general', line);
      }
    }
    const argCount = evalArgs ? evalArgs.length : 0;
    const ctor = findStructMethod(structName, structName, argCount);
    if (ctor?.isCtor) {
      const req = ctor.params.filter((p) => !p.defaultExpr).length;
      if (argCount >= req && argCount <= ctor.params.length) {
        return callStructCtor(structName, ctor, fields, evalArgs ?? [], line, argRefs);
      }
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
      if (val.typeName === 'istream') return !stdinFail;
      if (INT_BASE_TYPES.has(val.typeName) && typeof val.value === 'string') {
        return val.value !== '0';
      }
      return Boolean(val.value);
    }
    if (val.kind === 'bitset') return val.bits.includes('1');
    return true;
  };

  const isTruthyEval = (expr: ExprNode, res: EvalResult, line: number): boolean => {
    if (res.kind === 'stream') return res.ok;
    const vid = expectVid(res, line);
    const val = pool.get(vid);
    if (val?.kind === 'primitive' && STREAM_TYPES.has(val.typeName)) {
      if (isLValueExpr(expr)) {
        return !getStreamStateForRef(resolveLValue(expr)).fail;
      }
      return true;
    }
    return isTruthyVid(vid);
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

  const lookupVar = (name: string): { scope: Record<string, number>; name: string; frameId?: string } | null => {
    let idx = callStack.length - 1;
    const visited = new Set<number>();
    while (idx >= 0 && idx < callStack.length && !visited.has(idx)) {
      visited.add(idx);
      const f = callStack[idx];
      if (Object.prototype.hasOwnProperty.call(f.locals, name)) return { scope: f.locals, name, frameId: f.frameId };
      if (Object.prototype.hasOwnProperty.call(f.args, name)) return { scope: f.args, name, frameId: f.frameId };
      const nextCap = lambdaCaptures.get(f.frameId);
      if (nextCap === undefined) break;
      idx = nextCap;
    }
    if (Object.prototype.hasOwnProperty.call(globals, name)) return { scope: globals, name, frameId: 'global' };
    return null;
  };

  const lookupRefBinding = (name: string): LValueRef | undefined => {
    let idx = callStack.length - 1;
    const visited = new Set<number>();
    while (idx >= 0 && idx < callStack.length && !visited.has(idx)) {
      visited.add(idx);
      const f = callStack[idx];
      const map = frameRefBindings.get(f.frameId);
      if (map?.has(name)) return map.get(name);
      if (
        Object.prototype.hasOwnProperty.call(f.locals, name) ||
        Object.prototype.hasOwnProperty.call(f.args, name)
      ) {
        return undefined;
      }
      const nextCap = lambdaCaptures.get(f.frameId);
      if (nextCap === undefined) break;
      idx = nextCap;
    }
    return globalRefBindings.get(name);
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
      stepAccesses = [];
      stepAccessKeys.clear();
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

    const capturedAccesses = stepAccesses.length > 0 ? stepAccesses.slice() : undefined;
    stepAccesses = [];
    stepAccessKeys.clear();

    const step: TracePayload["steps"][number] = {
      stepIndex,
      line,
      nextLine: null,
      eventType,
      diff,
      mutations: mutations.map((m) => ({ ...m })),
      ...(capturedAccesses ? { accesses: capturedAccesses } : {}),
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
  ): { ok: boolean; value: number | string | boolean | null; nextPos: number; hitEof: boolean; reachedEnd: boolean } => {
    let p = pos;
    while (p < buf.length && /\s/.test(buf[p])) p++;
    if (p >= buf.length) return { ok: false, value: null, nextPos: p, hitEof: true, reachedEnd: true };

    if (typeName === 'char') {
      const ch = buf[p++];
      return { ok: true, value: ch, nextPos: p, hitEof: false, reachedEnd: false };
    }

    if (typeName === 'string') {
      const start = p;
      while (p < buf.length && !/\s/.test(buf[p])) p++;
      return { ok: true, value: buf.slice(start, p), nextPos: p, hitEof: false, reachedEnd: p >= buf.length };
    }

    const rest = buf.slice(p);
    if (typeName === 'double' || typeName === 'float') {
      const m = rest.match(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
      if (!m) return { ok: false, value: null, nextPos: p, hitEof: false, reachedEnd: false };
      const num = Number(m[0]);
      if (Number.isNaN(num)) return { ok: false, value: null, nextPos: p, hitEof: false, reachedEnd: false };
      const nextPos = p + m[0].length;
      return { ok: true, value: num, nextPos, hitEof: false, reachedEnd: nextPos >= buf.length };
    }

    if (typeName === 'bool') {
      const mNum = rest.match(/^[+-]?\d+/);
      if (mNum) {
        const nextPos = p + mNum[0].length;
        return { ok: true, value: BigInt(mNum[0]) !== 0n, nextPos, hitEof: false, reachedEnd: nextPos >= buf.length };
      }
      const mWord = rest.match(/^(true|false)\b/);
      if (mWord) {
        const nextPos = p + mWord[0].length;
        return { ok: true, value: mWord[1] === 'true', nextPos, hitEof: false, reachedEnd: nextPos >= buf.length };
      }
      return { ok: false, value: null, nextPos: p, hitEof: false, reachedEnd: false };
    }

    const mInt = rest.match(/^[+-]?\d+/);
    if (!mInt) return { ok: false, value: null, nextPos: p, hitEof: false, reachedEnd: false };
    const nextPos = p + mInt[0].length;
    const rawBig = BigInt(mInt[0]);
    const finalBig = options.strictIntOverflow || isUnsigned(typeName) ? wrapIntegerType(rawBig, typeName) : rawBig;
    return {
      ok: true,
      value: exact(finalBig),
      nextPos,
      hitEof: false,
      reachedEnd: nextPos >= buf.length,
    };
  };

  const readFromStdinForType = (typeName: string): { ok: boolean; value: number | string | boolean | null; hitEof: boolean } => {
    const res = readTokenFromBuffer(dynamicStdin, stdinPos, typeName);
    if (interactiveStdin && res.hitEof) {
      pauseForInput(typeName);
    }
    stdinPos = res.nextPos;
    if (res.hitEof || res.reachedEnd) stdinEof = true;
    if (!res.ok) stdinFail = true;
    return { ok: res.ok, value: res.value, hitEof: res.hitEof };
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
      const ctor = findStructMethod(expectedBase, expectedBase, initList.items.length);
      if (ctor?.isCtor) {
        const req = ctor.params.filter((p) => !p.defaultExpr).length;
        if (initList.items.length >= req && initList.items.length <= ctor.params.length) {
          const argVids = initList.items.map((it, i) => {
            const pSpec = ctor.params[i]?.typeSpec;
            if (it.kind === 'InitList') {
              return coerceInitList(it, pSpec?.base, pSpec, pendingMutations);
            }
            const raw = expectVid(evalExpr(it, pendingMutations), initList.line);
            return pSpec ? coerceScalarVid(raw, pSpec.base) : raw;
          });
          return constructStructVid(expectedBase, argVids, initList.line);
        }
      }
      const fields: Record<string, number> = {};
      fieldDefs.forEach((f, idx) => {
        const astItem = initList.items[idx];
        if (!astItem) {
          if (f.defaultExpr) {
            fields[f.name] = f.defaultExpr.kind === 'InitList'
              ? coerceInitList(f.defaultExpr, f.typeSpec.base, f.typeSpec, pendingMutations)
              : coerceScalarVid(expectVid(evalExpr(f.defaultExpr, pendingMutations), initList.line), f.typeSpec.base);
          } else {
            fields[f.name] = defaultVidForType(f.typeSpec, 'general', initList.line);
          }
        } else if (astItem.kind === 'InitList') {
          fields[f.name] = coerceInitList(astItem, f.typeSpec.base, f.typeSpec, pendingMutations);
        } else {
          const rawVid = expectVid(evalExpr(astItem, pendingMutations), initList.line);
          fields[f.name] = coerceScalarVid(rawVid, f.typeSpec.base);
        }
      });
      return pool.allocStruct(expectedBase, fields);
    }

    if (expectedBase === 'pair' || (expectedTypeSpec && expectedTypeSpec.base === 'pair')) {
      const t0Spec = expectedTypeSpec?.args?.[0];
      const t1Spec = expectedTypeSpec?.args?.[1];
      const evalSlot = (it: ExprNode | undefined, spec: TypeSpec | undefined) => {
        if (!it) return defaultVidForType(spec, 'general', initList.line);
        if (it.kind === 'InitList') return coerceInitList(it, spec?.base, spec, pendingMutations);
        const raw = expectVid(evalExpr(it, pendingMutations), initList.line);
        return spec ? coerceScalarVid(raw, spec.base) : raw;
      };
      const firstVid = evalSlot(initList.items[0], t0Spec);
      const secondVid = evalSlot(initList.items[1], t1Spec);
      const v0 = pool.get(firstVid);
      const v1 = pool.get(secondVid);
      const t0 = v0?.kind === 'primitive' ? v0.typeName : v0?.typeName || 'int';
      const t1 = v1?.kind === 'primitive' ? v1.typeName : v1?.typeName || 'int';
      const hasExplicitArgs = Boolean(expectedTypeSpec && expectedTypeSpec.args.length > 0);
      const typeName = hasExplicitArgs ? expectedTypeSpec!.cppType : `pair<${t0}, ${t1}>`;
      return pool.allocPair(typeName, firstVid, secondVid);
    }

    const itemVids = initList.items.map((it) => {
      const elemSpec = expectedTypeSpec?.args?.[0];
      const raw =
        it.kind === 'InitList'
          ? coerceInitList(it, elemSpec?.base, elemSpec, pendingMutations)
          : expectVid(evalExpr(it, pendingMutations), initList.line);
      return elemSpec ? coerceScalarVid(raw, elemSpec.base) : raw;
    });

    if (expectedBase === 'deque') {
      return pool.allocStlLinear('deque', expectedTypeSpec?.cppType || 'deque<int>', itemVids);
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
      const boundRef = lookupRefBinding(expr.name);
      if (boundRef) {
        return {
          ...boundRef,
          get: () => boundRef.get(),
          set: (vid: number) => {
            boundRef.set(vid);
            const found = lookupVar(expr.name);
            if (found) found.scope[expr.name] = vid;
          },
        };
      }
      const found = lookupVar(expr.name);
      if (!found) throw { line: expr.line, message: `Undeclared identifier '${expr.name}'` };
      const ctx = structSelfStack[structSelfStack.length - 1];
      const topFrame = callStack[callStack.length - 1];
      if (
        ctx &&
        topFrame &&
        found.scope === topFrame.locals &&
        !ctx.shadowed.has(expr.name) &&
        Object.prototype.hasOwnProperty.call(ctx.fields, expr.name)
      ) {
        const field = expr.name;
        const ownerPath = ctx.ownerPath ? [...ctx.ownerPath, field] : [field];
        const qualifiedName = ctx.ownerPath ? ownerPath.join('.') : field;
        return {
          varName: qualifiedName,
          baseName: ctx.ownerPath?.[0] ?? field,
          memberPath: ctx.ownerPath ? [...ctx.ownerPath.slice(1), field] : [field],
          ownerFrameId: ctx.ownerFrameId ?? found.frameId,
          indices: [],
          get: () => ctx.fields[field],
          set: (vid: number) => {
            found.scope[field] = vid;
            ctx.fields[field] = vid;
            if (ctx.selfRef && !ctx.isConst) {
              ctx.selfRef.set(pool.allocStruct(ctx.structName, ctx.fields));
            }
            if (suppressSnapshots === 0) trackVarVid(qualifiedName, vid);
          },
        };
      }
      return {
        varName: expr.name,
        baseName: expr.name,
        ownerFrameId: found.frameId,
        indices: [],
        get: () => found.scope[expr.name],
        set: (vid: number) => {
          found.scope[expr.name] = vid;
          if (suppressSnapshots === 0) trackVarVid(expr.name, vid);
        },
      };
    }

    if (expr.kind === 'IndexExpr') {
      const parentRef = resolveLValue(expr.object);
      const parentVid = parentRef.get();
      const container = pool.get(parentVid);
      const prevOp = activeAccessOp;
      activeAccessOp = 'read';
      let idxVid: number;
      try {
        idxVid = expectVid(evalExpr(expr.index), expr.line);
      } finally {
        activeAccessOp = prevOp;
      }
      const idxVal = pool.get(idxVid);

      if (container.kind === 'array') {
        const len = getArrayLength(container);
        const idx = idxVal.kind === 'primitive' ? Math.trunc(toNumericVal(idxVal)) : -1;
        if (idx < 0 || idx >= len) {
          throw {
            line: expr.line,
            message: `Index ${idx} out of bounds for '${parentRef.varName}' (size ${len})`,
          };
        }
        return {
          varName: parentRef.varName,
          baseName: parentRef.baseName,
          memberPath: parentRef.memberPath,
          ownerFrameId: parentRef.ownerFrameId,
          indices: [...parentRef.indices, idx],
          get: () => {
            const cur = pool.get(parentRef.get());
            if (cur.kind === 'array') return getArrayElementAt(cur, idx)!;
            return getArrayElementAt(container, idx)!;
          },
          set: (childVid: number) => {
            const nextParentVid = pool.cloneWithArraySet(parentRef.get(), idx, childVid);
            parentRef.set(nextParentVid);
          },
        };
      }

      if (container.kind === 'stl_linear' && container.container === 'deque') {
        const len = container.elementVids.length;
        const idx = idxVal.kind === 'primitive' ? Math.trunc(toNumericVal(idxVal)) : -1;
        if (idx < 0 || idx >= len) {
          throw {
            line: expr.line,
            message: `Index ${idx} out of bounds for deque '${parentRef.varName}' (size ${len})`,
          };
        }
        return {
          varName: parentRef.varName,
          baseName: parentRef.baseName,
          memberPath: parentRef.memberPath,
          ownerFrameId: parentRef.ownerFrameId,
          indices: [...parentRef.indices, idx],
          get: () => {
            const cur = pool.get(parentRef.get());
            if (cur.kind === 'stl_linear') return cur.elementVids[idx];
            return container.elementVids[idx];
          },
          set: (childVid: number) => {
            const cur = pool.get(parentRef.get());
            if (cur.kind !== 'stl_linear') return;
            const nextElems = [...cur.elementVids];
            nextElems[idx] = childVid;
            parentRef.set(pool.allocStlLinear(cur.container, cur.typeName, nextElems));
          },
        };
      }

      if (container.kind === 'primitive' && container.typeName === 'string') {
        const str = String(container.value);
        const idx = idxVal.kind === 'primitive' ? Math.trunc(toNumericVal(idxVal)) : -1;
        if (idx < 0 || idx >= str.length) {
          throw {
            line: expr.line,
            message: `String index ${idx} out of bounds for '${parentRef.varName}'`,
          };
        }
        return {
          varName: parentRef.varName,
          baseName: parentRef.baseName,
          memberPath: parentRef.memberPath,
          ownerFrameId: parentRef.ownerFrameId,
          indices: [...parentRef.indices, idx],
          get: () => {
            const cur = pool.get(parentRef.get());
            const curStr = cur.kind === 'primitive' ? String(cur.value) : str;
            return pool.allocPrimitive(curStr[idx] ?? '\0', 'char');
          },
          set: (charVid: number) => {
            const cur = pool.get(parentRef.get());
            const curStr = cur.kind === 'primitive' ? String(cur.value) : str;
            const curRole = cur.kind === 'primitive' ? cur.role : container.role;
            const cVal = pool.get(charVid);
            const ch = cVal.kind === 'primitive' ? String(cVal.value ?? '')[0] || '\0' : '\0';
            const updated = curStr.slice(0, idx) + ch + curStr.slice(idx + 1);
            parentRef.set(pool.allocPrimitive(updated, 'string', curRole));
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
        const ownerPath = ctx.ownerPath ? [...ctx.ownerPath, field] : [field];
        const qualifiedName = ctx.ownerPath ? ownerPath.join('.') : `this->${field}`;
        return {
          varName: qualifiedName,
          baseName: ctx.ownerPath?.[0] ?? field,
          memberPath: ctx.ownerPath ? [...ctx.ownerPath.slice(1), field] : [field],
          ownerFrameId: ctx.ownerFrameId,
          indices: [],
          get: () => ctx.fields[field],
          set: (newVid: number) => {
            ctx.fields[field] = newVid;
            const activeFrame = callStack[callStack.length - 1];
            if (activeFrame && !ctx.shadowed.has(field)) {
              activeFrame.locals[field] = newVid;
            }
            if (ctx.selfRef && !ctx.isConst) {
              ctx.selfRef.set(pool.allocStruct(ctx.structName, ctx.fields));
            }
            if (ctx.ownerPath && suppressSnapshots === 0) trackVarVid(qualifiedName, newVid);
          },
        };
      }
      const parentRef = resolveLValue(expr.object);
      const parentVid = parentRef.get();
      const parentVal = pool.get(parentVid);

      if (parentVal.kind === 'pair' && (expr.member === 'first' || expr.member === 'second')) {
        const field = expr.member;
        const dotted = parentRef.indices.length === 0 ? `${parentRef.varName}.${field}` : parentRef.varName;
        return {
          varName: dotted,
          baseName: parentRef.baseName,
          memberPath: [...(parentRef.memberPath ?? []), field],
          ownerFrameId: parentRef.ownerFrameId,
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
        const dotted = parentRef.indices.length === 0 ? `${parentRef.varName}.${field}` : parentRef.varName;
        return {
          varName: dotted,
          baseName: parentRef.baseName,
          memberPath: [...(parentRef.memberPath ?? []), field],
          ownerFrameId: parentRef.ownerFrameId,
          indices: parentRef.indices,
          get: () => {
            const st = pool.get(parentRef.get());
            if (st.kind !== 'struct') return parentVal.fields[field];
            return st.fields[field];
          },
          set: (newVid: number) => {
            const nextStructVid = pool.cloneWithStructSet(parentRef.get(), field, newVid);
            parentRef.set(nextStructVid);
            if (parentRef.indices.length === 0 && suppressSnapshots === 0) {
              trackVarVid(dotted, newVid);
            }
          },
        };
      }

      throw { line: expr.line, message: `Unknown member '.${expr.member}' on '${parentRef.varName}'` };
    }

    if (
      expr.kind === 'MethodCallExpr' &&
      (expr.method === 'back' || expr.method === 'front' || expr.method === 'at') &&
      isLValueExpr(expr.object)
    ) {
      const parentRef = resolveLValue(expr.object);
      const container = pool.get(parentRef.get());
      if (container.kind === 'array') {
        const len = getArrayLength(container);
        const idx =
          expr.method === 'front'
            ? 0
            : expr.method === 'back'
            ? len - 1
            : Math.trunc(toNumericVal(pool.get(expectVid(evalExpr(expr.args[0]), expr.line)) as any));
        if (idx < 0 || idx >= len) {
          throw { line: expr.line, message: `Index ${idx} out of bounds for '${parentRef.varName}' (size ${len})` };
        }
        return {
          varName: parentRef.varName,
          baseName: parentRef.baseName,
          memberPath: parentRef.memberPath,
          ownerFrameId: parentRef.ownerFrameId,
          indices: [...parentRef.indices, idx],
          get: () => {
            const cur = pool.get(parentRef.get());
            return cur.kind === 'array' ? getArrayElementAt(cur, idx)! : getArrayElementAt(container, idx)!;
          },
          set: (childVid: number) => {
            parentRef.set(pool.cloneWithArraySet(parentRef.get(), idx, childVid));
          },
        };
      }
      if (container.kind === 'stl_linear') {
        const len = container.elementVids.length;
        const idx =
          expr.method === 'front'
            ? 0
            : expr.method === 'back'
            ? len - 1
            : Math.trunc(toNumericVal(pool.get(expectVid(evalExpr(expr.args[0]), expr.line)) as any));
        if (idx < 0 || idx >= len) {
          throw { line: expr.line, message: `Index ${idx} out of bounds for '${parentRef.varName}' (size ${len})` };
        }
        return {
          varName: parentRef.varName,
          baseName: parentRef.baseName,
          memberPath: parentRef.memberPath,
          ownerFrameId: parentRef.ownerFrameId,
          indices: [...parentRef.indices, idx],
          get: () => {
            const cur = pool.get(parentRef.get());
            return cur.kind === 'stl_linear' ? cur.elementVids[idx] : container.elementVids[idx];
          },
          set: (childVid: number) => {
            const cur = pool.get(parentRef.get());
            if (cur.kind !== 'stl_linear') return;
            const nextElems = [...cur.elementVids];
            nextElems[idx] = childVid;
            parentRef.set(pool.allocStlLinear(cur.container, cur.typeName, nextElems));
          },
        };
      }
    }

    throw { line: expr.line, message: 'Invalid assignment target' };
  };

  const execCinTargets = (
    targets: ExprNode[],
    mutations: MutationRecord[]
  ): { ok: boolean; readLogs: string[] } => {
    const readLogs: string[] = [];
    for (const targetExpr of targets) {
      if (targetExpr.kind === 'Ident' && targetExpr.name === 'ws') {
        while (stdinPos < dynamicStdin.length && /\s/.test(dynamicStdin[stdinPos])) stdinPos++;
        if (stdinPos >= dynamicStdin.length) stdinEof = true;
        continue;
      }
      const ref = resolveLValue(targetExpr);
      const currVid = ref.get();
      const currVal = pool.get(currVid);
      const oldSummary = formatTraceValueShort(pool.toPool(), currVid);
      const typeName = currVal.kind === 'primitive' ? currVal.typeName : 'int';
      const role = currVal.kind === 'primitive' ? currVal.role : inferPrimitiveRole(ref.varName);

      const targetLabel = ref.indices.length > 0 ? `${ref.varName}[${ref.indices.join('][')}]` : ref.varName;
      if (typeof targetExpr.line === 'number') activeLine = targetExpr.line;
      activeReadTarget = targetLabel;
      let readRes: { ok: boolean; value: number | string | boolean | null; hitEof: boolean };
      try {
        readRes = readFromStdinForType(typeName);
      } finally {
        activeReadTarget = undefined;
      }
      if (!readRes.ok || readRes.value === null) {
        if (!readRes.hitEof && (INT_BASE_TYPES.has(typeName) || typeName === 'double' || typeName === 'float')) {
          ref.set(pool.allocPrimitive(0, typeName, role));
        }
        return { ok: false, readLogs };
      }

      const nextVid = pool.allocPrimitive(readRes.value, typeName, role);
      ref.set(nextVid);
      recordRefAccess(ref, 'write', undefined, undefined, nextVid);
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
    let vid = defaultVidForType(typeSpec, role, line);
    const activeRefMap = getActiveRefMap();

    const dimsExprs = decl.arraySizes && decl.arraySizes.length > 0
      ? decl.arraySizes
      : decl.arraySize
      ? [decl.arraySize]
      : [];

    if (typeSpec.isRef && decl.init && decl.init.kind !== 'InitList' && isLValueExpr(decl.init)) {
      const targetRef = resolveLValue(decl.init);
      activeRefMap.set(decl.name, targetRef);
      vid = targetRef.get();
    } else if (dimsExprs.length > 0) {
      const dims = dimsExprs.map((s) => {
        if (!s) return null;
        const szVid = expectVid(evalExpr(s, mutations), line);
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
              elemVids.push(defaultVidForType(typeSpec, 'general', line));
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
      const evalResList = decl.ctorArgs.map((a) => evalExpr(a, mutations));
      if (typeSpec.base === 'vector' || typeSpec.base === 'deque') {
        const elemType = typeSpec.args?.[0] || {
          base: 'int',
          args: [],
          isRef: false,
          isConst: false,
          cppType: 'int',
        };
        let elemVids: number[] | null = null;
        if (
          evalResList.length >= 2 &&
          evalResList[0].kind === 'iterator' &&
          evalResList[1].kind === 'iterator'
        ) {
          const src = pool.get(evalResList[0].ref.get());
          if (src.kind === 'array') {
            const all = readArrayElements(src);
            const s = Math.max(0, evalResList[0].index);
            const e = Math.min(all.length, evalResList[1].index);
            elemVids = all.slice(s, e);
          } else if (src.kind === 'stl_linear') {
            const s = Math.max(0, evalResList[0].index);
            const e = Math.min(src.elementVids.length, evalResList[1].index);
            elemVids = src.elementVids.slice(s, e);
          } else if (src.kind === 'primitive' && src.typeName === 'string') {
            const str = String(src.value);
            const s = Math.max(0, evalResList[0].index);
            const e = Math.min(str.length, evalResList[1].index);
            elemVids = str.slice(s, e).split('').map((ch) => pool.allocPrimitive(ch, 'char'));
          }
        } else if (evalResList.length === 1 && evalResList[0].kind === 'vid') {
          const firstObj = pool.get(evalResList[0].vid);
          if (firstObj.kind === 'array') {
            elemVids = [...readArrayElements(firstObj)];
          } else if (firstObj.kind === 'stl_linear') {
            elemVids = [...firstObj.elementVids];
          }
        }
        if (elemVids === null) {
          const evalArgs = evalResList.map((r) => expectVid(r, line));
          const cntVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
          const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
          const fillVid =
            evalArgs[1] !== undefined
              ? coerceScalarVid(evalArgs[1], elemType.base)
              : defaultVidForType(elemType, 'general', line);
          budget.check(count * 16);
          elemVids = Array.from({ length: count }, () => fillVid);
        }
        vid =
          typeSpec.base === 'deque'
            ? pool.allocStlLinear('deque', typeSpec.cppType, elemVids)
            : pool.allocArray(typeSpec.cppType, elemVids, elemVids.length, is2DArrayType(typeSpec));
      } else {
        const evalArgs = evalResList.map((r) => expectVid(r, line));
        if (typeSpec.base === 'string') {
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
          if (evalArgs.length === 1 && pool.get(evalArgs[0]).kind === 'pair') {
            vid = evalArgs[0];
          } else {
            const fVid = evalArgs[0] !== undefined
              ? (typeSpec.args?.[0] ? coerceScalarVid(evalArgs[0], typeSpec.args[0].base) : evalArgs[0])
              : defaultVidForType(typeSpec.args?.[0], 'general', line);
            const sVid = evalArgs[1] !== undefined
              ? (typeSpec.args?.[1] ? coerceScalarVid(evalArgs[1], typeSpec.args[1].base) : evalArgs[1])
              : defaultVidForType(typeSpec.args?.[1], 'general', line);
            vid = pool.allocPair(typeSpec.cppType, fVid, sVid);
          }
        } else if (structMap.has(typeSpec.base)) {
          const argRefs = decl.ctorArgs.map((a) => (isLValueExpr(a) ? resolveLValue(a) : null));
          if (
            evalArgs.length === 1 &&
            pool.get(evalArgs[0]).kind === 'struct' &&
            (pool.get(evalArgs[0]) as { typeName: string }).typeName === typeSpec.base
          ) {
            vid = evalArgs[0];
          } else {
            vid = constructStructVid(typeSpec.base, evalArgs, line, argRefs);
          }
        } else if (evalArgs.length === 1) {
          const v = pool.get(evalArgs[0]);
          if (v.kind === 'primitive') {
            vid = coerceScalarVid(evalArgs[0], typeSpec.base, role);
          } else {
            vid = evalArgs[0];
          }
        }
      }
    } else if (decl.init) {
      if (decl.init.kind === 'InitList') {
        if (typeSpec.base === 'array') {
          const elemType = typeSpec.args?.[0];
          const sz = typeSpec.sizeArg ?? decl.init.items.length;
          budget.check(sz * 16);
          const elems: number[] = [];
          for (let k = 0; k < sz; k++) {
            const it = decl.init.items[k];
            if (!it) {
              elems.push(defaultVidForType(elemType, 'general', line));
            } else {
              const raw = it.kind === 'InitList'
                ? coerceInitList(it, elemType?.base, elemType, mutations)
                : expectVid(evalExpr(it, mutations), line);
              elems.push(elemType ? coerceScalarVid(raw, elemType.base) : raw);
            }
          }
          vid = pool.allocArray(typeSpec.cppType, elems, sz, elemType?.base === 'array' || elemType?.base === 'vector');
        } else if (typeSpec.base === 'vector' || typeSpec.base === 'auto') {
          const elemType = typeSpec.args?.[0];
          const elems = decl.init.items.map((it) => {
            const raw = it.kind === 'InitList'
              ? coerceInitList(it, elemType?.base, elemType, mutations)
              : expectVid(evalExpr(it, mutations), line);
            return elemType ? coerceScalarVid(raw, elemType.base) : raw;
          });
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
          const framePrefix = callStack.length > 0 ? callStack[callStack.length - 1].frameId : 'global';
          iteratorVars.set(`${framePrefix}:${decl.name}`, {
            ref: evalRes.ref,
            index: evalRes.index,
            isReverse: evalRes.isReverse,
          });
          vid = pool.allocPrimitive(evalRes.index, 'iterator', role);
        } else if (evalRes.kind === 'vid') {
          const v = pool.get(evalRes.vid);
          if (v.kind === 'primitive') {
            vid = coerceScalarVid(evalRes.vid, typeSpec.base, role);
          } else {
            vid = evalRes.vid;
          }
        }
      }
      if (STREAM_TYPES.has(typeSpec.base)) {
        const stVal = pool.get(vid);
        const initText = stVal.kind === 'primitive' ? String(stVal.value ?? '') : '';
        const framePrefix = callStack.length > 0 ? callStack[callStack.length - 1].frameId : 'global';
        streamStates.set(`${framePrefix}:${decl.name}`, {
          text: initText,
          pos: 0,
          eof: false,
          fail: false,
        });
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
    const declVal = pool.get(vid);
    const hasExplicitInit =
      decl.init !== null ||
      (decl.ctorArgs !== null && decl.ctorArgs.length > 0) ||
      decl.arraySize !== null ||
      (decl.arraySizes !== undefined && decl.arraySizes.length > 0);
    if (
      hasExplicitInit &&
      (declVal.kind !== 'primitive' || (declVal.typeName === 'string' && !STREAM_TYPES.has(declVal.typeName)))
    ) {
      const frameId = callStack.length > 0 ? callStack[callStack.length - 1].frameId : 'global';
      recordAccess(decl.name, 'write', frameId);
    }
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

      case 'SizeofExpr': {
        const sizeOfBase = (base: string): number => {
          if (base === 'char' || base === 'bool' || base === 'int8_t' || base === 'uint8_t') return 1;
          if (base === 'short' || base === 'unsigned short' || base === 'int16_t' || base === 'uint16_t') return 2;
          if (base === 'int' || base === 'unsigned int' || base === 'float' || base === 'int32_t' || base === 'uint32_t') return 4;
          if (
            base === 'long' || base === 'long long' || base === 'unsigned long' || base === 'unsigned long long' ||
            base === 'double' || base === 'size_t' || base === 'ssize_t' || base === 'int64_t' || base === 'uint64_t' || base === 'ptrdiff_t'
          ) return 8;
          if (base === 'string') return 32;
          if (base === 'vector') return 24;
          return 8;
        };
        if (expr.targetType) {
          if (expr.targetType.base === 'array' && expr.targetType.sizeArg !== undefined) {
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(expr.targetType.sizeArg * sizeOfBase(expr.targetType.args?.[0]?.base ?? 'int'), 'size_t'),
            };
          }
          return { kind: 'vid', vid: pool.allocPrimitive(sizeOfBase(expr.targetType.base), 'size_t') };
        }
        if (expr.targetExpr) {
          const tVid = expectVid(evalExpr(expr.targetExpr, pendingMutations), expr.line);
          const tv = pool.get(tVid);
          if (tv.kind === 'array' && (tv.typeName.includes('[') || tv.typeName.startsWith('array<'))) {
            const elemBase = tv.typeName.startsWith('array<')
              ? parseCppTypeString(extractInnerElementBase(tv.typeName) ?? 'int').base
              : tv.typeName.slice(0, tv.typeName.indexOf('[')).trim();
            return { kind: 'vid', vid: pool.allocPrimitive(getArrayLength(tv) * sizeOfBase(elemBase), 'size_t') };
          }
          if (tv.kind === 'primitive') {
            return { kind: 'vid', vid: pool.allocPrimitive(sizeOfBase(tv.typeName), 'size_t') };
          }
          return { kind: 'vid', vid: pool.allocPrimitive(8, 'size_t') };
        }
        return { kind: 'vid', vid: pool.allocPrimitive(8, 'size_t') };
      }

      case 'TypeCtorExpr': {
        if (expr.initList) {
          return {
            kind: 'vid',
            vid: coerceInitList(expr.initList, expr.typeSpec.base, expr.typeSpec, pendingMutations),
          };
        }
        const evalResList = expr.args ? expr.args.map((a) => evalExpr(a, pendingMutations)) : [];
        if (expr.typeSpec.base === 'vector' || expr.typeSpec.base === 'deque') {
          const elemType = expr.typeSpec.args?.[0];
          let elemVids: number[] | null = null;
          if (
            evalResList.length >= 2 &&
            evalResList[0].kind === 'iterator' &&
            evalResList[1].kind === 'iterator'
          ) {
            const src = pool.get(evalResList[0].ref.get());
            if (src.kind === 'array') {
              const all = readArrayElements(src);
              elemVids = all.slice(Math.max(0, evalResList[0].index), Math.min(all.length, evalResList[1].index));
            } else if (src.kind === 'stl_linear') {
              elemVids = src.elementVids.slice(
                Math.max(0, evalResList[0].index),
                Math.min(src.elementVids.length, evalResList[1].index)
              );
            }
          } else if (evalResList.length === 1 && evalResList[0].kind === 'vid') {
            const firstObj = pool.get(evalResList[0].vid);
            if (firstObj.kind === 'array') elemVids = [...readArrayElements(firstObj)];
            else if (firstObj.kind === 'stl_linear') elemVids = [...firstObj.elementVids];
          }
          if (elemVids === null) {
            const evalArgs = evalResList.map((r) => expectVid(r, expr.line));
            const cntVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
            const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
            const fillVid =
              evalArgs[1] !== undefined
                ? elemType
                  ? coerceScalarVid(evalArgs[1], elemType.base)
                  : evalArgs[1]
                : defaultVidForType(elemType, 'general', expr.line);
            budget.check(count * 16);
            elemVids = Array.from({ length: count }, () => fillVid);
          }
          return {
            kind: 'vid',
            vid:
              expr.typeSpec.base === 'deque'
                ? pool.allocStlLinear('deque', expr.typeSpec.cppType, elemVids)
                : pool.allocArray(expr.typeSpec.cppType, elemVids, elemVids.length, is2DArrayType(expr.typeSpec)),
          };
        }
        const evalArgs = evalResList.map((r) => expectVid(r, expr.line));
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
        if (STREAM_TYPES.has(expr.typeSpec.base)) {
          const arg0 = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
          const initText = arg0?.kind === 'primitive' ? String(arg0.value ?? '') : '';
          return { kind: 'vid', vid: pool.allocPrimitive(initText, expr.typeSpec.base) };
        }
        if (expr.typeSpec.base === 'pair') {
          if (evalArgs.length === 1 && pool.get(evalArgs[0]).kind === 'pair') {
            return { kind: 'vid', vid: evalArgs[0] };
          }
          const fVid = evalArgs[0] !== undefined
            ? (expr.typeSpec.args?.[0] ? coerceScalarVid(evalArgs[0], expr.typeSpec.args[0].base) : evalArgs[0])
            : defaultVidForType(expr.typeSpec.args?.[0], 'general', expr.line);
          const sVid = evalArgs[1] !== undefined
            ? (expr.typeSpec.args?.[1] ? coerceScalarVid(evalArgs[1], expr.typeSpec.args[1].base) : evalArgs[1])
            : defaultVidForType(expr.typeSpec.args?.[1], 'general', expr.line);
          return {
            kind: 'vid',
            vid: pool.allocPair(expr.typeSpec.cppType, fVid, sVid),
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
        if (expr.typeSpec.base === 'bool' && expr.args && expr.args.length === 1) {
          return { kind: 'vid', vid: pool.allocPrimitive(isTruthyEval(expr.args[0], evalResList[0], expr.line), 'bool') };
        }
        if (evalArgs.length === 1) {
          const v = pool.get(evalArgs[0]);
          if (v.kind === 'primitive') {
            return { kind: 'vid', vid: coerceScalarVid(evalArgs[0], expr.typeSpec.base) };
          }
          return { kind: 'vid', vid: evalArgs[0] };
        }
        return { kind: 'vid', vid: defaultVidForType(expr.typeSpec, 'general', expr.line) };
      }

      case 'Ident': {
        if (expr.name === '__greater_cmp__') return { kind: 'comparator', mode: 'greater' };
        if (expr.name === 'cin') return { kind: 'vid', vid: pool.allocPrimitive(stdinFail ? 0 : 1, 'istream') };
        if (expr.name === 'endl') return { kind: 'vid', vid: pool.allocPrimitive('\n', 'string') };
        if (expr.name === 'flush' || expr.name === 'fixed' || expr.name === 'defaultfloat' || expr.name === 'boolalpha' || expr.name === 'noboolalpha') return { kind: 'vid', vid: pool.allocPrimitive('', 'string') };
        if (expr.name === 'NULL' || expr.name === 'nullptr') return { kind: 'vid', vid: pool.allocPrimitive(0, 'int') };
        if (expr.name === 'INT_MAX') return { kind: 'vid', vid: pool.allocPrimitive(2147483647, 'int') };
        if (expr.name === 'INT_MIN') return { kind: 'vid', vid: pool.allocPrimitive(-2147483648, 'int') };
        if (expr.name === 'LLONG_MAX') return { kind: 'vid', vid: pool.allocPrimitive('9223372036854775807', 'long long') };
        if (expr.name === 'LLONG_MIN') return { kind: 'vid', vid: pool.allocPrimitive('-9223372036854775808', 'long long') };
        const lam = lambdaVars.get(expr.name);
        if (lam) return { kind: 'comparator', mode: 'lambda', lambda: lam.lambda, fnName: expr.name };
        const boundRef = lookupRefBinding(expr.name);
        if (boundRef) {
          const vid = boundRef.get();
          recordRefAccess(boundRef, activeAccessOp, undefined, undefined, vid);
          return { kind: 'vid', vid };
        }
        const found = lookupVar(expr.name);
        if (found) {
          const vid = found.scope[expr.name];
          const val = pool.get(vid);
          if (val?.kind === 'primitive' && val.typeName === 'iterator') {
            const itState = iteratorVars.get(`${found.frameId ?? 'global'}:${expr.name}`);
            if (itState) {
              return { kind: 'iterator', ref: itState.ref, index: itState.index, isReverse: itState.isReverse };
            }
          }
          if (activeAccessOp !== 'read' || val.kind !== 'primitive' || val.typeName === 'string') {
            const ctx = structSelfStack[structSelfStack.length - 1];
            const topFrame = callStack[callStack.length - 1];
            let targetName = expr.name;
            let ownerFrame = found.frameId;
            if (
              ctx &&
              topFrame &&
              found.scope === topFrame.locals &&
              !ctx.shadowed.has(expr.name) &&
              Object.prototype.hasOwnProperty.call(ctx.fields, expr.name)
            ) {
              targetName = ctx.ownerPath ? [...ctx.ownerPath, expr.name].join('.') : expr.name;
              ownerFrame = ctx.ownerFrameId ?? found.frameId;
            }
            const summary = val.kind === 'primitive' ? formatTraceValueShort(pool.toPool(), vid) : undefined;
            recordAccess(targetName, activeAccessOp, ownerFrame, undefined, undefined, summary);
          }
          return { kind: 'vid', vid };
        }
        if (funcMap[expr.name]?.length) return { kind: 'comparator', mode: 'fn', fnName: expr.name };
        throw { line: expr.line, message: `Undeclared variable '${expr.name}'` };
      }

      case 'CinExpr': {
        const res = execCinTargets(expr.targets, pendingMutations);
        return { kind: 'vid', vid: pool.allocPrimitive(res.ok, 'bool') };
      }

      case 'IndexExpr': {
        const ref = resolveLValue(expr);
        const vid = ref.get();
        recordRefAccess(ref, activeAccessOp, undefined, undefined, vid);
        return { kind: 'vid', vid };
      }

      case 'MemberExpr': {
        if (expr.object.kind === 'Ident' && expr.object.name === 'this') {
          const ctx = structSelfStack[structSelfStack.length - 1];
          if (ctx && Object.prototype.hasOwnProperty.call(ctx.fields, expr.member)) {
            const vid = ctx.fields[expr.member];
            const val = pool.get(vid);
            if (activeAccessOp !== 'read' || val.kind !== 'primitive' || val.typeName === 'string') {
              const targetName = ctx.ownerPath ? [...ctx.ownerPath, expr.member].join('.') : expr.member;
              const summary = val.kind === 'primitive' ? formatTraceValueShort(pool.toPool(), vid) : undefined;
              recordAccess(targetName, activeAccessOp, ctx.ownerFrameId, undefined, undefined, summary);
            }
            return { kind: 'vid', vid };
          }
          throw { line: expr.line, message: `Unknown member 'this->${expr.member}'` };
        }
        const parentLVal = isLValueExpr(expr.object) ? resolveLValue(expr.object) : null;
        let r: EvalResult = parentLVal ? { kind: 'vid', vid: parentLVal.get() } : evalExpr(expr.object, pendingMutations);
        if (r.kind === 'vid' && pool.get(r.vid)?.kind === 'primitive' && pool.get(r.vid)?.typeName === 'iterator') {
          r = evalExpr(expr.object, pendingMutations);
        }
        let objVid: number;
        if (r.kind === 'iterator') {
          const container = pool.get(r.ref.get());
          if (container.kind === 'stl_associative') {
            const idx = r.isReverse ? container.entries.length - 1 - r.index : r.index;
            const entry = container.entries[idx];
            if (!entry) throw { line: expr.line, message: 'Dereferenced end() iterator' };
            objVid = entry.valueVid !== undefined
              ? pool.allocPair('pair', entry.keyVid, entry.valueVid)
              : entry.keyVid;
            recordRefAccess(r.ref, activeAccessOp, [...r.ref.indices, idx], undefined, objVid);
          } else if (container.kind === 'array') {
            const len = getArrayLength(container);
            const idx = r.isReverse ? len - 1 - r.index : r.index;
            if (idx < 0 || idx >= len) throw { line: expr.line, message: 'Dereferenced end() iterator' };
            objVid = getArrayElementAt(container, idx)!;
            recordRefAccess(r.ref, activeAccessOp, [...r.ref.indices, idx], undefined, objVid);
          } else {
            throw { line: expr.line, message: 'Cannot dereference iterator' };
          }
        } else {
          objVid = expectVid(r, expr.line);
        }
        const obj = pool.get(objVid);
        if (obj.kind === 'pair') {
          if (expr.member === 'first' || expr.member === 'second') {
            const fieldVid = expr.member === 'first' ? obj.firstVid : obj.secondVid;
            if (parentLVal) {
              const fVal = pool.get(fieldVid);
              if (activeAccessOp !== 'read' || fVal.kind !== 'primitive' || fVal.typeName === 'string') {
                const targetName = parentLVal.indices.length === 0 ? `${formatAccessTarget(parentLVal)}.${expr.member}` : formatAccessTarget(parentLVal);
                recordAccess(targetName, activeAccessOp, parentLVal.ownerFrameId, parentLVal.indices);
              }
            }
            return { kind: 'vid', vid: fieldVid };
          }
        }
        if (obj.kind === 'struct' && Object.prototype.hasOwnProperty.call(obj.fields, expr.member)) {
          const fieldVid = obj.fields[expr.member];
          if (parentLVal) {
            const fVal = pool.get(fieldVid);
            if (activeAccessOp !== 'read' || fVal.kind !== 'primitive' || fVal.typeName === 'string') {
              const targetName = parentLVal.indices.length === 0 ? `${formatAccessTarget(parentLVal)}.${expr.member}` : formatAccessTarget(parentLVal);
              const summary = fVal.kind === 'primitive' ? formatTraceValueShort(pool.toPool(), fieldVid) : undefined;
              recordAccess(targetName, activeAccessOp, parentLVal.ownerFrameId, parentLVal.indices, undefined, summary);
            }
          }
          return { kind: 'vid', vid: fieldVid };
        }
        throw { line: expr.line, message: `Unknown member '.${expr.member}'` };
      }

      case 'UnaryExpr': {
        if (expr.op === '*') {
          const opRes = evalExpr(expr.operand, pendingMutations);
          if (opRes.kind === 'iterator') {
            const container = pool.get(opRes.ref.get());
            if (container.kind === 'array') {
              const len = getArrayLength(container);
              const idx = opRes.isReverse ? len - 1 - opRes.index : opRes.index;
              if (idx >= 0 && idx < len) {
                const vid = getArrayElementAt(container, idx)!;
                recordRefAccess(opRes.ref, activeAccessOp, [...opRes.ref.indices, idx], undefined, vid);
                return { kind: 'vid', vid };
              }
            } else if (container.kind === 'stl_linear') {
              const len = container.elementVids.length;
              const idx = opRes.isReverse ? len - 1 - opRes.index : opRes.index;
              if (idx >= 0 && idx < len) {
                const vid = container.elementVids[idx];
                recordRefAccess(opRes.ref, activeAccessOp, [...opRes.ref.indices, idx], undefined, vid);
                return { kind: 'vid', vid };
              }
            } else if (container.kind === 'primitive' && container.typeName === 'string') {
              const str = String(container.value);
              const idx = opRes.isReverse ? str.length - 1 - opRes.index : opRes.index;
              if (idx >= 0 && idx < str.length) {
                const vid = pool.allocPrimitive(str[idx], 'char');
                recordRefAccess(opRes.ref, activeAccessOp, [...opRes.ref.indices, idx], undefined, vid);
                return { kind: 'vid', vid };
              }
            } else if (container.kind === 'stl_associative') {
              const len = container.entries.length;
              const idx = opRes.isReverse ? len - 1 - opRes.index : opRes.index;
              const entry = container.entries[idx];
              if (entry) {
                const vid = entry.valueVid !== undefined
                  ? pool.allocPair('pair', entry.keyVid, entry.valueVid)
                  : entry.keyVid;
                recordRefAccess(opRes.ref, activeAccessOp, [...opRes.ref.indices, idx], undefined, vid);
                return { kind: 'vid', vid };
              }
            }
            throw { line: expr.line, message: 'Dereferenced end() or out-of-range iterator' };
          }
        }
        if ((expr.op === '++' || expr.op === '--') && expr.operand.kind === 'Ident') {
          const itKey = getIterKey(expr.operand.name);
          const itState = iteratorVars.get(itKey);
          const foundIt = lookupVar(expr.operand.name);
          if (itState && foundIt && pool.get(foundIt.scope[expr.operand.name])?.typeName === 'iterator') {
            const prevIdx = itState.index;
            itState.index += expr.op === '++' ? 1 : -1;
            foundIt.scope[expr.operand.name] = pool.allocPrimitive(itState.index, 'iterator');
            return {
              kind: 'iterator',
              ref: itState.ref,
              index: expr.prefix ? itState.index : prevIdx,
              isReverse: itState.isReverse,
            };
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
          recordRefAccess(ref, 'read', undefined, undefined, currVid);
          recordRefAccess(ref, 'write', undefined, undefined, nextVid);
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
        const opRes = evalExpr(expr.operand, pendingMutations);
        if (expr.op === '!') {
          return { kind: 'vid', vid: pool.allocPrimitive(!isTruthyEval(expr.operand, opRes, expr.line), 'bool') };
        }
        const vVid = expectVid(opRes, expr.line);
        const v = pool.get(vVid);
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
          const lRes0 = evalExpr(expr.left, pendingMutations);
          if (!isTruthyEval(expr.left, lRes0, expr.line)) return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
          const rRes0 = evalExpr(expr.right, pendingMutations);
          return { kind: 'vid', vid: pool.allocPrimitive(isTruthyEval(expr.right, rRes0, expr.line), 'bool') };
        }
        if (expr.op === '||') {
          const lRes0 = evalExpr(expr.left, pendingMutations);
          if (isTruthyEval(expr.left, lRes0, expr.line)) return { kind: 'vid', vid: pool.allocPrimitive(true, 'bool') };
          const rRes0 = evalExpr(expr.right, pendingMutations);
          return { kind: 'vid', vid: pool.allocPrimitive(isTruthyEval(expr.right, rRes0, expr.line), 'bool') };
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
              prevOk = !getStreamStateForRef(streamRef).fail;
            }
          }
          if (streamRef) {
            if (!prevOk) return { kind: 'stream', ref: streamRef, ok: false };
            const st = getStreamStateForRef(streamRef);
            if (expr.right.kind === 'Ident' && expr.right.name === 'ws') {
              while (st.pos < st.text.length && /\s/.test(st.text[st.pos])) st.pos++;
              if (st.pos >= st.text.length) st.eof = true;
              const curStreamVal = pool.get(streamRef.get());
              if (curStreamVal.kind === 'primitive') {
                streamRef.set(pool.allocPrimitive(st.text.slice(st.pos), curStreamVal.typeName, curStreamVal.role));
              }
              return { kind: 'stream', ref: streamRef, ok: !st.fail };
            }
            const targetRef = resolveLValue(expr.right);
            const currVid = targetRef.get();
            const currVal = pool.get(currVid);
            const oldSummary = formatTraceValueShort(pool.toPool(), currVid);
            const tName = currVal.kind === 'primitive' ? currVal.typeName : 'int';
            const tRole = currVal.kind === 'primitive' ? currVal.role : inferPrimitiveRole(targetRef.varName);
            const readRes = readTokenFromBuffer(st.text, st.pos, tName);
            st.pos = readRes.nextPos;
            if (readRes.hitEof || readRes.reachedEnd) st.eof = true;
            if (!readRes.ok || readRes.value === null) {
              st.fail = true;
              if (!readRes.hitEof && (INT_BASE_TYPES.has(tName) || tName === 'double' || tName === 'float')) {
                targetRef.set(pool.allocPrimitive(0, tName, tRole));
              }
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
            const st = getStreamStateForRef(streamRef);
            if (expr.right.kind === 'Ident') {
              if (expr.right.name === 'boolalpha' || expr.right.name === 'noboolalpha') {
                st.boolAlpha = expr.right.name === 'boolalpha';
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
              if (expr.right.name === 'fixed') {
                st.floatFixed = true;
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
              if (expr.right.name === 'defaultfloat') {
                st.floatFixed = false;
                st.floatPrecision = null;
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
              if (expr.right.name === 'flush') {
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
            }
            if (expr.right.kind === 'CallExpr' && expr.right.args.length >= 1) {
              if (expr.right.callee === 'setprecision') {
                const pVid = expectVid(evalExpr(expr.right.args[0], pendingMutations), expr.line);
                const pVal = pool.get(pVid);
                st.floatPrecision = Math.max(0, Math.min(20, pVal.kind === 'primitive' ? Math.trunc(toNumericVal(pVal)) : 6));
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
              if (expr.right.callee === 'setfill') {
                const fVid = expectVid(evalExpr(expr.right.args[0], pendingMutations), expr.line);
                const fVal = pool.get(fVid);
                const ch = fVal.kind === 'primitive' ? String(fVal.value ?? ' ') : ' ';
                st.fillChar = ch.length > 0 ? ch[0] : ' ';
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
              if (expr.right.callee === 'setw') {
                const wVid = expectVid(evalExpr(expr.right.args[0], pendingMutations), expr.line);
                const wVal = pool.get(wVid);
                st.pendingWidth = wVal.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(wVal))) : 0;
                return { kind: 'stream', ref: streamRef, ok: !st.fail };
              }
            }
            const rVid = expectVid(evalExpr(expr.right, pendingMutations), expr.line);
            const rv = pool.get(rVid);
            let chunk = '';
            if (rv.kind === 'primitive') {
              if (rv.typeName === 'bool' && !st.boolAlpha) {
                chunk = String(Number(rv.value));
              } else if ((rv.typeName === 'double' || rv.typeName === 'float') && typeof rv.value === 'number' && Number.isFinite(rv.value)) {
                if (st.floatFixed) {
                  chunk = fixedDecimal(rv.value, st.floatPrecision ?? 6);
                } else if (st.floatPrecision != null) {
                  chunk = Number(rv.value.toPrecision(Math.max(1, st.floatPrecision))).toString();
                } else {
                  chunk = String(rv.value);
                }
              } else {
                chunk = String(rv.value);
              }
            } else if (rv.kind === 'bitset') {
              chunk = rv.bits;
            } else {
              chunk = formatTraceValueShort(pool.toPool(), rVid);
            }
            if (st.pendingWidth && st.pendingWidth > 0) {
              budget.check(st.pendingWidth * 2);
              chunk = chunk.padStart(st.pendingWidth, st.fillChar ?? ' ');
              st.pendingWidth = 0;
            }
            st.text += chunk;
            const curStreamVal = pool.get(streamRef.get());
            if (curStreamVal.kind === 'primitive') {
              streamRef.set(pool.allocPrimitive(st.text.slice(st.pos), curStreamVal.typeName, curStreamVal.role));
            }
            return { kind: 'stream', ref: streamRef, ok: !st.fail };
          }
        }

        const rRes = evalExpr(expr.right, pendingMutations);

        // Iterator arithmetic & comparisons: it + k, it - k, it1 - it2, it1 == it2, etc.
        if (lRes.kind === 'iterator' && rRes.kind === 'iterator') {
          if (expr.op === '-') {
            return { kind: 'vid', vid: pool.allocPrimitive(lRes.index - rRes.index, 'int') };
          }
          if (['==', '!=', '<', '<=', '>', '>='].includes(expr.op)) {
            const diff = lRes.index - rRes.index;
            const b =
              expr.op === '==' ? diff === 0 :
              expr.op === '!=' ? diff !== 0 :
              expr.op === '<' ? diff < 0 :
              expr.op === '<=' ? diff <= 0 :
              expr.op === '>' ? diff > 0 :
              diff >= 0;
            return { kind: 'vid', vid: pool.allocPrimitive(b, 'bool') };
          }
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

        if (l.kind === 'array' && r.kind === 'array' && ['==', '!=', '<', '<=', '>', '>='].includes(expr.op)) {
          const aElems = readArrayElements(l);
          const bElems = readArrayElements(r);
          const minLen = Math.min(aElems.length, bElems.length);
          let cmp = 0;
          for (let i = 0; i < minLen; i++) {
            cmp = compareVids(aElems[i], bElems[i], expr.line);
            if (cmp !== 0) break;
          }
          if (cmp === 0) cmp = aElems.length - bElems.length;
          const b =
            expr.op === '==' ? cmp === 0 :
            expr.op === '!=' ? cmp !== 0 :
            expr.op === '<' ? cmp < 0 :
            expr.op === '<=' ? cmp <= 0 :
            expr.op === '>' ? cmp > 0 :
            cmp >= 0;
          return { kind: 'vid', vid: pool.allocPrimitive(b, 'bool') };
        }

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
        const toBigIntScalar = (pv: { typeName: string; value: number | string | boolean }): bigint => {
          if (pv.typeName === 'char' && typeof pv.value === 'string') {
            return BigInt(pv.value.length > 0 ? pv.value.charCodeAt(0) : 0);
          }
          if (typeof pv.value === 'boolean') return pv.value ? 1n : 0n;
          return integer(pv.value, expr.line);
        };
        if (l.kind === 'primitive' && r.kind === 'primitive' && PROMOTABLE_INT_TYPES.has(lType) && PROMOTABLE_INT_TYPES.has(rType)) {
          const { value: result, type: resType } = integerOperation(expr.op,
            toBigIntScalar(l), lType, toBigIntScalar(r), rType, expr.line);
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
        const cRes = evalExpr(expr.cond, pendingMutations);
        return isTruthyEval(expr.cond, cRes, expr.line)
          ? evalExpr(expr.thenExpr, pendingMutations)
          : evalExpr(expr.elseExpr, pendingMutations);
      }

      case 'AssignExpr': {
        const ref = resolveLValue(expr.left);
        const oldVid = ref.get();
        const oldObj = pool.get(oldVid);
        const oldSummary = formatTraceValueShort(pool.toPool(), oldVid);
        if (expr.op === '=' && expr.right.kind !== 'InitList') {
          const rightEval = evalExpr(expr.right, pendingMutations);
          if (rightEval.kind === 'iterator' && expr.left.kind === 'Ident') {
            const framePrefix = callStack.length > 0 ? callStack[callStack.length - 1].frameId : 'global';
            iteratorVars.set(`${framePrefix}:${expr.left.name}`, {
              ref: rightEval.ref,
              index: rightEval.index,
              isReverse: rightEval.isReverse,
            });
            const nextVid = pool.allocPrimitive(rightEval.index, 'iterator');
            ref.set(nextVid);
            return { kind: 'iterator', ref: rightEval.ref, index: rightEval.index, isReverse: rightEval.isReverse };
          }
          const rhsVid = expectVid(rightEval, expr.line);
          const rhsObj = pool.get(rhsVid);
          const nextVid =
            rhsObj.kind === 'primitive' && oldObj.kind === 'primitive'
              ? coerceScalarVid(rhsVid, oldObj.typeName, oldObj.role)
              : rhsVid;
          ref.set(nextVid);
          if (oldObj.kind === 'primitive' && STREAM_TYPES.has(oldObj.typeName)) {
            const rhsInner =
              expr.right.kind === 'CallExpr' && expr.right.callee === 'move' && expr.right.args.length === 1
                ? expr.right.args[0]
                : expr.right;
            const st = getStreamStateForRef(ref);
            if (isLValueExpr(rhsInner)) {
              const srcRef = resolveLValue(rhsInner);
              const srcVal = pool.get(srcRef.get());
              if (srcVal.kind === 'primitive' && STREAM_TYPES.has(srcVal.typeName)) {
                const srcSt = getStreamStateForRef(srcRef);
                st.text = srcSt.text;
                st.pos = srcSt.pos;
                st.eof = srcSt.eof;
                st.fail = srcSt.fail;
                st.boolAlpha = srcSt.boolAlpha;
                st.floatFixed = srcSt.floatFixed;
                st.floatPrecision = srcSt.floatPrecision;
                st.fillChar = srcSt.fillChar;
                if (expr.right !== rhsInner) {
                  srcSt.text = '';
                  srcSt.pos = 0;
                  srcSt.eof = false;
                  srcSt.fail = false;
                  srcRef.set(pool.allocPrimitive('', srcVal.typeName, srcVal.role));
                }
                ref.set(pool.allocPrimitive(st.text.slice(st.pos), oldObj.typeName, oldObj.role));
              } else {
                const nextObj = pool.get(nextVid);
                st.text = nextObj.kind === 'primitive' ? String(nextObj.value ?? '') : '';
                st.pos = 0;
                st.eof = false;
                st.fail = false;
              }
            } else {
              const nextObj = pool.get(nextVid);
              st.text = nextObj.kind === 'primitive' ? String(nextObj.value ?? '') : '';
              st.pos = 0;
              st.eof = false;
              st.fail = false;
            }
          }
          recordRefAccess(ref, 'write', undefined, undefined, nextVid);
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
        const rhsVid =
          expr.right.kind === 'InitList' && oldObj.kind === 'struct'
            ? coerceInitList(expr.right, oldObj.typeName, undefined, pendingMutations)
            : expr.right.kind === 'InitList' && oldObj.kind === 'pair'
            ? coerceInitList(expr.right, 'pair', undefined, pendingMutations)
            : expr.right.kind === 'InitList' && 'typeName' in oldObj
            ? coerceInitList(expr.right, parseCppTypeString(oldObj.typeName).base, parseCppTypeString(oldObj.typeName), pendingMutations)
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
                   INT_BASE_TYPES.has(oldObj.typeName) && PROMOTABLE_INT_TYPES.has(rhsObj.typeName)) {
          const rhsBig =
            rhsObj.typeName === 'char' && typeof rhsObj.value === 'string'
              ? BigInt(rhsObj.value.length > 0 ? rhsObj.value.charCodeAt(0) : 0)
              : typeof rhsObj.value === 'boolean'
              ? (rhsObj.value ? 1n : 0n)
              : integer(rhsObj.value, expr.line);
          const { value: result, type } = integerOperation(expr.op.slice(0, -1),
            integer(oldObj.value, expr.line), oldObj.typeName, rhsBig, rhsObj.typeName, expr.line);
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
        if (expr.op === '=' && oldObj.kind === 'primitive' && STREAM_TYPES.has(oldObj.typeName)) {
          const nextObj = pool.get(nextVid);
          const nextText = nextObj.kind === 'primitive' ? String(nextObj.value ?? '') : '';
          const st = getStreamStateForRef(ref);
          st.text = nextText;
          st.pos = 0;
          st.eof = false;
          st.fail = false;
        }
        if (expr.op !== '=') {
          recordRefAccess(ref, 'read', undefined, undefined, oldVid);
        }
        recordRefAccess(ref, 'write', undefined, undefined, nextVid);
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
          if (m === 'get') {
            if (expr.args.length === 0) {
              if (interactiveStdin && stdinPos >= dynamicStdin.length) pauseForInput('char');
              if (stdinPos >= dynamicStdin.length) {
                stdinEof = true;
                stdinFail = true;
                return { kind: 'vid', vid: pool.allocPrimitive(-1, 'int') };
              }
              return { kind: 'vid', vid: pool.allocPrimitive(dynamicStdin.charCodeAt(stdinPos++), 'int') };
            }
            const chRef = resolveLValue(expr.args[0]);
            if (interactiveStdin && stdinPos >= dynamicStdin.length) pauseForInput('char');
            if (stdinPos >= dynamicStdin.length) {
              stdinEof = true;
              stdinFail = true;
              return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
            }
            const ch = dynamicStdin[stdinPos++];
            const nextVid = pool.allocPrimitive(ch, 'char');
            chRef.set(nextVid);
            pendingMutations.push({
              path: chRef.varName,
              variableName: chRef.varName,
              indices: chRef.indices,
              action: 'update',
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'vid', vid: pool.allocPrimitive(true, 'bool') };
          }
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
          if (m === 'eof') return { kind: 'vid', vid: pool.allocPrimitive(stdinEof, 'bool') };
          if (m === 'fail') return { kind: 'vid', vid: pool.allocPrimitive(stdinFail, 'bool') };
          if (m === 'bad') return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
          if (m === 'good') return { kind: 'vid', vid: pool.allocPrimitive(!stdinEof && !stdinFail, 'bool') };
          if (m === 'clear') {
            stdinEof = false;
            stdinFail = false;
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'peek') {
            if (stdinPos >= dynamicStdin.length) {
              stdinEof = true;
              return { kind: 'vid', vid: pool.allocPrimitive(-1, 'int') };
            }
            return { kind: 'vid', vid: pool.allocPrimitive(dynamicStdin.charCodeAt(stdinPos), 'int') };
          }
          if (m === 'unget' || m === 'putback') {
            if (stdinPos > 0) stdinPos--;
            stdinEof = false;
            return { kind: 'vid', vid: pool.allocPrimitive(stdinFail ? 0 : 1, 'istream') };
          }
          throw { line: expr.line, message: `Unsupported method '.${m}()' on 'cin'` };
        }

        if (expr.object.kind === 'Ident' && expr.object.name === 'this') {
          const ctx = structSelfStack[structSelfStack.length - 1];
          if (!ctx) throw { line: expr.line, message: `'this' used outside struct method` };
          const argRefs = expr.args.map((a) => (isLValueExpr(a) ? resolveLValue(a) : null));
          const evalArgs = expr.args.map((a) =>
            a.kind === 'InitList'
              ? coerceInitList(a, undefined, undefined, pendingMutations)
              : expectVid(evalExpr(a, pendingMutations), expr.line)
          );
          const method = findStructMethod(ctx.structName, m, evalArgs.length);
          if (!method) {
            throw { line: expr.line, message: `Unsupported method 'this->${m}()' on '${ctx.structName}'` };
          }
          const callerFrame = callStack[callStack.length - 1];
          const thisRef: LValueRef = {
            varName: ctx.ownerPath ? ctx.ownerPath.join('.') : 'this',
            baseName: ctx.ownerPath?.[0] ?? 'this',
            memberPath: ctx.ownerPath?.slice(1),
            ownerFrameId: ctx.ownerFrameId,
            indices: [],
            get: () => pool.allocStruct(ctx.structName, ctx.fields),
            set: (nv) => {
              const st = pool.get(nv);
              if (st.kind === 'struct') {
                Object.assign(ctx.fields, st.fields);
                if (callerFrame) {
                  for (const [k, v] of Object.entries(st.fields)) {
                    if (!ctx.shadowed.has(k)) callerFrame.locals[k] = v;
                  }
                }
                if (ctx.selfRef && !ctx.isConst) {
                  ctx.selfRef.set(pool.allocStruct(ctx.structName, ctx.fields));
                }
              }
            },
          };
          return {
            kind: 'vid',
            vid: callStructMethod(ctx.structName, method, thisRef, thisRef.get(), evalArgs, expr.line, argRefs),
          };
        }

        const ref: LValueRef | null = isLValueExpr(expr.object) ? resolveLValue(expr.object) : null;
        const objVid = ref ? ref.get() : expectVid(evalExpr(expr.object, pendingMutations), expr.line);
        const obj = pool.get(objVid);
        const innerElemBase = 'typeName' in obj ? extractInnerElementBase(obj.typeName) : undefined;
        let innerElemSpec = innerElemBase ? parseCppTypeString(innerElemBase) : undefined;
        if (
          obj.kind === 'stl_associative' &&
          (obj.container === 'map' || obj.container === 'unordered_map') &&
          m === 'insert'
        ) {
          const mapArgs = extractTemplateArgs(obj.typeName).map((t) => parseCppTypeString(t));
          if (mapArgs.length >= 2) {
            innerElemSpec = {
              base: 'pair',
              args: [mapArgs[0], mapArgs[1]],
              isRef: false,
              isConst: false,
              cppType: `pair<${mapArgs[0].cppType}, ${mapArgs[1].cppType}>`,
            };
          }
        }
        const argRefs = expr.args.map((a) => (isLValueExpr(a) ? resolveLValue(a) : null));
        const evalResList = expr.args.map((a) =>
          a.kind === 'InitList'
            ? ({ kind: 'vid', vid: coerceInitList(a, innerElemSpec?.base, innerElemSpec, pendingMutations) } as EvalResult)
            : evalExpr(a, pendingMutations)
        );
        const evalArgs = evalResList.map((r) => (r.kind === 'vid' ? r.vid : pool.allocPrimitive(r.kind === 'iterator' ? r.index : 0, 'int')));
        if (!ref) {
          if (obj.kind === 'primitive' && STREAM_TYPES.has(obj.typeName) && m === 'str' && evalArgs.length === 0) {
            return { kind: 'vid', vid: pool.allocPrimitive(String(obj.value ?? ''), 'string') };
          }
          if (obj.kind === 'struct') {
            const method = findStructMethod(obj.typeName, m, evalArgs.length);
            if (method) {
              return {
                kind: 'vid',
                vid: callStructMethod(obj.typeName, method, null, objVid, evalArgs, expr.line, argRefs),
              };
            }
          }
          throw { line: expr.line, message: `Unsupported method '.${m}()' on temporary expression` };
        }

        if (obj.kind === 'primitive' && STREAM_TYPES.has(obj.typeName)) {
          const st = getStreamStateForRef(ref);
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
          if (m === 'eof') return { kind: 'vid', vid: pool.allocPrimitive(st.eof, 'bool') };
          if (m === 'fail') return { kind: 'vid', vid: pool.allocPrimitive(st.fail, 'bool') };
          if (m === 'bad') return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
          if (m === 'good') return { kind: 'vid', vid: pool.allocPrimitive(!st.eof && !st.fail, 'bool') };
          if (m === 'peek') {
            if (st.pos >= st.text.length) {
              st.eof = true;
              return { kind: 'vid', vid: pool.allocPrimitive(-1, 'int') };
            }
            return { kind: 'vid', vid: pool.allocPrimitive(st.text.charCodeAt(st.pos), 'int') };
          }
          if (m === 'ignore') {
            const count = evalArgs[0] !== undefined ? Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any))) : 1;
            const delim =
              evalArgs[1] !== undefined
                ? String((pool.get(evalArgs[1]) as { value?: unknown })?.value ?? '')[0]
                : undefined;
            let skipped = 0;
            while (skipped < count && st.pos < st.text.length) {
              const ch = st.text[st.pos++];
              skipped++;
              if (delim !== undefined && ch === delim) break;
            }
            if (count > 0 && skipped === 0 && st.pos >= st.text.length) {
              st.eof = true;
            }
            ref.set(pool.allocPrimitive(st.text.slice(st.pos), obj.typeName, obj.role));
            return { kind: 'stream', ref, ok: !st.fail };
          }
          if (m === 'get') {
            if (evalArgs.length === 0) {
              if (st.pos >= st.text.length) {
                st.eof = true;
                st.fail = true;
                return { kind: 'vid', vid: pool.allocPrimitive(-1, 'int') };
              }
              const code = st.text.charCodeAt(st.pos++);
              ref.set(pool.allocPrimitive(st.text.slice(st.pos), obj.typeName, obj.role));
              return { kind: 'vid', vid: pool.allocPrimitive(code, 'int') };
            }
            const chRef = argRefs[0];
            if (!chRef) throw { line: expr.line, message: 'stream.get(ch) requires a char variable' };
            if (st.pos >= st.text.length) {
              st.eof = true;
              st.fail = true;
              return { kind: 'stream', ref, ok: false };
            }
            const ch = st.text[st.pos++];
            const nextVid = pool.allocPrimitive(ch, 'char');
            chRef.set(nextVid);
            ref.set(pool.allocPrimitive(st.text.slice(st.pos), obj.typeName, obj.role));
            pendingMutations.push({
              path: chRef.varName,
              variableName: chRef.varName,
              indices: chRef.indices,
              action: 'update',
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'stream', ref, ok: true };
          }
          if (m === 'unget' || m === 'putback') {
            if (st.pos > 0) st.pos--;
            st.eof = false;
            ref.set(pool.allocPrimitive(st.text.slice(st.pos), obj.typeName, obj.role));
            return { kind: 'stream', ref, ok: !st.fail };
          }
          if (m === 'tellg') {
            return { kind: 'vid', vid: pool.allocPrimitive(st.fail ? -1 : st.pos, 'long long') };
          }
          if (m === 'seekg') {
            const pVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
            const nextPos = pVal?.kind === 'primitive' ? Math.max(0, Math.min(st.text.length, Math.trunc(toNumericVal(pVal)))) : 0;
            st.pos = nextPos;
            st.eof = false;
            ref.set(pool.allocPrimitive(st.text.slice(st.pos), obj.typeName, obj.role));
            return { kind: 'stream', ref, ok: !st.fail };
          }
          if (m === 'swap' && argRefs[0]) {
            const otherRef = argRefs[0];
            const otherSt = getStreamStateForRef(otherRef);
            const tmp = { ...st };
            Object.assign(st, otherSt);
            Object.assign(otherSt, tmp);
            const otherVal = pool.get(otherRef.get());
            ref.set(pool.allocPrimitive(st.text.slice(st.pos), obj.typeName, obj.role));
            if (otherVal.kind === 'primitive') {
              otherRef.set(pool.allocPrimitive(otherSt.text.slice(otherSt.pos), otherVal.typeName, otherVal.role));
            }
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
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
          if (m === 'at') {
            const iVal = pool.get(evalArgs[0]);
            const idx = iVal?.kind === 'primitive' ? Math.trunc(toNumericVal(iVal)) : -1;
            if (idx < 0 || idx >= s.length) throw { line: expr.line, message: `String index ${idx} out of bounds for '${ref.varName}'` };
            return { kind: 'vid', vid: pool.allocPrimitive(s[idx], 'char') };
          }
          if (m === 'c_str' || m === 'data') return { kind: 'vid', vid: pool.allocPrimitive(s, 'string') };
          if (m === 'clear') {
            ref.set(pool.allocPrimitive('', 'string', obj.role));
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'find') {
            const sub = String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            const from = evalArgs[1] !== undefined ? Math.trunc(toNumericVal(pool.get(evalArgs[1]) as any)) : 0;
            return { kind: 'vid', vid: pool.allocPrimitive(s.indexOf(sub, from), 'int') };
          }
          if (m === 'rfind') {
            const sub = String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            const from = evalArgs[1] !== undefined ? Math.trunc(toNumericVal(pool.get(evalArgs[1]) as any)) : s.length;
            return { kind: 'vid', vid: pool.allocPrimitive(s.lastIndexOf(sub, from), 'int') };
          }
          if (m === 'compare') {
            const other = String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            return { kind: 'vid', vid: pool.allocPrimitive(s === other ? 0 : s < other ? -1 : 1, 'int') };
          }
          if (m === 'starts_with') {
            const sub = String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            return { kind: 'vid', vid: pool.allocPrimitive(s.startsWith(sub), 'bool') };
          }
          if (m === 'ends_with') {
            const sub = String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            return { kind: 'vid', vid: pool.allocPrimitive(s.endsWith(sub), 'bool') };
          }
          if (m === 'append') {
            const extra = evalArgs.length >= 2
              ? (String((pool.get(evalArgs[1]) as { value?: unknown })?.value ?? '')[0] ?? '').repeat(Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any))))
              : String((pool.get(evalArgs[0]) as { value?: unknown })?.value ?? '');
            const nextVid = pool.allocPrimitive(s + extra, 'string', obj.role);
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
          if (m === 'resize') {
            const n = Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any)));
            const padCh = evalArgs[1] !== undefined ? String((pool.get(evalArgs[1]) as { value?: unknown })?.value ?? '\0')[0] ?? '\0' : '\0';
            budget.check(n * 2);
            const nextStr = n <= s.length ? s.slice(0, n) : s + padCh.repeat(n - s.length);
            const nextVid = pool.allocPrimitive(nextStr, 'string', obj.role);
            ref.set(nextVid);
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'erase') {
            let nextStr: string;
            if (evalResList[0]?.kind === 'iterator') {
              const startIdx = Math.max(0, Math.min(s.length, evalResList[0].index));
              const endIdx = evalResList[1]?.kind === 'iterator'
                ? Math.max(startIdx, Math.min(s.length, evalResList[1].index))
                : Math.min(s.length, startIdx + 1);
              nextStr = s.slice(0, startIdx) + s.slice(endIdx);
              ref.set(pool.allocPrimitive(nextStr, 'string', obj.role));
              return { kind: 'iterator', ref, index: startIdx };
            }
            const pos = evalArgs[0] !== undefined ? Math.max(0, Math.min(s.length, Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any)))) : 0;
            const len = evalArgs[1] !== undefined ? Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[1]) as any))) : s.length - pos;
            nextStr = s.slice(0, pos) + s.slice(pos + len);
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
          if (m === 'replace' && evalArgs.length >= 3) {
            const pos = Math.max(0, Math.min(s.length, Math.trunc(toNumericVal(pool.get(evalArgs[0]) as any))));
            const len = Math.max(0, Math.trunc(toNumericVal(pool.get(evalArgs[1]) as any)));
            const rep = String((pool.get(evalArgs[2]) as { value?: unknown })?.value ?? '');
            const nextStr = s.slice(0, pos) + rep + s.slice(pos + len);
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
            const a0 = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : null;
            const start = a0?.kind === 'primitive' ? Math.max(0, Math.min(s.length, Math.trunc(toNumericVal(a0)))) : 0;
            const a1 = evalArgs[1] !== undefined ? pool.get(evalArgs[1]) : null;
            const len = a1?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(a1))) : s.length - start;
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
          if (m === 'back') {
            if (objLen === 0) throw { line: expr.line, message: `Called .back() on empty vector '${ref.varName}'` };
            const vid = getArrayElementAt(obj, objLen - 1)!;
            recordRefAccess(ref, activeAccessOp, [...ref.indices, objLen - 1], undefined, vid);
            return { kind: 'vid', vid };
          }
          if (m === 'front') {
            if (objLen === 0) throw { line: expr.line, message: `Called .front() on empty vector '${ref.varName}'` };
            const vid = getArrayElementAt(obj, 0)!;
            recordRefAccess(ref, activeAccessOp, [...ref.indices, 0], undefined, vid);
            return { kind: 'vid', vid };
          }
          if (m === 'at') {
            const iVal = pool.get(evalArgs[0]);
            const idx = iVal?.kind === 'primitive' ? Math.trunc(toNumericVal(iVal)) : -1;
            if (idx < 0 || idx >= objLen) {
              throw { line: expr.line, message: `Index ${idx} out of bounds for '${ref.varName}' (size ${objLen})` };
            }
            const vid = getArrayElementAt(obj, idx)!;
            recordRefAccess(ref, activeAccessOp, [...ref.indices, idx], undefined, vid);
            return { kind: 'vid', vid };
          }
          if (m === 'push_back' || m === 'emplace_back') {
            let itemVid: number;
            const elemBase = innerElemSpec?.base;
            if (m === 'emplace_back' && elemBase && structMap.has(elemBase)) {
              const firstVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : undefined;
              itemVid =
                evalArgs.length === 1 && firstVal?.kind === 'struct' && firstVal.typeName === elemBase
                  ? evalArgs[0]
                  : constructStructVid(elemBase, evalArgs, expr.line, argRefs);
            } else if (m === 'emplace_back' && evalArgs.length === 2 && elemBase === 'pair') {
              itemVid = pool.allocPair(innerElemSpec?.cppType || 'pair<auto, auto>', evalArgs[0], evalArgs[1]);
            } else if (m === 'emplace_back' && evalArgs.length === 0 && innerElemSpec) {
              itemVid = defaultVidForType(innerElemSpec, 'general', expr.line);
            } else if (m === 'emplace_back' && evalArgs.length === 2) {
              itemVid = pool.allocPair('pair<auto, auto>', evalArgs[0], evalArgs[1]);
            } else {
              const raw = evalArgs[0] ?? (innerElemSpec ? defaultVidForType(innerElemSpec, 'general', expr.line) : pool.allocPrimitive(0, 'int'));
              itemVid = innerElemSpec ? coerceScalarVid(raw, innerElemSpec.base) : raw;
            }
            const nextVid = pool.cloneWithArrayPush(objVid, itemVid);
            ref.set(nextVid);
            recordRefAccess(ref, 'write', [...ref.indices, objLen], undefined, itemVid);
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
            if (objLen === 0) throw { line: expr.line, message: `Called .pop_back() on empty vector '${ref.varName}'` };
            const poppedVid = getArrayElementAt(obj, objLen - 1);
            const nextVid = pool.cloneWithArrayPop(objVid);
            ref.set(nextVid);
            recordRefAccess(ref, 'write', [...ref.indices, objLen - 1]);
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
            recordRefAccess(ref, 'write');
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'update',
              newSummary: 'clear()',
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'insert' && evalResList.length >= 2 && evalResList[0].kind === 'iterator') {
            const pos = Math.max(0, Math.min(objLen, evalResList[0].index));
            const allElems = [...readArrayElements(obj)];
            if (evalResList.length === 3 && evalResList[1].kind === 'iterator' && evalResList[2].kind === 'iterator') {
              const src = pool.get(evalResList[1].ref.get());
              if (src.kind === 'array') {
                const srcElems = readArrayElements(src).slice(
                  Math.max(0, evalResList[1].index),
                  Math.min(getArrayLength(src), evalResList[2].index)
                );
                allElems.splice(pos, 0, ...srcElems);
              }
            } else {
              const rawVal = evalArgs[1];
              const insVid = innerElemSpec ? coerceScalarVid(rawVal, innerElemSpec.base) : rawVal;
              allElems.splice(pos, 0, insVid);
            }
            const nextVid = pool.allocArray(obj.typeName, allElems, Math.max(allElems.length, obj.capacity), obj.is2D);
            ref.set(nextVid);
            recordRefAccess(ref, 'write', [...ref.indices, pos]);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [...ref.indices, pos],
              action: 'insert',
              newSummary: `insert(pos=${pos})`,
            });
            return { kind: 'iterator', ref, index: pos };
          }
          if (m === 'erase' && evalResList.length >= 1 && evalResList[0].kind === 'iterator') {
            // Argument evaluation may have mutated this vector (e.g. erase(unique(v.begin(), v.end()), v.end())).
            const latest = pool.get(ref.get());
            const curObj = latest.kind === 'array' ? latest : obj;
            const allElems = [...readArrayElements(curObj)];
            const s = Math.max(0, Math.min(allElems.length, evalResList[0].index));
            const e = evalResList[1]?.kind === 'iterator'
              ? Math.max(s, Math.min(allElems.length, evalResList[1].index))
              : Math.min(allElems.length, s + 1);
            allElems.splice(s, e - s);
            const nextVid = pool.allocArray(curObj.typeName, allElems, curObj.capacity, curObj.is2D);
            ref.set(nextVid);
            recordRefAccess(ref, 'write', [...ref.indices, s], e > s ? [s, e - 1] : undefined);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [...ref.indices, s],
              action: 'erase',
              newSummary: `erase(${s})`,
            });
            return { kind: 'iterator', ref, index: s };
          }
          if (m === 'swap' && argRefs[0]) {
            const otherVid = argRefs[0].get();
            argRefs[0].set(objVid);
            ref.set(otherVid);
            recordRefAccess(ref, 'write');
            recordRefAccess(argRefs[0], 'write');
            pendingMutations.push({
              path: `${ref.varName}<->${argRefs[0].varName}`,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'swap',
              newSummary: 'swapped',
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'resize' || m === 'assign') {
            if (m === 'assign' && expr.args[0]?.kind === 'InitList') {
              const coercedVid = coerceInitList(expr.args[0], 'vector', parseCppTypeString(obj.typeName), pendingMutations);
              const coercedObj = pool.get(coercedVid);
              const elems = coercedObj.kind === 'array' ? readArrayElements(coercedObj) : [];
              ref.set(pool.allocArray(obj.typeName, elems, Math.max(elems.length, obj.capacity), obj.is2D));
              recordRefAccess(ref, 'write', ref.indices, elems.length > 0 ? [0, elems.length - 1] : undefined);
              pendingMutations.push({
                path: ref.varName,
                variableName: ref.varName,
                indices: ref.indices,
                action: 'update',
                newSummary: `assign(${elems.length})`,
              });
              return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
            }
            if (m === 'assign' && evalResList.length >= 2 && evalResList[0].kind === 'iterator' && evalResList[1].kind === 'iterator') {
              const src = pool.get(evalResList[0].ref.get());
              let nextElems: number[] = [];
              if (src.kind === 'array') {
                const all = readArrayElements(src);
                nextElems = all.slice(Math.max(0, evalResList[0].index), Math.min(all.length, evalResList[1].index));
              } else if (src.kind === 'stl_linear') {
                nextElems = src.elementVids.slice(
                  Math.max(0, evalResList[0].index),
                  Math.min(src.elementVids.length, evalResList[1].index)
                );
              }
              ref.set(pool.allocArray(obj.typeName, nextElems, Math.max(nextElems.length, obj.capacity), obj.is2D));
              recordRefAccess(ref, 'write', ref.indices, nextElems.length > 0 ? [0, nextElems.length - 1] : undefined);
              pendingMutations.push({
                path: ref.varName,
                variableName: ref.varName,
                indices: ref.indices,
                action: 'update',
                newSummary: `assign(${nextElems.length})`,
              });
              return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
            }
            const szVal = pool.get(evalArgs[0]);
            const sz = szVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(szVal))) : 0;
            const fillVid =
              evalArgs[1] !== undefined
                ? innerElemSpec
                  ? coerceScalarVid(evalArgs[1], innerElemSpec.base)
                  : evalArgs[1]
                : innerElemSpec
                ? defaultVidForType(innerElemSpec, 'general', expr.line)
                : pool.allocPrimitive(0, 'int');
            budget.check(sz * 16);
            const nextElems = Array.from({ length: sz }, (_, i) =>
              m === 'resize' && i < objLen ? getArrayElementAt(obj, i)! : fillVid
            );
            ref.set(pool.allocArray(obj.typeName, nextElems, Math.max(sz, obj.capacity), obj.is2D));
            recordRefAccess(ref, 'write', ref.indices, sz > 0 ? [0, sz - 1] : undefined);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'update',
              newSummary: `${m}(${sz})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'fill' && evalArgs.length >= 1) {
            const fillVid = innerElemSpec ? coerceScalarVid(evalArgs[0], innerElemSpec.base) : evalArgs[0];
            const nextElems = Array.from({ length: objLen }, () => fillVid);
            ref.set(pool.allocArray(obj.typeName, nextElems, obj.capacity, obj.is2D));
            recordRefAccess(ref, 'write', ref.indices, objLen > 0 ? [0, objLen - 1] : undefined);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: ref.indices,
              action: 'update',
              newSummary: `fill(${formatTraceValueShort(pool.toPool(), fillVid)})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
        }

        if (obj.kind === 'stl_linear') {
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.elementVids.length, 'size_t') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.elementVids.length === 0, 'bool') };
          if (obj.container === 'deque') {
            if (m === 'begin') return { kind: 'iterator', ref, index: 0 };
            if (m === 'end') return { kind: 'iterator', ref, index: obj.elementVids.length };
            if (m === 'rbegin') return { kind: 'iterator', ref, index: 0, isReverse: true };
            if (m === 'rend') return { kind: 'iterator', ref, index: obj.elementVids.length, isReverse: true };
            if (m === 'at') {
              const iVal = pool.get(evalArgs[0]);
              const idx = iVal?.kind === 'primitive' ? Math.trunc(toNumericVal(iVal)) : -1;
              if (idx < 0 || idx >= obj.elementVids.length) {
                throw { line: expr.line, message: `Index ${idx} out of bounds for deque '${ref.varName}'` };
              }
              return { kind: 'vid', vid: obj.elementVids[idx] };
            }
            if (m === 'clear') {
              ref.set(pool.allocStlLinear(obj.container, obj.typeName, []));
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
              const sz = szVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(szVal))) : 0;
              const fillVid =
                evalArgs[1] !== undefined
                  ? innerElemSpec ? coerceScalarVid(evalArgs[1], innerElemSpec.base) : evalArgs[1]
                  : innerElemSpec ? defaultVidForType(innerElemSpec, 'general', expr.line) : pool.allocPrimitive(0, 'int');
              budget.check(sz * 16);
              const nextElems = Array.from({ length: sz }, (_, i) =>
                m === 'resize' && i < obj.elementVids.length ? obj.elementVids[i] : fillVid
              );
              ref.set(pool.allocStlLinear(obj.container, obj.typeName, nextElems));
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
          if (m === 'top' || m === 'back') {
            if (obj.elementVids.length === 0) {
              throw { line: expr.line, message: `Called .${m}() on empty ${obj.container} '${ref.varName}'` };
            }
            const idx = obj.elementVids.length - 1;
            const vid = obj.elementVids[idx];
            recordRefAccess(ref, activeAccessOp, [...ref.indices, idx], undefined, vid);
            return { kind: 'vid', vid };
          }
          if (m === 'front') {
            if (obj.elementVids.length === 0) {
              throw { line: expr.line, message: `Called .front() on empty ${obj.container} '${ref.varName}'` };
            }
            const vid = obj.elementVids[0];
            recordRefAccess(ref, activeAccessOp, [...ref.indices, 0], undefined, vid);
            return { kind: 'vid', vid };
          }
          if (m === 'push' || m === 'push_back' || m === 'emplace' || m === 'emplace_back') {
            const elemBase = innerElemSpec?.base;
            let itemVid: number;
            if ((m === 'emplace' || m === 'emplace_back') && elemBase && structMap.has(elemBase)) {
              const firstVal = evalArgs[0] !== undefined ? pool.get(evalArgs[0]) : undefined;
              itemVid =
                evalArgs.length === 1 && firstVal?.kind === 'struct' && firstVal.typeName === elemBase
                  ? evalArgs[0]
                  : constructStructVid(elemBase, evalArgs, expr.line, argRefs);
            } else {
              itemVid = evalArgs.length === 2 ? pool.allocPair('pair', evalArgs[0], evalArgs[1]) : evalArgs[0];
            }
            const nextElems = [...obj.elementVids, itemVid];
            ref.set(pool.allocStlLinear(obj.container, obj.typeName, nextElems));
            recordRefAccess(ref, 'write', [...ref.indices, nextElems.length - 1], undefined, itemVid);
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [nextElems.length - 1],
              action: 'push',
              newSummary: `push(${formatTraceValueShort(pool.toPool(), itemVid)})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'push_front' || m === 'emplace_front') {
            const itemVid = evalArgs.length === 2 ? pool.allocPair('pair', evalArgs[0], evalArgs[1]) : evalArgs[0];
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
            const poppedIdx = isFront ? 0 : obj.elementVids.length - 1;
            const poppedVid = obj.elementVids[poppedIdx];
            const nextElems = isFront ? obj.elementVids.slice(1) : obj.elementVids.slice(0, -1);
            ref.set(pool.allocStlLinear(obj.container, obj.typeName, nextElems));
            recordRefAccess(ref, 'write', [...ref.indices, poppedIdx]);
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
            recordRefAccess(ref, activeAccessOp, [0], undefined, obj.heapNodeVids[0]);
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
            recordRefAccess(ref, 'write', [0], undefined, itemVid);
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
            recordRefAccess(ref, 'write', [0]);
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
          const isMapLike = obj.container === 'map' || obj.container === 'unordered_map';
          if (m === 'size') return { kind: 'vid', vid: pool.allocPrimitive(obj.entries.length, 'size_t') };
          if (m === 'empty') return { kind: 'vid', vid: pool.allocPrimitive(obj.entries.length === 0, 'bool') };
          if (m === 'begin') return { kind: 'iterator', ref, index: 0 };
          if (m === 'end') return { kind: 'iterator', ref, index: obj.entries.length };
          if (m === 'rbegin') return { kind: 'iterator', ref, index: 0, isReverse: true };
          if (m === 'rend') return { kind: 'iterator', ref, index: obj.entries.length, isReverse: true };
          if (m === 'clear') {
            ref.set(pool.allocStlAssociative(obj.container, obj.typeName, []));
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'update',
              newSummary: 'clear()',
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (m === 'count' || m === 'contains') {
            const kStr = formatTraceValueShort(pool.toPool(), evalArgs[0]);
            const cnt = obj.entries.filter(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
            ).length;
            return { kind: 'vid', vid: pool.allocPrimitive(m === 'contains' ? cnt > 0 : cnt, m === 'contains' ? 'bool' : 'int') };
          }
          if (m === 'find') {
            const kStr = formatTraceValueShort(pool.toPool(), evalArgs[0]);
            const idx = obj.entries.findIndex(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
            );
            return { kind: 'iterator', ref, index: idx >= 0 ? idx : obj.entries.length };
          }
          if (m === 'at') {
            const kStr = formatTraceValueShort(pool.toPool(), evalArgs[0]);
            const entry = obj.entries.find(
              (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
            );
            if (!entry || entry.valueVid === undefined) {
              throw { line: expr.line, message: `Key ${kStr} not found in '${ref.varName}'` };
            }
            return { kind: 'vid', vid: entry.valueVid };
          }
          if (m === 'lower_bound' || m === 'upper_bound') {
            let lo = 0;
            let hi = obj.entries.length;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              const cmp = compareVids(obj.entries[mid].keyVid, evalArgs[0], expr.line);
              if (m === 'lower_bound' ? cmp < 0 : cmp <= 0) lo = mid + 1;
              else hi = mid;
            }
            return { kind: 'iterator', ref, index: lo };
          }
          if (m === 'insert' || m === 'emplace') {
            let keyVid = evalArgs[0];
            let valueVid: number | undefined;
            if (isMapLike) {
              if (m === 'emplace' && evalArgs.length >= 2) {
                keyVid = evalArgs[0];
                valueVid = evalArgs[1];
              } else {
                const arg0 = pool.get(evalArgs[0]);
                if (arg0.kind === 'pair') {
                  keyVid = arg0.firstVid;
                  valueVid = arg0.secondVid;
                } else {
                  valueVid = defaultVidForMapValue(obj.typeName, expr.line);
                }
              }
            }
            const kStr = formatTraceValueShort(pool.toPool(), keyVid);
            const nextEntries = obj.entries.map((e) => ({ ...e }));
            if (
              obj.container === 'multiset' ||
              !nextEntries.some((e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr)
            ) {
              nextEntries.push(valueVid !== undefined ? { keyVid, valueVid } : { keyVid });
              if (!obj.container.startsWith('unordered_')) {
                nextEntries.sort((a, b) => compareVids(a.keyVid, b.keyVid));
              }
            }
            ref.set(pool.allocStlAssociative(obj.container, obj.typeName, nextEntries));
            recordRefAccess(ref, 'write');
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
            let nextEntries: Array<{ keyVid: number; valueVid?: number }>;
            let summaryLabel = '';
            if (evalResList[0]?.kind === 'iterator') {
              const itIdx = evalResList[0].index;
              nextEntries = obj.entries.filter((_, i) => i !== itIdx);
              summaryLabel = `erase(it=${itIdx})`;
            } else {
              const kStr = formatTraceValueShort(pool.toPool(), evalArgs[0]);
              if (obj.container === 'multiset') {
                nextEntries = obj.entries.filter(
                  (e) => formatTraceValueShort(pool.toPool(), e.keyVid) !== kStr
                );
              } else {
                const idx = obj.entries.findIndex(
                  (e) => formatTraceValueShort(pool.toPool(), e.keyVid) === kStr
                );
                nextEntries = obj.entries.filter((_, i) => i !== idx);
              }
              summaryLabel = `erase(${kStr})`;
            }
            ref.set(pool.allocStlAssociative(obj.container, obj.typeName, nextEntries));
            recordRefAccess(ref, 'write');
            pendingMutations.push({
              path: ref.varName,
              variableName: ref.varName,
              indices: [],
              action: 'erase',
              newSummary: summaryLabel,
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
            const bitRes = pos >= 0 && pos < obj.width ? obj.bits[pos] === '1' : false;
            recordRefAccess(ref, activeAccessOp, idx >= 0 ? [idx] : []);
            return { kind: 'vid', vid: pool.allocPrimitive(bitRes, 'bool') };
          }
          if (m === 'set' || m === 'reset' || m === 'flip') {
            let nextBits: string;
            let bitIdx: number | undefined;
            if (evalArgs.length === 0) {
              if (m === 'set') nextBits = '1'.repeat(obj.width);
              else if (m === 'reset') nextBits = '0'.repeat(obj.width);
              else nextBits = obj.bits.split('').map((b) => (b === '1' ? '0' : '1')).join('');
            } else {
              const iVal = pool.get(evalArgs[0]);
              const idx = iVal.kind === 'primitive' ? Math.trunc(Number(iVal.value)) : 0;
              bitIdx = idx;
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
            recordRefAccess(ref, 'write', bitIdx !== undefined ? [bitIdx] : []);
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
              vid: callStructMethod(obj.typeName, method, ref, objVid, evalArgs, expr.line, argRefs),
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
              stdinFail = true;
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

          if (isLValueExpr(streamExpr)) {
            const sRef = resolveLValue(streamExpr);
            const st = getStreamStateForRef(sRef);
            if (st.pos >= st.text.length) {
              st.eof = true;
              st.fail = true;
              targetRef.set(pool.allocPrimitive('', 'string', role));
              return { kind: 'stream', ref: sRef, ok: false };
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
            const curStreamVal = pool.get(sRef.get());
            if (curStreamVal.kind === 'primitive') {
              sRef.set(pool.allocPrimitive(st.text.slice(st.pos), curStreamVal.typeName, curStreamVal.role));
            }
            pendingMutations.push({
              path: targetRef.varName,
              variableName: targetRef.varName,
              indices: targetRef.indices,
              action: 'update',
              oldSummary,
              newSummary: formatTraceValueShort(pool.toPool(), nextVid),
            });
            return { kind: 'stream', ref: sRef, ok: true };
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
          const argRefs = expr.args.map((a, idx) =>
            directLambda.lambda.params[idx]?.typeSpec.isRef && isLValueExpr(a) ? resolveLValue(a) : null
          );
          const prevAliases = boundAliases.map((b) => [b.paramName, lambdaVars.get(b.paramName)] as const);
          for (const b of boundAliases) lambdaVars.set(b.paramName, b.entry);
          try {
            return {
              kind: 'vid',
              vid: callLambda(directLambda.lambda, argVids, expr.line, directLambda.capturedFrameIdx, name, argRefs),
            };
          } finally {
            for (const [k, prev] of prevAliases) {
              if (prev) lambdaVars.set(k, prev);
              else lambdaVars.delete(k);
            }
          }
        }

        if (name === 'move' && evalRes.length === 1) {
          return evalRes[0];
        }

        if ((name === 'sort' || name === 'stable_sort') && evalRes.length >= 2) {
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
              const fn = findFunction(cmpArg.fnName, 2);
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
          recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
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
          recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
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

        if (name === 'fill' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const valVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'fill() expects iterators' };
          }
          const container = pool.get(beginIt.ref.get());
          if (container.kind === 'array') {
            const allElems = [...readArrayElements(container)];
            const s = Math.max(0, beginIt.index);
            const e = Math.min(allElems.length, endIt.index);
            const elemBase = extractInnerElementBase(container.typeName);
            const coerced = elemBase ? coerceScalarVid(valVid, parseCppTypeString(elemBase).base) : valVid;
            for (let i = s; i < e; i++) allElems[i] = coerced;
            const nextVid = pool.allocArray(container.typeName, allElems, container.capacity, container.is2D);
            beginIt.ref.set(nextVid);
            recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
            pendingMutations.push({
              path: beginIt.ref.varName,
              variableName: beginIt.ref.varName,
              indices: beginIt.ref.indices,
              action: 'update',
              newSummary: `fill(${s}..${e})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          if (container.kind === 'primitive' && container.typeName === 'string') {
            const str = String(container.value);
            const s = Math.max(0, beginIt.index);
            const e = Math.min(str.length, endIt.index);
            const chVal = pool.get(valVid);
            const ch = chVal.kind === 'primitive' ? String(chVal.value ?? '')[0] ?? '\0' : '\0';
            const nextStr = str.slice(0, s) + ch.repeat(Math.max(0, e - s)) + str.slice(e);
            const nextVid = pool.allocPrimitive(nextStr, 'string', container.role);
            beginIt.ref.set(nextVid);
            pendingMutations.push({
              path: beginIt.ref.varName,
              variableName: beginIt.ref.varName,
              indices: beginIt.ref.indices,
              action: 'update',
              newSummary: `fill(${s}..${e})`,
            });
            return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
          }
          throw { line: expr.line, message: 'fill() target must be a vector, array, or string' };
        }

        if (name === 'fill_n' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const countVid = expectVid(evalRes[1], expr.line);
          const valVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'fill_n() expects an iterator' };
          }
          const cntVal = pool.get(countVid);
          const count = cntVal.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
          const container = pool.get(beginIt.ref.get());
          if (container.kind === 'array') {
            const allElems = [...readArrayElements(container)];
            const s = Math.max(0, beginIt.index);
            const e = Math.min(allElems.length, s + count);
            const elemBase = extractInnerElementBase(container.typeName);
            const coerced = elemBase ? coerceScalarVid(valVid, parseCppTypeString(elemBase).base) : valVid;
            for (let i = s; i < e; i++) allElems[i] = coerced;
            beginIt.ref.set(pool.allocArray(container.typeName, allElems, container.capacity, container.is2D));
            recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
            pendingMutations.push({
              path: beginIt.ref.varName,
              variableName: beginIt.ref.varName,
              indices: beginIt.ref.indices,
              action: 'update',
              newSummary: `fill_n(${count})`,
            });
            return { kind: 'iterator', ref: beginIt.ref, index: e };
          }
        }

        if (name === 'iota' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const startVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'iota() expects iterators' };
          }
          const container = pool.get(beginIt.ref.get());
          if (container.kind !== 'array') throw { line: expr.line, message: 'iota() expects array/vector' };
          const allElems = [...readArrayElements(container)];
          const s = Math.max(0, beginIt.index);
          const e = Math.min(allElems.length, endIt.index);
          const elemBase = extractInnerElementBase(container.typeName);
          const targetBase = elemBase ? parseCppTypeString(elemBase).base : 'int';
          const startVal = pool.get(startVid);
          let cur = startVal.kind === 'primitive' ? integer(startVal.value, expr.line) : 0n;
          for (let i = s; i < e; i++) {
            allElems[i] = pool.allocPrimitive(exact(cur), targetBase);
            cur += 1n;
          }
          beginIt.ref.set(pool.allocArray(container.typeName, allElems, container.capacity, container.is2D));
          recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
          pendingMutations.push({
            path: beginIt.ref.varName,
            variableName: beginIt.ref.varName,
            indices: beginIt.ref.indices,
            action: 'update',
            newSummary: `iota(${s}..${e})`,
          });
          return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
        }

        if (name === 'accumulate' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const initVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'accumulate() expects iterators' };
          }
          const container = pool.get(beginIt.ref.get());
          if (container.kind !== 'array') throw { line: expr.line, message: 'accumulate() expects array/vector' };
          const elems = readArrayElements(container);
          const s = Math.max(0, beginIt.index);
          const e = Math.min(elems.length, endIt.index);
          const initVal = pool.get(initVid);
          const initType = initVal.kind === 'primitive' ? initVal.typeName : 'int';
          recordRefAccess(beginIt.ref, activeAccessOp, beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
          if (initVal.kind === 'primitive' && INT_BASE_TYPES.has(initType)) {
            let acc = integer(initVal.value, expr.line);
            for (let i = s; i < e; i++) {
              const ev = pool.get(elems[i]);
              if (ev.kind === 'primitive') acc += BigInt(Math.trunc(toNumericVal(ev)));
            }
            const res = options.strictIntOverflow || isUnsigned(initType) ? wrapIntegerType(acc, initType) : acc;
            return { kind: 'vid', vid: pool.allocPrimitive(exact(res), initType) };
          }
          let acc = initVal.kind === 'primitive' ? toNumericVal(initVal) : 0;
          for (let i = s; i < e; i++) {
            const ev = pool.get(elems[i]);
            if (ev.kind === 'primitive') acc += toNumericVal(ev);
          }
          return { kind: 'vid', vid: pool.allocPrimitive(acc, initType) };
        }

        if ((name === 'min_element' || name === 'max_element') && evalRes.length >= 2) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: `${name}() expects iterators` };
          }
          const container = pool.get(beginIt.ref.get());
          if (container.kind !== 'array') throw { line: expr.line, message: `${name}() expects array/vector` };
          const elems = readArrayElements(container);
          const s = Math.max(0, beginIt.index);
          const e = Math.min(elems.length, endIt.index);
          let bestIdx = s;
          for (let i = s + 1; i < e; i++) {
            const cmp = compareVids(elems[i], elems[bestIdx], expr.line);
            if (name === 'min_element' ? cmp < 0 : cmp > 0) bestIdx = i;
          }
          recordRefAccess(beginIt.ref, activeAccessOp, [...beginIt.ref.indices, bestIdx], e > s ? [s, e - 1] : undefined);
          return { kind: 'iterator', ref: beginIt.ref, index: bestIdx };
        }

        if (name === 'unique' && evalRes.length >= 2) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'unique() expects iterators' };
          }
          const container = pool.get(beginIt.ref.get());
          if (container.kind === 'array') {
            const allElems = [...readArrayElements(container)];
            const s = Math.max(0, beginIt.index);
            const e = Math.min(allElems.length, endIt.index);
            let write = s;
            for (let i = s; i < e; i++) {
              if (write === s || compareVids(allElems[i], allElems[write - 1], expr.line) !== 0) {
                allElems[write++] = allElems[i];
              }
            }
            beginIt.ref.set(pool.allocArray(container.typeName, allElems, container.capacity, container.is2D));
            recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
            return { kind: 'iterator', ref: beginIt.ref, index: write };
          }
          if (container.kind === 'primitive' && container.typeName === 'string') {
            const str = String(container.value);
            const s = Math.max(0, beginIt.index);
            const e = Math.min(str.length, endIt.index);
            const chars = str.split('');
            let write = s;
            for (let i = s; i < e; i++) {
              if (write === s || chars[i] !== chars[write - 1]) chars[write++] = chars[i];
            }
            beginIt.ref.set(pool.allocPrimitive(chars.join(''), 'string', container.role));
            return { kind: 'iterator', ref: beginIt.ref, index: write };
          }
        }

        if (name === 'remove' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: 'remove() expects iterators' };
          }
          const container = pool.get(beginIt.ref.get());
          if (container.kind === 'array') {
            const removeVid = expectVid(evalRes[2], expr.line);
            const allElems = [...readArrayElements(container)];
            const s = Math.max(0, beginIt.index);
            const e = Math.min(allElems.length, endIt.index);
            let write = s;
            for (let i = s; i < e; i++) {
              if (compareVids(allElems[i], removeVid, expr.line) !== 0) {
                allElems[write++] = allElems[i];
              }
            }
            beginIt.ref.set(pool.allocArray(container.typeName, allElems, container.capacity, container.is2D));
            recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
            return { kind: 'iterator', ref: beginIt.ref, index: write };
          }
        }

        if ((name === 'next_permutation' || name === 'prev_permutation') && evalRes.length >= 2) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          if (beginIt.kind !== 'iterator' || endIt.kind !== 'iterator') {
            throw { line: expr.line, message: `${name}() expects iterators` };
          }
          const isNext = name === 'next_permutation';
          const container = pool.get(beginIt.ref.get());
          const permuteSlice = <T,>(arr: T[], s: number, e: number, cmp: (a: T, b: T) => number): boolean => {
            if (e - s < 2) return false;
            let i = e - 2;
            while (i >= s && (isNext ? cmp(arr[i], arr[i + 1]) >= 0 : cmp(arr[i], arr[i + 1]) <= 0)) i--;
            if (i < s) {
              for (let l = s, r = e - 1; l < r; l++, r--) [arr[l], arr[r]] = [arr[r], arr[l]];
              return false;
            }
            let j = e - 1;
            while (isNext ? cmp(arr[j], arr[i]) <= 0 : cmp(arr[j], arr[i]) >= 0) j--;
            [arr[i], arr[j]] = [arr[j], arr[i]];
            for (let l = i + 1, r = e - 1; l < r; l++, r--) [arr[l], arr[r]] = [arr[r], arr[l]];
            return true;
          };
          if (container.kind === 'array') {
            const allElems = [...readArrayElements(container)];
            const s = Math.max(0, beginIt.index);
            const e = Math.min(allElems.length, endIt.index);
            const ok = permuteSlice(allElems, s, e, (a, b) => compareVids(a, b, expr.line));
            beginIt.ref.set(pool.allocArray(container.typeName, allElems, container.capacity, container.is2D));
            recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
            return { kind: 'vid', vid: pool.allocPrimitive(ok, 'bool') };
          }
          if (container.kind === 'primitive' && container.typeName === 'string') {
            const chars = String(container.value).split('');
            const s = Math.max(0, beginIt.index);
            const e = Math.min(chars.length, endIt.index);
            const ok = permuteSlice(chars, s, e, (a, b) => (a < b ? -1 : a > b ? 1 : 0));
            beginIt.ref.set(pool.allocPrimitive(chars.join(''), 'string', container.role));
            return { kind: 'vid', vid: pool.allocPrimitive(ok, 'bool') };
          }
        }

        if ((name === 'nth_element' || name === 'partial_sort') && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[2];
          if (beginIt.kind === 'iterator' && endIt.kind === 'iterator') {
            const container = pool.get(beginIt.ref.get());
            if (container.kind === 'array') {
              const allElems = [...readArrayElements(container)];
              const s = Math.max(0, beginIt.index);
              const e = Math.min(allElems.length, endIt.index);
              const slice = allElems.slice(s, e).sort((a, b) => compareVids(a, b, expr.line));
              const nextElems = [...allElems.slice(0, s), ...slice, ...allElems.slice(e)];
              beginIt.ref.set(pool.allocArray(container.typeName, nextElems, container.capacity, container.is2D));
              recordRefAccess(beginIt.ref, 'write', beginIt.ref.indices, e > s ? [s, e - 1] : undefined);
              return { kind: 'vid', vid: pool.allocPrimitive(0, 'void') };
            }
          }
        }

        if (name === 'binary_search' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const targetVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind === 'iterator' && endIt.kind === 'iterator') {
            const container = pool.get(beginIt.ref.get());
            if (container.kind === 'array') {
              let lo = Math.max(0, beginIt.index);
              let hi = Math.min(getArrayLength(container), endIt.index);
              while (lo < hi) {
                const mid = (lo + hi) >> 1;
                const cmp = compareVids(getArrayElementAt(container, mid)!, targetVid, expr.line);
                if (cmp === 0) return { kind: 'vid', vid: pool.allocPrimitive(true, 'bool') };
                if (cmp < 0) lo = mid + 1;
                else hi = mid;
              }
              return { kind: 'vid', vid: pool.allocPrimitive(false, 'bool') };
            }
          }
        }

        if (name === 'find' && evalRes.length >= 3) {
          const beginIt = evalRes[0];
          const endIt = evalRes[1];
          const targetVid = expectVid(evalRes[2], expr.line);
          if (beginIt.kind === 'iterator' && endIt.kind === 'iterator') {
            const container = pool.get(beginIt.ref.get());
            if (container.kind === 'array') {
              const elems = readArrayElements(container);
              const s = Math.max(0, beginIt.index);
              const e = Math.min(elems.length, endIt.index);
              for (let i = s; i < e; i++) {
                if (compareVids(elems[i], targetVid, expr.line) === 0) {
                  return { kind: 'iterator', ref: beginIt.ref, index: i };
                }
              }
              return { kind: 'iterator', ref: beginIt.ref, index: e };
            }
          }
        }

        if (name === 'distance' && evalRes.length === 2 && evalRes[0].kind === 'iterator' && evalRes[1].kind === 'iterator') {
          return { kind: 'vid', vid: pool.allocPrimitive(evalRes[1].index - evalRes[0].index, 'long long') };
        }
        if ((name === 'next' || name === 'prev') && evalRes.length >= 1 && evalRes[0].kind === 'iterator') {
          const delta = evalRes[1] ? Math.trunc(toNumericVal(pool.get(expectVid(evalRes[1], expr.line)) as any)) : 1;
          return {
            kind: 'iterator',
            ref: evalRes[0].ref,
            index: name === 'next' ? evalRes[0].index + delta : evalRes[0].index - delta,
            isReverse: evalRes[0].isReverse,
          };
        }

        const evalVids = evalRes.map((r) => expectVid(r, expr.line));

        if ((name === 'min' || name === 'max') && evalVids.length === 1) {
          const listObj = pool.get(evalVids[0]);
          if (listObj.kind === 'array') {
            const elems = readArrayElements(listObj);
            if (elems.length > 0) {
              let best = elems[0];
              for (let i = 1; i < elems.length; i++) {
                const cmp = compareVids(elems[i], best, expr.line);
                if (name === 'min' ? cmp < 0 : cmp > 0) best = elems[i];
              }
              return { kind: 'vid', vid: best };
            }
          }
        }
        if (name === 'min' && evalVids.length === 2) {
          const a = pool.get(evalVids[0]);
          const b = pool.get(evalVids[1]);
          if (
            (a.kind === 'primitive' && b.kind === 'primitive') ||
            (a.kind === 'pair' && b.kind === 'pair') ||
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
            (a.kind === 'pair' && b.kind === 'pair') ||
            (a.kind === 'struct' && b.kind === 'struct' && a.typeName === b.typeName)
          ) {
            return {
              kind: 'vid',
              vid: compareVids(evalVids[0], evalVids[1], expr.line) >= 0 ? evalVids[0] : evalVids[1],
            };
          }
        }
        if ((name === 'abs' || name === 'llabs' || name === 'fabs') && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          if (a.kind === 'primitive') {
            const n = name !== 'fabs' && INT_BASE_TYPES.has(a.typeName) ? integer(a.value, expr.line) : null;
            return {
              kind: 'vid',
              vid: pool.allocPrimitive(
                n === null ? Math.abs(toNumericVal(a)) : exact(n < 0n ? -n : n),
                name === 'fabs' ? 'double' : name === 'llabs' ? 'long long' : a.typeName
              ),
            };
          }
        }
        if (
          (name === '__builtin_popcount' ||
            name === '__builtin_popcountll' ||
            name === '__builtin_clz' ||
            name === '__builtin_clzll' ||
            name === '__builtin_ctz' ||
            name === '__builtin_ctzll' ||
            name === '__lg') &&
          evalVids.length === 1
        ) {
          const a = pool.get(evalVids[0]);
          const raw =
            a.kind === 'primitive'
              ? a.typeName === 'char'
                ? BigInt(toNumericVal(a))
                : typeof a.value === 'boolean'
                ? (a.value ? 1n : 0n)
                : integer(a.value, expr.line)
              : 0n;
          if (name === '__lg') {
            if (raw <= 0n) {
              throw { line: expr.line, message: 'Undefined behavior: __lg(x) with x <= 0' };
            }
            return { kind: 'vid', vid: pool.allocPrimitive(raw.toString(2).length - 1, 'int') };
          }
          const bits = name.endsWith('ll') ? 64 : 32;
          let u = BigInt.asUintN(bits, raw);
          if (name.startsWith('__builtin_popcount')) {
            let cnt = 0;
            while (u) {
              cnt += Number(u & 1n);
              u >>= 1n;
            }
            return { kind: 'vid', vid: pool.allocPrimitive(cnt, 'int') };
          }
          if (u === 0n) {
            throw { line: expr.line, message: `Undefined behavior: ${name}(0)` };
          }
          if (name.startsWith('__builtin_clz')) {
            return { kind: 'vid', vid: pool.allocPrimitive(bits - u.toString(2).length, 'int') };
          }
          const lowestBit = u & -u;
          return { kind: 'vid', vid: pool.allocPrimitive(lowestBit.toString(2).length - 1, 'int') };
        }
        if (name === 'gcd' && evalVids.length === 2) {
          const av = pool.get(evalVids[0]);
          const bv = pool.get(evalVids[1]);
          if (av.kind !== 'primitive' || bv.kind !== 'primitive') throw { line: expr.line, message: 'gcd expects integers' };
          const result = gcd(integer(av.value, expr.line), integer(bv.value, expr.line));
          return { kind: 'vid', vid: pool.allocPrimitive(exact(result), 'long long') };
        }
        if (name === 'lcm' && evalVids.length === 2) {
          const av = pool.get(evalVids[0]);
          const bv = pool.get(evalVids[1]);
          if (av.kind !== 'primitive' || bv.kind !== 'primitive') throw { line: expr.line, message: 'lcm expects integers' };
          const a = integer(av.value, expr.line);
          const b = integer(bv.value, expr.line);
          if (a === 0n || b === 0n) return { kind: 'vid', vid: pool.allocPrimitive(0, 'long long') };
          const g = gcd(a, b);
          const absA = a < 0n ? -a : a;
          const absB = b < 0n ? -b : b;
          return { kind: 'vid', vid: pool.allocPrimitive(exact((absA / g) * absB), 'long long') };
        }
        if (
          ['sqrt', 'log2', 'log10', 'log', 'floor', 'ceil', 'round'].includes(name) &&
          evalVids.length === 1
        ) {
          const a = pool.get(evalVids[0]);
          if (a.kind === 'primitive') {
            const x = toNumericVal(a);
            const val =
              name === 'sqrt' ? Math.sqrt(x) :
              name === 'log2' ? Math.log2(x) :
              name === 'log10' ? Math.log10(x) :
              name === 'log' ? Math.log(x) :
              name === 'floor' ? Math.floor(x) :
              name === 'ceil' ? Math.ceil(x) :
              Math.round(x);
            return { kind: 'vid', vid: pool.allocPrimitive(val, 'double') };
          }
        }
        if ((name === 'pow' || name === 'hypot') && evalVids.length === 2) {
          const a = pool.get(evalVids[0]);
          const b = pool.get(evalVids[1]);
          if (a.kind === 'primitive' && b.kind === 'primitive') {
            const val = name === 'pow' ? Math.pow(toNumericVal(a), toNumericVal(b)) : Math.hypot(toNumericVal(a), toNumericVal(b));
            return { kind: 'vid', vid: pool.allocPrimitive(val, 'double') };
          }
        }
        if (name === 'to_string' && evalVids.length === 1) {
          const a = pool.get(evalVids[0]);
          return {
            kind: 'vid',
            vid: pool.allocPrimitive(a.kind === 'primitive' ? String(a.value) : formatTraceValueShort(pool.toPool(), evalVids[0]), 'string'),
          };
        }
        if ((name === 'stoi' || name === 'stol' || name === 'stoll' || name === 'stoul' || name === 'stoull') && evalVids.length >= 1) {
          const a = pool.get(evalVids[0]);
          const s = a.kind === 'primitive' ? String(a.value).trim() : '0';
          const base = evalVids[2] !== undefined ? Math.trunc(toNumericVal(pool.get(evalVids[2]) as any)) : 10;
          if (base === 10 && (name === 'stoll' || name === 'stoull' || name === 'stol' || name === 'stoul')) {
            const m = s.match(/^[+-]?\d+/);
            const big = m ? BigInt(m[0]) : 0n;
            const outType = name === 'stoull' || name === 'stoul' ? 'unsigned long long' : 'long long';
            return { kind: 'vid', vid: pool.allocPrimitive(exact(isUnsigned(outType) ? wrapIntegerType(big, outType) : big), outType) };
          }
          const parsed = parseInt(s, base) || 0;
          return { kind: 'vid', vid: pool.allocPrimitive(parsed, name === 'stoi' ? 'int' : 'long long') };
        }
        if ((name === 'stod' || name === 'stof' || name === 'stold') && evalVids.length >= 1) {
          const a = pool.get(evalVids[0]);
          const s = a.kind === 'primitive' ? String(a.value).trim() : '0';
          const parsed = parseFloat(s);
          return { kind: 'vid', vid: pool.allocPrimitive(Number.isNaN(parsed) ? 0 : parsed, name === 'stof' ? 'float' : 'double') };
        }
        if (name === 'printf' && evalVids.length >= 1) {
          const fmtVal = pool.get(evalVids[0]);
          const fmt = fmtVal.kind === 'primitive' ? String(fmtVal.value) : '';
          let argIdx = 1;
          const out = fmt.replace(/%(%|[-+0 #]*\d*(?:\.\d+)?(?:ll|l|h)?[diuoxXfFeEgGcs])/g, (match, spec) => {
            if (spec === '%') return '%';
            const vid = evalVids[argIdx++];
            if (vid === undefined) return match;
            const v = pool.get(vid);
            const conv = spec[spec.length - 1];
            const precMatch = spec.match(/\.(\d+)/);
            const prec = precMatch ? Number(precMatch[1]) : 6;
            if (conv === 's') return v.kind === 'primitive' ? String(v.value) : formatTraceValueShort(pool.toPool(), vid);
            if (conv === 'c') {
              if (v.kind === 'primitive') {
                return v.typeName === 'char' ? String(v.value) : String.fromCharCode(Math.trunc(toNumericVal(v)) & 0xff);
              }
              return '';
            }
            if (conv === 'f' || conv === 'F') {
              const num = v.kind === 'primitive' ? toNumericVal(v) : 0;
              return Number.isFinite(num) ? fixedDecimal(num, prec) : String(num);
            }
            if (conv === 'g' || conv === 'G' || conv === 'e' || conv === 'E') {
              const num = v.kind === 'primitive' ? toNumericVal(v) : 0;
              return conv === 'e' || conv === 'E' ? num.toExponential(prec) : String(num);
            }
            if (conv === 'x' || conv === 'X') {
              const big = v.kind === 'primitive' ? BigInt.asUintN(spec.includes('ll') ? 64 : 32, integer(v.value, expr.line)) : 0n;
              const hex = big.toString(16);
              return conv === 'X' ? hex.toUpperCase() : hex;
            }
            if (v.kind === 'primitive' && INT_BASE_TYPES.has(v.typeName)) return String(v.value);
            return String(Math.trunc(v.kind === 'primitive' ? toNumericVal(v) : 0));
          });
          stdoutSoFar += out;
          return { kind: 'vid', vid: pool.allocPrimitive(out.length, 'int') };
        }
        if (name === 'puts' && evalVids.length === 1) {
          const v = pool.get(evalVids[0]);
          const out = (v.kind === 'primitive' ? String(v.value) : formatTraceValueShort(pool.toPool(), evalVids[0])) + '\n';
          stdoutSoFar += out;
          return { kind: 'vid', vid: pool.allocPrimitive(out.length, 'int') };
        }
        if (name === 'putchar' && evalVids.length === 1) {
          const v = pool.get(evalVids[0]);
          const ch = v.kind === 'primitive'
            ? v.typeName === 'char' ? String(v.value) : String.fromCharCode(Math.trunc(toNumericVal(v)) & 0xff)
            : '';
          stdoutSoFar += ch;
          return { kind: 'vid', vid: pool.allocPrimitive(ch.charCodeAt(0) || 0, 'int') };
        }
        if (name === 'swap' && expr.args.length === 2) {
          const refA = resolveLValue(expr.args[0]);
          const refB = resolveLValue(expr.args[1]);
          const aVid = refA.get();
          const bVid = refB.get();
          refA.set(bVid);
          refB.set(aVid);
          recordRefAccess(refA, 'write', undefined, undefined, bVid);
          recordRefAccess(refB, 'write', undefined, undefined, aVid);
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

        // Implicit method call / recursion inside a struct method
        const activeCtx = structSelfStack[structSelfStack.length - 1];
        if (activeCtx) {
          const memberMethod = findStructMethod(activeCtx.structName, name, evalVids.length);
          if (memberMethod) {
            if (suppressSnapshots === 0 && callStack.length > 0) {
              const prevStep = lastEvent ?? steps[steps.length - 1];
              if (!prevStep || prevStep.line !== expr.line || prevStep.eventType === 'return') {
                snapshotStep(expr.line, 'line', { key: 'narr.exprPlain' });
              }
            }
            const argRefs = expr.args.map((a, idx) =>
              memberMethod.params[idx]?.typeSpec.isRef && isLValueExpr(a) ? resolveLValue(a) : null
            );
            const callerFrame = callStack[callStack.length - 1];
            const thisRef: LValueRef = {
              varName: activeCtx.ownerPath ? activeCtx.ownerPath.join('.') : 'this',
              baseName: activeCtx.ownerPath?.[0] ?? 'this',
              memberPath: activeCtx.ownerPath?.slice(1),
              ownerFrameId: activeCtx.ownerFrameId,
              indices: [],
              get: () => pool.allocStruct(activeCtx.structName, activeCtx.fields),
              set: (nv) => {
                const st = pool.get(nv);
                if (st.kind === 'struct') {
                  Object.assign(activeCtx.fields, st.fields);
                  if (callerFrame) {
                    for (const [k, v] of Object.entries(st.fields)) {
                      if (!activeCtx.shadowed.has(k)) callerFrame.locals[k] = v;
                    }
                  }
                  if (activeCtx.selfRef && !activeCtx.isConst) {
                    activeCtx.selfRef.set(pool.allocStruct(activeCtx.structName, activeCtx.fields));
                  }
                }
              },
            };
            return {
              kind: 'vid',
              vid: callStructMethod(
                activeCtx.structName,
                memberMethod,
                thisRef,
                thisRef.get(),
                evalVids,
                expr.line,
                argRefs
              ),
            };
          }
        }

        const fnDecl = findFunction(name, evalVids.length);
        if (fnDecl) {
          if (suppressSnapshots === 0 && callStack.length > 0) {
            const prevStep = lastEvent ?? steps[steps.length - 1];
            if (!prevStep || prevStep.line !== expr.line || prevStep.eventType === 'return') {
              snapshotStep(expr.line, 'line', { key: 'narr.exprPlain' });
            }
          }
          const argRefs = expr.args.map((a, idx) =>
            fnDecl.params[idx]?.typeSpec.isRef && isLValueExpr(a) ? resolveLValue(a) : null
          );
          return { kind: 'vid', vid: callUserFunction(fnDecl, evalVids, expr.line, argRefs) };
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
        const activeRefs = getActiveRefMap();
        const shadowedRefs = new Map<string, LValueRef | undefined>();
        const activeCtx = structSelfStack[structSelfStack.length - 1];
        const shadowedCtxFields = new Map<string, boolean>();
        try {
          for (const s of stmt.statements) {
            const names = s.kind === 'VarDecl' ? s.declarators.map(d => d.name)
              : s.kind === 'StructuredBindingStmt' ? s.bindings : [];
            for (const name of names) {
              if (!shadowed.has(name)) {
                shadowed.set(name, Object.hasOwn(scope, name) ? scope[name] : undefined);
                shadowedRefs.set(name, activeRefs.get(name));
                if (activeCtx) {
                  shadowedCtxFields.set(name, activeCtx.shadowed.has(name));
                  activeCtx.shadowed.add(name);
                }
              }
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
          for (const [k, prevRef] of shadowedRefs.entries()) {
            if (prevRef === undefined) activeRefs.delete(k);
            else activeRefs.set(k, prevRef);
          }
          if (activeCtx) {
            for (const [k, wasShadowed] of shadowedCtxFields.entries()) {
              if (!wasShadowed) {
                activeCtx.shadowed.delete(k);
                if (Object.prototype.hasOwnProperty.call(activeCtx.fields, k)) {
                  scope[k] = activeCtx.fields[k];
                }
              }
            }
          }
        }
      }

      case 'EnumDecl': {
        const scope = callStack.length > 0 ? callStack[callStack.length - 1].locals : globals;
        let nextVal = 0n;
        for (const item of stmt.items) {
          if (item.value) {
            const vVid = expectVid(evalExpr(item.value), stmt.line);
            const vObj = pool.get(vVid);
            nextVal = vObj.kind === 'primitive' ? integer(vObj.value, stmt.line) : 0n;
          }
          const vid = pool.allocPrimitive(exact(nextVal), 'int');
          if (!stmt.isClass) {
            scope[item.name] = vid;
          }
          if (stmt.name) {
            scope[`${stmt.name}::${item.name}`] = vid;
          }
          nextVal += 1n;
        }
        return null;
      }

      case 'SwitchStmt': {
        const muts: MutationRecord[] = [];
        const targetVid = expectVid(evalExpr(stmt.expr, muts), stmt.line);
        snapshotStep(stmt.line, 'line', { key: 'narr.exprPlain' }, muts);
        let matchedIdx = -1;
        let defaultIdx = -1;
        for (let i = 0; i < stmt.cases.length; i++) {
          const c = stmt.cases[i];
          if (c.value === null) {
            defaultIdx = i;
          } else {
            const cv = expectVid(evalExpr(c.value), c.line);
            if (compareVids(targetVid, cv, c.line) === 0) {
              matchedIdx = i;
              break;
            }
          }
        }
        const startIdx = matchedIdx >= 0 ? matchedIdx : defaultIdx;
        if (startIdx >= 0) {
          for (let i = startIdx; i < stmt.cases.length; i++) {
            for (const s of stmt.cases[i].body) {
              const sig = execStmt(s);
              if (sig) {
                if (sig.type === 'break') return null;
                return sig;
              }
            }
          }
        }
        return null;
      }

      case 'VarDecl': {
        const scope = callStack.length > 0 ? callStack[callStack.length - 1].locals : globals;
        const muts: MutationRecord[] = [];
        if (stmt.isStatic && callStack.length > 0) {
          const fnName = callStack[callStack.length - 1].functionName;
          const activeRefMap = getActiveRefMap();
          for (const d of stmt.declarators) {
            const key = `${fnName}:${stmt.line}:${d.name}`;
            let slot = staticLocalVars.get(key);
            if (!slot) {
              initVarDeclarator(stmt.typeSpec, d, scope, stmt.line, muts);
              slot = { vid: scope[d.name] };
              staticLocalVars.set(key, slot);
            } else {
              scope[d.name] = slot.vid;
            }
            const stableSlot = slot;
            activeRefMap.set(d.name, {
              varName: d.name,
              ownerFrameId: 'global',
              indices: [],
              get: () => stableSlot.vid,
              set: (nv) => {
                stableSlot.vid = nv;
                scope[d.name] = nv;
              },
            });
          }
          if (muts.length > 0) {
            const summary = muts.map((m) => `${m.variableName} = ${m.newSummary}`).join(', ');
            snapshotStep(stmt.line, 'line', { key: 'narr.init', params: { summary } }, muts);
          }
          return null;
        }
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
          const prevOutOp = activeAccessOp;
          activeAccessOp = 'output';
          let vid: number;
          try {
            vid = expectVid(evalExpr(item, muts), stmt.line);
          } finally {
            activeAccessOp = prevOutOp;
          }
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
        const isStderr = stmt.streamName === 'cerr' || stmt.streamName === 'clog';
        if (!isStderr) {
          stdoutSoFar += delta;
        }
        snapshotStep(
          stmt.line,
          isStderr ? 'line' : 'io_write',
          isStderr
            ? { key: 'narr.exprPlain' }
            : { key: 'narr.cout', params: { text: JSON.stringify(delta) } },
          muts,
          isStderr ? '' : delta,
          isStderr ? undefined : 'output'
        );

        if (interactiveMode && !isStderr) {
          if (!hasFlush) pendingUnflushed = true;
          else pendingUnflushed = false;

          pendingInteractiveOut += delta;
          const completeLines = pendingInteractiveOut.split('\n');
          const trailing = completeLines.pop() ?? '';
          if (hasFlush) {
            if (trailing.trim()) completeLines.push(trailing);
            pendingInteractiveOut = '';
          } else {
            pendingInteractiveOut = trailing;
          }
          const stepIdx = steps.length - 1;

          for (const rawLine of completeLines) {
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
              if (!interactiveStdin) {
                dynamicStdin +=
                  (dynamicStdin && !dynamicStdin.endsWith('\n') ? '\n' : '') + resp + '\n';
                interactiveLog.push({
                  stepIndex: stepIdx,
                  direction: 'judge',
                  text: resp,
                  queryIndex: interactiveQueryCount,
                  verdict: interactiveQueryCount > interactiveMaxQueries ? 'QLE' : undefined,
                });
              }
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
              if (!interactiveStdin) {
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
        }
        return null;
      }

      case 'IfStmt': {
        const muts: MutationRecord[] = [];
        const condRes = evalExpr(stmt.cond, muts);
        const passed = isTruthyEval(stmt.cond, condRes, stmt.line);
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
          const condRes = evalExpr(stmt.cond, muts);
          const passed = isTruthyEval(stmt.cond, condRes, stmt.line);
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
          const condRes = evalExpr(stmt.cond, muts);
          const passed = isTruthyEval(stmt.cond, condRes, stmt.line);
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
        const activeRefs = getActiveRefMap();
        const shadowedRefs = new Map<string, LValueRef | undefined>();
        const activeCtx = structSelfStack[structSelfStack.length - 1];
        const shadowedCtxFields = new Map<string, boolean>();
        if (stmt.init?.kind === 'VarDecl') {
          for (const d of stmt.init.declarators) {
            shadowed.set(d.name, Object.hasOwn(scope, d.name) ? scope[d.name] : undefined);
            shadowedRefs.set(d.name, activeRefs.get(d.name));
            if (activeCtx) {
              shadowedCtxFields.set(d.name, activeCtx.shadowed.has(d.name));
              activeCtx.shadowed.add(d.name);
            }
          }
        }
        try {
          if (stmt.init) execStmt(stmt.init);
          while (true) {
            if (stmt.cond) {
              const muts: MutationRecord[] = [];
              const condRes = evalExpr(stmt.cond, muts);
              const passed = isTruthyEval(stmt.cond, condRes, stmt.line);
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
          for (const [k, prevRef] of shadowedRefs.entries()) {
            if (prevRef === undefined) activeRefs.delete(k);
            else activeRefs.set(k, prevRef);
          }
          if (activeCtx) {
            for (const [k, wasShadowed] of shadowedCtxFields.entries()) {
              if (!wasShadowed) {
                activeCtx.shadowed.delete(k);
                if (Object.prototype.hasOwnProperty.call(activeCtx.fields, k)) {
                  scope[k] = activeCtx.fields[k];
                }
              }
            }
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
                } else if (curContainer.kind === 'stl_linear' && idx < curContainer.elementVids.length) {
                  const nextElems = [...curContainer.elementVids];
                  nextElems[idx] = updatedVid;
                  iterRef.set(pool.allocStlLinear(curContainer.container, curContainer.typeName, nextElems));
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
        let retVid: number;
        if (stmt.value) {
          const prevRetOp = activeAccessOp;
          activeAccessOp = 'return';
          try {
            retVid = expectVid(evalExpr(stmt.value, muts), stmt.line);
          } finally {
            activeAccessOp = prevRetOp;
          }
        } else {
          retVid = pool.allocPrimitive('void', 'void');
        }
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
    fnLabel = 'lambda',
    argRefs?: Array<LValueRef | null>
  ): number => {
    const frameId = `f_${++frameCounter}`;
    const parentFrame = callStack.length > 0 ? callStack[callStack.length - 1] : null;
    const argsObj: Record<string, number> = {};
    const boundRefs = new Map<string, LValueRef>();
    const refAliases: Record<string, { frameId?: string; path: string[] }> = {};
    lambda.params.forEach((p, idx) => {
      const vid = argVids[idx] ?? defaultVidForType(p.typeSpec);
      argsObj[p.name] = vid;
      if (p.typeSpec.isRef && argRefs?.[idx]) {
        boundRefs.set(p.name, argRefs[idx]!);
        refAliases[p.name] = toAliasTarget(argRefs[idx]!);
      } else if (suppressSnapshots === 0) {
        trackVarVid(p.name, vid);
      }
    });
    if (boundRefs.size > 0) {
      frameRefBindings.set(frameId, boundRefs);
    }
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
      ...(Object.keys(refAliases).length > 0 ? { refAliases } : {}),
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
    const prevCallOp = activeAccessOp;
    activeAccessOp = 'read';
    try {
      sig = execStmt(lambda.body);
    } finally {
      activeAccessOp = prevCallOp;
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
      frameRefBindings.delete(frameId);
      callStack.pop();
      lambdaCaptures.delete(frameId);
    }
    return sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
  };

  const callUserFunction = (
    fnDecl: FunctionDecl,
    argVids: number[],
    callSiteLine: number | null,
    argRefs?: Array<LValueRef | null>
  ): number => {
    const frameId = `f_${++frameCounter}`;
    const parentFrame = callStack.length > 0 ? callStack[callStack.length - 1] : null;

    const resolvedDefaults = fnDecl.params.map((p, idx) => {
      if (argVids[idx] !== undefined) return argVids[idx];
      if (p.defaultExpr) {
        return expectVid(evalExpr(p.defaultExpr), callSiteLine ?? fnDecl.line);
      }
      return defaultVidForType(p.typeSpec, inferPrimitiveRole(p.name), callSiteLine ?? fnDecl.line);
    });

    const argsObj: Record<string, number> = {};
    const boundRefs = new Map<string, LValueRef>();
    const refAliases: Record<string, { frameId?: string; path: string[] }> = {};
    fnDecl.params.forEach((p, idx) => {
      const vid = resolvedDefaults[idx];
      argsObj[p.name] = vid;
      if (p.typeSpec.isRef && argRefs?.[idx]) {
        boundRefs.set(p.name, argRefs[idx]!);
        refAliases[p.name] = toAliasTarget(argRefs[idx]!);
      } else if (suppressSnapshots === 0) {
        trackVarVid(p.name, vid);
      }
    });
    if (boundRefs.size > 0) {
      frameRefBindings.set(frameId, boundRefs);
    }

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
      ...(Object.keys(refAliases).length > 0 ? { refAliases } : {}),
    };

    callStack.push(frame);
    let sig: ExecSignal = null;
    const prevFnOp = activeAccessOp;
    activeAccessOp = 'read';
    try {
      snapshotStep(
        fnDecl.line,
        'call',
        { key: 'narr.call', params: { fn: fnDecl.name, args: argsSummary } },
        [],
        '',
        'call'
      );

      sig = execStmt(fnDecl.body);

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
    } finally {
      activeAccessOp = prevFnOp;
      frameRefBindings.delete(frameId);
      callStack.pop();
    }
    return sig && sig.type === 'return' ? sig.vid : pool.allocPrimitive(0, 'void');
  };

  callStructMethod = (
    structName,
    method,
    selfRef,
    selfVid,
    argVids,
    callSiteLine,
    argRefs
  ) => {
    const frameId = `f_${++frameCounter}`;
    const parentFrame = callStack.length > 0 ? callStack[callStack.length - 1] : null;
    const resolvedDefaults = method.params.map((p, idx) => {
      if (argVids[idx] !== undefined) return argVids[idx];
      if (p.defaultExpr) {
        return expectVid(evalExpr(p.defaultExpr), callSiteLine ?? method.line);
      }
      return defaultVidForType(p.typeSpec, inferPrimitiveRole(p.name), callSiteLine ?? method.line);
    });

    const argsObj: Record<string, number> = {};
    const boundRefs = new Map<string, LValueRef>();
    const refAliases: Record<string, { frameId?: string; path: string[] }> = {};
    method.params.forEach((p, idx) => {
      const vid = resolvedDefaults[idx];
      argsObj[p.name] = vid;
      if (p.typeSpec.isRef && argRefs?.[idx]) {
        boundRefs.set(p.name, argRefs[idx]!);
        refAliases[p.name] = toAliasTarget(argRefs[idx]!);
      } else if (suppressSnapshots === 0) {
        trackVarVid(p.name, vid);
      }
    });
    if (boundRefs.size > 0) {
      frameRefBindings.set(frameId, boundRefs);
    }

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

    const prevCtx = structSelfStack[structSelfStack.length - 1];
    let ownerFrameId: string | undefined;
    let ownerPath: string[] | undefined;
    if (selfRef && selfRef.indices.length === 0) {
      if (selfRef.varName === 'this' && prevCtx) {
        ownerFrameId = prevCtx.ownerFrameId;
        ownerPath = prevCtx.ownerPath;
      } else {
        ownerFrameId = selfRef.ownerFrameId ?? (parentFrame ? parentFrame.frameId : 'global');
        const root = selfRef.baseName ?? selfRef.varName.split('.')[0];
        ownerPath = selfRef.memberPath ? [root, ...selfRef.memberPath] : [root];
      }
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
      ...(ownerPath
        ? { selfOwner: { ...(ownerFrameId ? { frameId: ownerFrameId } : {}), path: ownerPath } }
        : {}),
      ...(Object.keys(refAliases).length > 0 ? { refAliases } : {}),
    });
    structSelfStack.push({
      structName,
      fields: selfFields,
      shadowed,
      selfRef,
      isConst: Boolean(method.isConst),
      ownerFrameId,
      ownerPath,
    });

    let sig: ExecSignal = null;
    const prevMethodOp = activeAccessOp;
    activeAccessOp = 'read';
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
      activeAccessOp = prevMethodOp;
      frameRefBindings.delete(frameId);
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
    callSiteLine,
    argRefs
  ) => {
    const frameId = `f_${++frameCounter}`;
    const resolvedDefaults = ctor.params.map((p, idx) => {
      if (argVids[idx] !== undefined) return argVids[idx];
      if (p.defaultExpr) {
        return expectVid(evalExpr(p.defaultExpr), callSiteLine ?? ctor.line);
      }
      return defaultVidForType(p.typeSpec, inferPrimitiveRole(p.name), callSiteLine ?? ctor.line);
    });
    const argsObj: Record<string, number> = {};
    const boundRefs = new Map<string, LValueRef>();
    ctor.params.forEach((p, idx) => {
      const vid = resolvedDefaults[idx];
      argsObj[p.name] = vid;
      if (p.typeSpec.isRef && argRefs?.[idx]) {
        boundRefs.set(p.name, argRefs[idx]!);
      }
    });
    if (boundRefs.size > 0) {
      frameRefBindings.set(frameId, boundRefs);
    }
    const selfFields: Record<string, number> = { ...fields };
    const shadowed = new Set<string>(Object.keys(argsObj));
    const localsObj: Record<string, number> = {};
    for (const [k, v] of Object.entries(selfFields)) {
      if (!shadowed.has(k)) localsObj[k] = v;
    }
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
      selfRef: null,
      isConst: false,
    });
    try {
      for (const initItem of ctor.ctorInits ?? []) {
        const fSpec = fieldSpecMap.get(initItem.field);
        let initVid: number;
        if (initItem.args.length === 0) {
          initVid = defaultVidForType(fSpec, 'general', ctor.line);
        } else if (initItem.args.length === 1) {
          const arg0 = initItem.args[0];
          if (arg0.kind === 'InitList') {
            initVid = coerceInitList(arg0, fSpec?.base, fSpec);
          } else {
            const rawVid = expectVid(evalExpr(arg0), ctor.line);
            initVid = fSpec ? coerceScalarVid(rawVid, fSpec.base) : rawVid;
          }
        } else if (fSpec && fSpec.base === 'vector') {
          const evalInitArgs = initItem.args.map((a) => expectVid(evalExpr(a), ctor.line));
          const cntVal = pool.get(evalInitArgs[0]);
          const count = cntVal?.kind === 'primitive' ? Math.max(0, Math.trunc(toNumericVal(cntVal))) : 0;
          const elemType = fSpec.args?.[0];
          const fillVid =
            evalInitArgs[1] !== undefined
              ? elemType
                ? coerceScalarVid(evalInitArgs[1], elemType.base)
                : evalInitArgs[1]
              : defaultVidForType(elemType, 'general', ctor.line);
          budget.check(count * 16);
          const elems = Array.from({ length: count }, () => fillVid);
          initVid = pool.allocArray(fSpec.cppType, elems, count, is2DArrayType(fSpec));
        } else if (fSpec && fSpec.base === 'pair') {
          const evalInitArgs = initItem.args.map((a) => expectVid(evalExpr(a), ctor.line));
          initVid = pool.allocPair(
            fSpec.cppType,
            evalInitArgs[0] ?? defaultVidForType(fSpec.args?.[0], 'general', ctor.line),
            evalInitArgs[1] ?? defaultVidForType(fSpec.args?.[1], 'general', ctor.line)
          );
        } else if (fSpec && structMap.has(fSpec.base)) {
          const evalInitArgs = initItem.args.map((a) => expectVid(evalExpr(a), ctor.line));
          initVid = constructStructVid(fSpec.base, evalInitArgs, ctor.line);
        } else {
          const rawVid = expectVid(evalExpr(initItem.args[0]), ctor.line);
          initVid = fSpec ? coerceScalarVid(rawVid, fSpec.base) : rawVid;
        }
        selfFields[initItem.field] = initVid;
        if (!shadowed.has(initItem.field)) {
          localsObj[initItem.field] = initVid;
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
      frameRefBindings.delete(frameId);
      structSelfStack.pop();
      callStack.pop();
    }
  };

  let runtimeError: TracePayload['runtimeError'] = null;
  try {
    budget.charge(2 * (sourceCode.length + stdinText.length));
    for (const en of ast.enums ?? []) {
      execStmt(en);
    }
    for (const g of ast.globals) {
      for (const d of g.declarators) {
        initVarDeclarator(g.typeSpec, d, globals, g.line, []);
      }
    }
    stepAccesses = [];
    stepAccessKeys.clear();
    callUserFunction(findFunction('main')!, [], null);
  } catch (err: unknown) {
    const e = err as { isStepLimit?: boolean; isWaitingForInput?: boolean; line?: number; message?: string };
    if (err instanceof MemoryLimit) {
      memoryLimit = truncated = true;
      delete keyframes[steps.length];
    } else if (!e?.isStepLimit && !e?.isWaitingForInput) {
      const rawMessage = e?.message || String(err);
      const message = /maximum call stack/i.test(rawMessage)
        ? 'Recursion depth exceeded: maximum call stack size exceeded'
        : rawMessage;
      runtimeError = {
        stepIndex: steps.length,
        line: e?.line || 1,
        signal: 'RUNTIME_ERR',
        message,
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
