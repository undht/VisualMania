import { fallback } from './errors';


// MT19937 with CPython's little-endian integer seed expansion and rejection sampling.
export class PythonRandom {
  private mt = new Uint32Array(624);
  private pos = 625;
  seed(seed: bigint) {
    const words: number[] = [];
    if (seed < 0n) seed = -seed;
    do {
      words.push(Number(seed & 0xffffffffn));
      seed >>= 32n;
    } while (seed);
    const m = this.mt;
    m[0] = 19650218;
    for (let i = 1; i < 624; i++) m[i] = Math.imul(m[i - 1] ^ (m[i - 1] >>> 30), 1812433253) + i;
    let i = 1,
      j = 0;
    for (let pass = 0; pass < 2; pass++) {
      const count = pass ? 623 : Math.max(624, words.length);
      for (let k = 0; k < count; k++) {
        m[i] =
          (m[i] ^ Math.imul(m[i - 1] ^ (m[i - 1] >>> 30), pass ? 1566083941 : 1664525)) +
          (pass ? -i : words[j] + j);
        if (++i === 624) {
          m[0] = m[623];
          i = 1;
        }
        j = (j + 1) % words.length;
      }
    }
    m[0] = 0x80000000;
    this.pos = 624;
  }
  private word() {
    const m = this.mt;
    if (this.pos === 625) {
      const seed = new Uint32Array(1);
      crypto.getRandomValues(seed);
      this.seed(BigInt(seed[0]));
    }
    if (this.pos === 624) {
      for (let i = 0; i < 624; i++) {
        const y = (m[i] & 0x80000000) | (m[(i + 1) % 624] & 0x7fffffff);
        m[i] = m[(i + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.pos = 0;
    }
    let y = m[this.pos++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    return (y ^ (y >>> 18)) >>> 0;
  }
  below(n: bigint) {
    if (n <= 0n || n > 0xffffffffn) fallback('random range');
    const shift = 32 - n.toString(2).length;
    let r: bigint;
    do {
      r = BigInt(this.word() >>> shift);
    } while (r >= n);
    return r;
  }
  random() {
    return ((this.word() >>> 5) * 67108864 + (this.word() >>> 6)) / 9007199254740992;
  }
}
