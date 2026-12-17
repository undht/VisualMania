# VisualMania v4.0 — Bug Fix Plan

Status: **plan only**. No source file has been changed yet.
Source of findings: `v4_audit_ledger.md` (F1–F40). Every site below was read in the workspace at commit `c0411cd`.

Severity: **P1** = wrong output on common code. **P2** = wrong output on narrow input, or wasted memory/CPU. **P3** = clear message or robustness. **P4** = cosmetic or wording.

Sections 1–6 and 9 cover F1–F9. Section 10 covers F10–F40 and gives the order of work for them.
All of it is a plan: no source file has been changed.

---

## 0. Order of work

| Phase | Findings | Risk | Why this order |
| --- | --- | --- | --- |
| 1 | F1, F6, F7, F8 | Low | Small local patches. No engine semantics change. |
| 2 | F2 | Low (fallback) | Stops wrong output. Python falls back to real CPython. |
| 3 | F3 | Low | Removes a leaked promise and duplicate CPU work. |
| 4 | F4 | Low | Better error text for code the engine does not support. |
| 5 | F5 | None | Documentation only. |
| 6 | F27, F28, F30, F31 | Low | OIE sample output, theory table and messages. |
| 7 | F10, F11, F12, F18 | Low | Python Tier 1 correctness on narrow input. |
| 8 | F13, F14, F15, F16, F17, F19 | Low | Output parity with `g++` and CPython. |
| 9 | F32, F33, F34, F38, F39 | Low | Test gate, export failure, docs. |
| 10 | F20, F21, F22, F24, F26 | Medium | Visualizer correctness and limits. |
| 11 | F23, F25, F29, F35, F36, F37, F40 | Low | Small UI and view defects. |

Do one phase per pull request. Run the full check set after each phase (section 7).

---

## 1. F1 — P1 — Python Tier 1: `type(x).__name__` raises AttributeError

**Symptom**

```python
print(type(1).__name__)
```

Tier 1 stops with `AttributeError: 'type' object has no attribute '__name__'`. CPython prints `int`.
The same failure happens with `type(None).__name__`, `type(ValueError()).__name__` and `class A: pass; print(A.__name__)`.

**Cause**

A Python class object is `PyClass` (`src/engines/python/fast/runtime.ts:153-160`). It has `name`, `bases`, `attrs` and `builtinType`, but no `__name__` entry.
Attribute lookup only reads `attrs` and the bases: `findClassAttr` (`src/engines/python/fast/stdlib.ts:704-711`).
So `A.__name__` and `type(1).__name__` find nothing.

**Patch**

1. Add one helper in `src/engines/python/fast/stdlib.ts`, next to `findClassAttr`:

```ts
/** Attributes that CPython synthesizes for every class object. */
export function classMetaAttr(cls: PyClass, name: string): PyVal | undefined {
  switch (name) {
    case '__name__':
    case '__qualname__':
      return pyStr(cls.name);
    case '__module__':
      return pyStr('builtins');
    case '__doc__':
      return PY_NONE;
    default:
      return undefined;
  }
}
```

2. Use it in the three read paths, after `findClassAttr` returns `undefined`:

- `src/engines/python/fast/stdlib.ts:639` (`hasattr`):

```ts
if (o.kind === 'class') {
  return pyBool(findClassAttr(o, name) !== undefined || classMetaAttr(o, name) !== undefined);
}
```

- `src/engines/python/fast/stdlib.ts:655` (`getattr`):

```ts
else if (o.kind === 'class') val = findClassAttr(o, name) ?? classMetaAttr(o, name);
```

- `src/engines/python/fast/vm.ts:1926-1934` (`getAttrOptional`, class branch):

```ts
if (obj.kind === 'class') {
  const clsAttr = findClassAttr(obj, attr) ?? classMetaAttr(obj, attr);
  ...
}
```

3. Check the class object built for `type(None)`. It must have `name === 'NoneType'`, because CPython prints `NoneType`. Read `src/engines/python/fast/stdlib.ts:578-600` before you patch. If that class is named `None`, set its name to `NoneType` there.

**Tests** (add to `tests/pythonFast.test.ts`, compare with CPython output)

```python
print(type(1).__name__, type('a').__name__, type([]).__name__)
print(type(None).__name__)
class A: pass
print(A.__name__, A.__qualname__, hasattr(A, '__name__'))
print(getattr(A, '__nope__', 'fallback'))
```

**Done when:** those four programs give the same stdout on Tier 1 and CPython. `type(1).__name__` must not fall back to Tier 2.

---

