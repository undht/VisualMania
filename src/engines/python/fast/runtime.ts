import type { TraceBudget } from '../../limits';
import type { Expr, Param, Stmt } from './ast';
import { FastPythonFallbackError, StdinWaitError } from './errors';

let nextObjId = 1;
export function allocObjId(): number {
  return nextObjId++;
}

export interface ScopeEnv {
  vars: Map<string, PyVal>;
  parent: ScopeEnv | null;
  isModule?: boolean;
  globalNames?: Set<string>;
  nonlocalNames?: Set<string>;
}

export type VmCommand =
  | {
      kind: 'call';
      callee: PyVal;
      args: PyVal[];
      kwargs: Record<string, PyVal>;
      line: number;
    }
  | { kind: 'class_body'; name: string; env: ScopeEnv; line: number; gen: VmGen }
  | { kind: 'line'; line: number }
  | { kind: 'yield_val'; value: PyVal };

export type VmGen<T = PyVal> = Generator<VmCommand, T, PyVal>;

export function isVmGen<T>(v: T | VmGen<T>): v is VmGen<T> {
  return (
    typeof v === 'object' &&
    v !== null &&
    !('kind' in v) &&
    typeof (v as VmGen).next === 'function'
  );
}

export interface VmRuntimeCtx {
  stdin: TrackingStdin;
  stdout: TrackingStdout;
  budget: TraceBudget;
  recursionLimit: number;
  setRecursionLimit(n: number): void;
  markHeapList(objId: number): void;
  recordMemoHit(fnName: string, argsSummary: string, retVal: PyVal, line: number): void;
  getCurrentLine(): number;
}

export type BuiltinFn = (
  args: PyVal[],
  kwargs: Record<string, PyVal>,
  ctx: VmRuntimeCtx
) => PyVal | VmGen<PyVal>;

export interface PyNone {
  readonly kind: 'none';
}
export interface PyBool {
  readonly kind: 'bool';
  readonly value: boolean;
}
export interface PyInt {
  readonly kind: 'int';
  readonly value: bigint;
}
export interface PyFloat {
  readonly kind: 'float';
  readonly value: number;
}
export interface PyStr {
  readonly kind: 'str';
  readonly value: string;
}
export interface PyList {
  readonly kind: 'list';
  items: PyVal[];
  readonly objId: number;
}
export interface PyTuple {
  readonly kind: 'tuple';
  readonly items: PyVal[];
  readonly objId: number;
}
export interface PyDict {
  readonly kind: 'dict';
  readonly entries: Map<string, { key: PyVal; value: PyVal }>;
  readonly subtype: 'dict' | 'defaultdict' | 'Counter';
  defaultFactory?: PyVal;
  readonly objId: number;
}
export interface PySet {
  readonly kind: 'set';
  readonly entries: Map<string, PyVal>;
  readonly frozen: boolean;
  readonly objId: number;
}
export interface PyDeque {
  readonly kind: 'deque';
  items: PyVal[];
  readonly maxlen: number | null;
  readonly objId: number;
}
export interface PyRange {
  readonly kind: 'range';
  readonly start: bigint;
  readonly stop: bigint;
  readonly step: bigint;
}
export interface PySlice {
  readonly kind: 'slice';
  readonly start: bigint | null;
  readonly stop: bigint | null;
  readonly step: bigint | null;
}
export interface PyFunction {
  readonly kind: 'function';
  readonly name: string;
  readonly params: Param[];
  readonly defaults: Map<string, PyVal>;
  readonly body: Stmt[] | null;
  readonly exprBody?: Expr;
  readonly closure: ScopeEnv;
  readonly isGenerator: boolean;
  readonly line: number;
  readonly endLine: number;
  readonly objId: number;
  cacheMap?: Map<string, PyVal>;
  cacheMaxSize?: number | null;
  cacheHits?: number;
  cacheMisses?: number;
}
export interface PyBoundMethod {
  readonly kind: 'bound_method';
  readonly self: PyVal;
  readonly func: PyVal;
}
export interface PyStaticMethod {
  readonly kind: 'staticmethod';
  readonly func: PyVal;
}
export interface PyClassMethod {
  readonly kind: 'classmethod';
  readonly func: PyVal;
}
export interface PyBuiltin {
  readonly comparator?: PyVal;
  readonly kind: 'builtin';
  readonly name: string;
  readonly fn: BuiltinFn;
  readonly objId: number;
}
export interface PyClass {
  readonly kind: 'class';
  readonly name: string;
  readonly bases: PyClass[];
  readonly attrs: Map<string, PyVal>;
  readonly objId: number;
  readonly builtinType?: string;
}
export interface PyInstance {
  readonly kind: 'instance';
  readonly cls: PyClass;
  readonly attrs: Map<string, PyVal>;
  readonly objId: number;
  customRepr?: string;
}
export interface PyModule {
  readonly kind: 'module';
  readonly name: string;
  readonly attrs: Map<string, PyVal>;
  readonly objId: number;
}
export interface PyIterator {
  readonly kind: 'iterator';
  readonly nextItem: () => VmGen<PyVal | null> | PyVal | null;
  readonly objId: number;
}
export interface PyExceptionVal {
  readonly kind: 'exception';
  readonly excType: string;
  readonly message: string;
  readonly args: PyVal[];
  readonly objId: number;
}

export type PyVal =
  | PyNone
  | PyBool
  | PyInt
  | PyFloat
  | PyStr
  | PyList
  | PyTuple
  | PyDict
  | PySet
  | PyDeque
  | PyRange
  | PySlice
  | PyFunction
  | PyBoundMethod
  | PyStaticMethod
  | PyClassMethod
  | PyBuiltin
  | PyClass
  | PyInstance
  | PyModule
  | PyIterator
  | PyExceptionVal;

export const PY_NONE: PyNone = { kind: 'none' };
export const PY_TRUE: PyBool = { kind: 'bool', value: true };
export const PY_FALSE: PyBool = { kind: 'bool', value: false };

export function pyBool(v: boolean): PyBool {
  return v ? PY_TRUE : PY_FALSE;
}
export function pyInt(v: bigint | number): PyInt {
  return { kind: 'int', value: typeof v === 'bigint' ? v : BigInt(Math.trunc(v)) };
}
export function pyFloat(v: number): PyFloat {
  return { kind: 'float', value: v };
}
export function pyStr(v: string): PyStr {
  return { kind: 'str', value: v };
}
export function pyList(items: PyVal[] = []): PyList {
  return { kind: 'list', items, objId: allocObjId() };
}
export function pyTuple(items: PyVal[] = []): PyTuple {
  return { kind: 'tuple', items, objId: allocObjId() };
}
export function pyDict(
  subtype: 'dict' | 'defaultdict' | 'Counter' = 'dict',
  defaultFactory?: PyVal
): PyDict {
  return { kind: 'dict', entries: new Map(), subtype, defaultFactory, objId: allocObjId() };
}
export function pySet(items: Iterable<PyVal> = [], frozen = false): PySet {
  const s: PySet = { kind: 'set', entries: new Map(), frozen, objId: allocObjId() };
  for (const it of items) {
    const k = pyHashKey(it);
    if (!s.entries.has(k)) s.entries.set(k, it);
  }
  return s;
}
export function pyDeque(items: PyVal[] = [], maxlen: number | null = null): PyDeque {
  const sliced =
    maxlen !== null && items.length > maxlen ? items.slice(items.length - maxlen) : [...items];
  return { kind: 'deque', items: sliced, maxlen, objId: allocObjId() };
}
export function pyBuiltin(name: string, fn: BuiltinFn): PyBuiltin {
  return { kind: 'builtin', name, fn, objId: allocObjId() };
}
export function pyIterFromArray(items: PyVal[]): PyIterator {
  let idx = 0;
  return {
    kind: 'iterator',
    objId: allocObjId(),
    nextItem: () => (idx < items.length ? items[idx++] : null),
  };
}

export class PyRuntimeError extends Error {
  public readonly exc: PyExceptionVal;
  public line: number;

  constructor(excType: string, message: string, line = 1, args?: PyVal[]) {
    super(message ? `${excType}: ${message}` : excType);
    this.name = 'PyRuntimeError';
    this.line = line;
    this.exc = {
      kind: 'exception',
      excType,
      message,
      args: args ?? (message ? [pyStr(message)] : []),
      objId: allocObjId(),
    };
  }
}

