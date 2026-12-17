import type { TraceBudget } from '../engines/limits';
import type {
  ArrayValue,
  CompactCallFrame,
  FrameStateUpdate,
  KeyframeSnapshot,
  PrimitiveRole,
  PrimitiveValue,
  ResolvedStepState,
  StepEventType,
  StepStateDiff,
  StlAssociativeEntry,
  StlAssociativeValue,
  StlHeapValue,
  StlLinearValue,
  StructValue,
  TracePayload,
  TraceStep,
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

function buildArrayChunks(elements: readonly number[]): Uint32Array[] {
  const chunks: Uint32Array[] = [];
  for (let i = 0; i < elements.length; i += ARRAY_CHUNK_SIZE) {
    const end = Math.min(elements.length, i + ARRAY_CHUNK_SIZE);
    const chunk = new Uint32Array(end - i);
    for (let j = i; j < end; j++) chunk[j - i] = elements[j];
    chunks.push(chunk);
  }
  return chunks;
}

const MAX_INTERN_ENTRIES = 32_768;

/**
 * Allocates immutable TraceValue entries with bounded deduplication for primitives
 * and small composite structures plus structural-sharing Uint32Array CoW chunks.
 */
export class ValuePoolBuilder {
  private readonly countedChunks = new WeakSet<readonly number[] | Uint32Array>();
  constructor(private readonly budget?: TraceBudget) {}
  private append(node: TraceValue) {
    if (this.budget && node.kind === 'array' && node.chunks) {
      this.budget.charge(160 + 8 * node.chunks.length);
      for (const chunk of node.chunks) {
        if (!this.countedChunks.has(chunk)) {
          this.budget.charge(32 + (chunk instanceof Uint32Array ? 4 : 8) * chunk.length);
          this.countedChunks.add(chunk);
        }
      }
    } else this.budget?.record(node);
    this.pool.push(node);
  }
  private readonly pool: TraceValue[] = [];
  private readonly primitiveIntern = new Map<string, number>();
  private readonly structIntern = new Map<string, number>();

  private internComposite(key: string, build: () => TraceValue): number {
    const existing = this.structIntern.get(key);
    if (existing !== undefined) return existing;
    const vid = this.pool.length;
    this.append(build());
    if (this.structIntern.size < MAX_INTERN_ENTRIES) {
      this.structIntern.set(key, vid);
    }
    return vid;
  }

  allocPrimitive(
    value: number | string | boolean,
    typeName = 'int',
    role: PrimitiveRole = 'general'
  ): number {
    const canIntern =
      typeof value === 'boolean' ||
      typeof value === 'number' ||
      (typeof value === 'string' && value.length <= 64);

    if (canIntern) {
      const key = `${typeName}|${role}|${typeof value}|${String(value)}`;
      const existing = this.primitiveIntern.get(key);
      if (existing !== undefined) return existing;
      const vid = this.pool.length;
      const node: PrimitiveValue = { kind: 'primitive', typeName, value, role };
      this.append(node);
      if (this.primitiveIntern.size < MAX_INTERN_ENTRIES) {
        this.primitiveIntern.set(key, vid);
      }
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
    const cap = capacity ?? elementVids.length;
    if (elementVids.length > ARRAY_CHUNK_SIZE) {
      const vid = this.pool.length;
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
    const build = (): ArrayValue => ({
      kind: 'array',
      typeName,
      elementVids: [...elementVids],
      capacity: cap,
      is2D,
    });
    if (elementVids.length <= 16) {
      return this.internComposite(
        `A|${typeName}|${cap}|${is2D ? 1 : 0}|${elementVids.join(',')}`,
        build
      );
    }
    const vid = this.pool.length;
    this.append(build());
    return vid;
  }

  private allocChunkedArray(
    typeName: string,
    chunks: readonly (readonly number[] | Uint32Array)[],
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
    const build = (): StlLinearValue => ({
      kind: 'stl_linear',
      container,
      typeName,
      elementVids: [...elementVids],
    });
    if (elementVids.length <= 16) {
      return this.internComposite(`L|${container}|${typeName}|${elementVids.join(',')}`, build);
    }
    const vid = this.pool.length;
    this.append(build());
    return vid;
  }

  allocStlHeap(
    container: 'priority_queue' | 'heapq',
    typeName: string,
    isMinHeap: boolean,
    heapNodeVids: readonly number[]
  ): number {
    const build = (): StlHeapValue => ({
      kind: 'stl_heap',
      container,
      typeName,
      isMinHeap,
      heapNodeVids: [...heapNodeVids],
    });
    if (heapNodeVids.length <= 16) {
      return this.internComposite(
        `H|${container}|${typeName}|${isMinHeap ? 1 : 0}|${heapNodeVids.join(',')}`,
        build
      );
    }
    const vid = this.pool.length;
    this.append(build());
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
    return this.internComposite(`P|${typeName}|${firstVid}|${secondVid}`, () => ({
      kind: 'pair',
      typeName,
      firstVid,
      secondVid,
    }));
  }

  allocStruct(typeName: string, fields: Record<string, number>): number {
    const keys = Object.keys(fields);
    const build = (): StructValue => ({ kind: 'struct', typeName, fields: { ...fields } });
    if (keys.length <= 8) {
      keys.sort();
      const fp = keys.map((k) => `${k}=${fields[k]}`).join(',');
      return this.internComposite(`S|${typeName}|${fp}`, build);
    }
    const vid = this.pool.length;
    this.append(build());
    return vid;
  }

  allocBitset(typeName: string, width: number, bits: string): number {
    const normalized = bits.padStart(width, '0').slice(-width);
    return this.internComposite(`B|${typeName}|${width}|${normalized}`, () => ({
      kind: 'bitset',
      typeName,
      width,
      bits: normalized,
    }));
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
      const src = nextChunks[chunkIdx];
      const modifiedChunk = new Uint32Array(Math.max(src?.length ?? 0, offset + 1));
      if (src) modifiedChunk.set(src);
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
        const grown = new Uint32Array(lastChunk.length + 1);
        grown.set(lastChunk);
        grown[lastChunk.length] = valueVid;
        nextChunks[nextChunks.length - 1] = grown;
      } else {
        nextChunks.push(new Uint32Array([valueVid]));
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
    ...(frame.selfOwner
      ? {
          selfOwner: {
            ...(frame.selfOwner.frameId !== undefined ? { frameId: frame.selfOwner.frameId } : {}),
            path: [...frame.selfOwner.path],
          },
        }
      : {}),
    ...(frame.refAliases
      ? {
          refAliases: Object.fromEntries(
            Object.entries(frame.refAliases).map(([k, v]) => [
              k,
              { ...(v.frameId !== undefined ? { frameId: v.frameId } : {}), path: [...v.path] },
            ])
          ),
        }
      : {}),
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

  const frameUpdates: FrameStateUpdate[] = [];
  for (let fi = 0; fi < commonLen; fi++) {
    const prevF = prevStack[fi];
    const nextF = nextStack[fi];

    const removedLocals = Object.keys(prevF.locals).filter((k) => !(k in nextF.locals));
    const removedArgs = Object.keys(prevF.args).filter((k) => !(k in nextF.args));

    const argUpdates: Record<string, number> = {};
    let hasArgUpdates = false;
    for (const k of Object.keys(nextF.args)) {
      if (prevF.args[k] !== nextF.args[k]) {
        argUpdates[k] = nextF.args[k];
        hasArgUpdates = true;
      }
    }

    const localUpdates: Record<string, number> = {};
    let hasLocalUpdates = false;
    for (const k of Object.keys(nextF.locals)) {
      if (prevF.locals[k] !== nextF.locals[k]) {
        localUpdates[k] = nextF.locals[k];
        hasLocalUpdates = true;
      }
    }

    const retChanged =
      prevF.returnValueVid !== nextF.returnValueVid && nextF.returnValueVid !== undefined;

    if (
      removedLocals.length === 0 &&
      removedArgs.length === 0 &&
      !hasArgUpdates &&
      !hasLocalUpdates &&
      !retChanged
    ) {
      continue;
    }

    if (nextStack.length > 0 && nextStack.length === commonLen && fi === commonLen - 1) {
      if (removedLocals.length) diff.removedLocals = removedLocals;
      if (removedArgs.length) diff.removedArgs = removedArgs;
      if (hasArgUpdates) diff.topFrameArgUpdates = argUpdates;
      if (hasLocalUpdates) diff.topFrameLocalUpdates = localUpdates;
      if (retChanged) diff.topFrameReturnVid = nextF.returnValueVid;
    } else {
      const fu: FrameStateUpdate = { frameIndex: fi };
      if (removedLocals.length) fu.removedLocals = removedLocals;
      if (removedArgs.length) fu.removedArgs = removedArgs;
      if (hasArgUpdates) fu.argUpdates = argUpdates;
      if (hasLocalUpdates) fu.localUpdates = localUpdates;
      if (retChanged) fu.returnValueVid = nextF.returnValueVid;
      frameUpdates.push(fu);
    }
  }
  if (frameUpdates.length > 0) {
    diff.frameUpdates = frameUpdates;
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

  if (diff.frameUpdates) {
    for (const fu of diff.frameUpdates) {
      const target = callStack[fu.frameIndex];
      if (!target) continue;
      for (const k of fu.removedLocals ?? []) delete target.locals[k];
      for (const k of fu.removedArgs ?? []) delete target.args[k];
      if (fu.argUpdates) {
        for (const [k, vid] of Object.entries(fu.argUpdates)) {
          target.args[k] = vid;
        }
      }
      if (fu.localUpdates) {
        for (const [k, vid] of Object.entries(fu.localUpdates)) {
          target.locals[k] = vid;
        }
      }
      if (fu.returnValueVid !== undefined) {
        target.returnValueVid = fu.returnValueVid;
      }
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

// Keep one immutable predecessor when a diff spans two compressed pages.
// The display pin is independent of the disposable replay cache.
const displayPredecessors = new WeakMap<TracePayload, { index: number; state: ResolvedStepState }>();

export function isDisplayReady(trace: TracePayload, index: number): boolean {
  const z = trace.zram;
  return !z || (z.isStepHot(index) &&
    (index === 0 || index % z.pageSize !== 0 || z.isStepHot(index - 1)));
}

export async function prepareDisplay(trace: TracePayload, index: number) {
  const z = trace.zram;
  if (!z) return null;
  let previous: ResolvedStepState | null = null;
  if (index > 0 && index % z.pageSize === 0) {
    await z.ensureStepHot(index - 1);
    previous = resolveStepState(trace, index - 1);
    if (!previous) throw new Error('Missing previous trace step');
  }
  await z.ensureStepHot(index);
  if (!trace.steps[index]) throw new Error('Missing trace step');
  return previous;
}

export function pinDisplay(trace: TracePayload, index: number, previous?: ResolvedStepState | null) {
  const z = trace.zram;
  if (!z) return;
  if (index > 0 && index % z.pageSize === 0) {
    const state = previous ?? resolveStepState(trace, index - 1);
    if (state) displayPredecessors.set(trace, { index: index - 1, state });
  } else {
    displayPredecessors.delete(trace);
  }
  z.prefetchAround(index);
}

export function clearStepCache(): void {
  lastResolvedTrace = null;
  lastResolvedIdx = -1;
  lastResolvedState = null;
  stepCacheByTrace = new WeakMap<TracePayload, Map<number, ResolvedStepState>>();
}

const DECODED_MILESTONES: ReadonlyArray<TraceStep['milestone']> = [
  undefined,
  'call',
  'return',
  'output',
];
const DECODED_EVENTS: ReadonlyArray<StepEventType> = [
  'line',
  'call',
  'return',
  'io_read',
  'io_write',
];

export function getStepLine(trace: TracePayload | null, stepIndex: number): number {
  if (!trace || trace.steps.length === 0) return 1;
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  if (trace.zram) return trace.zram.stepLines[clamped] ?? 1;
  return trace.steps[clamped]?.line ?? 1;
}

export function getStepMilestone(
  trace: TracePayload | null,
  stepIndex: number
): TraceStep['milestone'] {
  if (!trace || trace.steps.length === 0) return undefined;
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  if (trace.zram) return DECODED_MILESTONES[trace.zram.milestones[clamped]];
  return trace.steps[clamped]?.milestone;
}

export function getStepEventType(trace: TracePayload | null, stepIndex: number): StepEventType {
  if (!trace || trace.steps.length === 0) return 'line';
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  if (trace.zram) return DECODED_EVENTS[trace.zram.eventTypes[clamped]] ?? 'line';
  return trace.steps[clamped]?.eventType ?? 'line';
}

export function getStdoutAtStep(trace: TracePayload | null, stepIndex: number): string {
  if (!trace) return '';
  if (trace.steps.length === 0) return trace.fullStdout;
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  const len = trace.zram
    ? (trace.zram.stdoutLens[clamped] ?? 0)
    : (trace.steps[clamped]?.io.stdoutLen ?? 0);
  return trace.fullStdout.slice(0, len);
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

  if (!trace.steps[clamped]) {
    const pinned = displayPredecessors.get(trace);
    return pinned?.index === clamped ? pinned.state : null;
  }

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
    const targetStep = trace.steps[clamped];
    if (!targetStep) return null;
    startIdx = clamped;
    globals = { ...prevCached.globals };
    callStack = prevCached.callStack.map(cloneFrame);
    applyStepDiff(globals, callStack, targetStep.diff);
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
      const st = trace.steps[i];
      if (!st) return null;
      applyStepDiff(globals, callStack, st.diff);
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
    case 'ndarray':
      return `ndarray(${val.shape.join('×')}, ${val.dtype})`;
    case 'dataframe':
      return `${val.typeName}(${val.totalRows}×${val.totalCols})`;
  }
}

export function resolvePathVid(
  valuePool: readonly TraceValue[],
  rootVids: Record<string, number>,
  dottedPath: string
): number | undefined {
  if (!dottedPath) return undefined;
  if (Object.prototype.hasOwnProperty.call(rootVids, dottedPath)) {
    return rootVids[dottedPath];
  }
  const parts = dottedPath.split('.');
  let vid: number | undefined = Object.prototype.hasOwnProperty.call(rootVids, parts[0])
    ? rootVids[parts[0]]
    : undefined;
  for (let i = 1; i < parts.length && vid !== undefined; i++) {
    const val = valuePool[vid];
    if (!val) return undefined;
    const key = parts[i];
    if (val.kind === 'struct' && Object.prototype.hasOwnProperty.call(val.fields, key)) {
      vid = val.fields[key];
    } else if (val.kind === 'pair' && (key === 'first' || key === 'second')) {
      vid = key === 'first' ? val.firstVid : val.secondVid;
    } else {
      return undefined;
    }
  }
  return vid;
}

export function resolveScopedPathVid(
  trace: TracePayload | null,
  resolved: ResolvedStepState | null,
  dottedPath: string,
  ownerFrameId?: string
): number | undefined {
  if (!trace || !resolved || !dottedPath) return undefined;
  if (ownerFrameId === 'global') {
    return resolvePathVid(trace.valuePool, resolved.globals, dottedPath);
  }
  if (ownerFrameId) {
    const frame = resolved.callStack.find((f) => f.frameId === ownerFrameId);
    if (frame) {
      const fromLocals = resolvePathVid(trace.valuePool, frame.locals, dottedPath);
      if (fromLocals !== undefined) return fromLocals;
      const fromArgs = resolvePathVid(trace.valuePool, frame.args, dottedPath);
      if (fromArgs !== undefined) return fromArgs;
    }
  }
  const fromActive = resolvePathVid(trace.valuePool, resolved.activeVarVids, dottedPath);
  if (fromActive !== undefined) return fromActive;
  for (let i = resolved.callStack.length - 1; i >= 0; i--) {
    const f = resolved.callStack[i];
    const v =
      resolvePathVid(trace.valuePool, f.locals, dottedPath) ??
      resolvePathVid(trace.valuePool, f.args, dottedPath);
    if (v !== undefined) return v;
  }
  return resolvePathVid(trace.valuePool, resolved.globals, dottedPath);
}
