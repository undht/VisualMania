import type { TraceBudget } from '../engines/limits';
import type {
  ArrayValue,
  BitsetValue,
  CompactCallFrame,
  KeyframeSnapshot,
  PairValue,
  PrimitiveRole,
  PrimitiveValue,
  ResolvedStepState,
  StepStateDiff,
  StlAssociativeEntry,
  StlAssociativeValue,
  StlHeapValue,
  StlLinearValue,
  StructValue,
  TracePayload,
  TraceValue,
} from './trace';

export const KEYFRAME_INTERVAL = 32;
export const ARRAY_CHUNK_SIZE = 32;

export function parseTraceBigInt(val: TraceValue | undefined): bigint | null {
  if (!val) return null;
  if (val.kind === 'bitset') {
    return BigInt('0b' + (val.bits || '0'));
  }
  if (val.kind !== 'primitive') return null;
  if (typeof val.value === 'boolean') return val.value ? 1n : 0n;
  if (typeof val.value === 'number') {
    return Number.isFinite(val.value) ? BigInt(Math.trunc(val.value)) : null;
  }
  const s = String(val.value).trim();
  if (/^[+-]?\d+$/.test(s)) return BigInt(s);
  return null;
}

export function parseTraceNumber(
  val: TraceValue | undefined,
  allowBool = false
): number | null {
  if (!val || val.kind !== 'primitive') return null;
  if (typeof val.value === 'number') return Number.isFinite(val.value) ? val.value : null;
  if (allowBool && typeof val.value === 'boolean') return val.value ? 1 : 0;
  if (typeof val.value === 'string') {
    const s = val.value.trim();
    if (/^[+-]?\d+$/.test(s)) {
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

export function getArrayLength(arr: ArrayValue): number {
  if (arr.chunks) return arr.length ?? 0;
  return arr.elementVids.length;
}

export function getArrayElementAt(arr: ArrayValue, index: number): number | undefined {
  if (index < 0) return undefined;
  if (arr.chunks) {
    const len = arr.length ?? 0;
    if (index >= len) return undefined;
    const cIdx = Math.floor(index / ARRAY_CHUNK_SIZE);
    const offset = index % ARRAY_CHUNK_SIZE;
    return arr.chunks[cIdx]?.[offset];
  }
  return arr.elementVids[index];
}

export function readArrayElements(arr: ArrayValue): readonly number[] {
  if (!arr.chunks) return arr.elementVids;
  const out: number[] = [];
  for (let i = 0; i < arr.chunks.length; i++) {
    const ch = arr.chunks[i];
    for (let j = 0; j < ch.length; j++) out.push(ch[j]);
  }
  return out;
}

function buildArrayChunks(elements: readonly number[]): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < elements.length; i += ARRAY_CHUNK_SIZE) {
    chunks.push(elements.slice(i, i + ARRAY_CHUNK_SIZE));
  }
  return chunks;
}

/**
 * Allocates immutable TraceValue entries with deduplication for small primitives
 * and structural-sharing CoW helpers for containers.
 */
export class ValuePoolBuilder {
  private readonly countedChunks = new WeakSet<readonly number[]>();
  constructor(private readonly budget?: TraceBudget) {}
  private append(node: TraceValue) {
    if (this.budget && node.kind === 'array' && node.chunks) {
      this.budget.charge(160 + 8 * node.chunks.length);
      for (const chunk of node.chunks) {
        if (!this.countedChunks.has(chunk)) {
          this.budget.charge(32 + 8 * chunk.length);
          this.countedChunks.add(chunk);
        }
      }
    } else this.budget?.record(node);
    this.pool.push(node);
  }
  private readonly pool: TraceValue[] = [];
  private readonly primitiveIntern = new Map<string, number>();

  allocPrimitive(
    value: number | string | boolean,
    typeName = 'int',
    role: PrimitiveRole = 'general'
  ): number {
    const canIntern =
      typeof value === 'boolean' ||
      typeof value === 'number' ||
      (typeof value === 'string' && value.length <= 32);

    if (canIntern) {
      const key = `${typeName}|${role}|${typeof value}|${String(value)}`;
      const existing = this.primitiveIntern.get(key);
      if (existing !== undefined) return existing;
      const vid = this.pool.length;
      const node: PrimitiveValue = { kind: 'primitive', typeName, value, role };
      this.append(node);
      this.primitiveIntern.set(key, vid);
      return vid;
    }

    const vid = this.pool.length;
    this.append({ kind: 'primitive', typeName, value, role });
    return vid;
  }

  allocArray(
    typeName: string,
    elementVids: readonly number[],
    capacity?: number,
    is2D?: boolean
  ): number {
    const vid = this.pool.length;
    const cap = capacity ?? elementVids.length;
    if (elementVids.length > ARRAY_CHUNK_SIZE) {
      const node: ArrayValue = {
        kind: 'array',
        typeName,
        elementVids: [],
        chunks: buildArrayChunks(elementVids),
        length: elementVids.length,
        capacity: cap,
        is2D,
      };
      this.append(node);
      return vid;
    }
    const node: ArrayValue = {
      kind: 'array',
      typeName,
      elementVids: [...elementVids],
      capacity: cap,
      is2D,
    };
    this.append(node);
    return vid;
  }

  private allocChunkedArray(
    typeName: string,
    chunks: readonly (readonly number[])[],
    length: number,
    capacity: number,
    is2D?: boolean
  ): number {
    const vid = this.pool.length;
    const node: ArrayValue = {
      kind: 'array',
      typeName,
      elementVids: [],
      chunks,
      length,
      capacity,
      is2D,
    };
    this.append(node);
    return vid;
  }

  allocStlLinear(
    container: 'stack' | 'queue' | 'deque',
    typeName: string,
    elementVids: readonly number[]
  ): number {
    const vid = this.pool.length;
    const node: StlLinearValue = {
      kind: 'stl_linear',
      container,
      typeName,
      elementVids: [...elementVids],
    };
    this.append(node);
    return vid;
  }

  allocStlHeap(
    container: 'priority_queue' | 'heapq',
    typeName: string,
    isMinHeap: boolean,
    heapNodeVids: readonly number[]
  ): number {
    const vid = this.pool.length;
    const node: StlHeapValue = {
      kind: 'stl_heap',
      container,
      typeName,
      isMinHeap,
      heapNodeVids: [...heapNodeVids],
    };
    this.append(node);
    return vid;
  }

  allocStlAssociative(
    container: StlAssociativeValue['container'],
    typeName: string,
    entries: readonly StlAssociativeEntry[]
  ): number {
    const vid = this.pool.length;
    const node: StlAssociativeValue = {
      kind: 'stl_associative',
      container,
      typeName,
      entries: entries.map((e) => ({ ...e })),
    };
    this.append(node);
    return vid;
  }

  allocPair(typeName: string, firstVid: number, secondVid: number): number {
    const vid = this.pool.length;
    const node: PairValue = { kind: 'pair', typeName, firstVid, secondVid };
    this.append(node);
    return vid;
  }

  allocStruct(typeName: string, fields: Record<string, number>): number {
    const vid = this.pool.length;
    const node: StructValue = { kind: 'struct', typeName, fields: { ...fields } };
    this.append(node);
    return vid;
  }

  allocBitset(typeName: string, width: number, bits: string): number {
    const vid = this.pool.length;
    const normalized = bits.padStart(width, '0').slice(-width);
    const node: BitsetValue = { kind: 'bitset', typeName, width, bits: normalized };
    this.append(node);
    return vid;
  }

  get(vid: number): TraceValue {
    return this.pool[vid];
  }

  cloneWithArraySet(arrayVid: number, index: number, valueVid: number): number {
    const arr = this.get(arrayVid);
    if (arr.kind !== 'array') {
      throw new Error(`Expected array at vid ${arrayVid}`);
    }
    if (arr.chunks) {
      const len = arr.length ?? 0;
      const chunkIdx = Math.floor(index / ARRAY_CHUNK_SIZE);
      const offset = index % ARRAY_CHUNK_SIZE;
      const nextChunks = [...arr.chunks];
      const modifiedChunk = [...(nextChunks[chunkIdx] ?? [])];
      modifiedChunk[offset] = valueVid;
      nextChunks[chunkIdx] = modifiedChunk;
      return this.allocChunkedArray(arr.typeName, nextChunks, len, arr.capacity, arr.is2D);
    }
    const nextElems = [...arr.elementVids];
    nextElems[index] = valueVid;
    return this.allocArray(arr.typeName, nextElems, arr.capacity, arr.is2D);
  }

  cloneWithArrayPush(arrayVid: number, valueVid: number): number {
    const arr = this.get(arrayVid);
    if (arr.kind !== 'array') {
      throw new Error(`Expected array at vid ${arrayVid}`);
    }
    const curLen = getArrayLength(arr);
    const nextLen = curLen + 1;
    const nextCap =
      arr.capacity < nextLen
        ? arr.capacity === 0
          ? 1
          : arr.capacity * 2
        : arr.capacity;

    if (arr.chunks) {
      const nextChunks = [...arr.chunks];
      const lastChunk = nextChunks[nextChunks.length - 1];
      if (lastChunk && lastChunk.length < ARRAY_CHUNK_SIZE) {
        nextChunks[nextChunks.length - 1] = [...lastChunk, valueVid];
      } else {
        nextChunks.push([valueVid]);
      }
      return this.allocChunkedArray(arr.typeName, nextChunks, nextLen, nextCap, arr.is2D);
    }

    const nextElems = [...arr.elementVids, valueVid];
    return this.allocArray(arr.typeName, nextElems, nextCap, arr.is2D);
  }

  cloneWithArrayPop(arrayVid: number): number {
    const arr = this.get(arrayVid);
    if (arr.kind !== 'array') {
      throw new Error(`Expected array at vid ${arrayVid}`);
    }
    if (arr.chunks) {
      const nextLen = Math.max(0, (arr.length ?? 0) - 1);
      if (nextLen <= ARRAY_CHUNK_SIZE) {
        const flat = readArrayElements(arr).slice(0, nextLen);
        return this.allocArray(arr.typeName, flat, arr.capacity, arr.is2D);
      }
      const nextChunks = [...arr.chunks];
      const lastChunk = nextChunks[nextChunks.length - 1] ?? [];
      if (lastChunk.length <= 1) {
        nextChunks.pop();
      } else {
        nextChunks[nextChunks.length - 1] = lastChunk.slice(0, -1);
      }
      return this.allocChunkedArray(arr.typeName, nextChunks, nextLen, arr.capacity, arr.is2D);
    }
    const nextElems = arr.elementVids.slice(0, -1);
    return this.allocArray(arr.typeName, nextElems, arr.capacity, arr.is2D);
  }

  cloneWithPairSet(pairVid: number, field: 'first' | 'second', valueVid: number): number {
    const p = this.get(pairVid);
    if (p.kind !== 'pair') {
      throw new Error(`Expected pair at vid ${pairVid}`);
    }
    return this.allocPair(
      p.typeName,
      field === 'first' ? valueVid : p.firstVid,
      field === 'second' ? valueVid : p.secondVid
    );
  }

  cloneWithStructSet(structVid: number, field: string, valueVid: number): number {
    const st = this.get(structVid);
    if (st.kind !== 'struct') {
      throw new Error(`Expected struct at vid ${structVid}`);
    }
    return this.allocStruct(st.typeName, { ...st.fields, [field]: valueVid });
  }

  toPool(): TraceValue[] {
    return this.pool;
  }
}

export function cloneFrame(frame: CompactCallFrame): CompactCallFrame {
  return {
    frameId: frame.frameId,
    functionName: frame.functionName,
    callSiteLine: frame.callSiteLine,
    args: { ...frame.args },
    locals: { ...frame.locals },
    returnValueVid: frame.returnValueVid,
  };
}

export function computeStepDiff(
  prevGlobals: Record<string, number>,
  prevStack: CompactCallFrame[],
  nextGlobals: Record<string, number>,
  nextStack: CompactCallFrame[]
): StepStateDiff {
  const diff: StepStateDiff = {};

  const removed = Object.keys(prevGlobals).filter(k => !(k in nextGlobals));
  if (removed.length) diff.removedGlobals = removed;
  const globalUpdates: Record<string, number> = {};
  let hasGlobalUpdates = false;
  for (const key of Object.keys(nextGlobals)) {
    if (prevGlobals[key] !== nextGlobals[key]) {
      globalUpdates[key] = nextGlobals[key];
      hasGlobalUpdates = true;
    }
  }
  if (hasGlobalUpdates) {
    diff.globalUpdates = globalUpdates;
  }

  let commonLen = 0;
  while (
    commonLen < prevStack.length &&
    commonLen < nextStack.length &&
    prevStack[commonLen].frameId === nextStack[commonLen].frameId
  ) {
    commonLen++;
  }

  const popCount = prevStack.length - commonLen;
  if (popCount > 0) {
    diff.stackPopCount = popCount;
  }

  if (nextStack.length > commonLen) {
    diff.stackPushedFrames = nextStack.slice(commonLen).map(cloneFrame);
  }

  if (nextStack.length > 0 && nextStack.length === commonLen) {
    const prevTop = prevStack[commonLen - 1];
    const nextTop = nextStack[commonLen - 1];

    const removedLocals = Object.keys(prevTop.locals).filter(k => !(k in nextTop.locals));
    if (removedLocals.length) diff.removedLocals = removedLocals;
    const argUpdates: Record<string, number> = {};
    let hasArgUpdates = false;
    for (const k of Object.keys(nextTop.args)) {
      if (prevTop.args[k] !== nextTop.args[k]) {
        argUpdates[k] = nextTop.args[k];
        hasArgUpdates = true;
      }
    }
    if (hasArgUpdates) diff.topFrameArgUpdates = argUpdates;

    const localUpdates: Record<string, number> = {};
    let hasLocalUpdates = false;
    for (const k of Object.keys(nextTop.locals)) {
      if (prevTop.locals[k] !== nextTop.locals[k]) {
        localUpdates[k] = nextTop.locals[k];
        hasLocalUpdates = true;
      }
    }
    if (hasLocalUpdates) diff.topFrameLocalUpdates = localUpdates;

    if (prevTop.returnValueVid !== nextTop.returnValueVid && nextTop.returnValueVid !== undefined) {
      diff.topFrameReturnVid = nextTop.returnValueVid;
    }
  }

  return diff;
}

export function applyStepDiff(
  globals: Record<string, number>,
  callStack: CompactCallFrame[],
  diff: StepStateDiff
): void {
  for (const k of diff.removedGlobals ?? []) delete globals[k];
  if (diff.globalUpdates) {
    for (const [k, vid] of Object.entries(diff.globalUpdates)) {
      globals[k] = vid;
    }
  }

  if (diff.stackPopCount && diff.stackPopCount > 0) {
    callStack.splice(Math.max(0, callStack.length - diff.stackPopCount), diff.stackPopCount);
  }

  if (diff.stackPushedFrames && diff.stackPushedFrames.length > 0) {
    for (const frame of diff.stackPushedFrames) {
      callStack.push(cloneFrame(frame));
    }
  }

  const top = callStack[callStack.length - 1];
  if (top) {
    for (const k of diff.removedLocals ?? []) delete top.locals[k];
    for (const k of diff.removedArgs ?? []) delete top.args[k];
    if (diff.topFrameArgUpdates) {
      for (const [k, vid] of Object.entries(diff.topFrameArgUpdates)) {
        top.args[k] = vid;
      }
    }
    if (diff.topFrameLocalUpdates) {
      for (const [k, vid] of Object.entries(diff.topFrameLocalUpdates)) {
        top.locals[k] = vid;
      }
    }
    if (diff.topFrameReturnVid !== undefined) {
      top.returnValueVid = diff.topFrameReturnVid;
    }
  }
}

let lastResolvedTrace: TracePayload | null = null;
let lastResolvedIdx = -1;
let lastResolvedState: ResolvedStepState | null = null;
let stepCacheByTrace = new WeakMap<TracePayload, Map<number, ResolvedStepState>>();
const MAX_STEP_CACHE_SIZE = 24;

export function clearStepCache(): void {
  lastResolvedTrace = null;
  lastResolvedIdx = -1;
  lastResolvedState = null;
  stepCacheByTrace = new WeakMap<TracePayload, Map<number, ResolvedStepState>>();
}

export function getStdoutAtStep(trace: TracePayload | null, stepIndex: number): string {
  if (!trace || trace.steps.length === 0) return '';
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  return trace.fullStdout.slice(0, trace.steps[clamped].io.stdoutLen);
}

/**
 * Reconstructs the immutable variable environment at `stepIndex` using the nearest
 * keyframe + sequential diffs, with a per-trace bounded LRU cache (WeakMap) so
 * multiple traces (e.g. Versus Mode) never thrash each other.
 */
export function resolveStepState(
  trace: TracePayload | null,
  stepIndex: number
): ResolvedStepState | null {
  if (!trace || trace.steps.length === 0) return null;
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));

  if (lastResolvedTrace === trace && lastResolvedIdx === clamped && lastResolvedState) {
    return lastResolvedState;
  }

  let stepCache = stepCacheByTrace.get(trace);
  if (!stepCache) {
    stepCache = new Map<number, ResolvedStepState>();
    stepCacheByTrace.set(trace, stepCache);
  }

  const cached = stepCache.get(clamped);
  if (cached) {
    // Refresh LRU recency
    stepCache.delete(clamped);
    stepCache.set(clamped, cached);
    lastResolvedTrace = trace;
    lastResolvedIdx = clamped;
    lastResolvedState = cached;
    return cached;
  }

  const interval = Math.max(1, trace.keyframeInterval || KEYFRAME_INTERVAL);
  const keyframeIdx = Math.floor(clamped / interval) * interval;

  let startIdx = keyframeIdx;
  let globals: Record<string, number>;
  let callStack: CompactCallFrame[];

  const prevCached = clamped > keyframeIdx ? stepCache.get(clamped - 1) : undefined;
  if (prevCached) {
    startIdx = clamped;
    globals = { ...prevCached.globals };
    callStack = prevCached.callStack.map(cloneFrame);
    applyStepDiff(globals, callStack, trace.steps[clamped].diff);
  } else {
    const kf: KeyframeSnapshot | undefined = trace.keyframes[keyframeIdx];
    if (kf) {
      globals = { ...kf.globals };
      callStack = kf.callStack.map(cloneFrame);
      startIdx = keyframeIdx + 1;
    } else {
      globals = {};
      callStack = [];
      startIdx = 0;
    }
    for (let i = startIdx; i <= clamped; i++) {
      applyStepDiff(globals, callStack, trace.steps[i].diff);
    }
  }

  const top = callStack[callStack.length - 1];
  const activeVarVids: Record<string, number> = {
    ...globals,
    ...(top?.args ?? {}),
    ...(top?.locals ?? {}),
  };

  const resolved: ResolvedStepState = {
    step: trace.steps[clamped],
    globals,
    callStack,
    activeVarVids,
  };

  if (stepCache.size >= MAX_STEP_CACHE_SIZE) {
    const oldestKey = stepCache.keys().next().value;
    if (oldestKey !== undefined) stepCache.delete(oldestKey);
  }
  stepCache.set(clamped, resolved);
  lastResolvedTrace = trace;
  lastResolvedIdx = clamped;
  lastResolvedState = resolved;
  return resolved;
}

