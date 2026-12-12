// Deterministic 32-bit generator shared by the two test runners.
export function seeded(seed: number) {
  let state = seed >>> 0;
  return (min: number, max: number) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return min + Math.floor(((x ^ (x >>> 14)) >>> 0) / 4294967296 * (max - min + 1));
  };
}

export function shuffled<T>(items: readonly T[], seed: number) {
  const rand = seeded(seed);
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rand(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
