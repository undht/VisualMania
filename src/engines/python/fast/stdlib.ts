import { PythonRandom } from './random';
import { FastPythonFallbackError } from './errors';
import {
  PY_FALSE,
  PY_NONE,
  PY_TRUE,
  PyRuntimeError,
  PySystemExit,
  allocObjId,
  asBigInt,
  asFloatNum,
  collectIterable,
  fixedDecimal,
  sortWithComparator,
  gcdBig,
  isPyIntLike,
  isVmGen,
  isqrtBig,
  makeIterator,
  pyBool,
  pyBuiltin,
  pyCompare,
  pyDeque,
  pyDict,
  pyDictGet,
  pyDictSet,
  pyEquals,
  pyFloat,
  pyFloorDivBig,
  pyHashKey,
  pyInt,
  pyIterFromArray,
  pyLen,
  pyList,
  pyModBig,
  pyPowBig,
  pyPowModBig,
  pyRepr,
  pySet,
  pyStr,
  pyStrValue,
  pyTruthy,
  pyTuple,
  pyTypeName,
  type PyClass,
  type PyDict,
  type PyList,
  type PyModule,
  type PyRange,
  type PyVal,
  type VmGen,
  type VmRuntimeCtx,
} from './runtime';

const SANDBOX_BLOCKED_MODULES = new Set<string>([
  'os',
  'js',
  'subprocess',
  'socket',
  'http',
  'urllib',
  'ctypes',
  'shutil',
  'pathlib',
  'multiprocessing',
  'threading',
  'pyodide',
  'pyodide_http',
  'importlib',
]);

export const EXCEPTION_PARENTS: Record<string, string | null> = {
  BaseException: null,
  SystemExit: 'BaseException',
  KeyboardInterrupt: 'BaseException',
  Exception: 'BaseException',
  ArithmeticError: 'Exception',
  ZeroDivisionError: 'ArithmeticError',
  OverflowError: 'ArithmeticError',
  LookupError: 'Exception',
  IndexError: 'LookupError',
  KeyError: 'LookupError',
  ValueError: 'Exception',
  TypeError: 'Exception',
  AttributeError: 'Exception',
  NameError: 'Exception',
  UnboundLocalError: 'NameError',
  RuntimeError: 'Exception',
  RecursionError: 'RuntimeError',
  NotImplementedError: 'RuntimeError',
  StopIteration: 'Exception',
  AssertionError: 'Exception',
  ImportError: 'Exception',
  ModuleNotFoundError: 'ImportError',
  EOFError: 'Exception',
  OSError: 'Exception',
  MemoryError: 'Exception',
};

export function isExceptionSubclass(excType: string, targetType: string): boolean {
  let cur: string | null = excType;
  while (cur !== null) {
    if (cur === targetType) return true;
    cur = EXCEPTION_PARENTS[cur] ?? null;
  }
  return false;
}

function makeBuiltinClass(name: string, builtinType: string): PyClass {
  return {
    kind: 'class',
    name,
    bases: [],
    attrs: new Map(),
    objId: allocObjId(),
    builtinType,
  };
}