export function formatTraceValueShort(
  valuePool: readonly TraceValue[],
  vid: number | undefined,
  depth = 0
): string {
  if (vid === undefined || vid < 0 || vid >= valuePool.length) return 'null';
  const val = valuePool[vid];
  if (!val) return 'null';

  switch (val.kind) {
    case 'primitive': {
      if (val.typeName === 'string') return `"${val.value}"`;
      if (val.typeName === 'char') return `'${val.value}'`;
      if (val.typeName === 'bool') return val.value ? 'true' : 'false';
      return String(val.value);
    }
    case 'array': {
      const limit = depth > 0 ? 4 : 5;
      const len = getArrayLength(val);
      const count = Math.min(limit, len);
      const parts: string[] = [];
      for (let i = 0; i < count; i++) {
        parts.push(formatTraceValueShort(valuePool, getArrayElementAt(val, i), depth + 1));
      }
      const suffix = val.originalLength && val.originalLength > len ? ` (${len}/${val.originalLength})` : '';
      return `[${parts.join(', ')}${len > limit ? ', …' : ''}]${suffix}`;
    }
    case 'stl_linear': {
      const preview = val.elementVids
        .slice(0, 5)
        .map((id) => formatTraceValueShort(valuePool, id, depth + 1))
        .join(', ');
      return `${val.container}(${val.elementVids.length}) [${preview}${
        val.elementVids.length > 5 ? ', …' : ''
      }]`;
    }
    case 'stl_heap': {
      const topStr =
        val.heapNodeVids.length > 0
          ? formatTraceValueShort(valuePool, val.heapNodeVids[0], depth + 1)
          : 'empty';
      return `heap(${val.heapNodeVids.length}, top=${topStr})`;
    }
    case 'stl_associative': {
      const preview = val.entries
        .slice(0, 4)
        .map((e) =>
          e.valueVid !== undefined
            ? `${formatTraceValueShort(valuePool, e.keyVid, depth + 1)}:${formatTraceValueShort(
                valuePool,
                e.valueVid,
                depth + 1
              )}`
            : formatTraceValueShort(valuePool, e.keyVid, depth + 1)
        )
        .join(', ');
      return `{${preview}${val.entries.length > 4 ? ', …' : ''}}`;
    }
    case 'pair':
      return `(${formatTraceValueShort(valuePool, val.firstVid, depth + 1)}, ${formatTraceValueShort(
        valuePool,
        val.secondVid,
        depth + 1
      )})`;
    case 'struct': {
      const pairs = Object.entries(val.fields)
        .slice(0, 4)
        .map(([k, v]) => `${k}:${formatTraceValueShort(valuePool, v, depth + 1)}`)
        .join(', ');
      return `{${pairs}${Object.keys(val.fields).length > 4 ? ', …' : ''}}`;
    }
    case 'bitset':
      return val.bits;
  }
}