## 2. F2 — P2 — Python Tier 1: strings count UTF-16 units, not code points

**Symptom**

| Program | Tier 1 | CPython |
| --- | --- | --- |
| `s=chr(128512); print(len(s))` | `2` | `1` |
| `s='a'+chr(128512)+'b'; print(len(s))` | `4` | `3` |
| `s='a'+chr(128512)+'b'; print(s.find('b'))` | `3` | `2` |
| `s='a'+chr(128512)+'b'; print(s[::-1])` | broken characters | `b😀a` |
| `print(len("😀"))` | `2` | `1` |

**Cause**

A Python `str` is a sequence of code points. A JS string is a sequence of UTF-16 units. `PyStr.value` keeps the JS string, and every string operation uses UTF-16 positions:

- `pyLen` → `v.value.length` (`src/engines/python/fast/runtime.ts:501-504`).
- String subscript and slice → `obj.value.length`, `obj.value[idx]` (`src/engines/python/fast/vm.ts:1971-1986`).
- String iterator → `val.value.length`, `val.value[idx++]` (`src/engines/python/fast/runtime.ts:1204`).
- String methods → `find`, `rfind`, `index`, `count`, `split`, `replace`, `strip`, `reversed` (`src/engines/python/fast/runtime.ts:1420-1540`).
- `chr()` → builds the character from a code point (`src/engines/python/fast/stdlib.ts`, `chr` builtin).

**Option A — recommended: send non-BMP strings to Tier 2**

Tier 1 already has a safe escape hatch: `FastPythonFallbackError` (`src/engines/python/fast/errors.ts`). `traceClient` re-runs the same program on CPython. A re-run is safe because programs are deterministic and have no side effects.

Add one guard, used in three places:

```ts
// src/engines/python/fast/errors.ts (or runtime.ts)
export const hasNonBmp = (s: string) => /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(s);
```

1. `chr` builtin in `src/engines/python/fast/stdlib.ts`: when `code > 0xFFFF`, call `fallback('non-BMP chr')`.
2. String literals in `src/engines/python/fast/lexer.ts`: the `\u`/`\U` escape path already calls `fallback('non-BMP string literal')` for `cp > 0xffff` (`decodeEscapes`, `case 'u'/'U'`). A raw emoji inside the quotes does **not** fall back today. Add the guard right after `const value = isF ? body : raw ? body : decodeEscapes(body, startLine, startCol);`:

```ts
if (!isF && hasNonBmp(value)) throw new FastPythonFallbackError('non-BMP string literal');
```

3. Search for other `chr` aliases or `String.fromCodePoint` uses in `src/engines/python/fast/` before you finish.

Cost: programs with emoji run on Pyodide. That is slower, but correct. ASCII programs do not change.

**Option B — full fix: index by code point**

This needs a cached code-point array per string. Change `PyStr` to carry it, or keep a `Map<string, string[]>` with a size cap.
Then replace every site above with the code-point array. `find`/`count` must return code-point offsets, not `indexOf` results.
This is correct for all input and keeps Tier 1 fast, but it touches about 15 call sites and needs a large differential test set. Do it only if Tier 1 speed for emoji matters.

**Tests** (same table, both options): run each program on the app and on CPython 3.11. Compare stdout byte for byte.

**Done when:** the five programs above match CPython. With Option A, the trace must come from Tier 2 (`pyodideStatus` becomes `ready`).

---

## 3. F3 — P2 — A cancelled Tier 2 run leaves its promise pending

**Symptom (by inspection, not yet reproduced in a browser)**

Start a NumPy/Pandas trace. Press Stop, or edit the code and press Run, before it ends.
The iframe keeps working. The first `run()` promise never resolves or rejects. Its payload stays in memory.

**Cause**

`PyodideSandboxClient.run` replaces `this.activeRequest` without settling the old one (`src/workers/pyodideSandboxClient.ts:375-386`).
`dispose()` only rejects the request that is stored at that moment (`:407-413`).
`traceClient` cancels its own promise with `finish(empty(), false)` (`src/workers/traceClient.ts:190`), so the old sandbox promise is lost.

**Patch**

1. Add a cancel method to `PyodideSandboxClient`:

```ts
/** Rejects the in-flight run so its caller is never left pending. */
cancel(requestId?: number): void {
  const active = this.activeRequest;
  if (!active) return;
  if (requestId !== undefined && active.requestId !== requestId) return;
  this.activeRequest = null;
  active.reject(new Error('Sandbox run cancelled'));
}
```

2. Call it at the top of `run()`, before `await this.ensureIframe()`:

