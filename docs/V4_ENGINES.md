# VisualMania v4.0 — Team B Technical Documentation (Engines, Detection & Visualizers)

This document summarizes all engineering changes implemented on branch `v4-engines` (branched from `origin/v4-release` at `146e2ff`) for Team B's scope: C++ Competitive Programming compatibility, trace access instrumentation, deterministic structure detection and focus selection, Multi-Pin & Lens architecture, and advanced algorithm visualizers across both **Standard** and **OIE Inicial** editions.

---

## 1. Scope & Architectural Constraints

- **100% Client-Side Execution:** All lexing, parsing, execution tracing, structure analysis, and rendering remain strictly in-browser in TypeScript/React (no Rust/WASM rewrites, no external compilers, no AI/network classification).
- **Zero Python Engine Modifications Needed:** Existing Tier 1 (`src/engines/python/fast/tracer.ts`) and Tier 2 (`src/engines/python/tracer.py`) engines already trace closures, classes, `@lru_cache`, and mutations needed for v4 visualizers, verified against `tests/v4SegmentTree.test.ts` and `tests/v4Lenses.test.ts`.
- **Both Editions Preserved:** Every change compiles cleanly and passes verification in both `standard` and `oie` production builds.

---

## 2. C++ Engine Competitive Programming Compatibility (`src/engines/cpp/`)

### 2.1 Lexer & Preprocessor (`src/engines/cpp/lexer.ts`)

- Added support for **function-like `#define` macros** (e.g. `#define all(x) x.begin(), x.end()`, `#define pb push_back`, `#define sz(x) ((int)(x).size())`, `#define ll long long`).
- Added escape-sequence decoding (`decodeEscape`) and raw fragment lexing (`lexRawFragment`) for macro arguments and tokens.
- Added bounded macro expansion guards (`Macro expansion depth limit exceeded`, `Macro expansion token limit exceeded`) with preserved source line/column diagnostics.

### 2.2 Parser & AST (`src/engines/cpp/parser.ts`, `src/engines/cpp/ast.ts`)

- Type aliases (`using ll = long long;`, `typedef ...`), `east-const` parameter qualifiers (`int const &delta`), nested structs (`Outer::Inner`), struct member initializers, constructor initializer lists, and default constructor arguments.
- Ternary assignment expressions (`cond ? x = 7 : y = 9`), function overloading resolution, and `this->` member access/method calls.
- Throws explicit diagnostics with line information for unsupported constructs (e.g. `Unsupported operator overload 'operator...'`).

### 2.3 Interpreter & STL Semantics (`src/engines/cpp/tracer.ts`)

- **Nested Containers & Row Independence:** Independent deep allocation for `vector<vector<T>>(n, vector<T>(m, v))`, `.assign(n, val)` on 1D/2D vectors, `.resize(n)` / `.resize(n, val)` on nested containers without aliasing rows.
- **STL Containers & Algorithms:** Support for `std::fill`, `std::iota`, `std::accumulate`, `map::insert`, `map::find`, iterator dereferencing (`it->second`), `multiset::erase` (single iterator vs key erasure), `deque` indexing, and lexicographical `vector` comparisons.
- **Structs & Name Shadowing:** Exact disambiguation between local/parameter variables and struct fields with the same name (`SparseTable st` with member `st.st`, `int x = 99` vs `this->x`), implicit sibling recursive calls within structs, and vectors of structs.
- **GCC Built-ins & 64-Bit Precision:** Implemented `__builtin_popcount`, `__builtin_popcountll`, `__builtin_clz`, `__builtin_clzll`, `__builtin_ctz`, `__builtin_ctzll`, and `__lg` with `BigInt`-safe 64-bit arithmetic, boolean/char promotions (`s[i] - 'a'`, `1 << k`, `1LL << 45`), and `stoll`.

### 2.4 Documented Interpreter Limitations

VisualMania's C++ engine intentionally targets competitive programming algorithms rather than full ISO C++:
- Unsupported template metaprogramming beyond built-in STL containers (`vector`, `pair`, `map`, `set`, `multiset`, `queue`, `stack`, `priority_queue`, `deque`, `bitset`, `string`, `stringstream`, `<random>`).
- Raw pointer arithmetic and manual `new`/`delete` memory graphs are outside scope; unsupported expressions throw source-line-preserving runtime diagnostics (e.g. out-of-bounds access, division/modulo by zero `SIGFPE`, dereferencing `end()`, unsupported method calls) instead of failing silently.