export class PySystemExit extends Error {
  constructor(public readonly code: PyVal, public line = 1) {
    super(`SystemExit: ${pyStrValue(code)}`);
    this.name = 'PySystemExit';
  }
}

export class StepLimitExceeded extends Error {
  constructor() {
    super('Step limit exceeded');
    this.name = 'StepLimitExceeded';
  }
}

export class TrackingStdin {
  private buf: string;
  private pos = 0;
  public consumed = 0;
  public interactive = false;
  public currentLine = 1;
  public pendingPrompt?: string;

  constructor(text: string, interactive = false) {
    this.buf = text;
    this.interactive = interactive;
  }

  private waitForInput(): never {
    const prompt = this.pendingPrompt;
    this.pendingPrompt = undefined;
    throw new StdinWaitError(this.currentLine, prompt);
  }

  read(size = -1): string {
    if (this.pos >= this.buf.length) {
      if (this.interactive) this.waitForInput();
      return '';
    }
    if (size < 0) {
      const out = this.buf.slice(this.pos);
      this.pos = this.buf.length;
      this.consumed += out.length;
      return out;
    }
    const out = this.buf.slice(this.pos, this.pos + size);
    this.pos += out.length;
    this.consumed += out.length;
    return out;
  }

  readline(size = -1): string {
    if (this.pos >= this.buf.length) {
      if (this.interactive) this.waitForInput();
      return '';
    }
    const nl = this.buf.indexOf('\n', this.pos);
    if (this.interactive && nl === -1) {
      this.waitForInput();
    }
    let end = nl === -1 ? this.buf.length : nl + 1;
    if (size >= 0 && this.pos + size < end) end = this.pos + size;
    const out = this.buf.slice(this.pos, end);
    this.pos = end;
    this.consumed += out.length;
    return out;
  }

  readlines(): string[] {
    const out: string[] = [];
    for (;;) {
      const ln = this.readline();
      if (!ln) break;
      out.push(ln);
    }
    return out;
  }

  appendText(s: string): void {
    this.buf += s;
  }
}

export class TrackingStdout {
  public units = 0;
  public unflushed = false;
  private chunks: string[] = [];
  private fullText = '';

  constructor(private readonly budget: TraceBudget) {}

  write(text: string): number {
    if (text.length > 0) {
      this.budget.charge(text.length * 2);
      this.units += text.length;
      this.unflushed = true;
      this.chunks.push(text);
      this.fullText += text;
    }
    return text.length;
  }

  flush(): void {
    this.unflushed = false;
  }

  popDelta(): string {
    if (this.chunks.length === 0) return '';
    const d = this.chunks.join('');
    this.chunks.length = 0;
    return d;
  }

  get full(): string {
    return this.fullText;
  }
}

export function pyTypeName(v: PyVal): string {
  switch (v.kind) {
    case 'none':
      return 'NoneType';
    case 'bool':
      return 'bool';
    case 'int':
      return 'int';
    case 'float':
      return 'float';
    case 'str':
      return 'str';
    case 'list':
      return 'list';
    case 'tuple':
      return 'tuple';
    case 'dict':
      return v.subtype;
    case 'set':
      return v.frozen ? 'frozenset' : 'set';
    case 'deque':
      return 'deque';
    case 'range':
      return 'range';
    case 'slice':
      return 'slice';
    case 'function':
      return 'function';
    case 'bound_method':
      return 'method';
    case 'staticmethod':
      return 'staticmethod';
    case 'classmethod':
      return 'classmethod';
    case 'builtin':
      return 'builtin_function_or_method';
    case 'class':
      return 'type';
    case 'instance':
      return v.cls.name;
    case 'module':
      return 'module';
    case 'iterator':
      return 'iterator';
    case 'exception':
      return v.excType;
  }
}

export function isPyIntLike(v: PyVal): v is PyInt | PyBool {
  return v.kind === 'int' || v.kind === 'bool';
}

export function asBigInt(v: PyVal): bigint {
  if (v.kind === 'int') return v.value;
  if (v.kind === 'bool') return v.value ? 1n : 0n;
  throw new PyRuntimeError('TypeError', `'${pyTypeName(v)}' object cannot be interpreted as an integer`);
}

export function asFloatNum(v: PyVal): number {
  if (v.kind === 'float') return v.value;
  if (v.kind === 'int') return Number(v.value);
  if (v.kind === 'bool') return v.value ? 1 : 0;
  throw new PyRuntimeError('TypeError', `must be real number, not ${pyTypeName(v)}`);
}

export function pyTruthy(v: PyVal): boolean {
  switch (v.kind) {
    case 'none':
      return false;
    case 'bool':
      return v.value;
    case 'int':
      return v.value !== 0n;
    case 'float':
      return v.value !== 0;
    case 'str':
      return v.value.length > 0;
    case 'list':
    case 'tuple':
    case 'deque':
      return v.items.length > 0;
    case 'dict':
    case 'set':
      return v.entries.size > 0;
    case 'range':
      return rangeLength(v) > 0n;
    default:
      return true;
  }
}

export function rangeLength(r: PyRange): bigint {
  if (r.step > 0n) {
    if (r.start >= r.stop) return 0n;
    return (r.stop - r.start - 1n) / r.step + 1n;
  }
  if (r.start <= r.stop) return 0n;
  return (r.start - r.stop - 1n) / -r.step + 1n;
}

export function pyLen(v: PyVal): number {
  switch (v.kind) {
    case 'str':
      return v.value.length;
    case 'list':
    case 'tuple':
    case 'deque':
      return v.items.length;
    case 'dict':
    case 'set':
      return v.entries.size;
    case 'range': {
      const len = rangeLength(v);
      if (len > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new PyRuntimeError('OverflowError', 'range length exceeds safe integer');
      }
      return Number(len);
    }
    default:
      throw new PyRuntimeError('TypeError', `object of type '${pyTypeName(v)}' has no len()`);
  }
}

export function pyHashKey(v: PyVal): string {
  switch (v.kind) {
    case 'none':
      return 'N';
    case 'bool':
      return v.value ? 'I:1' : 'I:0';
    case 'int':
      return 'I:' + v.value.toString();
    case 'float': {
      if (Number.isNaN(v.value)) return 'F:nan';
      if (Number.isFinite(v.value) && Number.isInteger(v.value)) {
        return 'I:' + BigInt(v.value).toString();
      }
      return 'F:' + (Object.is(v.value, -0) ? '0' : String(v.value));
    }
    case 'str':
      return 'S:' + JSON.stringify(v.value);
    case 'tuple':
      return 'T:[' + v.items.map(pyHashKey).join(',') + ']';
    case 'set':
      if (!v.frozen) {
        throw new PyRuntimeError('TypeError', "unhashable type: 'set'");
      }
      return 'FS:[' + Array.from(v.entries.keys()).sort().join(',') + ']';
    case 'range':
      return `R:${v.start},${v.stop},${v.step}`;
    case 'function':
    case 'builtin':
    case 'class':
    case 'instance':
    case 'module':
    case 'exception':
      return 'O:' + v.objId;
    default:
      throw new PyRuntimeError('TypeError', `unhashable type: '${pyTypeName(v)}'`);
  }
}

export function pyDictGet(d: PyDict, key: PyVal): PyVal | undefined {
  return d.entries.get(pyHashKey(key))?.value;
}

export function pyDictSet(d: PyDict, key: PyVal, value: PyVal): void {
  const k = pyHashKey(key);
  const existing = d.entries.get(k);
  if (existing) {
    existing.value = value;
  } else {
    d.entries.set(k, { key, value });
  }
}