```ts
this.cancel();
```

3. In `src/workers/traceClient.ts`, inside `cancelActive`, also tell the sandbox:

```ts
cancelActive = () => {
  warmPySandbox?.cancel(requestId);
  finish(empty(), false);
};
```

The existing `.catch` in `startPyodideRun` already ignores errors after `settled`, so a rejected old promise does nothing visible.

4. Keep `dispose()` as it is. It still rejects the current request and closes the port.

**Test** (extend the fake-port harness in `tests/reliability.test.ts` or `tests/sandboxIntegrity.test.ts`)

- Start run 1. Start run 2 before run 1 answers.
- Assert run 1 rejects with `Sandbox run cancelled`.
- Assert run 2 resolves normally.
- Assert a late `TRACE_RESULT` for run 1 is ignored.

**Done when:** no pending promise remains after a stop or a re-run, and the second run still returns its trace.

---

## 4. F4 — P3 — A pointer declaration gives a misleading error

**Symptom**

```cpp
int a[3]={1,2,3}; int *p=a; p++; cout<<*p;
```

Error: `Expected ';' but found 'p'`. GCC prints `2`. A student sees a syntax error on correct code.

**Cause**

Pointers are out of scope (`docs/V4_ENGINES.md`). But the parser reads `*` as the declarator name, then fails at `p`.
Top-level path: `src/engines/cpp/parser.ts:243-254` (`parseType()` then `this.consume()` for the name).
Block path: `:816-821`.
Struct/alias path: `:235-236`, `:720-726`.

**Patch**

Add one check after `parseType()` in each path:

```ts
if (this.peek().value === '*' || this.peek().value === '&') {
  const tok = this.peek();
  throw this.error(
    tok.line,
    `Unsupported pointer/reference declaration '${String(this.peek(1).value)}': ` +
    `VisualMania traces arrays and STL containers only.`
  );
}
```

Use the parser's existing error helper (the one that produces `Expected ';' but found ...`) so the line and column stay consistent.
The message must start with `Unsupported`, because `src/utils/errorTranslator.ts` already maps `Unsupported ...` to the "Limitación del intérprete" card in both languages.

**Tests** (add to `tests/engine.test.ts`)

- `int *p = nullptr;` → compile error that contains `Unsupported pointer`.
- `int& r = x;` → compile error that contains `Unsupported pointer/reference`.
- `vector<int> v; v.push_back(1);` → still OK (no false positive on `&` in expressions).

**Done when:** the three pointer forms give the new message, and no existing C++ test changes result.

---

## 5. F5 — P3 — Documented gaps against GCC

These constructs do not work today. They are not regressions; they are missing features or missing documentation.

| Construct | Today | Decision |
| --- | --- | --- |
| `printf` / `scanf` | not supported | Document. Add to the limitation list in `docs/V4_ENGINES.md`. |
| `hex`, `oct`, `dec` manipulators | not supported | Document. |
| `sizeof` | not supported | Document, or implement later. |
| `__gcd` | not supported | Document (`std::gcd` is the portable form). |
| `memset` | not supported | Document; suggest `fill`/`vector` init. |
| Lambda assigned to `std::function` | not supported | Document. |
| `stable_sort` with `auto&` comparator | not supported | Document; suggest an explicit type. |
| Integer overflow without `strictIntOverflow` | prints the exact BigInt value; GCC wraps | Keep the option. Say clearly in the UI and docs that wrapping needs `strictIntOverflow`. |

Action: one table in `docs/V4_ENGINES.md` plus the same list in the in-app limitation card. No code change in this phase.

---

## 6. F6 / F7 / F8 — Robustness and first-run defects

### F6 — P2 — Persisted layout values are not clamped

**Cause:** `setLayoutPct` stores any number (`src/store/useWorkbenchStore.ts:1002-1005`). `merge` spreads the stored object over the defaults (`:1245-1249`).

**Patch**

```ts
const clampPct = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, Math.round(v)))
    : fallback;

function sanitizeLayout(input: unknown): LayoutPercentages {
  const l = (input ?? {}) as Partial<Record<keyof LayoutPercentages, unknown>>;
  return {
    leftPanePct: clampPct(l.leftPanePct, 25, 70, DEFAULT_LAYOUT.leftPanePct),
    codePanePct: clampPct(l.codePanePct, 30, 88, DEFAULT_LAYOUT.codePanePct),
    stdinPanePct: clampPct(l.stdinPanePct, 25, 75, DEFAULT_LAYOUT.stdinPanePct),
    topStagePct: clampPct(l.topStagePct, 30, 85, DEFAULT_LAYOUT.topStagePct),
    bottomLeftPct: clampPct(l.bottomLeftPct, 30, 70, DEFAULT_LAYOUT.bottomLeftPct),
  };
}
```

