import { seeded, shuffled } from '../utils/seeded';

export type Shape = 'number' | 'array' | 'signed' | 'window' | 'permutation' | 'string' | 'matrix'
  | 'graph' | 'directed' | 'tree' | 'queries' | 'batch';
export interface StressConfig {
  minN: number; maxN: number; low: number; high: number; trials: number; seed: number;
  extremes: boolean; repeats: boolean; sorted: boolean; minimize: boolean;
}
export function defaults(shape: Shape): StressConfig {
  return { minN: 1, maxN: shape === 'number' ? 12 : 16, low: shape === 'signed' ? -8 : 1,
    high: shape === 'signed' ? 8 : 17, trials: shape === 'number' ? 12 : 24, seed: 1,
    extremes: true, repeats: true, sorted: false, minimize: true };
}
export const isArrayShape = (s: Shape) => s === 'array' || s === 'signed' || s === 'window';
export const hasValues = (s: Shape) => isArrayShape(s) || ['matrix','batch','queries'].includes(s);
export const canShrink = (s: Shape) => isArrayShape(s) || s === 'number' || s === 'string';
export function validConfig(s: Shape, c: StressConfig) {
  return Object.values(c).every(v => typeof v === 'boolean' || Number.isSafeInteger(v)) &&
    c.minN >= 1 && c.minN <= c.maxN && c.maxN <= (s === 'matrix' ? 64 : 1000) &&
    c.low >= (s === 'signed' ? -1e9 : 1) && c.high <= 1e9 && c.low <= c.high &&
    (!isArrayShape(s) || c.repeats || c.high-c.low+1 >= c.maxN) &&
    c.trials >= 1 && c.trials <= 1000 && c.seed >= 0 && c.seed <= 0xffffffff;
}

// All shapes use 1-based graph vertices and inclusive query endpoints.
export function* stressInputs(shape: Shape, c: StressConfig) {
  if (!validConfig(shape,c)) throw new RangeError('Invalid stress-test settings');
  const rand = seeded(c.seed);
  const sizes = shuffled(Array.from({length:c.maxN-c.minN+1},(_,i) => i+c.minN), c.seed);
  if (c.extremes) sizes.sort((a,b) => Number(b===c.minN)-Number(a===c.minN) || Number(b===c.maxN)-Number(a===c.maxN));
  const seen = new Set<string>();
  for (let i=0; i<c.trials*3 && seen.size<c.trials; i++) {
    if (shape === 'number' && i >= sizes.length) break;
    const n = sizes[i%sizes.length];
    const edge = c.extremes && i < 6 ? i : -1;
    const range = (len: number, f: (j: number) => number|string) => Array.from({length:len},(_,j) => f(j));
    const values = () => {
      const row = range(n, j => edge === 0 ? c.low : edge === 1 ? c.high :
        edge === 2 ? Math.max(c.low,Math.min(0,c.high)) :
        edge === 3 ? (j%2 ? c.high : c.low) : rand(c.low,c.high)) as number[];
      if (isArrayShape(shape) && !c.repeats) {
        // Sparse Fisher-Yates avoids allocating a potentially billion-element domain.
        const pool = new Map<number,number>();
        for (let j=0;j<n;j++) {
          const index = rand(c.low+j,c.high);
          row[j] = pool.get(index) ?? index;
          pool.set(index,pool.get(c.low+j) ?? c.low+j);
        }
      }
      if (c.sorted || edge === 4 || edge === 5) row.sort((a,b) => c.sorted || edge === 4 ? a-b : b-a);
      return row.join(' ');
    };
    let input = String(n);
    if (isArrayShape(shape)) input += (shape === 'window' ? ' '+rand(1,Math.min(1e9,n*c.high)) : '')+'\n'+values();
    if (shape === 'string') input = range(n, () => String.fromCharCode(edge===0 ? 97 : rand(97,122))).join('');
    if (shape === 'permutation') input += '\n'+shuffled(range(n,j => j+1),rand(0,0xffffffff)).join(' ');
    if (shape === 'matrix') input += ' '+n+'\n'+range(n, values).join('\n');
    if (shape === 'batch') input = '3\n'+range(3, () => n+'\n'+values()).join('\n');
    if (shape === 'queries') input += ' '+n+'\n'+values()+'\n'+range(n, () => {
      const l = rand(1,n);
      return l+' '+rand(l,n);
    }).join('\n');
    if (shape === 'tree') input += range(n-1,j => '\n'+(edge===1 ? j+1 : rand(1,j+1))+' '+(j+2)).join('');
    if (shape === 'graph' || shape === 'directed') {
      const edges = new Set<string>();
      const m = edge===0 ? 0 : rand(0,2*n);
      for (let j=0; j<m; j++) {
        const a = rand(1,n), b = rand(1,n);
        if (a !== b) edges.add(shape === 'directed' || a<b ? a+' '+b : b+' '+a);
      }
      input += ' '+edges.size + [...edges].map(e => '\n'+e).join('');
    }
    if (!seen.has(input)) {
      seen.add(input);
      yield input;
    }
  }
}

// Bounded delta debugging. Keep only successful executions with unequal output.
export async function reduceFailure(shape: Shape, c: StressConfig, input: string,
  differs: (input:string) => Promise<boolean>) {
  if (!canShrink(shape)) return input;
  if (shape === 'number') {
    for (let n=c.minN;n<Math.min(Number(input),c.minN+48);n++) if (await differs(String(n))) return String(n);
    return input;
  }
  const [header,row] = input.split('\n');
  const suffix = header.slice(header.split(' ')[0].length);
  let items = shape === 'string' ? [...header] : row.split(' ');
  const format = (xs:string[]) => shape === 'string' ? xs.join('') : xs.length+suffix+'\n'+xs.join(' ');
  let remaining = 48;
  for (let width=Math.ceil(items.length/2);width>=1 && remaining>0;width=Math.floor(width/2)) {
    for (let i=0;i<items.length && items.length>c.minN && remaining>0;) {
      const next = items.slice(0,i).concat(items.slice(i+width));
      if (next.length >= c.minN && --remaining >= 0 && await differs(format(next))) items = next;
      else i+=width;
    }
  }
  if (isArrayShape(shape)) {
    const target = String(Math.max(c.low,Math.min(0,c.high)));
    for (let i=0;i<items.length && remaining>0;i++) {
      if (items[i]===target || (!c.repeats && items.includes(target))) continue;
      const next = items.slice();
      next[i] = target;
      if (c.sorted) next.sort((a,b) => Number(a)-Number(b));
      remaining--;
      if (await differs(format(next))) items = next;
    }
  }
  return format(items);
}