---

## 3. Access Instrumentation & Nested Structure Extraction

### 3.1 Trace Schema Additions (`src/types/trace.ts`, `src/types/traceHelpers.ts`)

- `TraceAccessEvent` (`target`, optional `frameId`, `op: 'read' | 'write' | 'return' | 'output'`, `indices`, `range`, `valueSummary`) attached to `TraceStep.accesses?` (capped per step in `tracer.ts`, isolating nested call frames).
- `FrameAliasTarget` (`selfOwner`, `refAliases`) on `CompactCallFrame` and `FrameStateUpdate` on `StepStateDiff` so multi-frame local/member references stay accurate during backward/forward step reconstruction.
- `resolvePathVid` and `resolveScopedPathVid` resolve dotted member paths (`st.st`, `st.lg`, `x.dp`) within explicit frames or global scope.

### 3.2 Live Multi-Scope Extraction (`src/visualizers/structures/extractor.ts`)

- `extractStructureCandidates(trace, stepIndex, resolved)` enumerates live structures from globals, stack frames, nested structs/objects (`x.a`, `x.dp`, `st.st`, `st.lg`), recursion call roots, and `@viz` directives (`src/engines/directives.ts` now also maps `sparse`, `sparse_table`, `sparsetable` -> `'sparse_table'`).
- Uses scope-aware canonical IDs (`frame:f_1::st.st`, `global::dp`, `fn::fib`) so same-named locals/fields in distinct instances or recursive frames never collide.
- Deduplicates reference aliases (`refAliases` / `selfOwner`) so `vector<int> &a` does not create duplicate tray entries alongside its backing variable.
- Name-independent detectors infer `sparse_table`, `segment_tree`, `fenwick`, `ufds`, `graph`, `dp_table`, `bitmask`, `grid_maze`, `trie`, `tree_list`, `stl_container`, `recursion`, `math_sieve`, and `interactive` candidates alongside manual `supportedInterpretations`.

---

## 4. Strictly Causal Deterministic Auto-Focus Engine (`src/visualizers/structures/focusEngine.ts`)

### 4.1 Causal Timeline & ZRAM Safety

`buildFocusTimeline(trace)` runs a single `O(T)` forward pass across steps `0 .. stepCount - 1`, cached per `TracePayload` in a `WeakMap` (`timelineCache`). It stores only `Uint16Array` focused structure indices (`focusedIndexPerStep`), a compact `idTable`, and `firstSeenStep` (`Map<string, number>`). If a step belongs to a cold ZRAM page (`!trace.steps[t]`), it carries forward gracefully without forcing decompression.

Because `focusedIndexPerStep[t]` depends strictly on steps `0 .. t`:
- `0 -> 1 -> ... -> 100`, `0 -> 100`, `200 -> 100`, and `100 -> 150 -> 100` always resolve the **exact same focused structure** at step `100`.

### 4.2 Scoring Formula & Constants (`FOCUS_ENGINE_CONSTANTS`)

At step $t$, each live candidate $s$ receives:

$$\text{score}(s, t) = R(s, t) + 0.45 \cdot G(s, t) + C(s) + O(s, t) - P_{\text{empty}}(s)$$

- **Recent Window Activity $R(s, t)$ (`recentWindowSize = 3`, `decayWeights = [1.0, 0.55, 0.25]`):**
  - Write at $t-\Delta$: `writeBaseWeight (4.0) + min(2.4, (writes - 1) * 0.8)`.
  - Read at $t-\Delta$: `readBaseWeight (2.2) + min(1.5, (distinctIndices - 1) * 0.5)`.
  - Return/Output step participation: `returnOutputStepWeight = 3.5`.
- **Global Cumulative Relevance $G(s, t)$ (`globalWeight = 0.45`):**
  - $\ln(1 + 2 \cdot \text{writes} + \text{reads}) + 0.6 \cdot \ln(1 + \text{activeSteps})$.
- **Structural Richness $C(s)$ (`KIND_RICHNESS`):**
  - `1.2`: `sparse_table`, `segment_tree`, `graph`, `dp_table`, `trie`, `grid_maze`, `tree_list`, `recursion`.
  - `0.85`: `fenwick`, `ufds`, `stl_container`, `matrix_2d`, `interactive`, `math_sieve`.
  - `0.35`: `array`; `0.3`: `bitmask`; `0.2`: `scalar`, `struct`; `0.1`: `string`.
  - Plus `+1.6` when backed by an explicit `@viz` directive.