Use the **same** min/max that the drag handlers in `src/components/ResizeDivider.tsx` and the layout code use. Read them first; the numbers above are placeholders.
Call `sanitizeLayout` in `setLayoutPct` (on the next state) and in `merge` (`layout: sanitizeLayout(p.layout)`).

**Test** (`tests/workbench.test.ts`): persist `leftPanePct: -500`, `codePanePct: 9e9`, `topStagePct: "x"`. After rehydrate all values must be inside their ranges and numeric.

### F7 — P3 — An invalid `#vm=` link never starts the first trace

**Cause:** both apps return early after showing the notice.
`src/App.tsx:183-184` and `src/OieApp.tsx:219-220`.

**Patch (Standard, `src/App.tsx`)**

```ts
if (active) {
  setNotice('invalid');
  history.replaceState(null, '', window.location.pathname + window.location.search);
}
// no return: fall through to the normal first trace
```

`hashchange` also calls `init`, so removing the bad hash must not start a second trace. Do the `replaceState` **after** the `return` decision, or guard it with a flag.

**Patch (OIE, `src/OieApp.tsx`)**
Same change. After the notice, continue to the `st.language !== 'cpp' ? loadOieLesson(...) : runTrace()` branch below.

**Test** (`tests/workbench.test.ts`): open with `#vm=garbage`. The notice appears, the default program runs, `trace.steps.length > 0`, and the hash is empty.

### F8 — P3 — Persisted test cases and drafts are trusted

**Cause:** `merge` checks only `Array.isArray` and length (`src/store/useWorkbenchStore.ts:1230-1241`).

**Patch**

```ts
const isDraft = (d: unknown): d is LanguageDraft => {
  const o = d as Partial<LanguageDraft> | null;
  return !!o && typeof o.selectedPresetId === 'string' &&
    typeof o.code === 'string' && typeof o.stdin === 'string';
};
const isCase = (c: unknown): c is TestCaseItem => {
  const o = c as Partial<TestCaseItem> | null;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && typeof o.stdin === 'string';
};
```

- `drafts: { cpp: isDraft(p.drafts?.cpp) ? p.drafts.cpp : {...DEFAULT_DRAFTS.cpp}, python: ... }`.
- `testCases: Array.isArray(p.testCases) && p.testCases.length > 0 && p.testCases.every(isCase) ? p.testCases : DEFAULT_TEST_CASES.map(...)`.
- `activeTestCaseId` must exist in the kept list, else use the first case id.

**Test:** persist `testCases: [{id: 1}]` and `drafts: {cpp: null}`. The app must load the defaults and not throw.

### F9 — P3 — Translation parameter values are inserted as regex replacement text

