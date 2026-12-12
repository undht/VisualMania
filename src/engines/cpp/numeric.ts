import { calculate, wrapIntegerType } from './integers';

// VisualMania models long, long long and size_t as 64-bit.
const unsigned = new Set(['unsigned int','unsigned long','unsigned long long','unsigned short','uint32_t','uint64_t','size_t']);
const wide = new Set(['long','long long','int64_t','ptrdiff_t','unsigned long','unsigned long long','uint64_t','size_t']);
export const isUnsigned = (type: string) => unsigned.has(type);

export function integerOperation(op: string, a: bigint, left: string, b: bigint, right: string, line: number) {
  // short promotes to int. Shifts promote each operand separately.
  const shift = op === '<<' || op === '>>';
  const types = shift ? [left] : [left, right];
  const bits = types.some(t => wide.has(t)) ? 64 : 32;
  const useUnsigned = types.some(t => isUnsigned(t) && t !== 'unsigned short' && wide.has(t) === (bits === 64));
  const type = bits === 64 ? (useUnsigned ? 'unsigned long long' : 'long long') : (useUnsigned ? 'unsigned int' : 'int');
  if (useUnsigned) {
    a = BigInt.asUintN(bits, a);
    if (!shift) b = BigInt.asUintN(bits, b);
  }
  const value = calculate(op, a, b, line);
  return { type, value: useUnsigned && typeof value === 'bigint' ? wrapIntegerType(value,type) : value };
}

// Round the exact IEEE-754 value to decimal, ties to even, as in GNU iostreams.
// Multiplying the floating value by 10**digits first would introduce double rounding.
export function fixedDecimal(value: number, digits: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(value));
  const bits = view.getBigUint64(0);
  const exponent = Number(bits >> 52n);
  const significand = (bits & ((1n << 52n) - 1n)) + (exponent ? 1n << 52n : 0n);
  const shift = BigInt((exponent || 1) - 1075);
  const numerator = significand * 10n ** BigInt(digits) << (shift > 0n ? shift : 0n);
  const divisor = 1n << (shift < 0n ? -shift : 0n);
  let rounded = numerator / divisor;
  const twice = 2n * (numerator % divisor);
  if (twice > divisor || (twice === divisor && rounded % 2n)) rounded++;
  const raw = rounded.toString().padStart(digits+1,'0');
  return (value < 0 || Object.is(value,-0) ? '-' : '') +
    (digits ? raw.slice(0,-digits) + '.' + raw.slice(-digits) : raw);
}
