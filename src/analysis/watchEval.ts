import type { ResolvedStepState, TracePayload, TraceValue } from '../types/trace';
import {
  formatTraceValueShort,
  getArrayElementAt,
  getArrayLength,
  parseTraceNumber,
} from '../types/traceHelpers';

// Safe, CSP-compliant recursive-descent evaluator for Watch Expressions & Conditional Breakpoints.
// Supports: identifiers, a[i], dp[i][j], a.size(), len(a), pair.first/second, struct.field,
// numbers/strings/booleans, arithmetic (+ - * / %), comparisons (== != < <= > >=), logical (&& || ! and or not).

type TokKind = 'NUM' | 'STR' | 'ID' | 'OP' | 'PUNC' | 'EOF';
interface Tok {
  kind: TokKind;
  val: string;
}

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
      if (src[i] === q) i++;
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

type EvalVal = number | string | boolean | null | { __vid: number };

function isVidWrap(v: EvalVal): v is { __vid: number } {
  return typeof v === 'object' && v !== null && '__vid' in v;
}

function unwrapPrimitive(pool: readonly TraceValue[], v: EvalVal): number | string | boolean | null {
  if (!isVidWrap(v)) return v;
  const tv = pool[v.__vid];
  if (!tv) return null;
  if (tv.kind === 'primitive') {
    const asNum = parseTraceNumber(tv);
    return asNum !== null ? asNum : tv.value;
  }
  if (tv.kind === 'bitset') return tv.bits;
  return formatTraceValueShort(pool, v.__vid);
}

function toNum(pool: readonly TraceValue[], v: EvalVal): number {
  const u = unwrapPrimitive(pool, v);
  if (typeof u === 'number') return u;
  if (typeof u === 'boolean') return u ? 1 : 0;
  const n = Number(u);
  return Number.isFinite(n) ? n : 0;
}

function toBool(pool: readonly TraceValue[], v: EvalVal): boolean {
  const u = unwrapPrimitive(pool, v);
  if (u === null || u === false || u === 0 || u === '' || u === '0') return false;
  return true;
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
  if (!trimmed || !trace || !resolved) {
    return { ok: false, display: '—', truthy: false };
  }

  try {
    const tokens = tokenize(trimmed);
    let pos = 0;
    const pool = trace.valuePool;
    const vars = resolved.activeVarVids;

    const peek = () => tokens[pos] ?? { kind: 'EOF' as const, val: '' };
    const next = () => tokens[pos++] ?? { kind: 'EOF' as const, val: '' };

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
        const eq =
          typeof lv === 'number' && typeof rv === 'number'
            ? lv === rv
            : String(lv) === String(rv);
        left = op === '==' ? eq : !eq;
      }
      return left;
    };

    const parseRel = (): EvalVal => {
      let left = parseAdd();
      while (peek().kind === 'OP' && ['<', '<=', '>', '>='].includes(peek().val)) {
        const op = next().val;
        const right = parseAdd();
        const a = toNum(pool, left);
        const b = toNum(pool, right);
        if (op === '<') left = a < b;
        else if (op === '<=') left = a <= b;
        else if (op === '>') left = a > b;
        else left = a >= b;
      }
      return left;
    };

    const parseAdd = (): EvalVal => {
      let left = parseMul();
      while (peek().kind === 'OP' && (peek().val === '+' || peek().val === '-')) {
        const op = next().val;
        const right = parseMul();
        left = op === '+' ? toNum(pool, left) + toNum(pool, right) : toNum(pool, left) - toNum(pool, right);
      }
      return left;
    };

    const parseMul = (): EvalVal => {
      let left = parseUnary();
      while (peek().kind === 'OP' && ['*', '/', '//', '%', '&', '|', '^'].includes(peek().val)) {
        const op = next().val;
        const right = parseUnary();
        const a = toNum(pool, left);
        const b = toNum(pool, right);
        if (op === '*') left = a * b;
        else if (op === '/') left = b === 0 ? 0 : a / b;
        else if (op === '//') left = b === 0 ? 0 : Math.trunc(a / b);
        else if (op === '%') left = b === 0 ? 0 : a % b;
        else if (op === '&') left = Math.trunc(a) & Math.trunc(b);
        else if (op === '|') left = Math.trunc(a) | Math.trunc(b);
        else left = Math.trunc(a) ^ Math.trunc(b);
      }
      return left;
    };

    const parseUnary = (): EvalVal => {
      if (peek().kind === 'OP' && peek().val === '-') {
        next();
        return -toNum(pool, parseUnary());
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
          if (peek().val === ']') next();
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
            if (peek().val === ')') next();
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
          } else if (tv.kind === 'struct' && prop in tv.fields) {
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
        return Number(tk.val);
      }
      if (tk.kind === 'STR') {
        next();
        return tk.val;
      }
      if (tk.kind === 'PUNC' && tk.val === '(') {
        next();
        const inner = parseOr();
        if (peek().val === ')') next();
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
          if (peek().val === ')') next();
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
          if (peek().val === ')') next();
          return Math.abs(toNum(pool, arg));
        }
        if (tk.val in vars) {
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