export function pyEquals(a: PyVal, b: PyVal): boolean {
  if (a === b) {
    if (a.kind === 'float' && Number.isNaN(a.value)) return false;
    return true;
  }
  if (a.kind === 'none' || b.kind === 'none') return a.kind === b.kind;

  // Numeric equality across bool, int, float
  if (
    (a.kind === 'int' || a.kind === 'bool' || a.kind === 'float') &&
    (b.kind === 'int' || b.kind === 'bool' || b.kind === 'float')
  ) {
    if (a.kind !== 'float' && b.kind !== 'float') {
      return asBigInt(a) === asBigInt(b);
    }
    const fa = asFloatNum(a);
    const fb = asFloatNum(b);
    if (Number.isNaN(fa) || Number.isNaN(fb)) return false;
    if (a.kind === 'int' && Number.isFinite(fb) && Number.isInteger(fb)) {
      return a.value === BigInt(fb);
    }
    if (b.kind === 'int' && Number.isFinite(fa) && Number.isInteger(fa)) {
      return BigInt(fa) === b.value;
    }
    return fa === fb;
  }

  if (a.kind !== b.kind) return false;

  switch (a.kind) {
    case 'str':
      return a.value === (b as PyStr).value;
    case 'list':
    case 'tuple':
    case 'deque': {
      const bi = (b as PyList | PyTuple | PyDeque).items;
      if (a.items.length !== bi.length) return false;
      for (let i = 0; i < a.items.length; i++) {
        if (!pyEquals(a.items[i], bi[i])) return false;
      }
      return true;
    }
    case 'dict': {
      const bd = b as PyDict;
      if (a.entries.size !== bd.entries.size) return false;
      for (const [k, ent] of a.entries) {
        const other = bd.entries.get(k);
        if (!other || !pyEquals(ent.value, other.value)) return false;
      }
      return true;
    }
    case 'set': {
      const bs = b as PySet;
      if (a.entries.size !== bs.entries.size) return false;
      for (const k of a.entries.keys()) {
        if (!bs.entries.has(k)) return false;
      }
      return true;
    }
    case 'range': {
      const br = b as PyRange;
      const la = rangeLength(a);
      const lb = rangeLength(br);
      if (la !== lb) return false;
      if (la === 0n) return true;
      if (a.start !== br.start) return false;
      if (la === 1n) return true;
      return a.step === br.step;
    }
    case 'instance':
      return a.objId === (b as PyInstance).objId;
    case 'class':
      return a.objId === (b as PyClass).objId;
    case 'function':
      return a.objId === (b as PyFunction).objId;
    case 'builtin':
      return a.objId === (b as PyBuiltin).objId;
    case 'module':
      return a.objId === (b as PyModule).objId;
    default:
      return false;
  }
}

/**
 * Compares two Python values for ordering (`<`, `<=`, `>`, `>=`, sorting, heapq).
 * Returns -1, 0, 1, or NaN if NaN float comparison is involved.
 */
export function pyCompare(a: PyVal, b: PyVal): number {
  if (
    (a.kind === 'int' || a.kind === 'bool' || a.kind === 'float') &&
    (b.kind === 'int' || b.kind === 'bool' || b.kind === 'float')
  ) {
    if (a.kind !== 'float' && b.kind !== 'float') {
      const ia = asBigInt(a);
      const ib = asBigInt(b);
      return ia < ib ? -1 : ia > ib ? 1 : 0;
    }
    const fa = asFloatNum(a);
    const fb = asFloatNum(b);
    if (Number.isNaN(fa) || Number.isNaN(fb)) return Number.NaN;
    if (a.kind === 'int' && Number.isFinite(fb) && Number.isInteger(fb)) {
      const ib = BigInt(fb);
      return a.value < ib ? -1 : a.value > ib ? 1 : 0;
    }
    if (b.kind === 'int' && Number.isFinite(fa) && Number.isInteger(fa)) {
      const ia = BigInt(fa);
      return ia < b.value ? -1 : ia > b.value ? 1 : 0;
    }
    return fa < fb ? -1 : fa > fb ? 1 : 0;
  }

  if (a.kind === 'str' && b.kind === 'str') {
    return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
  }

  if (
    (a.kind === 'tuple' && b.kind === 'tuple') ||
    (a.kind === 'list' && b.kind === 'list')
  ) {
    const len = Math.min(a.items.length, b.items.length);
    for (let i = 0; i < len; i++) {
      if (pyEquals(a.items[i], b.items[i])) continue;
      return pyCompare(a.items[i], b.items[i]);
    }
    return a.items.length < b.items.length ? -1 : a.items.length > b.items.length ? 1 : 0;
  }

  if (a.kind === 'instance' || b.kind === 'instance') {
    throw new FastPythonFallbackError('custom instance comparison (__lt__/__gt__)');
  }

  throw new PyRuntimeError(
    'TypeError',
    `'<' not supported between instances of '${pyTypeName(a)}' and '${pyTypeName(b)}'`
  );
}

export function pyContains(container: PyVal, item: PyVal): boolean {
  switch (container.kind) {
    case 'str':
      if (item.kind !== 'str') {
        throw new PyRuntimeError('TypeError', `'in <string>' requires string as left operand, not ${pyTypeName(item)}`);
      }
      return container.value.includes(item.value);
    case 'list':
    case 'tuple':
    case 'deque':
      return container.items.some((el) => pyEquals(el, item));
    case 'dict':
      return container.entries.has(pyHashKey(item));
    case 'set':
      return container.entries.has(pyHashKey(item));
    case 'range': {
      if (!isPyIntLike(item)) return false;
      const n = asBigInt(item);
      if (container.step > 0n) {
        return n >= container.start && n < container.stop && (n - container.start) % container.step === 0n;
      }
      return n <= container.start && n > container.stop && (container.start - n) % -container.step === 0n;
    }
    default:
      throw new PyRuntimeError('TypeError', `argument of type '${pyTypeName(container)}' is not iterable`);
  }
}

export function pyFloorDivBig(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new PyRuntimeError('ZeroDivisionError', 'integer division or modulo by zero');
  let q = a / b;
  const r = a % b;
  if (r !== 0n && (r < 0n) !== (b < 0n)) q -= 1n;
  return q;
}

export function pyModBig(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new PyRuntimeError('ZeroDivisionError', 'integer division or modulo by zero');
  let r = a % b;
  if (r !== 0n && (r < 0n) !== (b < 0n)) r += b;
  return r;
}

export function pyPowBig(base: bigint, exp: bigint): bigint {
  if (exp < 0n) {
    throw new PyRuntimeError('ValueError', 'negative exponent for integer power');
  }
  if (base === 0n) return exp === 0n ? 1n : 0n;
  if (base === 1n) return 1n;
  if (base === -1n) return exp % 2n === 0n ? 1n : -1n;
  if (exp > 100_000n) {
    throw new PyRuntimeError('OverflowError', 'exponent too large');
  }
  let res = 1n;
  let b = base;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res *= b;
    e >>= 1n;
    if (e > 0n) b *= b;
  }
  return res;
}

export function pyPowModBig(base: bigint, exp: bigint, mod: bigint): bigint {
  if (mod === 0n) throw new PyRuntimeError('ValueError', 'pow() 3rd argument cannot be 0');
  const absMod = mod < 0n ? -mod : mod;
  if (exp < 0n) {
    const inv = modInverseBig(pyModBig(base, absMod), absMod);
    const pos = pyPowModBig(inv, -exp, absMod);
    return mod < 0n && pos !== 0n ? pos - absMod : pos;
  }
  let res = 1n % absMod;
  let b = pyModBig(base, absMod);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % absMod;
    e >>= 1n;
    b = (b * b) % absMod;
  }
  if (mod < 0n && res !== 0n) res -= absMod;
  return res;
}

function modInverseBig(a: bigint, m: bigint): bigint {
  let oldR = a;
  let r = m;
  let oldS = 1n;
  let s = 0n;
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  if (oldR !== 1n) {
    throw new PyRuntimeError('ValueError', 'base is not invertible for the given modulus');
  }
  return pyModBig(oldS, m);
}

