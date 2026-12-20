import type {
  KeyframeSnapshot,
  StepEventType,
  TracePayload,
  TraceStep,
  TraceZramHandle,
  TraceZramStats,
} from './trace';

export const ZRAM_PAGE_SIZE = 256;
export const ZRAM_MIN_STEPS = 256;
export const ZRAM_DEFAULT_MAX_HOT_PAGES = 3;

export interface AttachZramOptions {
  pageSize?: number;
  minSteps?: number;
  maxHotPages?: number;
  keepStepIndex?: number;
  autoCompress?: boolean;
}

interface ZramPage {
  index: number;
  start: number;
  end: number;
  hot: boolean;
  rawBytes: number;
  compressed: Uint8Array | null;
  compressing: Promise<void> | null;
  hydrating: Promise<void> | null;
  lastUsed: number;
  mutatedVars: Set<string>;
  keyframeIndices: number[];
}

interface SerializedZramPage {
  s: TraceStep[];
  k: Array<[number, KeyframeSnapshot]>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function hasNativeCompressionStream(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

async function runByteStream(
  input: Uint8Array,
  transform: TransformStream<Uint8Array, Uint8Array>,
  expectedBytes?: number
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  // Concurrent write + read avoids Web Stream backpressure deadlocks on pages > 64 KiB.
  const writePromise = (async () => {
    await writer.write(input);
    await writer.close();
  })();

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        if (expectedBytes !== undefined && totalLen + value.byteLength > expectedBytes) {
          const error = new Error('ZRAM page exceeds original size');
          await reader.cancel(error).catch(() => {});
          throw error;
        }
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
  })();

  // Cancelling an oversized read can also reject writer.close(). Let both
  // sides settle so that the secondary close error cannot mask the cause.
  const [read, write] = await Promise.allSettled([readPromise, writePromise]);
  if (read.status === 'rejected') throw read.reason;
  if (write.status === 'rejected') throw write.reason;
  if (expectedBytes !== undefined && totalLen !== expectedBytes) {
    throw new Error('Truncated ZRAM page');
  }

  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return out;
}

let zramFormat: 'deflate-raw' | 'deflate' | null = null;

function getZramFormat(): 'deflate-raw' | 'deflate' {
  if (zramFormat) return zramFormat;
  try {
    new CompressionStream('deflate-raw');
    zramFormat = 'deflate-raw';
  } catch {
    zramFormat = 'deflate';
  }
  return zramFormat;
}

async function deflateBytes(input: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream(getZramFormat()) as unknown as TransformStream<
    Uint8Array,
    Uint8Array
  >;
  return runByteStream(input, stream);
}

async function inflateBytes(input: Uint8Array, expectedBytes: number): Promise<Uint8Array> {
  const stream = new DecompressionStream(getZramFormat()) as unknown as TransformStream<
    Uint8Array,
    Uint8Array
  >;
  return runByteStream(input, stream, expectedBytes);
}

function encodeMilestone(m: TraceStep['milestone']): number {
  if (m === 'call') return 1;
  if (m === 'return') return 2;
  if (m === 'output') return 3;
  return 0;
}

function encodeEventType(e: StepEventType): number {
  switch (e) {
    case 'call':
      return 1;
    case 'return':
      return 2;
    case 'io_read':
      return 3;
    case 'io_write':
      return 4;
    default:
      return 0;
  }
}