export function createBuiltinsMap(ctx: VmRuntimeCtx): Map<string, PyVal> {
  const b = new Map<string, PyVal>();

  // Exception classes
  const excClasses = new Map<string, PyClass>();
  for (const name of Object.keys(EXCEPTION_PARENTS)) {
    const cls = makeBuiltinClass(name, 'exception');
    excClasses.set(name, cls);
    b.set(name, cls);
  }
  for (const [name, parentName] of Object.entries(EXCEPTION_PARENTS)) {
    if (parentName && excClasses.has(parentName)) {
      excClasses.get(name)!.bases.push(excClasses.get(parentName)!);
    }
  }

  // Core type constructors exposed as PyClass so isinstance(x, int/list/...) works
  const typeClasses = [
    'int',
    'float',
    'str',
    'bool',
    'list',
    'tuple',
    'dict',
    'set',
    'frozenset',
    'object',
  ];
  for (const tname of typeClasses) {
    b.set(tname, makeBuiltinClass(tname, tname));
  }

  b.set(
    'len',
    pyBuiltin('len', (args) => {
      if (args.length !== 1) throw new PyRuntimeError('TypeError', 'len() takes exactly one argument');
      return pyInt(pyLen(args[0]));
    })
  );

  b.set(
    'range',
    pyBuiltin('range', (args): PyRange => {
      if (args.length < 1 || args.length > 3) {
        throw new PyRuntimeError('TypeError', 'range expected 1 to 3 arguments');
      }
      const start = args.length >= 2 ? asBigInt(args[0]) : 0n;
      const stop = args.length >= 2 ? asBigInt(args[1]) : asBigInt(args[0]);
      const step = args.length === 3 ? asBigInt(args[2]) : 1n;
      if (step === 0n) throw new PyRuntimeError('ValueError', 'range() arg 3 must not be zero');
      return { kind: 'range', start, stop, step };
    })
  );

  b.set(
    'print',
    pyBuiltin('print', (args, kwargs, rctx) => {
      const sepVal = kwargs.sep;
      const endVal = kwargs.end;
      const sep = sepVal && sepVal.kind !== 'none' ? pyStrValue(sepVal) : ' ';
      const end = endVal && endVal.kind !== 'none' ? pyStrValue(endVal) : '\n';
      const text = args.map(pyStrValue).join(sep) + end;
      rctx.stdout.write(text);
      if (kwargs.flush && pyTruthy(kwargs.flush)) {
        rctx.stdout.flush();
      }
      return PY_NONE;
    })
  );

  b.set(
    'input',
    pyBuiltin('input', (args, _kwargs, rctx) => {
      if (args.length > 0) {
        rctx.stdout.write(pyStrValue(args[0]));
      }
      const line = rctx.stdin.readline();
      if (line === '') {
        throw new PyRuntimeError('EOFError', 'EOF when reading a line');
      }
      return pyStr(line.replace(/\r?\n$/, ''));
    })
  );

  b.set(
    'abs',
    pyBuiltin('abs', (args) => {
      if (args.length !== 1) throw new PyRuntimeError('TypeError', 'abs() takes exactly one argument');
      const v = args[0];
      if (v.kind === 'int') return pyInt(v.value < 0n ? -v.value : v.value);
      if (v.kind === 'bool') return pyInt(v.value ? 1n : 0n);
      if (v.kind === 'float') return pyFloat(Math.abs(v.value));
      throw new PyRuntimeError('TypeError', `bad operand type for abs(): '${pyTypeName(v)}'`);
    })
  );

  b.set(
    'pow',
    pyBuiltin('pow', (args) => {
      if (args.length < 2 || args.length > 3) {
        throw new PyRuntimeError('TypeError', 'pow expected 2 or 3 arguments');
      }
      if (args.length === 3) {
        if (!isPyIntLike(args[0]) || !isPyIntLike(args[1]) || !isPyIntLike(args[2])) {
          throw new PyRuntimeError('TypeError', 'pow() 3rd argument not allowed unless all arguments are integers');
        }
        return pyInt(pyPowModBig(asBigInt(args[0]), asBigInt(args[1]), asBigInt(args[2])));
      }
      if (isPyIntLike(args[0]) && isPyIntLike(args[1])) {
        const e = asBigInt(args[1]);
        if (e < 0n) return pyFloat(Math.pow(asFloatNum(args[0]), Number(e)));
        return pyInt(pyPowBig(asBigInt(args[0]), e));
      }
      return pyFloat(Math.pow(asFloatNum(args[0]), asFloatNum(args[1])));
    })
  );

  b.set(
    'divmod',
    pyBuiltin('divmod', (args) => {
      if (args.length !== 2) throw new PyRuntimeError('TypeError', 'divmod expected 2 arguments');
      if (isPyIntLike(args[0]) && isPyIntLike(args[1])) {
        const a = asBigInt(args[0]);
        const bv = asBigInt(args[1]);
        return pyTuple([pyInt(pyFloorDivBig(a, bv)), pyInt(pyModBig(a, bv))]);
      }
      const a = asFloatNum(args[0]);
      const bv = asFloatNum(args[1]);
      if (bv === 0) throw new PyRuntimeError('ZeroDivisionError', 'float divmod()');
      const q = Math.floor(a / bv);
      return pyTuple([pyFloat(q), pyFloat(a - q * bv)]);
    })
  );

  b.set(
    'round',
    pyBuiltin('round', (args) => {
      if (args.length < 1 || args.length > 2) {
        throw new PyRuntimeError('TypeError', 'round() expects 1 or 2 arguments');
      }
      const x = args[0];
      if (args.length === 1 || args[1].kind === 'none') {
        if (isPyIntLike(x)) return pyInt(asBigInt(x));
        const n = asFloatNum(x);
        const f = Math.floor(n);
        const diff = n - f;
        // Banker's rounding (round half to even)
        if (diff === 0.5) return pyInt(f % 2 === 0 ? f : f + 1);
        return pyInt(Math.round(n));
      }
      const ndigits = Number(asBigInt(args[1]));
      if (ndigits < 0) throw new FastPythonFallbackError('negative round precision');
      if (isPyIntLike(x)) return pyInt(asBigInt(x));
      const n = asFloatNum(x);
      return pyFloat(!Number.isFinite(n) || ndigits > 324 ? n : Number(fixedDecimal(n, ndigits)));
    })
  );

  b.set(
    'chr',
    pyBuiltin('chr', (args) => {
      const code = Number(asBigInt(args[0]));
      if (code < 0 || code > 0x10ffff) {
        throw new PyRuntimeError('ValueError', 'chr() arg not in range(0x110000)');
      }
      return pyStr(String.fromCodePoint(code));
    })
  );

  b.set(
    'ord',
    pyBuiltin('ord', (args) => {
      if (args.length !== 1 || args[0].kind !== 'str') {
        throw new PyRuntimeError('TypeError', 'ord() expected string of length 1');
      }
      const pts = Array.from(args[0].value);
      if (pts.length !== 1) {
        throw new PyRuntimeError('TypeError', `ord() expected a character, but string of length ${pts.length} found`);
      }
      return pyInt(pts[0].codePointAt(0)!);
    })
  );

  b.set(
    'bin',
    pyBuiltin('bin', (args) => {
      const n = asBigInt(args[0]);
      return pyStr(n < 0n ? '-0b' + (-n).toString(2) : '0b' + n.toString(2));
    })
  );

  b.set(
    'hex',
    pyBuiltin('hex', (args) => {
      const n = asBigInt(args[0]);
      return pyStr(n < 0n ? '-0x' + (-n).toString(16) : '0x' + n.toString(16));
    })
  );

  b.set(
    'oct',
    pyBuiltin('oct', (args) => {
      const n = asBigInt(args[0]);
      return pyStr(n < 0n ? '-0o' + (-n).toString(8) : '0o' + n.toString(8));
    })
  );

  b.set(
    'sum',
    pyBuiltin('sum', function* (args, kwargs) {
      if (args.length < 1 || args.length > 2) {
        throw new PyRuntimeError('TypeError', 'sum() expects 1 or 2 arguments');
      }
      const items = yield* collectIterable(args[0]);
      let acc: PyVal = args[1] ?? kwargs.start ?? pyInt(0n);
      for (const it of items) {
        if (isPyIntLike(acc) && isPyIntLike(it)) {
          acc = pyInt(asBigInt(acc) + asBigInt(it));
        } else {
          acc = pyFloat(asFloatNum(acc) + asFloatNum(it));
        }
      }
      return acc;
    })
  );

  const makeMinMax = (isMax: boolean) =>
    pyBuiltin(isMax ? 'max' : 'min', function* (args, kwargs, rctx) {
      const keyFn = kwargs.key && kwargs.key.kind !== 'none' ? kwargs.key : null;
      const hasDefault = 'default' in kwargs;
      let items: PyVal[];
      if (args.length === 1) {
        items = yield* collectIterable(args[0]);
        if (items.length === 0) {
          if (hasDefault) return kwargs.default;
          throw new PyRuntimeError('ValueError', `${isMax ? 'max' : 'min'}() arg is an empty sequence`);
        }
      } else if (args.length > 1) {
        items = args;
      } else {
        throw new PyRuntimeError('TypeError', `${isMax ? 'max' : 'min'} expected at least 1 argument`);
      }

      let bestItem = items[0];
      let bestKey = keyFn
        ? yield { kind: 'call', callee: keyFn, args: [bestItem], kwargs: {}, line: rctx.getCurrentLine() }
        : bestItem;

      for (let i = 1; i < items.length; i++) {
        const curItem = items[i];
        const curKey = keyFn
          ? yield { kind: 'call', callee: keyFn, args: [curItem], kwargs: {}, line: rctx.getCurrentLine() }
          : curItem;
        const cmp = pyCompare(curKey, bestKey);
        if (isMax ? cmp > 0 : cmp < 0) {
          bestItem = curItem;
          bestKey = curKey;
        }
      }
      return bestItem;
    });

  b.set('min', makeMinMax(false));
  b.set('max', makeMinMax(true));

  b.set(
    'sorted',
    pyBuiltin('sorted', function* (args, kwargs, rctx) {
      if (args.length !== 1) throw new PyRuntimeError('TypeError', 'sorted expected 1 positional argument');
      const items = yield* collectIterable(args[0]);
      const keyFn = kwargs.key && kwargs.key.kind !== 'none' ? kwargs.key : null;
      const reverse = kwargs.reverse ? pyTruthy(kwargs.reverse) : false;
      if (keyFn?.kind === 'builtin' && keyFn.comparator) {
        return pyList(yield* sortWithComparator(items, keyFn.comparator, reverse, rctx.getCurrentLine()));
      }
      const decorated: Array<{ item: PyVal; key: PyVal; idx: number }> = [];
      for (let i = 0; i < items.length; i++) {
        const key = keyFn
          ? yield { kind: 'call', callee: keyFn, args: [items[i]], kwargs: {}, line: rctx.getCurrentLine() }
          : items[i];
        decorated.push({ item: items[i], key, idx: i });
      }
      decorated.sort((a, b2) => {
        const cmp = pyCompare(a.key, b2.key);
        if (cmp !== 0 && !Number.isNaN(cmp)) return reverse ? -cmp : cmp;
        return a.idx - b2.idx;
      });
      return pyList(decorated.map((d) => d.item));
    })
  );

  b.set(
    'reversed',
    pyBuiltin('reversed', function* (args) {
      if (args.length !== 1) throw new PyRuntimeError('TypeError', 'reversed() takes exactly one argument');
      const items = yield* collectIterable(args[0]);
      items.reverse();
      return pyIterFromArray(items);
    })
  );

  b.set(
    'enumerate',
    pyBuiltin('enumerate', function* (args, kwargs) {
      if (args.length < 1 || args.length > 2) {
        throw new PyRuntimeError('TypeError', 'enumerate() expects 1 or 2 arguments');
      }
      const start = args[1] !== undefined ? asBigInt(args[1]) : kwargs.start ? asBigInt(kwargs.start) : 0n;
      const items = yield* collectIterable(args[0]);
      return pyIterFromArray(items.map((it, idx) => pyTuple([pyInt(start + BigInt(idx)), it])));
    })
  );

  b.set(
    'zip',
    pyBuiltin('zip', function* (args) {
      const lists: PyVal[][] = [];
      let minLen = args.length > 0 ? Infinity : 0;
      for (const arg of args) {
        const arr = yield* collectIterable(arg);
        lists.push(arr);
        if (arr.length < minLen) minLen = arr.length;
      }
      const out: PyVal[] = [];
      for (let i = 0; i < minLen; i++) {
        out.push(pyTuple(lists.map((l) => l[i])));
      }
      return pyIterFromArray(out);
    })
  );

  b.set(
    'map',
    pyBuiltin('map', function* (args, _kwargs, rctx) {
      if (args.length < 2) throw new PyRuntimeError('TypeError', 'map() must have at least two arguments');
      const fn = args[0];
      const iters = args.slice(1).map(makeIterator);
      return {
        kind: 'iterator',
        objId: allocObjId(),
        nextItem: function* () {
          const callArgs: PyVal[] = [];
          for (const it of iters) {
            const res = it.nextItem();
            const val = isVmGen(res) ? yield* res : res;
            if (val === null) return null;
            callArgs.push(val);
          }
          return yield { kind: 'call', callee: fn, args: callArgs, kwargs: {}, line: rctx.getCurrentLine() };
        },
      };
    })
  );

  b.set(
    'filter',
    pyBuiltin('filter', function* (args, _kwargs, rctx) {
      if (args.length !== 2) throw new PyRuntimeError('TypeError', 'filter expected 2 arguments');
      const fn = args[0];
      const it = makeIterator(args[1]);
      return {
        kind: 'iterator',
        objId: allocObjId(),
        nextItem: function* () {
          for (;;) {
            const res = it.nextItem();
            const val = isVmGen(res) ? yield* res : res;
            if (val === null) return null;
            const keep =
              fn.kind === 'none'
                ? pyTruthy(val)
                : pyTruthy(
                    yield { kind: 'call', callee: fn, args: [val], kwargs: {}, line: rctx.getCurrentLine() }
                  );
            if (keep) return val;
          }
        },
      };
    })
  );

  b.set(
    'any',
    pyBuiltin('any', function* (args) {
      const it = makeIterator(args[0]);
      for (;;) {
        const res = it.nextItem();
        const val = isVmGen(res) ? yield* res : res;
        if (val === null) return PY_FALSE;
        if (pyTruthy(val)) return PY_TRUE;
      }
    })
  );

  b.set(
    'all',
    pyBuiltin('all', function* (args) {
      const it = makeIterator(args[0]);
      for (;;) {
        const res = it.nextItem();
        const val = isVmGen(res) ? yield* res : res;
        if (val === null) return PY_TRUE;
        if (!pyTruthy(val)) return PY_FALSE;
      }
    })
  );

  b.set(
    'iter',
    pyBuiltin('iter', (args) => {
      if (args.length !== 1) throw new PyRuntimeError('TypeError', 'iter expected 1 argument');
      return makeIterator(args[0]);
    })
  );

  b.set(
    'next',
    pyBuiltin('next', function* (args) {
      if (args.length < 1 || args.length > 2) {
        throw new PyRuntimeError('TypeError', 'next expected 1 or 2 arguments');
      }
      if (args[0].kind !== 'iterator') {
        throw new PyRuntimeError('TypeError', `'${pyTypeName(args[0])}' object is not an iterator`);
      }
      const res = args[0].nextItem();
      const val = isVmGen(res) ? yield* res : res;
      if (val !== null) return val;
      if (args.length === 2) return args[1];
      throw new PyRuntimeError('StopIteration', '');
    })
  );

  b.set(
    'repr',
    pyBuiltin('repr', (args) => pyStr(pyRepr(args[0])))
  );
  b.set(
    'id',
    pyBuiltin('id', (args) => {
      const v = args[0];
      return pyInt('objId' in v ? v.objId : 0);
    })
  );
  b.set(
    'hash',
    pyBuiltin('hash', (args) => {
      const k = pyHashKey(args[0]);
      let h = 2166136261n;
      for (let i = 0; i < k.length; i++) {
        h ^= BigInt(k.charCodeAt(i));
        h = (h * 16777619n) & 0xffffffffn;
      }
      return pyInt(h);
    })
  );
  b.set(
    'type',
    pyBuiltin('type', (args) => {
      if (args.length !== 1) throw new FastPythonFallbackError('3-arg type()');
      const v = args[0];
      if (v.kind === 'instance') return v.cls;
      return b.get(pyTypeName(v)) ?? makeBuiltinClass(pyTypeName(v), pyTypeName(v));
    })
  );
  b.set(
    'isinstance',
    pyBuiltin('isinstance', (args) => {
      if (args.length !== 2) throw new PyRuntimeError('TypeError', 'isinstance expected 2 arguments');
      const checkOne = (obj: PyVal, cls: PyVal): boolean => {
        if (cls.kind === 'tuple') return cls.items.some((c) => checkOne(obj, c));
        if (cls.kind !== 'class') throw new PyRuntimeError('TypeError', 'isinstance() arg 2 must be a type or tuple of types');
        if (cls.builtinType === 'object') return true;
        if (cls.builtinType === 'int') return obj.kind === 'int' || obj.kind === 'bool';
        if (cls.builtinType === 'bool') return obj.kind === 'bool';
        if (cls.builtinType === 'float') return obj.kind === 'float';
        if (cls.builtinType === 'str') return obj.kind === 'str';
        if (cls.builtinType === 'list') return obj.kind === 'list';
        if (cls.builtinType === 'tuple') return obj.kind === 'tuple';
        if (cls.builtinType === 'dict') return obj.kind === 'dict';
        if (cls.builtinType === 'set') return obj.kind === 'set' && !obj.frozen;
        if (cls.builtinType === 'frozenset') return obj.kind === 'set' && obj.frozen;
        if (obj.kind === 'exception' && cls.builtinType === 'exception') {
          return isExceptionSubclass(obj.excType, cls.name);
        }
        if (obj.kind === 'instance') {
          const seen = new Set<PyClass>();
          const stack = [obj.cls];
          while (stack.length > 0) {
            const cur = stack.pop()!;
            if (cur === cls) return true;
            if (seen.has(cur)) continue;
            seen.add(cur);
            for (const base of cur.bases) stack.push(base);
          }
        }
        return false;
      };
      return pyBool(checkOne(args[0], args[1]));
    })
  );
  b.set(
    'callable',
    pyBuiltin('callable', (args) => {
      const v = args[0];
      return pyBool(
        v.kind === 'function' ||
          v.kind === 'builtin' ||
          v.kind === 'bound_method' ||
          v.kind === 'class'
      );
    })
  );
  b.set(
    'hasattr',
    pyBuiltin('hasattr', (args) => {
      if (args.length !== 2 || args[1].kind !== 'str') return PY_FALSE;
      const o = args[0];
      const name = args[1].value;
      if (o.kind === 'instance') return pyBool(o.attrs.has(name) || findClassAttr(o.cls, name) !== undefined);
      if (o.kind === 'class') return pyBool(findClassAttr(o, name) !== undefined);
      if (o.kind === 'module') return pyBool(o.attrs.has(name));
      return PY_FALSE;
    })
  );
  b.set(
    'getattr',
    pyBuiltin('getattr', (args) => {
      if (args.length < 2 || args[1].kind !== 'str') {
        throw new PyRuntimeError('TypeError', 'getattr() attribute name must be string');
      }
      const o = args[0];
      const name = args[1].value;
      let val: PyVal | undefined;
      if (o.kind === 'instance') val = o.attrs.get(name) ?? findClassAttr(o.cls, name);
      else if (o.kind === 'class') val = findClassAttr(o, name);
      else if (o.kind === 'module') val = o.attrs.get(name);
      if (val !== undefined) return val;
      if (args.length >= 3) return args[2];
      throw new PyRuntimeError('AttributeError', `'${pyTypeName(o)}' object has no attribute '${name}'`);
    })
  );
  b.set(
    'setattr',
    pyBuiltin('setattr', (args) => {
      if (args.length !== 3 || args[1].kind !== 'str') {
        throw new PyRuntimeError('TypeError', 'setattr() expects (obj, name, value)');
      }
      const o = args[0];
      if (o.kind === 'instance' || o.kind === 'class' || o.kind === 'module') {
        o.attrs.set(args[1].value, args[2]);
        return PY_NONE;
      }
      throw new PyRuntimeError('AttributeError', `cannot set attribute on '${pyTypeName(o)}'`);
    })
  );
  b.set(
    'staticmethod',
    pyBuiltin('staticmethod', (args) => ({ kind: 'staticmethod', func: args[0] }))
  );
  b.set(
    'classmethod',
    pyBuiltin('classmethod', (args) => ({ kind: 'classmethod', func: args[0] }))
  );

  const exitFn = pyBuiltin('exit', (args) => {
    throw new PySystemExit(args[0] ?? pyInt(0n), ctx.getCurrentLine());
  });
  b.set('exit', exitFn);
  b.set('quit', exitFn);

  // Blocked builtins matching tracer.py sandbox
  for (const blocked of ['open', 'eval', 'exec', 'compile', 'breakpoint']) {
    b.set(
      blocked,
      pyBuiltin(blocked, () => {
        throw new PyRuntimeError('NameError', `name '${blocked}' is not defined`);
      })
    );
  }

  return b;
}

