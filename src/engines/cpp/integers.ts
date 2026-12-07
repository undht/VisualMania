// Decimal strings preserve integers outside JS's safe range across JSON and workers.
export function exact(n: bigint): number | string {
  return Number.isSafeInteger(Number(n)) ? Number(n) : n.toString();
}

export function integer(value: number | string | boolean): bigint {
  return BigInt(typeof value === 'number' ? Math.trunc(value) : value);
}

export function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}

export function calculate(op: string, a: bigint, b: bigint, line: number) {
  if ((op === '/' || op === '%') && b === 0n) throw { line, message: 'Division or modulo by zero (SIGFPE)' };
  if ((op === '<<' || op === '>>') && (b < 0n || b >= 64n)) throw { line, message: 'Shift count outside supported range' };
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return a / b;
    case '%': return a % b;
    case '&': return a & b;
    case '|': return a | b;
    case '^': return a ^ b;
    case '<<': return a << b;
    case '>>': return a >> b;
    case '==': return a === b;
    case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    case '>=': return a >= b;
    default: throw { line, message: 'Unsupported integer operator ' + op };
  }
}
