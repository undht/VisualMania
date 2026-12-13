import type { ResolvedStepState, TracePayload, TraceValue } from '../types/trace';
import {
  formatTraceValueShort,
  getArrayElementAt,
  getArrayLength,
  parseTraceBigInt,
  parseTraceNumber,
} from '../types/traceHelpers';

// Safe, CSP-compliant recursive-descent evaluator for Watch Expressions & Conditional Breakpoints.
// Supports: identifiers, a[i], dp[i][j], a.size(), len(a), pair.first/second, struct.field,
// numbers/BigInts/strings/booleans, arithmetic (+ - * / // %), bitwise (& ^ |),
// comparisons (== != < <= > >=), logical (&& || ! and or not).

type TokKind = 'NUM' | 'STR' | 'ID' | 'OP' | 'PUNC' | 'EOF';
interface Tok {
  kind: TokKind;
  val: string;
}

const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIG = BigInt(Number.MIN_SAFE_INTEGER);

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      let s = '';
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < src.length) {
          i++;
          s += src[i++];
        } else {
          s += src[i++];
        }
      }
      if (src[i] !== q) throw new Error('Unterminated string literal');
      i++;
      out.push({ kind: 'STR', val: s });
      continue;
    }
    if (/\d/.test(ch)) {
      let s = '';
      while (i < src.length && /[\d.]/.test(src[i])) s += src[i++];
      out.push({ kind: 'NUM', val: s });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let s = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) s += src[i++];
      out.push({ kind: 'ID', val: s });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '//'].includes(two)) {
      out.push({ kind: 'OP', val: two });
      i += 2;
      continue;
    }
    if ('+-*/%<>!&|^'.includes(ch)) {
      out.push({ kind: 'OP', val: ch });
      i++;
      continue;
    }
    if ('()[].,'.includes(ch)) {
      out.push({ kind: 'PUNC', val: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected token '${ch}'`);
  }
  out.push({ kind: 'EOF', val: '' });
  return out;
}

type PrimVal = number | bigint | string | boolean | null;
type EvalVal = PrimVal | { __vid: number };

function isVidWrap(v: EvalVal): v is { __vid: number } {
  return typeof v === 'object' && v !== null && '__vid' in v;
}

function unwrapPrimitive(pool: readonly TraceValue[], v: EvalVal): PrimVal {
  if (!isVidWrap(v)) return v;
  const tv = pool[v.__vid];
  if (!tv) return null;
  if (tv.kind === 'primitive') {
    const asBig = parseTraceBigInt(tv);
    if (asBig !== null) {
      if (asBig > MAX_SAFE_BIG || asBig < MIN_SAFE_BIG) return asBig;
      return Number(asBig);
    }
    const asNum = parseTraceNumber(tv);
    return asNum !== null ? asNum : tv.value;
  }
  if (tv.kind === 'bitset') return tv.bits;
  return formatTraceValueShort(pool, v.__vid);
}

function toBigIntExact(u: PrimVal): bigint | null {
  if (typeof u === 'bigint') return u;
  if (typeof u === 'number' && Number.isInteger(u)) return BigInt(u);
  if (typeof u === 'boolean') return u ? 1n : 0n;
  if (typeof u === 'string' && /^[+-]?\d+$/.test(u.trim())) {
    try {
      return BigInt(u.trim());
    } catch {
      return null;
    }
  }
  return null;
}

function toNum(pool: readonly TraceValue[], v: EvalVal): number {
  const u = unwrapPrimitive(pool, v);
  if (typeof u === 'number') return u;
  if (typeof u === 'bigint') return Number(u);
  if (typeof u === 'boolean') return u ? 1 : 0;
  const n = Number(u);
  return Number.isFinite(n) ? n : 0;
}

function toBool(pool: readonly TraceValue[], v: EvalVal): boolean {
  const u = unwrapPrimitive(pool, v);
  if (u === null || u === false || u === 0 || u === 0n || u === '' || u === '0') return false;
  return true;
}

function bigIntFloorDiv(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new Error('Division by zero');
  const q = a / b;
  const r = a % b;
  return r !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q;
}

export interface WatchResult {
  ok: boolean;
  display: string;
  truthy: boolean;
}

export function evaluateWatchExpression(
  expr: string,
  trace: TracePayload | null,
  resolved: ResolvedStepState | null
): WatchResult {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.length > 4096 || !trace || !resolved) {
    return { ok: false, display: '—', truthy: false };
  }

  try {
    const tokens = tokenize(trimmed);
    let pos = 0;
    const pool = trace.valuePool;
    const vars = resolved.activeVarVids;

    const peek = () => tokens[pos] ?? { kind: 'EOF' as const, val: '' };
    const next = () => tokens[pos++] ?? { kind: 'EOF' as const, val: '' };
    const expectPunc = (ch: string) => {
      if (peek().kind !== 'PUNC' || peek().val !== ch) {
        throw new Error(`Expected '${ch}'`);
      }
      next();
    };

    const parseOr = (): EvalVal => {
      let left = parseAnd();
      while (
        (peek().kind === 'OP' && peek().val === '||') ||
        (peek().kind === 'ID' && peek().val === 'or')
      ) {
        next();
        const right = parseAnd();
        left = toBool(pool, left) || toBool(pool, right);
      }
      return left;
    };

    const parseAnd = (): EvalVal => {
      let left = parseEquality();
      while (
        (peek().kind === 'OP' && peek().val === '&&') ||
        (peek().kind === 'ID' && peek().val === 'and')
      ) {
        next();
        const right = parseEquality();
        left = toBool(pool, left) && toBool(pool, right);
      }
      return left;
    };

    const parseEquality = (): EvalVal => {
      let left = parseRel();
      while (peek().kind === 'OP' && (peek().val === '==' || peek().val === '!=')) {
        const op = next().val;
        const right = parseRel();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        let eq: boolean;
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const lb = toBigIntExact(lv);
          const rb = toBigIntExact(rv);
          eq = lb !== null && rb !== null ? lb === rb : String(lv) === String(rv);
        } else if (typeof lv === 'number' && typeof rv === 'number') {
          eq = lv === rv;
        } else {
          eq = String(lv) === String(rv);
        }
        left = op === '==' ? eq : !eq;
      }
      return left;
    };

    const parseRel = (): EvalVal => {
      let left = parseBitOr();
      while (peek().kind === 'OP' && ['<', '<=', '>', '>='].includes(peek().val)) {
        const op = next().val;
        const right = parseBitOr();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const a = toBigIntExact(lv);
          const b = toBigIntExact(rv);
          if (a !== null && b !== null) {
            if (op === '<') left = a < b;
            else if (op === '<=') left = a <= b;
            else if (op === '>') left = a > b;
            else left = a >= b;
            continue;
          }
        }
        const a = toNum(pool, left);
        const b = toNum(pool, right);
        if (op === '<') left = a < b;
        else if (op === '<=') left = a <= b;
        else if (op === '>') left = a > b;
        else left = a >= b;
      }
      return left;
    };

    const parseBitOr = (): EvalVal => {
      let left = parseBitXor();
      while (peek().kind === 'OP' && peek().val === '|') {
        next();
        const right = parseBitXor();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const a = toBigIntExact(lv) ?? BigInt(Math.trunc(toNum(pool, left)));
          const b = toBigIntExact(rv) ?? BigInt(Math.trunc(toNum(pool, right)));
          left = a | b;
        } else {
          left = Math.trunc(toNum(pool, left)) | Math.trunc(toNum(pool, right));
        }
      }
      return left;
    };

    const parseBitXor = (): EvalVal => {
      let left = parseBitAnd();
      while (peek().kind === 'OP' && peek().val === '^') {
        next();
        const right = parseBitAnd();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const a = toBigIntExact(lv) ?? BigInt(Math.trunc(toNum(pool, left)));
          const b = toBigIntExact(rv) ?? BigInt(Math.trunc(toNum(pool, right)));
          left = a ^ b;
        } else {
          left = Math.trunc(toNum(pool, left)) ^ Math.trunc(toNum(pool, right));
        }
      }
      return left;
    };

    const parseBitAnd = (): EvalVal => {
      let left = parseAdd();
      while (peek().kind === 'OP' && peek().val === '&') {
        next();
        const right = parseAdd();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const a = toBigIntExact(lv) ?? BigInt(Math.trunc(toNum(pool, left)));
          const b = toBigIntExact(rv) ?? BigInt(Math.trunc(toNum(pool, right)));
          left = a & b;
        } else {
          left = Math.trunc(toNum(pool, left)) & Math.trunc(toNum(pool, right));
        }
      }
      return left;
    };

    const parseAdd = (): EvalVal => {
      let left = parseMul();
      while (peek().kind === 'OP' && (peek().val === '+' || peek().val === '-')) {
        const op = next().val;
        const right = parseMul();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const a = toBigIntExact(lv);
          const b = toBigIntExact(rv);
          if (a !== null && b !== null) {
            left = op === '+' ? a + b : a - b;
            continue;
          }
        }
        left = op === '+' ? toNum(pool, left) + toNum(pool, right) : toNum(pool, left) - toNum(pool, right);
      }
      return left;
    };

    const parseMul = (): EvalVal => {
      let left = parseUnary();
      while (peek().kind === 'OP' && ['*', '/', '//', '%'].includes(peek().val)) {
        const op = next().val;
        const right = parseUnary();
        const lv = unwrapPrimitive(pool, left);
        const rv = unwrapPrimitive(pool, right);
        if (typeof lv === 'bigint' || typeof rv === 'bigint') {
          const a = toBigIntExact(lv);
          const b = toBigIntExact(rv);
          if (a !== null && b !== null) {
            if (op === '*') {
              left = a * b;
              continue;
            }
            if (b === 0n) throw new Error('Division by zero');
            if (op === '//') {
              left = bigIntFloorDiv(a, b);
              continue;
            }
            if (op === '%') {
              left = a % b;
              continue;
            }
            left = a % b === 0n ? a / b : Number(a) / Number(b);
            continue;
          }
        }
        const a = toNum(pool, left);
        const b = toNum(pool, right);
        if (op === '*') left = a * b;
        else if (op === '/') {
          if (b === 0) throw new Error('Division by zero');
          left = a / b;
        } else if (op === '//') {
          if (b === 0) throw new Error('Division by zero');
          left = Math.floor(a / b);
        } else {
          if (b === 0) throw new Error('Modulo by zero');
          left = a % b;
        }
      }
      return left;
    };

    const parseUnary = (): EvalVal => {
      if (peek().kind === 'OP' && peek().val === '-') {
        next();
        const inner = parseUnary();
        const u = unwrapPrimitive(pool, inner);
        if (typeof u === 'bigint') return -u;
        return -toNum(pool, inner);
      }
      if (
        (peek().kind === 'OP' && peek().val === '!') ||
        (peek().kind === 'ID' && peek().val === 'not')
      ) {
        next();
        return !toBool(pool, parseUnary());
      }
      return parsePostfix();
    };

    const parsePostfix = (): EvalVal => {
      let cur = parsePrimary();
      while (true) {
        if (peek().kind === 'PUNC' && peek().val === '[') {
          next();
          const idxVal = parseOr();
          expectPunc(']');
          if (!isVidWrap(cur)) return null;
          const tv = pool[cur.__vid];
          if (!tv) return null;
          const idx = Math.trunc(toNum(pool, idxVal));
          if (tv.kind === 'array') {
            const len = getArrayLength(tv);
            const normIdx = idx < 0 ? len + idx : idx;
            const elemVid = getArrayElementAt(tv, normIdx);
            cur = elemVid !== undefined ? { __vid: elemVid } : null;
          } else if (tv.kind === 'stl_linear') {
            const normIdx = idx < 0 ? tv.elementVids.length + idx : idx;
            const elemVid = tv.elementVids[normIdx];
            cur = elemVid !== undefined ? { __vid: elemVid } : null;
          } else if (tv.kind === 'stl_associative') {
            const keyStr = String(unwrapPrimitive(pool, idxVal));
            const match = tv.entries.find(
              (e) =>
                formatTraceValueShort(pool, e.keyVid).replace(/^"|"$/g, '') === keyStr
            );
            cur = match && match.valueVid !== undefined ? { __vid: match.valueVid } : null;
          } else if (tv.kind === 'primitive' && typeof tv.value === 'string') {
            cur = tv.value[idx] ?? null;
          } else {
            cur = null;
          }
          continue;
        }
        if (peek().kind === 'PUNC' && peek().val === '.') {
          next();
          const prop = next().val;
          if (peek().val === '(') {
            next();
            expectPunc(')');
          }
          if (!isVidWrap(cur)) return null;
          const tv = pool[cur.__vid];
          if (!tv) return null;
          if (prop === 'size' || prop === 'length') {
            if (tv.kind === 'array') cur = getArrayLength(tv);
            else if (tv.kind === 'stl_linear') cur = tv.elementVids.length;
            else if (tv.kind === 'stl_heap') cur = tv.heapNodeVids.length;
            else if (tv.kind === 'stl_associative') cur = tv.entries.length;
            else if (tv.kind === 'primitive' && typeof tv.value === 'string') cur = tv.value.length;
            else cur = 0;
          } else if (prop === 'first' && tv.kind === 'pair') {
            cur = { __vid: tv.firstVid };
          } else if (prop === 'second' && tv.kind === 'pair') {
            cur = { __vid: tv.secondVid };
          } else if (tv.kind === 'struct' && Object.hasOwn(tv.fields, prop)) {
            cur = { __vid: tv.fields[prop] };
          } else {
            cur = null;
          }
          continue;
        }
        break;
      }
      return cur;
    };

    const parsePrimary = (): EvalVal => {
      const tk = peek();
      if (tk.kind === 'NUM') {
        next();
        if (!tk.val.includes('.')) {
          try {
            const b = BigInt(tk.val);
            if (b > MAX_SAFE_BIG || b < MIN_SAFE_BIG) return b;
          } catch {
            // fall through to Number
          }
        }
        const n = Number(tk.val);
        if (!Number.isFinite(n)) throw new Error(`Invalid number '${tk.val}'`);
        return n;
      }
      if (tk.kind === 'STR') {
        next();
        return tk.val;
      }
      if (tk.kind === 'PUNC' && tk.val === '(') {
        next();
        const inner = parseOr();
        expectPunc(')');
        return inner;
      }
      if (tk.kind === 'ID') {
        next();
        if (tk.val === 'true' || tk.val === 'True') return true;
        if (tk.val === 'false' || tk.val === 'False') return false;
        if (tk.val === 'null' || tk.val === 'None') return null;
        if (tk.val === 'len' && peek().val === '(') {
          next();
          const arg = parseOr();
          expectPunc(')');
          if (isVidWrap(arg)) {
            const tv = pool[arg.__vid];
            if (tv?.kind === 'array') return getArrayLength(tv);
            if (tv?.kind === 'stl_linear') return tv.elementVids.length;
            if (tv?.kind === 'stl_heap') return tv.heapNodeVids.length;
            if (tv?.kind === 'stl_associative') return tv.entries.length;
            if (tv?.kind === 'primitive' && typeof tv.value === 'string') return tv.value.length;
          }
          return 0;
        }
        if (tk.val === 'abs' && peek().val === '(') {
          next();
          const arg = parseOr();
          expectPunc(')');
          const u = unwrapPrimitive(pool, arg);
          if (typeof u === 'bigint') return u < 0n ? -u : u;
          return Math.abs(toNum(pool, arg));
        }
        if (Object.hasOwn(vars, tk.val)) {
          return { __vid: vars[tk.val] };
        }
        throw new Error(`Unknown var '${tk.val}'`);
      }
      throw new Error('Invalid expression');
    };

    const result = parseOr();
    if (peek().kind !== 'EOF') throw new Error('Trailing tokens');

    const display = isVidWrap(result)
      ? formatTraceValueShort(pool, result.__vid)
      : result === null
      ? 'null'
      : String(result);
    return { ok: true, display, truthy: toBool(pool, result) };
  } catch {
    return { ok: false, display: '—', truthy: false };
  }
}