**Cause:** `src/i18n/index.ts:19` uses `template.replace(new RegExp(...), String(pVal))`. In a replacement string, `$&`, `$'` and `` $` `` have special meaning. A narration value that contains `$&` inserts the matched `{param}` text instead of the value. The parameter name is also used unescaped in the regex.

**Patch**

```ts
template = template.replace(new RegExp(`\\{${pKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`, 'g'), () => String(pVal));
```

A function replacement disables the `$` patterns.

**Test** (`tests/workbench.test.ts`): `t('es', 'narr.cout', { text: '$& $\' ${x}' })` must contain the literal text.

---

## 7. Checks for every phase

```bash
npm ci
npm run typecheck
npm test
npm run test:python
npm run test:native
npm run build:standard && node tests/verifyBuildDist.mjs --edition standard
npm run build:oie && node tests/verifyBuildDist.mjs --edition oie
```

Extra for F1 and F2: run the reproduction programs in the app and in `python3`, and compare stdout.
Extra for F3: the fake-port test must show no pending promise.
Extra for F4: `g++ -std=c++17` confirms that the rejected programs are valid C++.

## 8. What does not change

- No new runtime dependency.
- Python stays 2-tier. Tier 2 stays real CPython in the opaque sandbox.
- The C++ engine stays TypeScript. No Rust/WASM.
- No external fonts. CSP files stay as they are.
- Both editions keep one entry point and must pass `verifyBuildDist.mjs`.

## 9. Rollback

Each phase is one small commit. Revert that commit if a check fails. F2 Option A can be reverted by deleting the three `hasNonBmp` guards. No data or storage format changes in any phase, except F8, which only rejects bad data and never rewrites good data.

---

## 10. F10 to F40 — plan for the second half

The checks in section 7 and the invariants in section 8 apply to every item below.
None of these changes the trace format or the stored data.

### 10.1 F10 — P3 — Tier 1 accepts calls that CPython rejects (keyword-only / positional-only)

**Where:** `src/engines/python/fast/parser.ts:617-654` (`parseParamList` drops a bare `*` and `/`),
`src/engines/python/fast/ast.ts:44-50` (`Param` has only `isStar` / `isKwStar`),
`src/engines/python/fast/vm.ts:546-566` (`bindFunctionArgs`).

**Symptom:** `def f(a, *, b): return b` then `f(1, 2)` prints `2`. CPython raises TypeError.

**Patch:** add `kwOnly?: boolean` and `posOnly?: boolean` to `Param`. In `parseParamList`, set
`kwOnly` for params after a bare `*` and `posOnly` for params before `/`. In `bindFunctionArgs`,
reject a positional argument that lands on a `kwOnly` param, and reject a keyword argument that names
a `posOnly` param. Use `PyTypeError` with CPython's wording where it is short.

**Test:** add both programs to `tests/pythonFast.test.ts` and compare stdout/stderr text with CPython.

### 10.2 F11 — P3 — `math.log2` / `log10` / `asin` / `acos` skip the domain check

**Where:** `src/engines/python/fast/stdlib.ts:1140-1156`.

**Symptom:** `math.log2(0)` returns `-inf`, `math.acos(2)` returns `nan`. CPython raises
`ValueError: math domain error`.

**Patch:** copy the guard that `math.sqrt` and `math.log` already use. For the logs: reject `x <= 0`.
For `asin` / `acos`: reject `x < -1 || x > 1`. Throw `PyRuntimeError('ValueError', 'math domain error')`.

**Test:** the four calls above in `tests/pythonFast.test.ts`, compared with CPython.

### 10.3 F12 — P3 — `operator.itemgetter` returns `undefined` out of range

**Where:** `src/engines/python/fast/stdlib.ts:1630-1648` (`getOne`).

**Patch:** bounds-check like `getSubscript` and throw `PyRuntimeError('IndexError', 'list index out of range')`.
Do the same for the string and tuple paths.

**Test:** `from operator import itemgetter; itemgetter(9)([1,2])` raises IndexError on both tiers.

### 10.4 F13 — P3 — C++ `round` breaks the tie the wrong way for negatives

**Where:** `src/engines/cpp/tracer.ts:4216-4232` (`Math.round` in the `floor`/`ceil`/`round` group).

**Symptom:** `round(-2.5)` gives `-2`. `g++` gives `-3`.

**Patch:** `x < 0 ? -Math.round(-x) : Math.round(x)`.

**Test:** add to `tests/engine.test.ts` and `tests/native.ts`: `round(-2.5)`, `round(-0.5)`,
`round(2.5)` and `round(-1.5)` against `g++`.

### 10.5 F14 — P3 — `to_string(double)` drops the six fixed decimals

**Where:** `src/engines/cpp/tracer.ts:4301-4308`.

**Symptom:** `to_string(1.5)` gives `1.5`. `g++` gives `1.500000`.

**Patch:** for `double` and `float` arguments call the helper that `cout << fixed` already uses
(`fixedDecimal(value, 6)`). Keep `String(value)` for integer types. Check `float` first, because it is
narrower than `double`.

**Test:** `to_string(1.5)`, `to_string(-0.0)`, `to_string(1e20)` and `to_string(7)` against `g++`.

### 10.6 F15 — P3 — Tier 1 float text does not follow Python's rules

**Where:** `src/engines/python/fast/runtime.ts:1000-1010` (`formatFloatPy`) and `:1130-1180`
(`formatPyValue`, `e` / `E` / `g` / `G`).

**Symptom:** `print(1e16)` gives `10000000000000000.0` (CPython `1e+16`). `print(1e-7)` gives `1e-7`
(CPython `1e-07`). `f"{2.0:e}"` gives `2.000000e+0` (CPython `2.000000e+00`).

**Patch, step 1:** implement `repr` rules. Use scientific notation when `exp < -4 || exp >= 16`, always
write the exponent with at least two digits, and keep `.0` for integral floats.

**Patch, step 2:** for the `e` / `E` / `g` / `G` format specs, throw
`FastPythonFallbackError('float format spec')` instead of approximating. Tier 2 then prints it exactly.
This is the same escape hatch F2 uses.

**Test:** the four programs, on both tiers and CPython. Step 1 covers the default `print`; step 2 must
switch the trace to Tier 2.

### 10.7 F16 — P3 — `rsplit()` without a separator loses the spacing

**Where:** `src/engines/python/fast/runtime.ts:1470-1480`.

**Symptom:** `'a  b   c'.rsplit(None, 1)` gives `['a b', 'c']`. CPython gives `['a  b', 'c']`.

**Patch:** collect the offsets of the whitespace runs, then slice the original string for the head
instead of joining tokens with one space. `split(None, n)` needs the same treatment when `n` is set.

**Test:** three inputs with doubled and trailing spaces, against CPython.

### 10.8 F17 — P3 — `count` / `startswith` / `endswith` ignore start and end

**Where:** `src/engines/python/fast/runtime.ts:1560-1580` and `:1595-1615`.

**Symptom:** `'aaa'.count('a', 1)` gives `3` (CPython `2`). `'abc'.startswith('b', 1)` gives `False`.

**Patch:** normalize `start` / `end` with the same helper the `find` / `index` branch uses in the same
file (`:1580-1600`), then compare against `s.slice(start, end)`.

**Test:** the two programs above plus negative start values, against CPython.

### 10.9 F18 — P3 — the parser accepts call syntax that CPython rejects

**Where:** `src/engines/python/fast/parser.ts:1245-1290` (`parseCallArgs`).

**Symptom:** `f(a=1, 2)` runs. CPython raises `SyntaxError: positional argument follows keyword argument`.
`pow(base=2, base=3)` runs. CPython raises `SyntaxError: keyword argument repeated`.

**Patch:** track `sawKeyword` and a `Set` of keyword names. Throw `PySyntaxError` with CPython's text at
the argument token. Do not apply this to `**kwargs` unpacking.

**Test:** both programs in `tests/pythonFast.test.ts`, and one valid call with `*args` after `**kwargs`
must still run.

### 10.10 F19 — P3 — the two Python tiers read the interactive `?` query differently

**Where:** `src/engines/python/fast/tracer.ts` (~850) and `src/engines/python/tracer.py` (~1330).

**Symptom:** Tier 1 accepts `? 42.0` with `Number()`; Tier 2 calls `int()` and drops the query, so
`input()` raises EOFError.

**Patch:** pick one rule and use it in both files. Recommended: `int()` in both, then write the rule in
the interactive protocol section of `docs/V4_ENGINES.md`. Keep the `!` line parser in step.

**Test:** one program that prints `? 42.0`, on both tiers. Both must send no answer and both must log
the same query index.

### 10.11 F20 — P3 — `@viz` on a scalar only works for names `mask` / `bitmask`

**Where:** `src/visualizers/structures/extractor.ts:391-405` (`pushBinding`) and `:493-500`
(`getDirectiveForEntry`).

**Symptom:** `int n = 12; // @viz math(n, mod=7)` shows no tray chip. `trace.detectedViews` has the view,
but the stage shows `MissingSlotCard`.