export function attachTraceZram(
  trace: TracePayload,
  options?: AttachZramOptions
): TraceZramHandle | undefined {
  if (!hasNativeCompressionStream()) return undefined;
  const n = trace.steps.length;
  const minSteps = Math.max(1, options?.minSteps ?? ZRAM_MIN_STEPS);
  if (n < minSteps) return undefined;

  if (trace.zram) {
    return trace.zram;
  }

  // Page-local replay needs its initial keyframe even if the previous page is cold.
  const interval = Math.max(1, trace.keyframeInterval || 1);
  const requestedSize = Math.max(16, options?.pageSize ?? ZRAM_PAGE_SIZE);
  const pageSize = Math.ceil(requestedSize / interval) * interval;
  const maxHotPages = Math.max(1, options?.maxHotPages ?? ZRAM_DEFAULT_MAX_HOT_PAGES);
  const totalPages = Math.ceil(n / pageSize);

  const stepLines = new Uint32Array(n);
  const stdoutLens = new Uint32Array(n);
  const milestones = new Uint8Array(n);
  const eventTypes = new Uint8Array(n);

  const pages: ZramPage[] = new Array(totalPages);
  let tick = 1;
  let pinnedPageIdx = Math.floor(
    Math.max(0, Math.min(n - 1, options?.keepStepIndex ?? 0)) / pageSize
  );
  let disposed = false;
  let activeCompressionPass: Promise<void> = Promise.resolve();

  for (let p = 0; p < totalPages; p++) {
    const start = p * pageSize;
    const end = Math.min(n, start + pageSize);
    const mutatedVars = new Set<string>();
    for (let i = start; i < end; i++) {
      const st = trace.steps[i];
      if (!st) continue;
      stepLines[i] = st.line;
      stdoutLens[i] = st.io.stdoutLen;
      milestones[i] = encodeMilestone(st.milestone);
      eventTypes[i] = encodeEventType(st.eventType);
      for (let j = 0; j < st.mutations.length; j++) {
        mutatedVars.add(st.mutations[j].variableName);
      }
    }
    pages[p] = {
      index: p,
      start,
      end,
      hot: true,
      rawBytes: 0,
      compressed: null,
      compressing: null,
      hydrating: null,
      lastUsed: p === pinnedPageIdx ? ++tick : 0,
      mutatedVars,
      keyframeIndices: [],
    };
  }

  for (const rawKey of Object.keys(trace.keyframes)) {
    const kfIdx = Number(rawKey);
    if (!Number.isFinite(kfIdx) || kfIdx < 0 || kfIdx >= n) continue;
    const pIdx = Math.floor(kfIdx / pageSize);
    pages[pIdx]?.keyframeIndices.push(kfIdx);
  }

  const compressPage = async (page: ZramPage): Promise<void> => {
    if (disposed || page.compressed !== null) return;
    if (page.compressing) {
      await page.compressing;
      return;
    }

    const work = (async () => {
      if (disposed || !page.hot || page.compressed !== null) return;
      const stepsSlice = trace.steps.slice(page.start, page.end);
      for (let i = 0; i < stepsSlice.length; i++) {
        if (!stepsSlice[i]) return;
      }
      const keyframesSlice: Array<[number, KeyframeSnapshot]> = [];
      for (let i = 0; i < page.keyframeIndices.length; i++) {
        const kfIdx = page.keyframeIndices[i];
        const snap = trace.keyframes[kfIdx];
        if (snap) keyframesSlice.push([kfIdx, snap]);
      }
      const payload: SerializedZramPage = { s: stepsSlice, k: keyframesSlice };
      const encoded = textEncoder.encode(JSON.stringify(payload));
      const zipped = await deflateBytes(encoded);
      if (disposed) return;
      page.rawBytes = encoded.byteLength;
      page.compressed = zipped;
    })().finally(() => {
      page.compressing = null;
    });

    page.compressing = work;
    await work;
  };

  const evictPage = (page: ZramPage): void => {
    if (disposed || !page.hot || page.compressed === null || page.hydrating) return;
    page.hot = false;
    for (let i = page.start; i < page.end; i++) {
      trace.steps[i] = undefined as unknown as TraceStep;
    }
    for (let i = 0; i < page.keyframeIndices.length; i++) {
      delete trace.keyframes[page.keyframeIndices[i]];
    }
  };

  const evictColdPages = (keepStepIndex: number, limit = maxHotPages, loadingPage = -1): void => {
    if (disposed) return;
    const clamped = Math.max(0, Math.min(n - 1, keepStepIndex));
    const keepPage = Math.floor(clamped / pageSize);
    pinnedPageIdx = keepPage;
    const cap = Math.max(1, limit);

    // Avoid allocating a filtered array on every scrub tick: first count hot pages and return early.
    let hotCount = 0;
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].hot) hotCount++;
    }
    if (hotCount <= cap) return;

    const candidates: ZramPage[] = [];
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (p.hot && p.index !== keepPage && p.index !== loadingPage) candidates.push(p);
    }
    candidates.sort((a, b) => a.lastUsed - b.lastUsed);

    let excess = hotCount - cap;
    for (let i = 0; i < candidates.length && excess > 0; i++) {
      const p = candidates[i];
      if (p.compressed !== null && !p.hydrating) {
        evictPage(p);
        excess--;
      } else if (!p.compressing && !p.hydrating) {
        const snapTick = p.lastUsed;
        void compressPage(p).then(() => {
          if (disposed || p.lastUsed > snapTick || p.index === pinnedPageIdx) return;
          let currentHot = 0;
          for (let k = 0; k < pages.length; k++) {
            if (pages[k].hot) currentHot++;
          }
          if (currentHot > cap) {
            evictPage(p);
          }
        });
        excess--;
      }
    }
  };

  const ensureStepHot = async (stepIndex: number, speculative = false): Promise<void> => {
    if (disposed || n === 0) return;
    const clamped = Math.max(0, Math.min(n - 1, stepIndex));
    const pageIdx = Math.floor(clamped / pageSize);
    const page = pages[pageIdx];
    if (!page) return;

    page.lastUsed = ++tick;
    if (page.hot) return;
    if (page.hydrating) {
      await page.hydrating;
      return;
    }

    const work = (async () => {
      if (disposed || !page.compressed) return;
      const raw = await inflateBytes(page.compressed, page.rawBytes);
      if (disposed) return;
      const parsed = JSON.parse(textDecoder.decode(raw)) as SerializedZramPage;
      // Check the whole page against resident metadata before restoring any step.
      if (!Array.isArray(parsed?.s) || parsed.s.length !== page.end - page.start ||
          !Array.isArray(parsed.k) || parsed.k.length !== page.keyframeIndices.length ||
          parsed.s.some((step, i) => !Array.isArray(step?.mutations) ||
            step.line !== stepLines[page.start + i] || step.io?.stdoutLen !== stdoutLens[page.start + i]) ||
          parsed.k.some((pair, i) => !Array.isArray(pair) || pair.length !== 2 ||
            pair[0] !== page.keyframeIndices[i] || pair[1]?.stepIndex !== pair[0] ||
            !Array.isArray(pair[1].callStack))) {
        throw new Error('Invalid ZRAM page');
      }
      for (let i = 0; i < parsed.s.length; i++) {
        trace.steps[page.start + i] = parsed.s[i];
      }
      for (let i = 0; i < parsed.k.length; i++) {
        const [kfIdx, snap] = parsed.k[i];
        trace.keyframes[kfIdx] = snap;
      }
      page.hot = true;
    })().finally(() => {
      page.hydrating = null;
    });

    page.hydrating = work;
    await work;
    if (!disposed) {
      // Reading a page for a search, export or pending jump does not select it.
      // Keep the displayed page until the store commits its new position.
      evictColdPages(pinnedPageIdx * pageSize, maxHotPages, speculative ? -1 : pageIdx);
    }
  };

  const prefetchAround = (stepIndex: number): void => {
    if (disposed || n === 0) return;
    const clamped = Math.max(0, Math.min(n - 1, stepIndex));
    const pageIdx = Math.floor(clamped / pageSize);
    const page = pages[pageIdx];
    if (!page) return;

    page.lastUsed = ++tick;
    if (pinnedPageIdx !== pageIdx) evictColdPages(clamped);
    if (maxHotPages <= 1) return;

    const offset = clamped - page.start;
    if (offset >= pageSize / 2 && pageIdx + 1 < pages.length && !pages[pageIdx + 1].hot) {
      void ensureStepHot((pageIdx + 1) * pageSize, true).catch(() => {});
    } else if (offset < pageSize / 2 && pageIdx - 1 >= 0 && !pages[pageIdx - 1].hot) {
      void ensureStepHot((pageIdx - 1) * pageSize, true).catch(() => {});
    }
  };

  const compressAllCold = (keepStepIndex: number, limit = maxHotPages): Promise<void> => {
    pinnedPageIdx = Math.floor(Math.max(0, Math.min(n - 1, keepStepIndex)) / pageSize);
    activeCompressionPass = activeCompressionPass.then(async () => {
      if (disposed || n === 0) return;
      const clampedKeep = Math.max(0, Math.min(n - 1, keepStepIndex));
      const center = Math.floor(clampedKeep / pageSize);
      const effectiveMaxHot = Math.max(1, limit);

      const keptSet = new Set<number>([center]);
      if (effectiveMaxHot >= 2 && center + 1 < totalPages) keptSet.add(center + 1);
      if (effectiveMaxHot >= 3 && center - 1 >= 0) keptSet.add(center - 1);

      for (const kIdx of keptSet) {
        if (pages[kIdx]) pages[kIdx].lastUsed = ++tick;
      }

      let processed = 0;
      for (let pIdx = 0; pIdx < pages.length; pIdx++) {
        if (disposed) return;
        const p = pages[pIdx];
        if (keptSet.has(p.index)) continue;
        const tickBefore = p.lastUsed;
        await compressPage(p);
        if (
          !disposed &&
          p.lastUsed === tickBefore &&
          !keptSet.has(p.index) &&
          p.index !== pinnedPageIdx
        ) {
          evictPage(p);
        }
        processed++;
        if (pages.length > 6 && processed % 2 === 0) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      if (!disposed) {
        evictColdPages(pinnedPageIdx * pageSize, effectiveMaxHot);
      }
    });
    return activeCompressionPass;
  };

  const handle: TraceZramHandle = {
    pageSize,
    totalSteps: n,
    stepLines,
    stdoutLens,
    milestones,
    eventTypes,
    isPageHot: (pageIdx) => Boolean(pages[pageIdx]?.hot),
    isStepHot: (stepIndex) => {
      const clamped = Math.max(0, Math.min(n - 1, stepIndex));
      return Boolean(pages[Math.floor(clamped / pageSize)]?.hot);
    },
    ensureStepHot,
    prefetchAround,
    evictColdPages,
    compressAllCold,
    pageHasVarMutation: (pageIdx, varName) => Boolean(pages[pageIdx]?.mutatedVars.has(varName)),
    getStats: (): TraceZramStats => {
      let hotPages = 0;
      let compressedPages = 0;
      let rawBytes = 0;
      let compressedBytes = 0;
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        if (p.hot) hotPages++;
        if (p.compressed !== null) {
          compressedPages++;
          rawBytes += p.rawBytes;
          compressedBytes += p.compressed.byteLength;
        }
      }
      return {
        totalPages,
        hotPages,
        compressedPages,
        rawBytes,
        compressedBytes,
        ratio: compressedBytes > 0 ? rawBytes / compressedBytes : 1,
      };
    },
    dispose: () => {
      disposed = true;
      for (let i = 0; i < pages.length; i++) {
        pages[i].compressed = null;
        pages[i].compressing = null;
        pages[i].hydrating = null;
        pages[i].mutatedVars.clear();
        pages[i].keyframeIndices.length = 0;
      }
    },
  };

  trace.zram = handle;

  if (options?.autoCompress !== false) {
    void compressAllCold(options?.keepStepIndex ?? 0, maxHotPages);
  }

  return handle;
}