export function gcdBig(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function isqrtBig(n: bigint): bigint {
  if (n < 0n) throw new PyRuntimeError('ValueError', 'isqrt() argument must be nonnegative');
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

export function normalizeSliceIndices(
  slice: PySlice,
  len: number
): { start: number; stop: number; step: number } {
  const stepBig = slice.step === null ? 1n : slice.step;
  if (stepBig === 0n) throw new PyRuntimeError('ValueError', 'slice step cannot be zero');
  const step = Number(stepBig);
  let start: number;
  let stop: number;

  if (step > 0) {
    start = slice.start === null ? 0 : Number(slice.start);
    stop = slice.stop === null ? len : Number(slice.stop);
    if (start < 0) start += len;
    if (start < 0) start = 0;
    if (start > len) start = len;
    if (stop < 0) stop += len;
    if (stop < 0) stop = 0;
    if (stop > len) stop = len;
  } else {
    start = slice.start === null ? len - 1 : Number(slice.start);
    stop = slice.stop === null ? -1 : Number(slice.stop);
    if (start < 0) start += len;
    if (start < -1) start = -1;
    if (start >= len) start = len - 1;
    if (slice.stop !== null) {
      if (stop < 0) stop += len;
      if (stop < -1) stop = -1;
      if (stop >= len) stop = len - 1;
    }
  }
  return { start, stop, step };
}

export function sliceIndicesList(slice: PySlice, len: number): number[] {
  const { start, stop, step } = normalizeSliceIndices(slice, len);
  const out: number[] = [];
  if (step > 0) {
    for (let i = start; i < stop; i += step) out.push(i);
  } else {
    for (let i = start; i > stop; i += step) out.push(i);
  }
  return out;
}

// A Python comparator can suspend for traced calls. Native Array.sort cannot yield.
export function* sortWithComparator(items: PyVal[], comparator: PyVal, reverse: boolean, line: number): VmGen<PyVal[]> {
  let src = items.slice(), dst = new Array<PyVal>(items.length);
  for (let width = 1; width < src.length; width *= 2) {
    for (let start = 0; start < src.length; start += 2 * width) {
      const mid = Math.min(start + width, src.length);
      const end = Math.min(mid + width, src.length);
      let left = start, right = mid;
      for (let k = start; k < end; k++) {
        if (left === mid) dst[k] = src[right++];
        else if (right === end) dst[k] = src[left++];
        else {
          const order = yield { kind: 'call', callee: comparator, args: [src[left], src[right]], kwargs: {}, line };
          const n = asFloatNum(order);
          dst[k] = (reverse ? n < 0 : n > 0) ? src[right++] : src[left++];
        }
      }
    }
    [src, dst] = [dst, src];
  }
  return src;
}

export function formatFloatPy(n: number): string {
  if (Number.isNaN(n)) return 'nan';
  if (n === Infinity) return 'inf';
  if (n === -Infinity) return '-inf';
  if (Object.is(n, -0)) return '-0.0';
  const s = String(n);
  if (!s.includes('.') && !s.includes('e') && !s.includes('E')) return s + '.0';
  return s;
}

export function pyRepr(v: PyVal, seen = new Set<number>()): string {
  switch (v.kind) {
    case 'none':
      return 'None';
    case 'bool':
      return v.value ? 'True' : 'False';
    case 'int':
      return v.value.toString();
    case 'float':
      return formatFloatPy(v.value);
    case 'str': {
      const hasSingle = v.value.includes("'");
      const hasDouble = v.value.includes('"');
      const q = hasSingle && !hasDouble ? '"' : "'";
      let out = q;
      for (let i = 0; i < v.value.length; i++) {
        const ch = v.value[i];
        if (ch === '\\') out += '\\\\';
        else if (ch === '\n') out += '\\n';
        else if (ch === '\r') out += '\\r';
        else if (ch === '\t') out += '\\t';
        else if (ch === q) out += '\\' + q;
        else out += ch;
      }
      return out + q;
    }
    case 'list': {
      if (seen.has(v.objId)) return '[...]';
      seen.add(v.objId);
      const s = '[' + v.items.map((x) => pyRepr(x, seen)).join(', ') + ']';
      seen.delete(v.objId);
      return s;
    }
    case 'tuple': {
      if (seen.has(v.objId)) return '(...)';
      seen.add(v.objId);
      const s =
        v.items.length === 1
          ? `(${pyRepr(v.items[0], seen)},)`
          : '(' + v.items.map((x) => pyRepr(x, seen)).join(', ') + ')';
      seen.delete(v.objId);
      return s;
    }
    case 'dict': {
      if (seen.has(v.objId)) return '{...}';
      seen.add(v.objId);
      const inner = Array.from(v.entries.values())
        .map((e) => `${pyRepr(e.key, seen)}: ${pyRepr(e.value, seen)}`)
        .join(', ');
      seen.delete(v.objId);
      if (v.subtype === 'Counter') return `Counter({${inner}})`;
      return `{${inner}}`;
    }
    case 'set': {
      if (v.entries.size === 0) return v.frozen ? 'frozenset()' : 'set()';
      const inner = Array.from(v.entries.values())
        .map((x) => pyRepr(x, seen))
        .join(', ');
      return v.frozen ? `frozenset({${inner}})` : `{${inner}}`;
    }
    case 'deque': {
      const inner = '[' + v.items.map((x) => pyRepr(x, seen)).join(', ') + ']';
      return v.maxlen !== null ? `deque(${inner}, maxlen=${v.maxlen})` : `deque(${inner})`;
    }
    case 'range':
      return v.step === 1n
        ? `range(${v.start}, ${v.stop})`
        : `range(${v.start}, ${v.stop}, ${v.step})`;
    case 'slice':
      return `slice(${v.start ?? 'None'}, ${v.stop ?? 'None'}, ${v.step ?? 'None'})`;
    case 'function':
      return `<function ${v.name}>`;
    case 'bound_method':
      return `<bound method>`;
    case 'builtin':
      return `<built-in function ${v.name}>`;
    case 'class':
      return `<class '${v.name}'>`;
    case 'instance':
      return v.customRepr ?? `<${v.cls.name} object>`;
    case 'module':
      return `<module '${v.name}'>`;
    case 'iterator':
      return '<iterator>';
    case 'exception':
      return `${v.excType}(${JSON.stringify(v.message)})`;
    default:
      return '<object>';
  }
}

export function pyStrValue(v: PyVal): string {
  if (v.kind === 'str') return v.value;
  if (v.kind === 'exception') return v.message;
  return pyRepr(v);
}

// Round the exact binary value to decimal using Python's ties-to-even rule.
export function fixedDecimal(x: number, places: number): string {
  if (!Number.isFinite(x)) return formatFloatPy(x);
  if (places > 324 || places < 0) throw new FastPythonFallbackError('decimal precision');
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, Math.abs(x));
  const raw = bits.getBigUint64(0),
    exp = Number(raw >> 52n);
  const shift = Math.max(1, exp) - 1023 - 52;
  let scaled = ((raw & ((1n << 52n) - 1n)) + (exp ? 1n << 52n : 0n)) * 10n ** BigInt(places);
  if (shift >= 0) scaled <<= BigInt(shift);
  else {
    const divisor = 1n << BigInt(-shift),
      twice = 2n * (scaled % divisor);
    scaled /= divisor;
    if (twice > divisor || (twice === divisor && scaled % 2n === 1n)) scaled++;
  }
  const s = scaled.toString().padStart(places + 1, '0');
  return (
    (x < 0 || Object.is(x, -0) ? '-' : '') +
    (places ? s.slice(0, -places) + '.' + s.slice(-places) : s)
  );
}
export function formatPyValue(val: PyVal, spec: string): string {
  if (!spec) return pyStrValue(val);
  const m = spec.match(
    /^(?:([^<>=^])?([<>=^]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/
  );
  if (!m) {
    throw new FastPythonFallbackError(`format spec '${spec}'`);
  }
  const [, rawFill, rawAlign, sign, alt, zeroPad, widthStr, grouping, precStr, typeChar] = m;
  const width = widthStr ? parseInt(widthStr, 10) : 0;
  const prec = precStr !== undefined ? parseInt(precStr, 10) : undefined;
  const isNum = val.kind === 'int' || val.kind === 'float' || val.kind === 'bool';

  let signPrefix = '';
  let body = '';

  const applyGrouping = (digits: string, sep: string, groupLen = 3): string => {
    let out = '';
    for (let i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % groupLen === 0) out += sep;
      out += digits[i];
    }
    return out;
  };

  if (!typeChar && !isNum) {
    body = pyStrValue(val);
    if (prec !== undefined) body = body.slice(0, prec);
  } else if (typeChar === 's') {
    body = pyStrValue(val);
    if (prec !== undefined) body = body.slice(0, prec);
  } else if (typeChar === 'd' || typeChar === 'b' || typeChar === 'o' || typeChar === 'x' || typeChar === 'X' || typeChar === 'c') {
    const n = asBigInt(val);
    if (typeChar === 'c') {
      body = String.fromCodePoint(Number(n));
    } else {
      const neg = n < 0n;
      const absN = neg ? -n : n;
      signPrefix = neg ? '-' : sign === '+' ? '+' : sign === ' ' ? ' ' : '';
      const base = typeChar === 'b' ? 2 : typeChar === 'o' ? 8 : typeChar === 'x' || typeChar === 'X' ? 16 : 10;
      let digits = absN.toString(base);
      if (typeChar === 'X') digits = digits.toUpperCase();
      if (grouping) digits = applyGrouping(digits, grouping, base === 10 ? 3 : 4);
      const pfx = alt
        ? typeChar === 'b'
          ? '0b'
          : typeChar === 'o'
          ? '0o'
          : typeChar === 'x'
          ? '0x'
          : typeChar === 'X'
          ? '0X'
          : ''
        : '';
      signPrefix += pfx;
      body = digits;
    }
  } else if (
    typeChar === 'f' ||
    typeChar === 'F' ||
    typeChar === 'e' ||
    typeChar === 'E' ||
    typeChar === 'g' ||
    typeChar === 'G' ||
    typeChar === '%' ||
    isNum
  ) {
    if (!typeChar && val.kind === 'int' && prec === undefined) {
      const n = val.value;
      const neg = n < 0n;
      signPrefix = neg ? '-' : sign === '+' ? '+' : sign === ' ' ? ' ' : '';
      let digits = (neg ? -n : n).toString(10);
      if (grouping) digits = applyGrouping(digits, grouping, 3);
      body = digits;
    } else {
      let num = asFloatNum(val);
      if (typeChar === '%') num *= 100;
      const neg = num < 0 || Object.is(num, -0);
      const absN = Math.abs(num);
      signPrefix = neg ? '-' : sign === '+' ? '+' : sign === ' ' ? ' ' : '';
      const p = prec ?? 6;
      if (typeChar === 'e' || typeChar === 'E') {
        body = absN.toExponential(p);
        if (typeChar === 'E') body = body.toUpperCase();
      } else if (typeChar === 'f' || typeChar === 'F' || typeChar === '%') {
        body = fixedDecimal(absN, p);
        if (typeChar === 'F') body = body.toUpperCase();
        if (grouping) {
          const [intPart, fracPart] = body.split('.');
          body = applyGrouping(intPart, grouping, 3) + (fracPart !== undefined ? '.' + fracPart : '');
        }
        if (typeChar === '%') body += '%';
      } else if (typeChar === 'g' || typeChar === 'G') {
        body = absN.toPrecision(Math.max(1, p));
        if (typeChar === 'G') body = body.toUpperCase();
      } else {
        body = prec !== undefined ? absN.toFixed(p) : formatFloatPy(absN);
      }
    }
  }

  const totalLen = signPrefix.length + body.length;
  if (width <= totalLen) return signPrefix + body;

  const padCount = width - totalLen;
  const fill = rawFill ?? (zeroPad && !rawAlign ? '0' : ' ');
  const align = rawAlign ?? (zeroPad ? '=' : isNum ? '>' : '<');

  if (align === '<') return signPrefix + body + fill.repeat(padCount);
  if (align === '>') return fill.repeat(padCount) + signPrefix + body;
  if (align === '=') return signPrefix + fill.repeat(padCount) + body;
  const left = Math.floor(padCount / 2);
  const right = padCount - left;
  return fill.repeat(left) + signPrefix + body + fill.repeat(right);
}

/**
 * Collects all elements from an iterable PyVal.
 * For `PyIterator`, returns a generator so nested Python calls stay on the explicit stack.
 */
export function* collectIterable(val: PyVal): VmGen<PyVal[]> {
  switch (val.kind) {
    case 'list':
    case 'tuple':
    case 'deque':
      return [...val.items];
    case 'str':
      return Array.from(val.value, (ch) => pyStr(ch));
    case 'dict':
      return Array.from(val.entries.values(), (e) => e.key);
    case 'set':
      return Array.from(val.entries.values());
    case 'range': {
      const out: PyVal[] = [];
      const len = pyLen(val);
      let cur = val.start;
      for (let i = 0; i < len; i++) {
        out.push(pyInt(cur));
        cur += val.step;
      }
      return out;
    }
    case 'iterator': {
      const out: PyVal[] = [];
      for (;;) {
        const res = val.nextItem();
        const item = isVmGen(res) ? yield* res : res;
        if (item === null) break;
        out.push(item);
      }
      return out;
    }
    default:
      throw new PyRuntimeError('TypeError', `'${pyTypeName(val)}' object is not iterable`);
  }
}

export function makeIterator(val: PyVal): PyIterator {
  if (val.kind === 'iterator') return val;
  if (val.kind === 'list' || val.kind === 'tuple' || val.kind === 'deque') {
    let idx = 0;
    return {
      kind: 'iterator',
      objId: allocObjId(),
      nextItem: () => (idx < val.items.length ? val.items[idx++] : null),
    };
  }
  if (val.kind === 'str') {
    let idx = 0;
    return {
      kind: 'iterator',
      objId: allocObjId(),
      nextItem: () => (idx < val.value.length ? pyStr(val.value[idx++]) : null),
    };
  }
  if (val.kind === 'dict') {
    const keys = Array.from(val.entries.values(), (e) => e.key);
    return pyIterFromArray(keys);
  }
  if (val.kind === 'set') {
    return pyIterFromArray(Array.from(val.entries.values()));
  }
  if (val.kind === 'range') {
    const len = pyLen(val);
    let idx = 0;
    let cur = val.start;
    return {
      kind: 'iterator',
      objId: allocObjId(),
      nextItem: () => {
        if (idx >= len) return null;
        idx++;
        const v = pyInt(cur);
        cur += val.step;
        return v;
      },
    };
  }
  throw new PyRuntimeError('TypeError', `'${pyTypeName(val)}' object is not iterable`);
}

/** Resolves built-in methods on primitive & container values. */
export function getBuiltinAttr(obj: PyVal, attr: string, ctx: VmRuntimeCtx): PyVal | undefined {
  if (obj.kind === 'function' && obj.cacheMap) {
    if (attr === 'cache_info') {
      return pyBuiltin('cache_info', () => {
        const hits = obj.cacheHits ?? 0;
        const misses = obj.cacheMisses ?? 0;
        const currsize = obj.cacheMap!.size;
        const maxsize = obj.cacheMaxSize ?? null;
        const maxText = maxsize === null ? 'None' : String(maxsize);
        const cls: PyClass = {
          kind: 'class',
          name: 'CacheInfo',
          bases: [],
          attrs: new Map(),
          objId: allocObjId(),
          builtinType: 'CacheInfo',
        };
        return {
          kind: 'instance',
          cls,
          attrs: new Map<string, PyVal>([
            ['hits', pyInt(hits)],
            ['misses', pyInt(misses)],
            ['maxsize', maxsize === null ? PY_NONE : pyInt(maxsize)],
            ['currsize', pyInt(currsize)],
          ]),
          objId: allocObjId(),
          customRepr: `CacheInfo(hits=${hits}, misses=${misses}, maxsize=${maxText}, currsize=${currsize})`,
        };
      });
    }
    if (attr === 'cache_clear') {
      return pyBuiltin('cache_clear', () => {
        obj.cacheMap!.clear();
        obj.cacheHits = 0;
        obj.cacheMisses = 0;
        return PY_NONE;
      });
    }
    if (attr === '__wrapped__') return obj;
  }
  switch (obj.kind) {
    case 'list':
      return getListMethod(obj, attr);
    case 'tuple':
      return getTupleMethod(obj, attr);
    case 'str':
      return getStrMethod(obj, attr);
    case 'dict':
      return getDictMethod(obj, attr);
    case 'set':
      return getSetMethod(obj, attr);
    case 'deque':
      return getDequeMethod(obj, attr);
    case 'int':
      if (attr === 'bit_length') {
        return pyBuiltin('int.bit_length', () => {
          const n = obj.value < 0n ? -obj.value : obj.value;
          return pyInt(n === 0n ? 0n : BigInt(n.toString(2).length));
        });
      }
      if (attr === 'bit_count') {
        return pyBuiltin('int.bit_count', () => {
          let n = obj.value < 0n ? -obj.value : obj.value;
          let c = 0n;
          while (n > 0n) {
            n &= n - 1n;
            c++;
          }
          return pyInt(c);
        });
      }
      return undefined;
    default:
      void ctx;
      return undefined;
  }
}

function getListMethod(list: PyList, attr: string): PyVal | undefined {
  switch (attr) {
    case 'append':
      return pyBuiltin('list.append', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'append() takes exactly one argument');
        list.items.push(args[0]);
        return PY_NONE;
      });
    case 'pop':
      return pyBuiltin('list.pop', (args) => {
        if (list.items.length === 0) throw new PyRuntimeError('IndexError', 'pop from empty list');
        if (args.length === 0) return list.items.pop()!;
        let idx = Number(asBigInt(args[0]));
        if (idx < 0) idx += list.items.length;
        if (idx < 0 || idx >= list.items.length) {
          throw new PyRuntimeError('IndexError', 'pop index out of range');
        }
        return list.items.splice(idx, 1)[0];
      });
    case 'extend':
      return pyBuiltin('list.extend', function* (args) {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'extend() takes exactly one argument');
        const extra = yield* collectIterable(args[0]);
        list.items.push(...extra);
        return PY_NONE;
      });
    case 'insert':
      return pyBuiltin('list.insert', (args) => {
        if (args.length !== 2) throw new PyRuntimeError('TypeError', 'insert() takes exactly 2 arguments');
        let idx = Number(asBigInt(args[0]));
        if (idx < 0) idx = Math.max(0, list.items.length + idx);
        if (idx > list.items.length) idx = list.items.length;
        list.items.splice(idx, 0, args[1]);
        return PY_NONE;
      });
    case 'remove':
      return pyBuiltin('list.remove', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'remove() takes exactly one argument');
        const idx = list.items.findIndex((x) => pyEquals(x, args[0]));
        if (idx === -1) throw new PyRuntimeError('ValueError', 'list.remove(x): x not in list');
        list.items.splice(idx, 1);
        return PY_NONE;
      });
    case 'clear':
      return pyBuiltin('list.clear', () => {
        list.items.length = 0;
        return PY_NONE;
      });
    case 'copy':
      return pyBuiltin('list.copy', () => pyList([...list.items]));
    case 'reverse':
      return pyBuiltin('list.reverse', () => {
        list.items.reverse();
        return PY_NONE;
      });
    case 'count':
      return pyBuiltin('list.count', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'count() takes exactly one argument');
        let c = 0n;
        for (const it of list.items) if (pyEquals(it, args[0])) c++;
        return pyInt(c);
      });
    case 'index':
      return pyBuiltin('list.index', (args) => {
        if (args.length < 1 || args.length > 3) {
          throw new PyRuntimeError('TypeError', 'index() expects 1 to 3 arguments');
        }
        const len = list.items.length;
        let start = args[1] !== undefined ? Number(asBigInt(args[1])) : 0;
        let stop = args[2] !== undefined ? Number(asBigInt(args[2])) : len;
        if (start < 0) start = Math.max(0, len + start);
        if (stop < 0) stop = Math.max(0, len + stop);
        stop = Math.min(len, stop);
        for (let i = start; i < stop; i++) {
          if (pyEquals(list.items[i], args[0])) return pyInt(i);
        }
        throw new PyRuntimeError('ValueError', `${pyRepr(args[0])} is not in list`);
      });
    case 'sort':
      return pyBuiltin('list.sort', function* (_args, kwargs, ctx) {
        const keyFn = kwargs.key && kwargs.key.kind !== 'none' ? kwargs.key : null;
        const reverse = kwargs.reverse ? pyTruthy(kwargs.reverse) : false;
        if (keyFn?.kind === 'builtin' && keyFn.comparator) {
          const sorted = yield* sortWithComparator(list.items, keyFn.comparator, reverse, ctx.getCurrentLine());
          sorted.forEach((v, i) => { list.items[i] = v; });
          return PY_NONE;
        }
        const decorated: Array<{ item: PyVal; key: PyVal; idx: number }> = [];
        for (let i = 0; i < list.items.length; i++) {
          const item = list.items[i];
          const key = keyFn
            ? yield { kind: 'call', callee: keyFn, args: [item], kwargs: {}, line: ctx.getCurrentLine() }
            : item;
          decorated.push({ item, key, idx: i });
        }
        decorated.sort((a, b) => {
          const cmp = pyCompare(a.key, b.key);
          if (cmp !== 0 && !Number.isNaN(cmp)) return reverse ? -cmp : cmp;
          return a.idx - b.idx;
        });
        for (let i = 0; i < decorated.length; i++) list.items[i] = decorated[i].item;
        return PY_NONE;
      });
    default:
      return undefined;
  }
}