**Patch:** pass the directive list into `collectRawVariables` and admit a primitive when a directive's
`targetVar` equals the binding name. `BitmaskVisualizer` and `MathSieveVisualizer` already read scalars.

**Test:** the two directives above must produce a chip and a rendered view; add to `tests/v4Structures.test.ts`.

### 10.12 F21 — P3 — zoom does nothing in split panes and in the DP heatmap

**Where:** `src/visualizers/useZoomPan.ts:150-158` (`scheduleApply` writes only through `onTransform`),
`src/visualizers/SparseTableVisualizer.tsx:655-680` (panes outside `ZoomableSurface`),
`src/visualizers/DpTableVisualizer.tsx:230-247` (refs only when `heatmap === false`).

**Patch:** give each split pane its own `useZoomPan` instance. For the DP heatmap, attach `viewportRef`
to the scroll container and `transformGroupRef` to the `<g>` in both modes. Do not move the transform
into React state; that would add re-renders on the hot path.

**Test:** manual check at 1280 px: `+` changes the drawing in both panes, and in the heatmap.

### 10.13 F22 — P3 — the sparse table has no size cap and rescans the trace on every render

**Where:** `src/visualizers/structures/sparseTableAnalyzer.ts:154-220`,
`src/visualizers/SparseTableVisualizer.tsx:300-420`.

**Symptom:** `n = 50000` builds ~850k cells and rescans up to 50k steps per render.

