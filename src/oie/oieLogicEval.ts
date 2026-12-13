import type { TracePayload, TraceValue } from '../types/trace';
import { getArrayLength, getStepLine, readArrayElements } from '../types/traceHelpers';
import { getTraceSourceLines } from '../utils/traceStepIndex';

export interface CondClause {
  raw: string;
  substituted: string;
  value: boolean;
  skipped: boolean;
  decisive: boolean;
}

export interface CondVisual {
  kind: 'if' | 'else if' | 'while' | 'for';
  op: '&&' | '||' | null;
  overall: boolean;
  clauses: CondClause[];
  reason: string;
}

export interface ForVisual {
  init: string;
  cond: string;
  inc: string;
  phase: 'init' | 'cond' | 'body' | 'inc';
  iteration: number;
}

function readAtom(raw: string, vars: Record<string, number>, pool: readonly TraceValue[]): number | string | boolean | null {
  const t = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^'(?:\\.|[^'])'$/.test(t)) return t.slice(1, -1);
  if (/^"[^"]*"$/.test(t)) return t.slice(1, -1);
  const sz = t.match(/^(?:\(int\)\s*)?([a-zA-Z_]\w*)\.size\(\)$/);
  if (sz && Object.hasOwn(vars, sz[1])) {
    const v = pool[vars[sz[1]]];
    if (v?.kind === 'array') return getArrayLength(v);
    if (v?.kind === 'primitive' && typeof v.value === 'string') return v.value.length;
  }
  const idx = t.match(/^([a-zA-Z_]\w*)\[([^\]]+)\]$/);
  if (idx && Object.hasOwn(vars, idx[1])) {
    const arr = pool[vars[idx[1]]];
    const iVal = evalSimpleMath(idx[2], vars, pool);
    if (typeof iVal === 'number' && Number.isInteger(iVal)) {
      if (arr?.kind === 'array') {
        const el = pool[readArrayElements(arr)[iVal]];
        if (el?.kind === 'primitive') return el.value;
      } else if (arr?.kind === 'primitive' && typeof arr.value === 'string' && iVal >= 0 && iVal < arr.value.length) {
        return arr.value[iVal];
      }
    }
  }
  if (!Object.hasOwn(vars, t)) return null;
  const v = pool[vars[t]];
  return v?.kind === 'primitive' ? v.value : null;
}

function evalSimpleMath(expr: string, vars: Record<string, number>, pool: readonly TraceValue[]): number | string | boolean | null {
  const s = expr.trim().replace(/^\((.*)\)$/, '$1').trim();
  const direct = readAtom(s, vars, pool);
  if (direct !== null) return direct;
  const m = s.match(/^(.+?)\s*([+\-*/%])\s*(.+)$/);
  if (!m) return null;
  const a = readAtom(m[1], vars, pool);
  const b = readAtom(m[3], vars, pool);
  if (typeof a !== 'number' || typeof b !== 'number') return null;
  if (m[2] === '+') return a + b;
  if (m[2] === '-') return a - b;
  if (m[2] === '*') return a * b;
  if (m[2] === '/' && b !== 0) return Math.trunc(a / b);
  if (m[2] === '%' && b !== 0) return a % b;
  return null;
}

const fmt = (v: number | string | boolean) => (typeof v === 'string' ? (v.length === 1 ? `'${v}'` : `"${v}"`) : String(v));

function evalClause(raw: string, vars: Record<string, number>, pool: readonly TraceValue[]): { sub: string; val: boolean } | null {
  let s = raw.trim();
  let neg = false;
  if (s.startsWith('!')) { neg = true; s = s.slice(1).trim(); }
  while (s.startsWith('(') && s.endsWith(')')) s = s.slice(1, -1).trim();
  const m = s.match(/^(.+?)\s*(==|!=|<=|>=|<|>)\s*(.+)$/);
  if (!m) {
    const a = evalSimpleMath(s, vars, pool);
    if (a === null) return null;
    const val = neg ? !Boolean(a) : Boolean(a);
    return { sub: `${neg ? '!' : ''}${fmt(a)}`, val };
  }
  const L = evalSimpleMath(m[1], vars, pool);
  const R = evalSimpleMath(m[3], vars, pool);
  if (L === null || R === null) return null;
  const op = m[2];
  let ok = false;
  if (op === '==') ok = L === R;
  else if (op === '!=') ok = L !== R;
  else if (op === '<') ok = L < R;
  else if (op === '<=') ok = L <= R;
  else if (op === '>') ok = L > R;
  else if (op === '>=') ok = L >= R;
  const val = neg ? !ok : ok;
  return { sub: `${neg ? '!(' : ''}${fmt(L)} ${op} ${fmt(R)}${neg ? ')' : ''}`, val };
}

function splitTopLevel(expr: string, sep: '&&' | '||'): string[] {
  const re = sep === '&&' ? /&&|\band\b/y : /\|\||\bor\b/y;
  const out: string[] = [];
  let depth = 0, last = 0;
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === '(') depth++;
    else if (expr[i] === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      re.lastIndex = i;
      const m = re.exec(expr);
      if (m) {
        out.push(expr.slice(last, i).trim());
        i += m[0].length - 1;
        last = i + 1;
      }
    }
  }
  out.push(expr.slice(last).trim());
  return out.filter(Boolean);
}