function getTupleMethod(tup: PyTuple, attr: string): PyVal | undefined {
  if (attr === 'count') {
    return pyBuiltin('tuple.count', (args) => {
      if (args.length !== 1) throw new PyRuntimeError('TypeError', 'count() takes exactly one argument');
      let c = 0n;
      for (const it of tup.items) if (pyEquals(it, args[0])) c++;
      return pyInt(c);
    });
  }
  if (attr === 'index') {
    return pyBuiltin('tuple.index', (args) => {
      if (args.length < 1) throw new PyRuntimeError('TypeError', 'index() takes at least 1 argument');
      const idx = tup.items.findIndex((x) => pyEquals(x, args[0]));
      if (idx === -1) throw new PyRuntimeError('ValueError', 'tuple.index(x): x not in tuple');
      return pyInt(idx);
    });
  }
  return undefined;
}

function getStrMethod(strObj: PyStr, attr: string): PyVal | undefined {
  const s = strObj.value;
  switch (attr) {
    case 'split':
      return pyBuiltin('str.split', (args, kwargs) => {
        const sepArg = args[0] ?? kwargs.sep;
        const maxArg = args[1] ?? kwargs.maxsplit;
        const maxsplit = maxArg !== undefined ? Number(asBigInt(maxArg)) : -1;
        if (sepArg === undefined || sepArg.kind === 'none') {
          const trimmed = s.trim();
          if (!trimmed) return pyList([]);
          if (maxsplit < 0) return pyList(trimmed.split(/\s+/).map(pyStr));
          const res: PyVal[] = [];
          let cur = s.replace(/^\s+/, '');
          let splits = 0;
          while (cur.length > 0 && splits < maxsplit) {
            const m = cur.match(/^(\S+)\s+(.*)$/s);
            if (!m) break;
            res.push(pyStr(m[1]));
            cur = m[2];
            splits++;
          }
          if (cur.length > 0) res.push(pyStr(cur.trimEnd()));
          return pyList(res);
        }
        if (sepArg.kind !== 'str') throw new PyRuntimeError('TypeError', 'must be str or None');
        if (sepArg.value === '') throw new PyRuntimeError('ValueError', 'empty separator');
        if (maxsplit < 0) return pyList(s.split(sepArg.value).map(pyStr));
        const parts: PyVal[] = [];
        let start = 0;
        for (let k = 0; k < maxsplit; k++) {
          const pos = s.indexOf(sepArg.value, start);
          if (pos === -1) break;
          parts.push(pyStr(s.slice(start, pos)));
          start = pos + sepArg.value.length;
        }
        parts.push(pyStr(s.slice(start)));
        return pyList(parts);
      });
    case 'rsplit':
      return pyBuiltin('str.rsplit', (args) => {
        const sepArg = args[0];
        const maxsplit = args[1] !== undefined ? Number(asBigInt(args[1])) : -1;
        if (sepArg === undefined || sepArg.kind === 'none') {
          const parts = s.trim() ? s.trim().split(/\s+/) : [];
          if (maxsplit < 0 || parts.length <= maxsplit) return pyList(parts.map(pyStr));
          const head = parts.slice(0, parts.length - maxsplit).join(' ');
          return pyList([pyStr(head), ...parts.slice(parts.length - maxsplit).map(pyStr)]);
        }
        if (sepArg.kind !== 'str') throw new PyRuntimeError('TypeError', 'must be str or None');
        const all = s.split(sepArg.value);
        if (maxsplit < 0 || all.length <= maxsplit) return pyList(all.map(pyStr));
        const head = all.slice(0, all.length - maxsplit).join(sepArg.value);
        return pyList([pyStr(head), ...all.slice(all.length - maxsplit).map(pyStr)]);
      });
    case 'splitlines':
      return pyBuiltin('str.splitlines', () => {
        if (!s) return pyList([]);
        const clean = s.endsWith('\r\n') ? s.slice(0, -2) : s.endsWith('\n') ? s.slice(0, -1) : s;
        return pyList(clean.split(/\r\n|\n|\r/).map(pyStr));
      });
    case 'strip':
    case 'lstrip':
    case 'rstrip':
      return pyBuiltin(`str.${attr}`, (args) => {
        const chars = args[0];
        if (chars === undefined || chars.kind === 'none') {
          if (attr === 'strip') return pyStr(s.trim());
          if (attr === 'lstrip') return pyStr(s.trimStart());
          return pyStr(s.trimEnd());
        }
        if (chars.kind !== 'str') throw new PyRuntimeError('TypeError', 'strip arg must be None or str');
        const set = new Set(chars.value);
        let lo = 0;
        let hi = s.length;
        if (attr !== 'rstrip') while (lo < hi && set.has(s[lo])) lo++;
        if (attr !== 'lstrip') while (hi > lo && set.has(s[hi - 1])) hi--;
        return pyStr(s.slice(lo, hi));
      });
    case 'join':
      return pyBuiltin('str.join', function* (args) {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'join() takes exactly one argument');
        const items = yield* collectIterable(args[0]);
        const parts: string[] = [];
        for (const it of items) {
          if (it.kind !== 'str') {
            throw new PyRuntimeError('TypeError', `sequence item expected str instance, ${pyTypeName(it)} found`);
          }
          parts.push(it.value);
        }
        return pyStr(parts.join(s));
      });
    case 'replace':
      return pyBuiltin('str.replace', (args) => {
        if (args.length < 2 || args[0].kind !== 'str' || args[1].kind !== 'str') {
          throw new PyRuntimeError('TypeError', 'replace() expects str arguments');
        }
        const oldS = args[0].value;
        const newS = args[1].value;
        const count = args[2] !== undefined ? Number(asBigInt(args[2])) : -1;
        if (count < 0) return pyStr(s.split(oldS).join(newS));
        let out = '';
        let pos = 0;
        let replaced = 0;
        while (replaced < count) {
          const idx = s.indexOf(oldS, pos);
          if (idx === -1) break;
          out += s.slice(pos, idx) + newS;
          pos = idx + oldS.length;
          replaced++;
        }
        return pyStr(out + s.slice(pos));
      });
    case 'find':
    case 'rfind':
    case 'index':
    case 'rindex':
      return pyBuiltin(`str.${attr}`, (args) => {
        if (args.length < 1 || args[0].kind !== 'str') {
          throw new PyRuntimeError('TypeError', `${attr}() expects str`);
        }
        const sub = args[0].value;
        const len = s.length;
        let start = args[1] !== undefined ? Number(asBigInt(args[1])) : 0;
        let end = args[2] !== undefined ? Number(asBigInt(args[2])) : len;
        if (start < 0) start = Math.max(0, len + start);
        if (end < 0) end = Math.max(0, len + end);
        end = Math.min(len, end);
        const slice = s.slice(start, end);
        const rel = attr.startsWith('r') ? slice.lastIndexOf(sub) : slice.indexOf(sub);
        if (rel === -1) {
          if (attr === 'index' || attr === 'rindex') {
            throw new PyRuntimeError('ValueError', 'substring not found');
          }
          return pyInt(-1);
        }
        return pyInt(start + rel);
      });
    case 'count':
      return pyBuiltin('str.count', (args) => {
        if (args.length < 1 || args[0].kind !== 'str') {
          throw new PyRuntimeError('TypeError', 'count() expects str');
        }
        const sub = args[0].value;
        if (sub === '') return pyInt(s.length + 1);
        let cnt = 0;
        let pos = 0;
        for (;;) {
          const idx = s.indexOf(sub, pos);
          if (idx === -1) break;
          cnt++;
          pos = idx + sub.length;
        }
        return pyInt(cnt);
      });
    case 'startswith':
    case 'endswith':
      return pyBuiltin(`str.${attr}`, (args) => {
        const arg = args[0];
        const check = (p: string) => (attr === 'startswith' ? s.startsWith(p) : s.endsWith(p));
        if (arg.kind === 'str') return pyBool(check(arg.value));
        if (arg.kind === 'tuple') {
          for (const el of arg.items) {
            if (el.kind !== 'str') throw new PyRuntimeError('TypeError', 'tuple elements must be str');
            if (check(el.value)) return PY_TRUE;
          }
          return PY_FALSE;
        }
        throw new PyRuntimeError('TypeError', `${attr}() first arg must be str or a tuple of str`);
      });
    case 'lower':
      return pyBuiltin('str.lower', () => pyStr(s.toLowerCase()));
    case 'upper':
      return pyBuiltin('str.upper', () => pyStr(s.toUpperCase()));
    case 'capitalize':
      return pyBuiltin('str.capitalize', () =>
        pyStr(s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '')
      );
    case 'title':
      return pyBuiltin('str.title', () =>
        pyStr(s.replace(/\b\w/g, (m) => m.toUpperCase()))
      );
    case 'isdigit':
      return pyBuiltin('str.isdigit', () => pyBool(s.length > 0 && /^[0-9]+$/.test(s)));
    case 'isalpha':
      return pyBuiltin('str.isalpha', () => pyBool(s.length > 0 && /^[a-zA-Z]+$/.test(s)));
    case 'isalnum':
      return pyBuiltin('str.isalnum', () => pyBool(s.length > 0 && /^[a-zA-Z0-9]+$/.test(s)));
    case 'isspace':
      return pyBuiltin('str.isspace', () => pyBool(s.length > 0 && /^\s+$/.test(s)));
    case 'islower':
      return pyBuiltin('str.islower', () => pyBool(/[a-z]/.test(s) && s === s.toLowerCase()));
    case 'isupper':
      return pyBuiltin('str.isupper', () => pyBool(/[A-Z]/.test(s) && s === s.toUpperCase()));
    case 'zfill':
      return pyBuiltin('str.zfill', (args) => {
        const w = Number(asBigInt(args[0]));
        if (s.length >= w) return strObj;
        const sign = s[0] === '+' || s[0] === '-' ? s[0] : '';
        const rest = sign ? s.slice(1) : s;
        return pyStr(sign + '0'.repeat(w - s.length) + rest);
      });
    case 'ljust':
      return pyBuiltin('str.ljust', (args) => {
        const w = Number(asBigInt(args[0]));
        const ch = args[1]?.kind === 'str' ? args[1].value : ' ';
        return pyStr(s.length >= w ? s : s + ch.repeat(w - s.length));
      });
    case 'rjust':
      return pyBuiltin('str.rjust', (args) => {
        const w = Number(asBigInt(args[0]));
        const ch = args[1]?.kind === 'str' ? args[1].value : ' ';
        return pyStr(s.length >= w ? s : ch.repeat(w - s.length) + s);
      });
    case 'format':
      return pyBuiltin('str.format', (args, kwargs) => {
        let autoIdx = 0;
        const out = s.replace(/\{\{|\}\}|\{([^}]*)\}/g, (match, inner: string | undefined) => {
          if (match === '{{') return '{';
          if (match === '}}') return '}';
          const colon = inner!.indexOf(':');
          const field = colon === -1 ? inner! : inner!.slice(0, colon);
          const spec = colon === -1 ? '' : inner!.slice(colon + 1);
          let val: PyVal;
          if (!field) val = args[autoIdx++];
          else if (/^\d+$/.test(field)) val = args[parseInt(field, 10)];
          else val = kwargs[field];
          if (!val) throw new PyRuntimeError('KeyError', field);
          return formatPyValue(val, spec);
        });
        return pyStr(out);
      });
    default:
      return undefined;
  }
}