- **Result/Output Bonus $O(s, t)$:**
  - `0.5 * ln(1 + returnOutputs)` plus recency (`+2.0` at step $t$, `+1.3` (`2.0 * 0.65`) at step $t-1$).
- **Empty Container Penalty $P_{\text{empty}}(s)$:**
  - `-3.0` when any live dimension equals `0`.
- **Hysteresis & Tie-Breaking:**
  - Immediate switch when `bestScore - prevScore >= 4.5` (`immediateSwitchMargin`), or when challenger wrote/returned at $t$, incumbent was idle at $t$ and $t-1$, and `margin >= 1.5` (`activeTakeoverMargin`).
  - Streak switch after `streakRequiredSteps = 2` consecutive steps with `margin >= 1.5` (`streakMargin`).
  - Switch immediately if the active structure leaves scope. Deterministic tie-breaking compares `lastActiveStep`, then `getStructuralRichness`, then lexicographical `id`.

---

## 5. Structure Tray, Multi-Pin & Synchronized Lenses

- **Structure Tray & Multi-Pin (`src/visualizers/VisualizerStage.tsx`):**
  - Single-row scrollable chip bar showing `Auto`, live candidates with activity indicator dots (amber write, emerald return/output, sky read, muted idle), dimensions, manual selection lock, and individual pin buttons (up to 3 simultaneous views).
  - Non-live pinned/locked candidates display causal `MissingSlotCard` states (`not_created_yet`, `out_of_scope`, `not_found`) without leaking future values.
  - Adaptive layout: desktop side-by-side primary + pinned stack; `<1024px` switches cleanly to pane tabs without horizontal overflow.
- **Lenses & Cross-Entity Hover (`src/visualizers/lenses/`):**
  - `HoverContext.tsx`, `LensToolbar.tsx`, `InterpretationMenu.tsx`, `types.ts`.
  - Split-Lens automatically activates on viewports `>= 1280px` when `pinnedCount <= 1` (`useSplitViewport`), rendering two synchronized lenses side by side with shared `HoveredEntity` state.
  - Persistent zoom/pan camera in `src/visualizers/useZoomPan.ts` with `resetKey: viewId`, `fitToBounds`, `followActive`, and `setTransformState`.

---

## 6. Algorithm Visualizers Implemented & Upgraded