export function analyzeConditionLine(line: string, vars: Record<string, number>, pool: readonly TraceValue[]): CondVisual | null {
  // The optional teaching overlay runs synchronously during playback.
  if (line.length > 4096) return null;
  const head = line.match(/^\s*(else\s+if|if|while|for)\s*\(/);
  if (!head) return null;
  let depth = 1;
  let endIdx = -1;
  for (let i = head[0].length; i < line.length; i++) {
    if (line[i] === '(') depth++;
    else if (line[i] === ')') {
      depth--;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx < 0) return null;
  const kind = (head[1].replace(/\s+/g, ' ') as CondVisual['kind']);
  let expr = line.slice(head[0].length, endIdx).trim();
  if (kind === 'for') {
    const parts = expr.split(';');
    if (parts.length < 2) return null;
    expr = parts[1].trim();
  }
  if (!expr || expr.includes('cin >>')) return null;
  const orParts = splitTopLevel(expr, '||');
  const andParts = orParts.length === 1 ? splitTopLevel(expr, '&&') : [];
  const op: CondVisual['op'] = orParts.length > 1 ? '||' : andParts.length > 1 ? '&&' : null;
  const rawList = op === '||' ? orParts : op === '&&' ? andParts : [expr];

  const clauses: CondClause[] = [];
  let shortCircuited = false;
  for (const r of rawList) {
    const res = evalClause(r, vars, pool);
    if (!res) return null;
    const skipped = shortCircuited;
    const decisive = !skipped && ((op === '&&' && !res.val) || (op === '||' && res.val) || op === null);
    clauses.push({ raw: r, substituted: res.sub, value: res.val, skipped, decisive });
    if (decisive && op !== null) shortCircuited = true;
  }

  const overall = op === '&&' ? clauses.every((c) => c.value) : op === '||' ? clauses.some((c) => c.value) : clauses[0].value;
  const dec = clauses.find((c) => c.decisive);
  const reason = op === '&&'
    ? overall ? 'Con && (Y), TODAS las condiciones se cumplen.' : `Con && (Y), basta que falle "${dec?.raw}" para no entrar.`
    : op === '||'
    ? overall ? `Con || (O), basta que se cumpla "${dec?.raw}" para entrar.` : 'Con || (O), fallaron todas las opciones.'
    : overall ? 'La comparación es verdadera → entra en el bloque.' : 'La comparación es falsa → salta el bloque.';
  return { kind, op, overall, clauses, reason };
}

interface ForHeaderMeta {
  init: string;
  cond: string;
  inc: string;
}

interface ForLoopTraceCache {
  stepCount: number;
  headers: Map<number, ForHeaderMeta>;
  visitsByLine: Map<number, number[]>;
}

const forLoopCache = new WeakMap<TracePayload, ForLoopTraceCache>();

function getForLoopCache(trace: TracePayload): ForLoopTraceCache {
  const stepCount = trace.steps.length;
  let cached = forLoopCache.get(trace);
  if (cached && cached.stepCount === stepCount) return cached;

  const lines = getTraceSourceLines(trace);
  const headers = new Map<number, ForHeaderMeta>();
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    if (!/^\s*for\s*\([^;]+;[^;]+;[^)]+\)/.test(raw)) continue;
    const m = raw.match(/for\s*\(([^;]+);([^;]+);([^)]+)\)/);
    if (m) {
      headers.set(idx + 1, { init: m[1].trim(), cond: m[2].trim(), inc: m[3].trim() });
    }
  }

  const visitsByLine = new Map<number, number[]>();
  if (headers.size > 0) {
    for (let i = 0; i < stepCount; i++) {
      const ln = getStepLine(trace, i);
      if (!headers.has(ln)) continue;
      let arr = visitsByLine.get(ln);
      if (!arr) {
        arr = [];
        visitsByLine.set(ln, arr);
      }
      arr.push(i);
    }
  }

  cached = { stepCount, headers, visitsByLine };
  forLoopCache.set(trace, cached);
  return cached;
}

function countAtOrBefore(sorted: readonly number[] | undefined, target: number): number {
  if (!sorted || sorted.length === 0) return 0;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function analyzeForLoop(trace: TracePayload, stepIndex: number): ForVisual | null {
  const cache = getForLoopCache(trace);
  if (cache.headers.size === 0) return null;
  const curLn = getStepLine(trace, stepIndex);
  let forLn = -1;
  for (let ln = curLn; ln >= Math.max(1, curLn - 8); ln--) {
    if (cache.headers.has(ln)) {
      forLn = ln;
      break;
    }
  }
  if (forLn < 0) return null;
  const meta = cache.headers.get(forLn);
  if (!meta) return null;
  const visits = countAtOrBefore(cache.visitsByLine.get(forLn), stepIndex);
  const prevLn = stepIndex > 0 ? getStepLine(trace, stepIndex - 1) : -1;
  const phase: ForVisual['phase'] =
    curLn === forLn ? (visits <= 1 ? 'init' : prevLn > forLn ? 'inc' : 'cond') : 'body';
  return { init: meta.init, cond: meta.cond, inc: meta.inc, phase, iteration: Math.max(1, visits) };
}