export function findClassAttr(cls: PyClass, attr: string): PyVal | undefined {
  if (cls.attrs.has(attr)) return cls.attrs.get(attr);
  for (const base of cls.bases) {
    const found = findClassAttr(base, attr);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Instantiates a built-in type class like `int(...)`, `list(...)`, `dict(...)`, `set(...)`. */
export function* callBuiltinType(
  cls: PyClass,
  args: PyVal[],
  kwargs: Record<string, PyVal>
): VmGen<PyVal> {
  switch (cls.builtinType) {
    case 'int': {
      if (args.length === 0) return pyInt(0n);
      const x = args[0];
      if (args.length === 2 || 'base' in kwargs) {
        const base = Number(asBigInt(args[1] ?? kwargs.base));
        if (x.kind !== 'str') throw new PyRuntimeError('TypeError', "int() can't convert non-string with explicit base");
        const clean = x.value.trim().replace(/_/g, '');
        if (base === 0) {
          try {
            return pyInt(BigInt(clean));
          } catch {
            throw new PyRuntimeError('ValueError', `invalid literal for int() with base 0: ${pyRepr(x)}`);
          }
        }
        if (base < 2 || base > 36) throw new PyRuntimeError('ValueError', 'int() base must be >= 2 and <= 36');
        const neg = clean.startsWith('-');
        const body = clean.replace(/^[+-]/, '').replace(/^0[xXoObB]/, '');
        let acc = 0n;
        const bBig = BigInt(base);
        for (const ch of body.toLowerCase()) {
          const d = ch >= '0' && ch <= '9' ? ch.charCodeAt(0) - 48 : ch >= 'a' && ch <= 'z' ? ch.charCodeAt(0) - 87 : -1;
          if (d < 0 || d >= base) {
            throw new PyRuntimeError('ValueError', `invalid literal for int() with base ${base}: ${pyRepr(x)}`);
          }
          acc = acc * bBig + BigInt(d);
        }
        return pyInt(neg ? -acc : acc);
      }
      if (x.kind === 'int') return x;
      if (x.kind === 'bool') return pyInt(x.value ? 1n : 0n);
      if (x.kind === 'float') {
        if (!Number.isFinite(x.value)) throw new PyRuntimeError('OverflowError', 'cannot convert float infinity/NaN to integer');
        return pyInt(BigInt(Math.trunc(x.value)));
      }
      if (x.kind === 'str') {
        const s = x.value.trim().replace(/_/g, '');
        if (!/^[+-]?\d+$/.test(s)) {
          throw new PyRuntimeError('ValueError', `invalid literal for int() with base 10: ${pyRepr(x)}`);
        }
        return pyInt(BigInt(s));
      }
      throw new PyRuntimeError('TypeError', `int() argument must be a string or a real number, not '${pyTypeName(x)}'`);
    }
    case 'float': {
      if (args.length === 0) return pyFloat(0.0);
      const x = args[0];
      if (x.kind === 'float') return x;
      if (x.kind === 'int') return pyFloat(Number(x.value));
      if (x.kind === 'bool') return pyFloat(x.value ? 1.0 : 0.0);
      if (x.kind === 'str') {
        const s = x.value.trim().toLowerCase();
        if (s === 'inf' || s === '+inf' || s === 'infinity' || s === '+infinity') return pyFloat(Infinity);
        if (s === '-inf' || s === '-infinity') return pyFloat(-Infinity);
        if (s === 'nan' || s === '+nan' || s === '-nan') return pyFloat(NaN);
        const n = Number(s);
        if (Number.isNaN(n) || s === '') {
          throw new PyRuntimeError('ValueError', `could not convert string to float: ${pyRepr(x)}`);
        }
        return pyFloat(n);
      }
      throw new PyRuntimeError('TypeError', `float() argument must be a string or a real number`);
    }
    case 'bool':
      return pyBool(args.length > 0 ? pyTruthy(args[0]) : false);
    case 'str':
      return pyStr(args.length > 0 ? pyStrValue(args[0]) : '');
    case 'list':
      return pyList(args.length > 0 ? yield* collectIterable(args[0]) : []);
    case 'tuple':
      return pyTuple(args.length > 0 ? yield* collectIterable(args[0]) : []);
    case 'set':
    case 'frozenset':
      return pySet(
        args.length > 0 ? yield* collectIterable(args[0]) : [],
        cls.builtinType === 'frozenset'
      );
    case 'dict': {
      const d = pyDict();
      if (args[0]) {
        if (args[0].kind === 'dict') {
          for (const ent of args[0].entries.values()) pyDictSet(d, ent.key, ent.value);
        } else {
          const pairs = yield* collectIterable(args[0]);
          for (const p of pairs) {
            const pairItems = yield* collectIterable(p);
            if (pairItems.length !== 2) throw new PyRuntimeError('ValueError', 'dictionary update sequence element has length != 2');
            pyDictSet(d, pairItems[0], pairItems[1]);
          }
        }
      }
      for (const [k, v] of Object.entries(kwargs)) pyDictSet(d, pyStr(k), v);
      return d;
    }
    case 'exception': {
      const msg = args.length > 0 ? pyStrValue(args[0]) : '';
      return { kind: 'exception', excType: cls.name, message: msg, args, objId: allocObjId() };
    }
    case 'object':
      return { kind: 'instance', cls, attrs: new Map(), objId: allocObjId() };
    default:
      throw new FastPythonFallbackError(`builtin type '${cls.name}'`);
  }
}

function makeModule(name: string, entries: Record<string, PyVal>): PyModule {
  return { kind: 'module', name, attrs: new Map(Object.entries(entries)), objId: allocObjId() };
}

export function loadStdlibModule(name: string, ctx: VmRuntimeCtx): PyModule {
  const top = name.split('.')[0];
  if (SANDBOX_BLOCKED_MODULES.has(top)) {
    throw new PyRuntimeError('ImportError', `Module '${name}' is blocked in VisualMania sandbox`);
  }

  switch (name) {
    case 'sys':
      return buildSysModule(ctx);
    case 'math':
      return buildMathModule();
    case 'heapq':
      return buildHeapqModule(ctx);
    case 'bisect':
      return buildBisectModule();
    case 'collections':
      return buildCollectionsModule();
    case 'itertools':
      return buildItertoolsModule();
    case 'functools':
      return buildFunctoolsModule(ctx);
    case 'random':
      return buildRandomModule();
    case 'string':
      return buildStringModule();
    case 'copy':
      return buildCopyModule();
    case 'io':
      return buildIoModule();
    case 'operator':
      return buildOperatorModule();
    case 'typing':
      return buildTypingModule();
    default:
      throw new FastPythonFallbackError(`module '${name}'`);
  }
}

function buildSysModule(ctx: VmRuntimeCtx): PyModule {
  const stdinMod = makeModule('sys.stdin', {
    read: pyBuiltin('stdin.read', (args) => {
      const sz = args[0] !== undefined ? Number(asBigInt(args[0])) : -1;
      return pyStr(ctx.stdin.read(sz));
    }),
    readline: pyBuiltin('stdin.readline', (args) => {
      const sz = args[0] !== undefined ? Number(asBigInt(args[0])) : -1;
      return pyStr(ctx.stdin.readline(sz));
    }),
    readlines: pyBuiltin('stdin.readlines', () => pyList(ctx.stdin.readlines().map(pyStr))),
  });
  const stdoutMod = makeModule('sys.stdout', {
    write: pyBuiltin('stdout.write', (args) => pyInt(ctx.stdout.write(pyStrValue(args[0] ?? pyStr(''))))),
    flush: pyBuiltin('stdout.flush', () => {
      ctx.stdout.flush();
      return PY_NONE;
    }),
  });
  return makeModule('sys', {
    stdin: stdinMod,
    stdout: stdoutMod,
    stderr: stdoutMod,
    maxsize: pyInt(9223372036854775807n),
    getrecursionlimit: pyBuiltin('sys.getrecursionlimit', () => pyInt(ctx.recursionLimit)),
    setrecursionlimit: pyBuiltin('sys.setrecursionlimit', (args) => {
      const n = Number(asBigInt(args[0]));
      if (n < 64) throw new PyRuntimeError('ValueError', 'recursion limit too low');
      ctx.setRecursionLimit(Math.min(n, 2000));
      return PY_NONE;
    }),
    exit: pyBuiltin('sys.exit', (args) => {
      throw new PySystemExit(args[0] ?? pyInt(0n), ctx.getCurrentLine());
    }),
  });
}

function buildMathModule(): PyModule {
  const factBig = (n: bigint): bigint => {
    if (n < 0n) throw new PyRuntimeError('ValueError', 'factorial() not defined for negative values');
    if (n > 2000n) throw new PyRuntimeError('OverflowError', 'factorial argument too large');
    let res = 1n;
    for (let i = 2n; i <= n; i++) res *= i;
    return res;
  };
  const combBig = (n: bigint, k: bigint): bigint => {
    if (n < 0n || k < 0n) throw new PyRuntimeError('ValueError', 'comb() arguments must be non-negative');
    if (k > n) return 0n;
    const r = k > n - k ? n - k : k;
    let num = 1n;
    let den = 1n;
    for (let i = 1n; i <= r; i++) {
      num *= n - r + i;
      den *= i;
    }
    return num / den;
  };
  const permBig = (n: bigint, k: bigint): bigint => {
    if (n < 0n || k < 0n) throw new PyRuntimeError('ValueError', 'perm() arguments must be non-negative');
    if (k > n) return 0n;
    let res = 1n;
    for (let i = 0n; i < k; i++) res *= n - i;
    return res;
  };

  return makeModule('math', {
    inf: pyFloat(Infinity),
    nan: pyFloat(NaN),
    pi: pyFloat(Math.PI),
    e: pyFloat(Math.E),
    tau: pyFloat(Math.PI * 2),
    gcd: pyBuiltin('math.gcd', (args) => {
      let acc = 0n;
      for (const a of args) acc = gcdBig(acc, asBigInt(a));
      return pyInt(acc);
    }),
    lcm: pyBuiltin('math.lcm', (args) => {
      if (args.length === 0) return pyInt(1n);
      let acc = asBigInt(args[0]);
      acc = acc < 0n ? -acc : acc;
      for (let i = 1; i < args.length; i++) {
        let cur = asBigInt(args[i]);
        cur = cur < 0n ? -cur : cur;
        if (acc === 0n || cur === 0n) return pyInt(0n);
        acc = (acc / gcdBig(acc, cur)) * cur;
      }
      return pyInt(acc);
    }),
    isqrt: pyBuiltin('math.isqrt', (args) => pyInt(isqrtBig(asBigInt(args[0])))),
    sqrt: pyBuiltin('math.sqrt', (args) => {
      const x = asFloatNum(args[0]);
      if (x < 0) throw new PyRuntimeError('ValueError', 'math domain error');
      return pyFloat(Math.sqrt(x));
    }),
    ceil: pyBuiltin('math.ceil', (args) =>
      isPyIntLike(args[0]) ? pyInt(asBigInt(args[0])) : pyInt(Math.ceil(asFloatNum(args[0])))
    ),
    floor: pyBuiltin('math.floor', (args) =>
      isPyIntLike(args[0]) ? pyInt(asBigInt(args[0])) : pyInt(Math.floor(asFloatNum(args[0])))
    ),
    trunc: pyBuiltin('math.trunc', (args) =>
      isPyIntLike(args[0]) ? pyInt(asBigInt(args[0])) : pyInt(Math.trunc(asFloatNum(args[0])))
    ),
    factorial: pyBuiltin('math.factorial', (args) => pyInt(factBig(asBigInt(args[0])))),
    comb: pyBuiltin('math.comb', (args) => pyInt(combBig(asBigInt(args[0]), asBigInt(args[1])))),
    perm: pyBuiltin('math.perm', (args) => {
      const n = asBigInt(args[0]);
      const k = args[1] !== undefined && args[1].kind !== 'none' ? asBigInt(args[1]) : n;
      return pyInt(permBig(n, k));
    }),
    log: pyBuiltin('math.log', (args) => {
      const x = asFloatNum(args[0]);
      if (x <= 0) throw new PyRuntimeError('ValueError', 'math domain error');
      if (args.length >= 2) return pyFloat(Math.log(x) / Math.log(asFloatNum(args[1])));
      return pyFloat(Math.log(x));
    }),
    log2: pyBuiltin('math.log2', (args) => pyFloat(Math.log2(asFloatNum(args[0])))),
    log10: pyBuiltin('math.log10', (args) => pyFloat(Math.log10(asFloatNum(args[0])))),
    exp: pyBuiltin('math.exp', (args) => pyFloat(Math.exp(asFloatNum(args[0])))),
    pow: pyBuiltin('math.pow', (args) => pyFloat(Math.pow(asFloatNum(args[0]), asFloatNum(args[1])))),
    sin: pyBuiltin('math.sin', (args) => pyFloat(Math.sin(asFloatNum(args[0])))),
    cos: pyBuiltin('math.cos', (args) => pyFloat(Math.cos(asFloatNum(args[0])))),
    tan: pyBuiltin('math.tan', (args) => pyFloat(Math.tan(asFloatNum(args[0])))),
    asin: pyBuiltin('math.asin', (args) => pyFloat(Math.asin(asFloatNum(args[0])))),
    acos: pyBuiltin('math.acos', (args) => pyFloat(Math.acos(asFloatNum(args[0])))),
    atan: pyBuiltin('math.atan', (args) => pyFloat(Math.atan(asFloatNum(args[0])))),
    atan2: pyBuiltin('math.atan2', (args) => pyFloat(Math.atan2(asFloatNum(args[0]), asFloatNum(args[1])))),
    hypot: pyBuiltin('math.hypot', (args) => pyFloat(Math.hypot(...args.map(asFloatNum)))),
    fabs: pyBuiltin('math.fabs', (args) => pyFloat(Math.abs(asFloatNum(args[0])))),
    isnan: pyBuiltin('math.isnan', (args) => pyBool(Number.isNaN(asFloatNum(args[0])))),
    isinf: pyBuiltin('math.isinf', (args) => pyBool(!Number.isFinite(asFloatNum(args[0])) && !Number.isNaN(asFloatNum(args[0])))),
    isfinite: pyBuiltin('math.isfinite', (args) => pyBool(Number.isFinite(asFloatNum(args[0])))),
    prod: pyBuiltin('math.prod', function* (args, kwargs) {
      const items = yield* collectIterable(args[0]);
      let acc: PyVal = kwargs.start ?? pyInt(1n);
      for (const it of items) {
        if (isPyIntLike(acc) && isPyIntLike(it)) acc = pyInt(asBigInt(acc) * asBigInt(it));
        else acc = pyFloat(asFloatNum(acc) * asFloatNum(it));
      }
      return acc;
    }),
  });
}

function buildHeapqModule(ctx: VmRuntimeCtx): PyModule {
  const ensureList = (v: PyVal): PyList => {
    if (v.kind !== 'list') throw new PyRuntimeError('TypeError', 'heap argument must be list');
    ctx.markHeapList(v.objId);
    return v;
  };
  const siftDown = (heap: PyVal[], startPos: number, pos: number) => {
    const newItem = heap[pos];
    while (pos > startPos) {
      const parentPos = (pos - 1) >> 1;
      const parent = heap[parentPos];
      if (pyCompare(newItem, parent) < 0) {
        heap[pos] = parent;
        pos = parentPos;
        continue;
      }
      break;
    }
    heap[pos] = newItem;
  };
  const siftUp = (heap: PyVal[], pos: number) => {
    const endPos = heap.length;
    const startPos = pos;
    const newItem = heap[pos];
    let childPos = 2 * pos + 1;
    while (childPos < endPos) {
      const rightPos = childPos + 1;
      if (rightPos < endPos && !(pyCompare(heap[childPos], heap[rightPos]) < 0)) {
        childPos = rightPos;
      }
      heap[pos] = heap[childPos];
      pos = childPos;
      childPos = 2 * pos + 1;
    }
    heap[pos] = newItem;
    siftDown(heap, startPos, pos);
  };

  return makeModule('heapq', {
    heappush: pyBuiltin('heapq.heappush', (args) => {
      const h = ensureList(args[0]);
      h.items.push(args[1]);
      siftDown(h.items, 0, h.items.length - 1);
      return PY_NONE;
    }),
    heappop: pyBuiltin('heapq.heappop', (args) => {
      const h = ensureList(args[0]);
      if (h.items.length === 0) throw new PyRuntimeError('IndexError', 'index out of range');
      const last = h.items.pop()!;
      if (h.items.length > 0) {
        const ret = h.items[0];
        h.items[0] = last;
        siftUp(h.items, 0);
        return ret;
      }
      return last;
    }),
    heapify: pyBuiltin('heapq.heapify', (args) => {
      const h = ensureList(args[0]);
      for (let i = (h.items.length >> 1) - 1; i >= 0; i--) siftUp(h.items, i);
      return PY_NONE;
    }),
    heappushpop: pyBuiltin('heapq.heappushpop', (args) => {
      const h = ensureList(args[0]);
      let item = args[1];
      if (h.items.length > 0 && pyCompare(h.items[0], item) < 0) {
        const ret = h.items[0];
        h.items[0] = item;
        siftUp(h.items, 0);
        item = ret;
      }
      return item;
    }),
    heapreplace: pyBuiltin('heapq.heapreplace', (args) => {
      const h = ensureList(args[0]);
      if (h.items.length === 0) throw new PyRuntimeError('IndexError', 'index out of range');
      const ret = h.items[0];
      h.items[0] = args[1];
      siftUp(h.items, 0);
      return ret;
    }),
    nsmallest: pyBuiltin('heapq.nsmallest', function* (args, kwargs, rctx) {
      const n = Math.max(0, Number(asBigInt(args[0])));
      const items = yield* collectIterable(args[1]);
      const keyFn = kwargs.key && kwargs.key.kind !== 'none' ? kwargs.key : null;
      const dec: Array<{ item: PyVal; key: PyVal; idx: number }> = [];
      for (let i = 0; i < items.length; i++) {
        const key = keyFn
          ? yield { kind: 'call', callee: keyFn, args: [items[i]], kwargs: {}, line: rctx.getCurrentLine() }
          : items[i];
        dec.push({ item: items[i], key, idx: i });
      }
      dec.sort((a, b) => pyCompare(a.key, b.key) || a.idx - b.idx);
      return pyList(dec.slice(0, n).map((d) => d.item));
    }),
    nlargest: pyBuiltin('heapq.nlargest', function* (args, kwargs, rctx) {
      const n = Math.max(0, Number(asBigInt(args[0])));
      const items = yield* collectIterable(args[1]);
      const keyFn = kwargs.key && kwargs.key.kind !== 'none' ? kwargs.key : null;
      const dec: Array<{ item: PyVal; key: PyVal; idx: number }> = [];
      for (let i = 0; i < items.length; i++) {
        const key = keyFn
          ? yield { kind: 'call', callee: keyFn, args: [items[i]], kwargs: {}, line: rctx.getCurrentLine() }
          : items[i];
        dec.push({ item: items[i], key, idx: i });
      }
      dec.sort((a, b) => -pyCompare(a.key, b.key) || a.idx - b.idx);
      return pyList(dec.slice(0, n).map((d) => d.item));
    }),
  });
}

function buildBisectModule(): PyModule {
  const bisectCore = (left: boolean) =>
    pyBuiltin(left ? 'bisect.bisect_left' : 'bisect.bisect_right', (args, kwargs) => {
      const arr = args[0];
      if (arr.kind !== 'list' && arr.kind !== 'tuple') {
        throw new PyRuntimeError('TypeError', 'bisect sequence must be list or tuple');
      }
      const x = args[1];
      let lo = args[2] !== undefined ? Number(asBigInt(args[2])) : kwargs.lo ? Number(asBigInt(kwargs.lo)) : 0;
      let hi =
        args[3] !== undefined && args[3].kind !== 'none'
          ? Number(asBigInt(args[3]))
          : kwargs.hi && kwargs.hi.kind !== 'none'
          ? Number(asBigInt(kwargs.hi))
          : arr.items.length;
      if (lo < 0) throw new PyRuntimeError('ValueError', 'lo must be non-negative');
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const cmp = pyCompare(arr.items[mid], x);
        if (left ? cmp < 0 : cmp <= 0) lo = mid + 1;
        else hi = mid;
      }
      return pyInt(lo);
    });

  const insortCore = (left: boolean) =>
    pyBuiltin(left ? 'bisect.insort_left' : 'bisect.insort_right', (args, kwargs, rctx) => {
      const arr = args[0];
      if (arr.kind !== 'list') throw new PyRuntimeError('TypeError', 'insort sequence must be list');
      const idxVal = bisectCore(left).fn(args, kwargs, rctx) as PyVal;
      arr.items.splice(Number(asBigInt(idxVal)), 0, args[1]);
      return PY_NONE;
    });

  const bLeft = bisectCore(true);
  const bRight = bisectCore(false);
  const iLeft = insortCore(true);
  const iRight = insortCore(false);

  return makeModule('bisect', {
    bisect_left: bLeft,
    bisect_right: bRight,
    bisect: bRight,
    insort_left: iLeft,
    insort_right: iRight,
    insort: iRight,
  });
}

function buildCollectionsModule(): PyModule {
  return makeModule('collections', {
    deque: pyBuiltin('collections.deque', function* (args, kwargs) {
      const items = args[0] !== undefined ? yield* collectIterable(args[0]) : [];
      const mlVal = args[1] ?? kwargs.maxlen;
      const maxlen = mlVal && mlVal.kind !== 'none' ? Math.max(0, Number(asBigInt(mlVal))) : null;
      return pyDeque(items, maxlen);
    }),
    defaultdict: pyBuiltin('collections.defaultdict', function* (args, kwargs) {
      const factory = args[0] && args[0].kind !== 'none' ? args[0] : undefined;
      const d = pyDict('defaultdict', factory);
      if (args[1]) {
        if (args[1].kind === 'dict') {
          for (const ent of args[1].entries.values()) pyDictSet(d, ent.key, ent.value);
        } else {
          const pairs = yield* collectIterable(args[1]);
          for (const p of pairs) {
            const pi = yield* collectIterable(p);
            pyDictSet(d, pi[0], pi[1]);
          }
        }
      }
      for (const [k, v] of Object.entries(kwargs)) pyDictSet(d, pyStr(k), v);
      return d;
    }),
    Counter: pyBuiltin('collections.Counter', function* (args, kwargs) {
      const d: PyDict = pyDict('Counter');
      if (args[0]) {
        if (args[0].kind === 'dict') {
          for (const ent of args[0].entries.values()) pyDictSet(d, ent.key, ent.value);
        } else {
          const items = yield* collectIterable(args[0]);
          for (const it of items) {
            const prev = pyDictGet(d, it);
            pyDictSet(d, it, pyInt((prev ? asBigInt(prev) : 0n) + 1n));
          }
        }
      }
      for (const [k, v] of Object.entries(kwargs)) pyDictSet(d, pyStr(k), v);
      return d;
    }),
    OrderedDict: pyBuiltin('collections.OrderedDict', function* (args, kwargs) {
      const d = pyDict('dict');
      if (args[0]?.kind === 'dict') {
        for (const ent of args[0].entries.values()) pyDictSet(d, ent.key, ent.value);
      } else if (args[0]) {
        const pairs = yield* collectIterable(args[0]);
        for (const p of pairs) {
          const pi = yield* collectIterable(p);
          pyDictSet(d, pi[0], pi[1]);
        }
      }
      for (const [k, v] of Object.entries(kwargs)) pyDictSet(d, pyStr(k), v);
      return d;
    }),
  });
}

function buildItertoolsModule(): PyModule {
  return makeModule('itertools', {
    accumulate: pyBuiltin('itertools.accumulate', function* (args, kwargs, rctx) {
      const items = yield* collectIterable(args[0]);
      const fn = args[1] ?? kwargs.func;
      const out: PyVal[] = [];
      let total: PyVal | null = kwargs.initial && kwargs.initial.kind !== 'none' ? kwargs.initial : null;
      if (total !== null) out.push(total);
      for (const it of items) {
        if (total === null) {
          total = it;
        } else if (fn && fn.kind !== 'none') {
          total = yield { kind: 'call', callee: fn, args: [total, it], kwargs: {}, line: rctx.getCurrentLine() };
        } else if (isPyIntLike(total) && isPyIntLike(it)) {
          total = pyInt(asBigInt(total) + asBigInt(it));
        } else {
          total = pyFloat(asFloatNum(total) + asFloatNum(it));
        }
        out.push(total);
      }
      return pyIterFromArray(out);
    }),
    combinations: pyBuiltin('itertools.combinations', function* (args) {
      const pool = yield* collectIterable(args[0]);
      const r = Number(asBigInt(args[1]));
      const out: PyVal[] = [];
      const cur: PyVal[] = [];
      const rec = (start: number) => {
        if (cur.length === r) {
          out.push(pyTuple([...cur]));
          return;
        }
        for (let i = start; i <= pool.length - (r - cur.length); i++) {
          cur.push(pool[i]);
          rec(i + 1);
          cur.pop();
        }
      };
      if (r >= 0 && r <= pool.length) rec(0);
      return pyIterFromArray(out);
    }),
    combinations_with_replacement: pyBuiltin('itertools.combinations_with_replacement', function* (args) {
      const pool = yield* collectIterable(args[0]);
      const r = Number(asBigInt(args[1]));
      const out: PyVal[] = [];
      const cur: PyVal[] = [];
      const rec = (start: number) => {
        if (cur.length === r) {
          out.push(pyTuple([...cur]));
          return;
        }
        for (let i = start; i < pool.length; i++) {
          cur.push(pool[i]);
          rec(i);
          cur.pop();
        }
      };
      if (r >= 0 && (pool.length > 0 || r === 0)) rec(0);
      return pyIterFromArray(out);
    }),
    permutations: pyBuiltin('itertools.permutations', function* (args) {
      const pool = yield* collectIterable(args[0]);
      const r = args[1] !== undefined && args[1].kind !== 'none' ? Number(asBigInt(args[1])) : pool.length;
      const out: PyVal[] = [];
      const used = new Array<boolean>(pool.length).fill(false);
      const cur: PyVal[] = [];
      const rec = () => {
        if (cur.length === r) {
          out.push(pyTuple([...cur]));
          return;
        }
        for (let i = 0; i < pool.length; i++) {
          if (used[i]) continue;
          used[i] = true;
          cur.push(pool[i]);
          rec();
          cur.pop();
          used[i] = false;
        }
      };
      if (r >= 0 && r <= pool.length) rec();
      return pyIterFromArray(out);
    }),
    product: pyBuiltin('itertools.product', function* (args, kwargs) {
      const repeat = kwargs.repeat !== undefined ? Number(asBigInt(kwargs.repeat)) : 1;
      const basePools: PyVal[][] = [];
      for (const a of args) basePools.push(yield* collectIterable(a));
      const pools: PyVal[][] = [];
      for (let r = 0; r < repeat; r++) pools.push(...basePools);
      let results: PyVal[][] = [[]];
      for (const pool of pools) {
        const next: PyVal[][] = [];
        for (const prefix of results) {
          for (const item of pool) next.push([...prefix, item]);
        }
        results = next;
      }
      return pyIterFromArray(results.map(pyTuple));
    }),
    chain: pyBuiltin('itertools.chain', function* (args) {
      const out: PyVal[] = [];
      for (const a of args) out.push(...(yield* collectIterable(a)));
      return pyIterFromArray(out);
    }),
    islice: pyBuiltin('itertools.islice', function* (args) {
      const items = yield* collectIterable(args[0]);
      let start = 0;
      let stop = items.length;
      let step = 1;
      if (args.length === 2) {
        stop = args[1].kind === 'none' ? items.length : Number(asBigInt(args[1]));
      } else if (args.length >= 3) {
        start = args[1].kind === 'none' ? 0 : Number(asBigInt(args[1]));
        stop = args[2].kind === 'none' ? items.length : Number(asBigInt(args[2]));
        if (args[3] && args[3].kind !== 'none') step = Number(asBigInt(args[3]));
      }
      const out: PyVal[] = [];
      for (let i = start; i < Math.min(stop, items.length); i += step) out.push(items[i]);
      return pyIterFromArray(out);
    }),
  });
}

function buildFunctoolsModule(ctx: VmRuntimeCtx): PyModule {
  const attachCache = (fnVal: PyVal, maxSize: number | null): PyVal => {
    if (fnVal.kind !== 'function') {
      throw new FastPythonFallbackError('lru_cache on non-function');
    }
    return {
      ...fnVal,
      objId: allocObjId(),
      cacheMap: new Map<string, PyVal>(),
      cacheMaxSize: maxSize,
      cacheHits: 0,
      cacheMisses: 0,
    };
  };

  const lruCache = pyBuiltin('functools.lru_cache', (args, kwargs) => {
    // Supports both `@lru_cache` and `@lru_cache(maxsize=None)` / `@lru_cache(128)`
    if (args.length === 1 && args[0].kind === 'function') {
      return attachCache(args[0], 128);
    }
    const msVal = args[0] ?? kwargs.maxsize;
    const maxSize = msVal === undefined ? 128 : msVal.kind === 'none' ? null : Number(asBigInt(msVal));
    return pyBuiltin('lru_cache.decorator', (dArgs) => attachCache(dArgs[0], maxSize));
  });

  const cacheDec = pyBuiltin('functools.cache', (args) => attachCache(args[0], null));

  const reduceFn = pyBuiltin('functools.reduce', function* (args, _kwargs, rctx) {
    if (args.length < 2 || args.length > 3) {
      throw new PyRuntimeError('TypeError', 'reduce expected 2 or 3 arguments');
    }
    const fn = args[0];
    const items = yield* collectIterable(args[1]);
    let idx = 0;
    let acc: PyVal;
    if (args.length === 3) {
      acc = args[2];
    } else {
      if (items.length === 0) {
        throw new PyRuntimeError('TypeError', 'reduce() of empty iterable with no initial value');
      }
      acc = items[0];
      idx = 1;
    }
    for (; idx < items.length; idx++) {
      acc = yield { kind: 'call', callee: fn, args: [acc, items[idx]], kwargs: {}, line: rctx.getCurrentLine() };
    }
    return acc;
  });

  const partialFn = pyBuiltin('functools.partial', (pArgs, pKwargs) => {
    const fn = pArgs[0];
    const fixedArgs = pArgs.slice(1);
    return pyBuiltin('functools.partial_bound', function* (cArgs, cKwargs, rctx) {
      return yield {
        kind: 'call',
        callee: fn,
        args: [...fixedArgs, ...cArgs],
        kwargs: { ...pKwargs, ...cKwargs },
        line: rctx.getCurrentLine(),
      };
    });
  });

  const cmpToKey = pyBuiltin('functools.cmp_to_key', (args) => {
    if (args.length !== 1) throw new PyRuntimeError('TypeError', 'cmp_to_key expects one argument');
    const wrapper = pyBuiltin('KeyWrapper', () => {
      throw new FastPythonFallbackError('standalone cmp_to_key wrapper');
    });
    return { ...wrapper, comparator: args[0] };
  });

  void ctx;
  return makeModule('functools', {
    lru_cache: lruCache,
    cache: cacheDec,
    reduce: reduceFn,
    partial: partialFn,
    cmp_to_key: cmpToKey,
  });
}

function buildRandomModule(): PyModule {
  let rng = new PythonRandom();
  const nextFloat = () => rng.random();
  return makeModule('random', {
    seed: pyBuiltin('random.seed', (args, kwargs) => {
      if (args.length > 1 || Object.keys(kwargs).length) throw new FastPythonFallbackError('random.seed arguments');
      if (!args.length || args[0].kind === 'none') rng = new PythonRandom();
      else if (isPyIntLike(args[0])) rng.seed(asBigInt(args[0]));
      else throw new FastPythonFallbackError('non-integer random seed');
      return PY_NONE;
    }),
    random: pyBuiltin('random.random', () => pyFloat(nextFloat())),
    uniform: pyBuiltin('random.uniform', (args) => {
      const a = asFloatNum(args[0]);
      const b = asFloatNum(args[1]);
      return pyFloat(a + (b - a) * nextFloat());
    }),
    randint: pyBuiltin('random.randint', (args) => {
      const a = asBigInt(args[0]), b = asBigInt(args[1]);
      if (b < a) throw new PyRuntimeError('ValueError', 'empty range for randint()');
      return pyInt(a + rng.below(b - a + 1n));
    }),
    randrange: pyBuiltin('random.randrange', (args) => {
      const start = args.length >= 2 ? asBigInt(args[0]) : 0n;
      const stop = asBigInt(args.length >= 2 ? args[1] : args[0]);
      const step = args.length === 3 ? asBigInt(args[2]) : 1n;
      if (!step) throw new PyRuntimeError('ValueError', 'zero step for randrange()');
      const count = (stop - start + step - (step > 0n ? 1n : -1n)) / step;
      if (count <= 0n) throw new PyRuntimeError('ValueError', 'empty range for randrange()');
      return pyInt(start + rng.below(count) * step);
    }),
    choice: pyBuiltin('random.choice', (args) => {
      const seq = args[0];
      if (seq.kind === 'list' || seq.kind === 'tuple' || seq.kind === 'deque') {
        if (seq.items.length === 0) throw new PyRuntimeError('IndexError', 'Cannot choose from an empty sequence');
        return seq.items[Number(rng.below(BigInt(seq.items.length)))];
      }
      if (seq.kind === 'str') {
        if (seq.value.length === 0) throw new PyRuntimeError('IndexError', 'Cannot choose from an empty sequence');
        const chars = [...seq.value];
        return pyStr(chars[Number(rng.below(BigInt(chars.length)))]);
      }
      throw new PyRuntimeError('TypeError', 'choice() argument must be a sequence');
    }),
    shuffle: pyBuiltin('random.shuffle', (args) => {
      const seq = args[0];
      if (seq.kind !== 'list') throw new PyRuntimeError('TypeError', 'shuffle() argument must be list');
      for (let i = seq.items.length - 1; i > 0; i--) {
        const j = Number(rng.below(BigInt(i + 1)));
        [seq.items[i], seq.items[j]] = [seq.items[j], seq.items[i]];
      }
      return PY_NONE;
    }),
  });
}

function buildStringModule(): PyModule {
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digits = '0123456789';
  const punct = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
  const ws = ' \t\n\r\x0b\x0c';
  return makeModule('string', {
    ascii_lowercase: pyStr(lower),
    ascii_uppercase: pyStr(upper),
    ascii_letters: pyStr(lower + upper),
    digits: pyStr(digits),
    hexdigits: pyStr(digits + 'abcdefABCDEF'),
    octdigits: pyStr('01234567'),
    punctuation: pyStr(punct),
    whitespace: pyStr(ws),
    printable: pyStr(digits + lower + upper + punct + ws),
  });
}

function buildCopyModule(): PyModule {
  const deepCopy = (v: PyVal, memo = new Map<number, PyVal>()): PyVal => {
    switch (v.kind) {
      case 'list': {
        if (memo.has(v.objId)) return memo.get(v.objId)!;
        const copy = pyList([]);
        memo.set(v.objId, copy);
        for (const it of v.items) copy.items.push(deepCopy(it, memo));
        return copy;
      }
      case 'tuple':
        return pyTuple(v.items.map((it) => deepCopy(it, memo)));
      case 'dict': {
        if (memo.has(v.objId)) return memo.get(v.objId)!;
        const copy = pyDict(v.subtype, v.defaultFactory);
        memo.set(v.objId, copy);
        for (const ent of v.entries.values()) {
          pyDictSet(copy, deepCopy(ent.key, memo), deepCopy(ent.value, memo));
        }
        return copy;
      }
      case 'set':
        return pySet(
          Array.from(v.entries.values(), (it) => deepCopy(it, memo)),
          v.frozen
        );
      case 'deque':
        return pyDeque(
          v.items.map((it) => deepCopy(it, memo)),
          v.maxlen
        );
      case 'instance': {
        if (memo.has(v.objId)) return memo.get(v.objId)!;
        const copy: PyVal = { kind: 'instance', cls: v.cls, attrs: new Map(), objId: allocObjId() };
        memo.set(v.objId, copy);
        for (const [k, val] of v.attrs) copy.attrs.set(k, deepCopy(val, memo));
        return copy;
      }
      default:
        return v;
    }
  };

  return makeModule('copy', {
    copy: pyBuiltin('copy.copy', (args) => {
      const v = args[0];
      if (v.kind === 'list') return pyList([...v.items]);
      if (v.kind === 'dict') {
        const d = pyDict(v.subtype, v.defaultFactory);
        for (const [k, ent] of v.entries) d.entries.set(k, { key: ent.key, value: ent.value });
        return d;
      }
      if (v.kind === 'set') return pySet(v.entries.values(), v.frozen);
      if (v.kind === 'deque') return pyDeque([...v.items], v.maxlen);
      if (v.kind === 'instance') {
        return { kind: 'instance', cls: v.cls, attrs: new Map(v.attrs), objId: allocObjId() };
      }
      return v;
    }),
    deepcopy: pyBuiltin('copy.deepcopy', (args) => deepCopy(args[0])),
  });
}

function buildIoModule(): PyModule {
  return makeModule('io', {
    StringIO: pyBuiltin('io.StringIO', (args) => {
      let buf = args[0] !== undefined ? pyStrValue(args[0]) : '';
      let pos = 0;
      return makeModule('StringIO', {
        getvalue: pyBuiltin('StringIO.getvalue', () => pyStr(buf)),
        write: pyBuiltin('StringIO.write', (wArgs) => {
          const s = pyStrValue(wArgs[0]);
          buf = buf.slice(0, pos) + s + buf.slice(pos + s.length);
          pos += s.length;
          return pyInt(s.length);
        }),
        read: pyBuiltin('StringIO.read', (rArgs) => {
          const sz = rArgs[0] !== undefined ? Number(asBigInt(rArgs[0])) : -1;
          const out = sz < 0 ? buf.slice(pos) : buf.slice(pos, pos + sz);
          pos += out.length;
          return pyStr(out);
        }),
        readline: pyBuiltin('StringIO.readline', () => {
          if (pos >= buf.length) return pyStr('');
          const nl = buf.indexOf('\n', pos);
          const end = nl === -1 ? buf.length : nl + 1;
          const out = buf.slice(pos, end);
          pos = end;
          return pyStr(out);
        }),
        seek: pyBuiltin('StringIO.seek', (sArgs) => {
          pos = Math.max(0, Number(asBigInt(sArgs[0])));
          return pyInt(pos);
        }),
      });
    }),
  });
}

function buildOperatorModule(): PyModule {
  return makeModule('operator', {
    add: pyBuiltin('operator.add', (a) =>
      isPyIntLike(a[0]) && isPyIntLike(a[1])
        ? pyInt(asBigInt(a[0]) + asBigInt(a[1]))
        : pyFloat(asFloatNum(a[0]) + asFloatNum(a[1]))
    ),
    sub: pyBuiltin('operator.sub', (a) =>
      isPyIntLike(a[0]) && isPyIntLike(a[1])
        ? pyInt(asBigInt(a[0]) - asBigInt(a[1]))
        : pyFloat(asFloatNum(a[0]) - asFloatNum(a[1]))
    ),
    mul: pyBuiltin('operator.mul', (a) =>
      isPyIntLike(a[0]) && isPyIntLike(a[1])
        ? pyInt(asBigInt(a[0]) * asBigInt(a[1]))
        : pyFloat(asFloatNum(a[0]) * asFloatNum(a[1]))
    ),
    floordiv: pyBuiltin('operator.floordiv', (a) => pyInt(pyFloorDivBig(asBigInt(a[0]), asBigInt(a[1])))),
    mod: pyBuiltin('operator.mod', (a) => pyInt(pyModBig(asBigInt(a[0]), asBigInt(a[1])))),
    eq: pyBuiltin('operator.eq', (a) => pyBool(pyEquals(a[0], a[1]))),
    ne: pyBuiltin('operator.ne', (a) => pyBool(!pyEquals(a[0], a[1]))),
    lt: pyBuiltin('operator.lt', (a) => pyBool(pyCompare(a[0], a[1]) < 0)),
    le: pyBuiltin('operator.le', (a) => pyBool(pyCompare(a[0], a[1]) <= 0)),
    gt: pyBuiltin('operator.gt', (a) => pyBool(pyCompare(a[0], a[1]) > 0)),
    ge: pyBuiltin('operator.ge', (a) => pyBool(pyCompare(a[0], a[1]) >= 0)),
    neg: pyBuiltin('operator.neg', (a) =>
      isPyIntLike(a[0]) ? pyInt(-asBigInt(a[0])) : pyFloat(-asFloatNum(a[0]))
    ),
    itemgetter: pyBuiltin('operator.itemgetter', (keys) =>
      pyBuiltin('operator.itemgetter_fn', (args) => {
        const obj = args[0];
        const getOne = (k: PyVal): PyVal => {
          if (obj.kind === 'dict') {
            const v = pyDictGet(obj, k);
            if (v === undefined) throw new PyRuntimeError('KeyError', pyRepr(k));
            return v;
          }
          if (obj.kind === 'list' || obj.kind === 'tuple') {
            let idx = Number(asBigInt(k));
            if (idx < 0) idx += obj.items.length;
            return obj.items[idx];
          }
          throw new PyRuntimeError('TypeError', 'not subscriptable');
        };
        return keys.length === 1 ? getOne(keys[0]) : pyTuple(keys.map(getOne));
      })
    ),
  });
}

function buildTypingModule(): PyModule {
  const names = [
    'Any',
    'List',
    'Dict',
    'Set',
    'Tuple',
    'Optional',
    'Union',
    'Callable',
    'Sequence',
    'Iterable',
    'Iterator',
    'Mapping',
    'Final',
    'Literal',
    'Deque',
    'DefaultDict',
    'Counter',
    'Generic',
    'TypeVar',
  ];
  const entries: Record<string, PyVal> = {};
  for (const n of names) {
    entries[n] = makeBuiltinClass(n, 'object');
  }
  return makeModule('typing', entries);
}