| Visualizer / Analyzer | Lenses & Key Capabilities |
|---|---|
| **Sparse Table** (`SparseTableVisualizer.tsx`, `sparseTableAnalyzer.ts`) | **Matrix** & **Intervals** lenses + Split-Lens; `[Dec] [Bin] [Bits] [a–z]` bitmask formatter gated by alphabet/char-op inference; causal write history (`–` uncomputed), active reads/write highlights, and query interval decomposition (`q(l, r)` block overlaps + combined result). Verified on Javi's unmodified C++ code: exact stdout `"Entre las posiciones 2 y 4 hay 2 carácteres diferentes"`, `st.lg` `[0,0,1,1,2,2,2]` -> `st.st` `6×3`, query `[1,2]` & `[2,3]` -> `{a, t} -> 2`. |
| **Segment Tree & Fenwick** (`SegmentTreeVisualizer.tsx`, `segTreeAnalyzer.ts`) | **Tree**, **Array** (parent/child hover links + lazy values), and **Intervals** lenses + Split-Lens. Supports recursive 1-indexed (`2*v` / `v<<1`), recursive 0-indexed (`2*v+1`/`2*v+2`), struct-encapsulated, lazy propagation (`push`), iterative `2*n` (both powers of two and non-pow2 exact leaf sets), Python list/closure/class/iterative variants, and corrected Fenwick `-lowbit` / `+lowbit` jump direction. |
| **Recursion** (`RecursionTreeVisualizer.tsx`, `recursionAnalyzer.ts`) | **Call Tree** (with causal `returnValue` hiding until `returnedAtStep`), **Call Stack**, **Timeline / Flamegraph**, **Memoization** (C++ arrays + Python `@lru_cache` with `self` elision), plus **Safe DAG Grouping** (auto-disabled if conflicting returns, I/O, or external array mutations are detected). |
| **DP Table** (`DpTableVisualizer.tsx`, `algorithmAnalyzers.ts`) | **Table**, **Heatmap**, **Intervals** (for interval DP `[l][r]`) lenses, causal `step.accesses` read->write dependency arrows anchored cleanly to cell borders, ragged row safety, optional optimal backtrack path. |
| **Arrays & Pointers** (`ArrayPointersVisualizer.tsx`) | **Cells** & **Bars** lenses (signed negative bars around baseline axis), vertical pointer label stacking without collisions, `accesses`-aware read/write coloring, scoped lookup (`resolveScopedPathVid`), `followActive` toggle. |
| **Graphs** (`GraphVisualizer.tsx`) | **Graph** & **Adjacency / Frontier** lenses (`pq`/queue/visited/distances), stable coordinate persistence across steps, self-loop arcs, deduplicated undirected edges, unique `useId()` SVG markers, clean drag listener cleanup, concentric layout for `n > 18`. |
| **Bitmasks** (`BitmaskVisualizer.tsx`) | **Bits** & **Subset** lenses, full 64-bit `BigInt` (`getBitmaskBigInt`), active bit flips & `AND`/`OR`/`XOR`/shift op badges. |
| **UFDS / DSU** (`UfdsVisualizer.tsx`, `algorithmAnalyzers.ts`) | **Forest** & **Internal Arrays** lenses, negative-size root badges (`sz=-parent[i]`), cycle-safe DFS tree placement, Python `self` elision in `find()`. |
| **STL / TreeList / Trie / Grid / MathSieve / Interactive / StateConsole** | Scoped variable resolution (`resolveStructureVid`), adaptive heap pills for pairs, non-overlapping jump arcs & unique markers in linked lists, struct/quote-clean Trie parsing, clipped/padded grid cells, modulo clock tick decimation up to `mod 60` + `>402` truncation badge, header toolbar extraction below `PanelHeader` to prevent narrow/Multi-Pin collisions, `InteractiveJudge` `secret` prop sync & `queryIndex` QLE counting. |

---

## 7. Verification & Visual QA Summary

Measured after final code edits on branch `v4-engines` (`9efd5f1`):

- `npm run typecheck`: exited `0`.
- `npm test` (`tsx --test tests/*.test.ts`): `171` tests, `170` passed, `0` failed, `1` skipped (`browser: opaque Pyodide sandbox...`), including new suites:
  - `tests/v4CppCompatibility.test.ts` (6 differential `g++` tests, including Javi's exact Sparse Table)
  - `tests/v4Structures.test.ts` (4 tests covering Javi focus transition, strict determinism, Multi-Pin & causality, 1500+ step trace performance)
  - `tests/v4SparseTable.test.ts` (2 tests)
  - `tests/v4SegmentTree.test.ts` (5 tests covering all C++ & Python variants)
  - `tests/v4Lenses.test.ts` (6 tests covering Recursion/DAG/Memo, DP causal arrows & ragged/interval DP, 64-bit Bitmask `BigInt`, UFDS cycles/neg-size/Python `self`, `HoveredEntity`, `interpretCandidateView`)
- `npm run test:python`: `15` Python unittest tests passed (`0` failures).
- `npm run test:native`: all `17` core native benchmarks (`fib_memo` .. `trie_words`, `numeric_semantics`) and all `80` OIE exercises passed.
- `npm run build:standard && node tests/verifyBuildDist.mjs --edition standard`: built in `6.76s`, `[verifyBuildDist] OK (standard, 4 workers verified against _headers)`.
- `npm run build:oie && node tests/verifyBuildDist.mjs --edition oie`: built in `9.81s`, `[verifyBuildDist] OK (oie, 4 workers verified against _headers)`.
- Live browser visual QA against `http://localhost:5173/?codex-iab=1` at `1280×720`, `1440×900`, `1920×1080`, and `390×844` (mobile): `0` `console.error`, `0` uncaught `pageerror`, zero horizontal overflow (`scrollWidth`/root width `<= innerWidth`), verified Javi stdout, `st.lg` -> `st.st` focus switch, step navigation determinism, Split-Lens, Multi-Pin (`st.st`, `s`, `st.lg`), and presets (`segtree_lazy`, `fib_memo`, `dp_knapsack`, `dijkstra_graph`, `bitmask_subsets`, `kruskal_ufds`).
