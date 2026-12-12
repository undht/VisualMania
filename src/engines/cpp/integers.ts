// Decimal strings preserve integers outside JS's safe range across JSON and workers.
const MAX_ABS_BIGINT = (1n << 256n) - 1n;

export function exact(n: bigint): number | string {
  const asNum = Number(n);
  return Number.isSafeInteger(asNum) && BigInt(asNum) === n ? asNum : n.toString();
}

export function integer(value: number | string | boolean, line = 1): bigint {
  if (typeof value === 'boolean') return value ? 1n : 0n;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw { line, message: 'Invalid integer conversion from non-finite number' };
    }
    return BigInt(Math.trunc(value));
  }
  const trimmed = value.trim();
  if (/^[+-]?\d+$/.test(trimmed)) return BigInt(trimmed);
  const asNum = Number(trimmed);
  if (trimmed !== '' && Number.isFinite(asNum)) return BigInt(Math.trunc(asNum));
  throw { line, message: `Invalid integer conversion: "${value}"` };
}

export function compareBigInt(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function wrapIntegerType(n: bigint, typeName: string): bigint {
  switch (typeName) {
    case 'int':
    case 'int32_t':
      return BigInt.asIntN(32, n);
    case 'unsigned short':
      return BigInt.asUintN(16, n);
    case 'unsigned int':
    case 'uint32_t':
      return BigInt.asUintN(32, n);
    case 'short':
      return BigInt.asIntN(16, n);
    case 'long':
    case 'long long':
    case 'int64_t':
    case 'ptrdiff_t':
      return BigInt.asIntN(64, n);
    case 'unsigned long':
    case 'unsigned long long':
    case 'uint64_t':
    case 'size_t':
      return BigInt.asUintN(64, n);
    default:
      return n;
  }
}

export function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}

export function calculate(op: string, a: bigint, b: bigint, line: number) {
  if ((op === '/' || op === '%') && b === 0n) {
    throw { line, message: 'Division or modulo by zero (SIGFPE)' };
  }
  if ((op === '<<' || op === '>>') && (b < 0n || b >= 64n)) {
    throw { line, message: 'Shift count outside supported range' };
  }
  let res: bigint | boolean;
  switch (op) {
    case '+': res = a + b; break;
    case '-': res = a - b; break;
    case '*': res = a * b; break;
    case '/': res = a / b; break;
    case '%': res = a % b; break;
    case '&': res = a & b; break;
    case '|': res = a | b; break;
    case '^': res = a ^ b; break;
    case '<<': res = a << b; break;
    case '>>': res = a >> b; break;
    case '==': return a === b;
    case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    case '>=': return a >= b;
    default: throw { line, message: 'Unsupported integer operator ' + op };
  }
  if (res > MAX_ABS_BIGINT || res < -MAX_ABS_BIGINT) {
    throw { line, message: 'Integer overflow: value exceeds 256-bit precision limit' };
  }
  return res;
}