function getDictMethod(d: PyDict, attr: string): PyVal | undefined {
  switch (attr) {
    case 'get':
      return pyBuiltin('dict.get', (args) => {
        if (args.length < 1 || args.length > 2) {
          throw new PyRuntimeError('TypeError', 'get() takes 1 or 2 arguments');
        }
        return pyDictGet(d, args[0]) ?? (args[1] ?? PY_NONE);
      });
    case 'keys':
      return pyBuiltin('dict.keys', () => pyList(Array.from(d.entries.values(), (e) => e.key)));
    case 'values':
      return pyBuiltin('dict.values', () => pyList(Array.from(d.entries.values(), (e) => e.value)));
    case 'items':
      return pyBuiltin('dict.items', () =>
        pyList(Array.from(d.entries.values(), (e) => pyTuple([e.key, e.value])))
      );
    case 'setdefault':
      return pyBuiltin('dict.setdefault', (args) => {
        if (args.length < 1 || args.length > 2) {
          throw new PyRuntimeError('TypeError', 'setdefault() takes 1 or 2 arguments');
        }
        const existing = pyDictGet(d, args[0]);
        if (existing !== undefined) return existing;
        const defVal = args[1] ?? PY_NONE;
        pyDictSet(d, args[0], defVal);
        return defVal;
      });
    case 'pop':
      return pyBuiltin('dict.pop', (args) => {
        if (args.length < 1 || args.length > 2) {
          throw new PyRuntimeError('TypeError', 'pop() takes 1 or 2 arguments');
        }
        const k = pyHashKey(args[0]);
        const ent = d.entries.get(k);
        if (!ent) {
          if (args.length === 2) return args[1];
          throw new PyRuntimeError('KeyError', pyRepr(args[0]));
        }
        d.entries.delete(k);
        return ent.value;
      });
    case 'update':
      return pyBuiltin('dict.update', function* (args, kwargs) {
        if (args[0]) {
          const src = args[0];
          if (src.kind === 'dict') {
            for (const ent of src.entries.values()) pyDictSet(d, ent.key, ent.value);
          } else {
            const pairs = yield* collectIterable(src);
            for (const p of pairs) {
              const items = yield* collectIterable(p);
              if (items.length !== 2) throw new PyRuntimeError('ValueError', 'dictionary update sequence element has invalid length');
              pyDictSet(d, items[0], items[1]);
            }
          }
        }
        for (const [k, v] of Object.entries(kwargs)) pyDictSet(d, pyStr(k), v);
        return PY_NONE;
      });
    case 'clear':
      return pyBuiltin('dict.clear', () => {
        d.entries.clear();
        return PY_NONE;
      });
    case 'copy':
      return pyBuiltin('dict.copy', () => {
        const nd = pyDict(d.subtype, d.defaultFactory);
        for (const [k, ent] of d.entries) nd.entries.set(k, { key: ent.key, value: ent.value });
        return nd;
      });
    case 'most_common':
      if (d.subtype !== 'Counter') return undefined;
      return pyBuiltin('Counter.most_common', (args) => {
        const pairs = Array.from(d.entries.values());
        pairs.sort((a, b) => pyCompare(b.value, a.value));
        const limit =
          args[0] !== undefined && args[0].kind !== 'none'
            ? Math.max(0, Number(asBigInt(args[0])))
            : pairs.length;
        return pyList(pairs.slice(0, limit).map((e) => pyTuple([e.key, e.value])));
      });
    default:
      return undefined;
  }
}

