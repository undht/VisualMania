export interface TraceLimits {
  maxSteps: number;
  memoryMiB: number;
}

export const DEFAULT_LIMITS: TraceLimits = { maxSteps: 5000, memoryMiB: 64 };
export const LIMIT_RANGES = { maxSteps: [1, 100000], memoryMiB: [1, 256] } as const;

export function normalizeLimits(input?: Partial<TraceLimits>): TraceLimits {
  const read = (key: keyof TraceLimits) => {
    const n = input?.[key];
    const [min, max] = LIMIT_RANGES[key];
    return typeof n === 'number' && Number.isFinite(n)
      ? Math.max(min, Math.min(max, Math.trunc(n)))
      : DEFAULT_LIMITS[key];
  };
  return { maxSteps: read('maxSteps'), memoryMiB: read('memoryMiB') };
}

export class MemoryLimit extends Error {}

function estimateBytes(value: unknown, depth = 0): number {
  if (depth > 6 || value === null || value === undefined) return 8;
  const t = typeof value;
  if (t === 'boolean' || t === 'number') return 8;
  if (t === 'bigint') return 16;
  if (t === 'string') return 24 + (value as string).length * 2;
  if (ArrayBuffer.isView(value)) return 32 + value.byteLength;
  if (Array.isArray(value)) {
    let total = 32;
    for (let i = 0; i < value.length; i++) {
      total += estimateBytes(value[i], depth + 1);
    }
    return total;
  }
  if (t === 'object') {
    let total = 48;
    const obj = value as Record<string, unknown>;
    for (const k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        total += 24 + k.length * 2 + estimateBytes(obj[k], depth + 1);
      }
    }
    return total;
  }
  return 16;
}

// Approximate retained trace storage. Browser heap, runtime and renderer are separate.
export class TraceBudget {
  private remaining: number;
  constructor(memoryMiB: number) {
    this.remaining = memoryMiB * 1048576;
  }
  check(bytes: number) {
    if (!Number.isFinite(bytes) || bytes < 0 || bytes > this.remaining) throw new MemoryLimit();
  }
  charge(bytes: number) {
    this.check(bytes);
    this.remaining -= bytes;
  }
  record(value: unknown) {
    this.charge(64 + estimateBytes(value));
  }
}