**Patch:** cap `rows` at 256, return `partialRows` / `partialCols`, show the existing `viz.partialView`
badge, stop the `computedMask` scan at the first keyframe (or cache it per trace), and render a window
of rows.

**Test:** `tests/v4SparseTable.test.ts` must cover the cap and the badge flag. Measure one render at
`n = 50000` before and after; report the time.

### 10.14 F23 — P4 — DP arrows stop inside the cells

**Where:** `src/visualizers/DpTableVisualizer.tsx:33-56` (`clipArrowToCellBorder`).

**Patch:** compute the exit fraction from the source cell and the entry fraction as `1 - tEdge` for the
target cell. Remove the duplicated expression.

**Test:** visual only. Check one edit-distance cell with two source reads.

### 10.15 F24 — P4 — the grid view truncates to 32×32 with no badge

**Where:** `src/visualizers/GridVisualizer.tsx:12`, `:107-127`, `:228-236`.

**Patch:** add `totalRows` / `totalCols` to `GridFrame`, show `viz.partialView` in the header when they
exceed the window, and keep the mutation set for the visible window only.

**Test:** `tests/v4Lenses.test.ts` or a small new case: a 50×50 grid reports the badge and the totals.

### 10.16 F25 — P4 — a NaN DataFrame cell looks changed on every step

**Where:** `src/visualizers/DataFrameVisualizer.tsx:710-716`.

**Patch:** compare with `Object.is` for numbers, treat `null` and `undefined` as equal, and diff only
rows and columns present in both snapshots.

**Test:** a frame with one NaN cell, stepped without writes, must show no change highlight.

### 10.17 F26 — P4 — bit formatting mixes 32 and 64 bits and drops high bits

**Where:** `src/visualizers/structures/sparseTableAnalyzer.ts:73-91` (`formatBitmaskCell`),
`src/visualizers/BitmaskVisualizer.tsx:163-180`.

**Patch:** use one width for `Bin`, `Bits` and `a-z` (64 unless the value type is narrower), and show a
`+N bits` note when the value needs more bits than the view can draw. Keep the header's decimal value.

**Test:** sparse-table cell `-1` must show the same set-bit count in `Bin` and `Bits`.

### 10.18 F27 — P2 — OIE lesson 1 shows a failed sample that the code cannot produce

**Where:** `src/oie/oieCurriculum.ts:52-53` (`stdin: '17 5'`, expected `Media decimal: 8.5`), `:64`,
`:69`.

**Symptom:** the program prints `Media decimal: 11`. `(17 + 5) / 2.0` is 11.

**Patch:** change the expected line to `Media decimal: 11`. Then run the check again with
`npm run test:native` and with the in-app Probar button.

**Test:** `tests/native.ts` and `tests/oieNative.ts` must pass, and lesson 1 must show Probar as OK.

### 10.19 F28 — P2 — the recursion chapter's trace table uses the wrong threshold

**Where:** `src/oie/theory/tema10.ts:44` (says "supera 10"), `:56` (`if (num3 > 15)`), `:72`.

**Patch:** keep `> 15` and add the missing row `fibo(8, 13)` -> `num3 = 21`, `return`, and change the
text to "supera 15". Do not change the code: the printed series `1 1 2 3 5 8 13` is correct.

**Test:** run the block with empty input and compare the last printed value with the table.

### 10.20 F29 — P3 — the mascot tour bubble is wider than a narrow viewport

**Where:** `src/oie/OieMascotTour.tsx:108`, `:120`, `:133-134`, `:348`. The Standard tour has the same
defect at `src/components/StandardMascotTour.tsx:277` (`BUBBLE_W`) plus its `computePerch` clamp.

**Patch:** `const w = Math.min(BUBBLE_W, vw - 32)`. Use `w` for the clamp, the bubble width and the cat
centering. Add `maxWidth: 'calc(100vw - 32px)'` and a `maxHeight` with internal scroll for short
screens. Apply the same change in both tour files.

**Test:** `320×568` and `375×667` in the device toolbar. The bubble must stay inside the viewport and
the close button must be visible.

### 10.21 F30 — P4 — the tour calls 81 exercises "oficiales" when 80 are AER/Euler

**Where:** `src/oie/OieMascotTour.tsx:29` and `:49`.

**Patch:** "81 deberes (80 de AceptaElReto y Project Euler + 1 interactivo)".

**Test:** text only. Count the exercises in `src/oie/oieCurriculum.ts` once more.

### 10.22 F31 — P4 — a failed theory chunk is silent and is never retried

**Where:** `src/oie/OieLessonPanel.tsx:71-82`, `src/oie/theory/index.ts:25-33`, `OieLessonPanel.tsx:262`.