function getSetMethod(s: PySet, attr: string): PyVal | undefined {
  switch (attr) {
    case 'add':
      return pyBuiltin('set.add', (args) => {
        if (s.frozen) throw new PyRuntimeError('AttributeError', "'frozenset' object has no attribute 'add'");
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'add() takes exactly one argument');
        const k = pyHashKey(args[0]);
        if (!s.entries.has(k)) s.entries.set(k, args[0]);
        return PY_NONE;
      });
    case 'remove':
      return pyBuiltin('set.remove', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'remove() takes exactly one argument');
        const k = pyHashKey(args[0]);
        if (!s.entries.has(k)) throw new PyRuntimeError('KeyError', pyRepr(args[0]));
        s.entries.delete(k);
        return PY_NONE;
      });
    case 'discard':
      return pyBuiltin('set.discard', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'discard() takes exactly one argument');
        s.entries.delete(pyHashKey(args[0]));
        return PY_NONE;
      });
    case 'pop':
      return pyBuiltin('set.pop', () => {
        const first = s.entries.entries().next();
        if (first.done) throw new PyRuntimeError('KeyError', 'pop from an empty set');
        s.entries.delete(first.value[0]);
        return first.value[1];
      });
    case 'clear':
      return pyBuiltin('set.clear', () => {
        s.entries.clear();
        return PY_NONE;
      });
    case 'copy':
      return pyBuiltin('set.copy', () => pySet(s.entries.values(), s.frozen));
    case 'update':
      return pyBuiltin('set.update', function* (args) {
        for (const arg of args) {
          const items = yield* collectIterable(arg);
          for (const it of items) {
            const k = pyHashKey(it);
            if (!s.entries.has(k)) s.entries.set(k, it);
          }
        }
        return PY_NONE;
      });
    case 'union':
      return pyBuiltin('set.union', function* (args) {
        const out = pySet(s.entries.values(), s.frozen);
        for (const arg of args) {
          const items = yield* collectIterable(arg);
          for (const it of items) {
            const k = pyHashKey(it);
            if (!out.entries.has(k)) out.entries.set(k, it);
          }
        }
        return out;
      });
    case 'intersection':
      return pyBuiltin('set.intersection', function* (args) {
        let cur = new Map(s.entries);
        for (const arg of args) {
          const other = pySet(yield* collectIterable(arg));
          const next = new Map<string, PyVal>();
          for (const [k, v] of cur) if (other.entries.has(k)) next.set(k, v);
          cur = next;
        }
        const out = pySet([], s.frozen);
        for (const [k, v] of cur) out.entries.set(k, v);
        return out;
      });
    case 'difference':
      return pyBuiltin('set.difference', function* (args) {
        const out = pySet(s.entries.values(), s.frozen);
        for (const arg of args) {
          const items = yield* collectIterable(arg);
          for (const it of items) out.entries.delete(pyHashKey(it));
        }
        return out;
      });
    default:
      return undefined;
  }
}

