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
      ? Math.max(min, Math.min(max, Math.trunc(n))) : DEFAULT_LIMITS[key];
  };
  return { maxSteps: read('maxSteps'), memoryMiB: read('memoryMiB') };
}

export class MemoryLimit extends Error {}

// Approximate retained trace storage. Browser heap, runtime and renderer are separate.
export class TraceBudget {
  private remaining: number;
  constructor(memoryMiB: number) { this.remaining = memoryMiB * 1048576; }
  check(bytes: number) {
    if (!Number.isFinite(bytes) || bytes < 0 || bytes > this.remaining) throw new MemoryLimit();
  }
  charge(bytes: number) {
    this.check(bytes);
    this.remaining -= bytes;
  }
  record(value: unknown) { this.charge(64 + JSON.stringify(value).length * 2); }
}