**Patch:** wrap the dynamic `import()` in `try/catch`, return a failure state, show a short
"No se pudo cargar la teoría" line with a Reintentar button, and let the cache retry after a failure.

**Test:** block one `theory/temaNN` chunk in DevTools, open that lesson, press Reintentar after unblocking.

### 10.23 F32 — P3 — CI never runs the step-by-step Python parity check

**Where:** `.github/workflows/ci.yml:14-16` (`python-version: '3.12'`), `tests/phaseAudit.test.ts:13`
(the gate needs `3.14`).

**Patch:** set `python-version: '3.14'`, or add a second matrix leg for 3.14. Do not weaken the gate.

**Test:** the CI job must show the parity case as run, not skipped.

### 10.24 F33 — P3 — Versus gets stuck when a run fails

**Where:** `src/components/VersusWorkbench.tsx:608-643`.

**Patch:** wrap the body in `try { ... } catch (err) { show the message } finally { setRunning(false) }`.
Keep the last good traces.

**Test:** force a rejection and check that the Compare button returns and the banner shows the error.

### 10.25 F34 — P3 — SVG export writes an empty file and reports success

**Where:** `src/utils/exportVisualizer.ts:177-181` and `:489-497`.

**Patch:** return `false` when `buildStandaloneSvg` produces the empty fallback, and show the existing
export error instead of downloading. Do not change the fallback itself; GIF and WebM still need it.

**Test:** export with no structure visible. No file must download, and a message must appear.

### 10.26 F35 — P4 — the divider drops the last drag delta

**Where:** `src/components/ResizeDivider.tsx:46-50`.

**Patch:** in `handleEnd`, apply the pending delta synchronously, then cancel the frame and clear the ref.

**Test:** drag fast and release. The panel edge must end at the pointer.

### 10.27 F36 — P4 — hardcoded Spanish and English strings

**Where:** `src/components/CodeEditorPanel.tsx:774` (`Plantilla`), `src/components/StdinPanel.tsx:316`
(`title="Close"`).

**Patch:** move both to `src/i18n/en.json` and `es.json` under the existing `editor.*` and `stdin.*`
groups. Keep the two files at the same key count: 441 today.

**Test:** `tests/workbench.test.ts` already checks key parity. Add the two keys to that count.

### 10.28 F37 — P4 — muted text is brighter than secondary text in dark mode

**Where:** `src/index.css:76-77`.

**Patch:** set dark `--text-muted` darker than `#9c9c9c` (for example `#7a7a7a`). Do not touch the light
values at `:96-97`; they are already correct.

**Test:** compare an inactive drawer tab with a secondary label in dark mode.

### 10.29 F38 — P3 — the self-hosting guide leaves the Pyodide worker without a CSP

**Where:** `docs/SELF_HOSTING_OIE.md`, nginx `location ~ ^/assets/(cppTrace|gifExport|pyFastTrace)\.worker-.*\.js$`
and the Apache `FilesMatch`.

**Patch:** add `pythonTrace` to both patterns and give it the policy that `public/_headers:36` uses
(`connect-src 'self'`, `'wasm-unsafe-eval'`, `worker-src 'none'`).

**Test:** `curl -sI` the `pythonTrace.worker-*.js` file on a local nginx with the guide's block.

### 10.30 F39 — P3 — the changelog says noncommercial, the license says AGPL

**Where:** `CHANGELOG.md` v3.7.1 and the last line of the 4.0.0 entry.

**Patch:** add one dated entry that records the relicence to AGPL-3.0 and the commit it starts from,
and mark the 3.7.1 line as superseded. Do not edit history entries otherwise.

**Test:** `LICENSE` line 1, `README.md` and the new entry must agree.

### 10.31 F40 — P4 — a prediction can resolve after the step changed

**Where:** `src/components/PredictOverlay.tsx:65`.

**Patch:** store the timer id in a ref and clear it on close and when `stepIndex` changes.

**Test:** answer, then press the right arrow within 420 ms. The old question must not resolve.

---

## 11. Using this plan with a chat assistant that cannot run code

A web chat can write code, but it cannot open the repo or run the checks. Use it for one file at a time:

1. Paste the finding section from this file, the whole current file, and the rule "return the complete
   file, no placeholders".
2. Save the answer over the file.
3. Run `npm run typecheck` and `npm test` before you paste the next file.

Do not ask a web chat for many files at once, and do not let it rewrite a file you did not paste.
Every item above names the exact file and line, so the assistant does not need the rest of the repo.