function getDequeMethod(dq: PyDeque, attr: string): PyVal | undefined {
  switch (attr) {
    case 'append':
      return pyBuiltin('deque.append', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'append() takes exactly one argument');
        dq.items.push(args[0]);
        if (dq.maxlen !== null && dq.items.length > dq.maxlen) dq.items.shift();
        return PY_NONE;
      });
    case 'appendleft':
      return pyBuiltin('deque.appendleft', (args) => {
        if (args.length !== 1) throw new PyRuntimeError('TypeError', 'appendleft() takes exactly one argument');
        dq.items.unshift(args[0]);
        if (dq.maxlen !== null && dq.items.length > dq.maxlen) dq.items.pop();
        return PY_NONE;
      });
    case 'pop':
      return pyBuiltin('deque.pop', () => {
        if (dq.items.length === 0) throw new PyRuntimeError('IndexError', 'pop from an empty deque');
        return dq.items.pop()!;
      });
    case 'popleft':
      return pyBuiltin('deque.popleft', () => {
        if (dq.items.length === 0) throw new PyRuntimeError('IndexError', 'pop from an empty deque');
        return dq.items.shift()!;
      });
    case 'extend':
      return pyBuiltin('deque.extend', function* (args) {
        const items = yield* collectIterable(args[0]);
        for (const it of items) {
          dq.items.push(it);
          if (dq.maxlen !== null && dq.items.length > dq.maxlen) dq.items.shift();
        }
        return PY_NONE;
      });
    case 'extendleft':
      return pyBuiltin('deque.extendleft', function* (args) {
        const items = yield* collectIterable(args[0]);
        for (const it of items) {
          dq.items.unshift(it);
          if (dq.maxlen !== null && dq.items.length > dq.maxlen) dq.items.pop();
        }
        return PY_NONE;
      });
    case 'rotate':
      return pyBuiltin('deque.rotate', (args) => {
        const n = args[0] !== undefined ? Number(asBigInt(args[0])) : 1;
        const len = dq.items.length;
        if (len > 1) {
          const shift = ((n % len) + len) % len;
          if (shift > 0) {
            const tail = dq.items.splice(len - shift, shift);
            dq.items.unshift(...tail);
          }
        }
        return PY_NONE;
      });
    case 'clear':
      return pyBuiltin('deque.clear', () => {
        dq.items.length = 0;
        return PY_NONE;
      });
    case 'copy':
      return pyBuiltin('deque.copy', () => pyDeque([...dq.items], dq.maxlen));
    case 'maxlen':
      return dq.maxlen === null ? PY_NONE : pyInt(dq.maxlen);
    default:
      return undefined;
  }
}
