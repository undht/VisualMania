# VisualMania — Shared Agent & Contributor Guide

This file is automatically loaded by **Antigravity** and **Codex** (and other `AGENTS.md`-compatible coding agents) in every new conversation opened in this repository. Keep it concise, accurate, and under 24 KB. For the full chronological history of every milestone, audit, and commit (`v0.1` through `v3.2.2`), read [CHANGELOG.md](./CHANGELOG.md).

---

## 1. Project Identity

- **Repository:** `https://github.com/undht/VisualMania`
- **Contributors:** `undht` (using Antigravity) and `DavidFB-13` (using Codex). Both commit to the same GitHub repository — always check `git log` / `origin/main` before assuming state, preserve the other contributor's changes, and update `CHANGELOG.md` whenever landing notable features or fixes.
- **Mission:** A **100% client-side** step-by-step code visualization workbench for **Competitive Programming (CP)** in **C++** and **Python 3** (ES/EN UI), deployed as static assets on **Cloudflare Workers** (`wrangler.jsonc`). No backend server and no AI calls at runtime.

---

## 2. Tech Stack & Architecture

- **Frontend:** Vite 6, React 18, strict TypeScript, Tailwind CSS 3, Zustand 5, **CodeMirror 6** (`@codemirror/lang-cpp` + lazy `@codemirror/lang-python`; never switch back to Monaco).
- **Execution Engines (Off Main Thread):**
  - **C++ (`src/engines/cpp/` + `src/workers/cppTrace.worker.ts`):** Custom lexer, parser, AST, and step tracer supporting CP idioms (`<bits/stdc++.h>`, STL containers, `pair`, `stringstream`, `<random>`, scientific literals, digit separators, macros, casts, lambdas, optional strict 32/64-bit integer wrap, 256-bit BigInt guard). Tested against 20 real Olympiad problems (`Alicante 3.0`: `20/20` execute & visualize) plus 16 native `g++` preset comparisons.
  - **Python 3 (2-Tier Hybrid Engine):**
    - **Tier 1 Default (`src/engines/python/fast/` + `src/engines/python/router.ts` + `src/workers/pyFastTrace.worker.ts`):** Pure-TypeScript Python 3 lexer, parser, explicit-stack VM (`BigInt`, Euclidean `//`/`%`, CP stdlib, `@lru_cache` memo hits) and tracer (`connect-src 'none'`, `15s` idle TTL). The 5 ms boot, 5–10 MB RAM and 95% coverage figures are targets. Run tests/phaseAudit.test.ts with CPython 3.14 for step and frame comparisons.
    - **Tier 2 Sandbox (`public/py-sandbox.html` + `src/workers/pyodideSandboxClient.ts` + `src/engines/python/tracer.py`):** Real CPython + lazy on-demand `numpy` & `pandas` wheels (`prepare-python.mjs`, SHA-256 verified, all assets `< 25 MiB`) hosted inside an opaque-origin `<iframe sandbox="allow-scripts">` (`origin === 'null'`, parent-proxied buffers over `MessageChannel`, zero direct network access, `30s` idle TTL).
  - **Worker Pool (`src/workers/traceClient.ts`):** Reusable warm C++ (`15s` idle TTL) and Pyodide (`30s` idle TTL) workers per workbench with `reclaimIdleMemory()` on background/hidden tabs, request-ID cancellation safety (cancelled runs can never overwrite newer runs), and `15s` execution / `45s` Pyodide load timeouts.
- **Trace Data Model & Active RAM Compression (`src/types/trace.ts`, `src/types/traceHelpers.ts`, `src/types/traceZram.ts`):**
  - Unified `TracePayload` (`schemaVersion: '2.0.0'`), Copy-on-Write `valuePool` with bounded structural hash-consing (`32,768` cap), `Uint32Array` 32-element chunked CoW arrays, full keyframes every 32 steps + `StepStateDiff` deltas, single-buffer `fullStdout` + `stdoutLen`, and `WeakMap`-keyed per-trace LRU step caches.
  - **Browser ZRAM (`attachTraceZram`):** Traces `>= 256` steps automatically page cold 256-step segments + keyframes into `CompressionStream('deflate-raw')` `Uint8Array` blobs while retaining `Uint32Array`/`Uint8Array` O(1) metadata (`stepLines`, `stdoutLens`, `milestones`, `eventTypes`) and per-page mutated variable sets. All step/jump helpers (`getStepLine`, `getStepMilestone`, `getStdoutAtStep`, `resolveStepState`) and UI panels hydrate on demand without crashing on cold steps.
  - **Hot-path performance rule:** Playback scrubbing must avoid unnecessary React reconciliation — `App`, `TopBar`, `TimelineBar`, and full-mode `CodeEditorPanel` subscribe imperatively via `useWorkbenchStore.subscribe()`. Heavy visualizers (`ArrayPointers`, `DpTable`, `MathSieve`, `RecursionTree`, `Grid`) render on HiDPI `<canvas>` with shared zero-dependency cursor-centered zoom/pan (`useZoomPan.ts`) and on-demand SVG export.
  - Do **not** rewrite the C++ tracer in Rust/WASM (evaluated in `v2.0` and rejected due to JS/DOM bridge overhead and linear WASM heap retention for didactic traces).

---

## 3. Visualizers, Presets & Didactic Features

- **15 Lazy-Loaded Visualizers (`src/visualizers/`):**
  1. `RecursionTreeVisualizer` (HiDPI `<canvas>`)
  2. `ArrayPointersVisualizer` (1D cells / bars / binary search / 2D fallback, windowed for large arrays with manual range slider)
  3. `StlContainerVisualizer` (`stack`, `queue`, `deque`, `priority_queue` heap tree, `map`, `set`, `bitset`)
  4. `GraphVisualizer` (BFS/DFS/Dijkstra/Kruskal/TopoSort; supports `directed=False`, `base=1`, `absent=...`)
  5. `DpTableVisualizer` (HiDPI `<canvas>` 2D DP tables + transition arrows + optimal path)
  6. `SegmentTreeVisualizer` (`4*N` Segment Tree with lazy propagation + Fenwick BIT)
  7. `UfdsVisualizer` (Disjoint-Set Union forest + path compression)
  8. `BitmaskVisualizer` (`MSB -> LSB`, wide bitmasks, XOR diff, popcount, subset view)
  9. `InteractiveJudgeVisualizer` (`? x` / `! x` deterministic judge + flush check)
  10. `MathSieveVisualizer` (HiDPI `<canvas>` Sieve of Eratosthenes, modular clock, constructive arrays)
  11. `StateConsoleVisualizer` (fallback variable cards, binary-search range bar, ASCII/console output)
  12. `GridVisualizer` (HiDPI `<canvas>` 2D character grids & mazes; tracks scalar `(r, c)` / `(i, j)` AND `pair<int, int>` / 2-tuple coords like `x`, `y`, `cur`, `next`; smart fire/tree/empty vs maze coloring; non-destructive focus/mutation rings)
  13. `TreeListVisualizer` (Binary Trees & Linked Lists)
  14. `TrieVisualizer` (Prefix Trees / *Árbol de Prefijos*)
  15. `DataFrameVisualizer` (Pandas DataFrames/Series table with step diff & summary + HiDPI `<canvas>` NumPy tensor heatmap with `useZoomPan` and SVG export)
- **Auto-Detection Rules (`src/engines/cpp/views.ts` & `src/engines/python/tracer.py`):**
  - Explicit `// @viz` / `# @viz` directives (`src/engines/directives.ts`) always take precedence.
  - Rectangular `vector<string>`, `string[N]`, `vector<vector<char>>`, `char[N][M]`, and Python `list[str]` / `list[list[str]]` grids (named like `tablero`, `bosque`, `mapa`, `grid`, `maze`, `board`, or unnamed grids mutated at `[r][c]` or using grid alphabets) auto-detect as `grid_maze`.
  - Keep ordinary word lists (`words`, `palabras`, etc.) as `array_pointers` and numeric 2D `grid` matrices as `dp_table`.
- **36 Built-In Presets (`src/presets/`):** 16 C++ + 16 Python CP (mirrored IDs) + 4 offline Python Data Science presets (`np_broadcast_matrix`, `np_mask_normalize`, `pd_cleaning_pipeline`, `pd_groupby_merge`) grouped via `<optgroup>` in `TopBar.tsx`.
- **Offline Didactic & Debugging Tools:**
  - Watch Expressions (`src/analysis/watchEval.ts`), Conditional Breakpoints (`TimelineBar.tsx`), Data Watchpoints, Predict Overlay (`PredictOverlay.tsx`), CP Trap Detector (`cpTraps.ts`), Observed Event Ops Profiler (`opsProfiler.ts` — report observed counts, never fabricate single-run Big-O guesses), Multi-Test-Case Batch Runner with diff view (`StdinPanel.tsx`), side-by-side `VersusWorkbench.tsx` (`Visual | Code` tabs), `#vm=...` URL Sharing (`urlShare.ts` — always opens as a temporary preview without auto-running or overwriting saved drafts), and SVG + off-thread GIF (`gifExport.worker.ts`) + WebM export (`exportVisualizer.ts`).

---

## 4. Locked-In UI, UX & Typography Rules

Follow these user-approved design decisions unless explicitly asked to change them:

- **Typography:**
  - Use **`Inter`** across **every** UI element, panel header, variable inspector, timeline, SVG/Canvas visualizer, and exported image.
  - Use **`JetBrains Mono`** (`.font-code` / `.cm-workbench-host`) **strictly** for code editor surfaces, with **`font-variant-ligatures: none`** so `!=` and `==` never merge visually.
- **Brand & Header (`TopBar.tsx`):**
  - Keep the standalone blue (`#3B82F6`) + red (`#F67070`) **`VisualMania`** wordmark with **no** graph icon next to it in the top bar.
  - Preserve the transparent `VM` browser tab favicon (`public/favicon.svg`).
- **LeetCode-Style Workbench Aesthetic (Anti-AI-Slop):**
  - 3-tier neutral dark/light card hierarchy (`--bg-gutter`, `--bg-panel`, `--bg-elevated`, solid `--bg-stage`), no glowing gradients or competing saturated accent pills.
  - Reserve muted green (`--accent-run`) solely for the primary **Ejecutar / Run & Trace** CTA; neutral high-contrast Play button.
  - Sentence-case headers, compact controls that don't truncate at `1280×800`, and 100% consistent **ES | EN** localization (`src/i18n/es.json`, `src/i18n/en.json` — never mix languages).
- **SVG Node-Graph Geometry:**
  - In `TrieVisualizer`, `TreeListVisualizer`, `StlContainerVisualizer` (Heap), `UfdsVisualizer`, and `GraphVisualizer`, always clip edges to node circle perimeters (`R`) and paint an opaque `var(--bg-panel)` backing circle behind translucent active/end circles so edge lines never bleed behind node labels.

---

## 5. Security, Limits & Caching Invariants

- **Trace Limits (`src/engines/limits.ts`, `LimitSettings.tsx`):** Per-browser persisted settings (`1–100,000` steps, default `5,000`; `1–256 MiB`, default `64 MiB`; optional `strictIntOverflow`). Completed steps must remain inspectable when a limit is hit.
- **CSP & Sandbox (`public/_headers`, `pythonTrace.worker.ts`, `tracer.py`):**
  - Keep document CSP (`/` and `/index.html`) separate from per-worker CSPs (`cppTrace.worker`, `gifExport.worker`, `pyFastTrace.worker` with `connect-src 'none'`, `pythonTrace.worker`, `sw.js`) with `connect-src 'self'` so Pyodide loads locally without loosening document policies.
  - Keep worker global locking in `pythonTrace.worker.ts` and the module allowlist + blocked builtins in `tracer.py`.
- **Service Worker (`public/sw.js`):**
  - Use **network-first** for HTML navigations (so fresh deploys never serve stale HTML referencing deleted Vite chunk hashes), and **cache-first** for immutable `/assets/` and local `./pyodide/` runtime files. Bump `APP_CACHE` if caching behavior changes.

---

## 6. Development, Verification & Git Workflow

```bash
npm ci                 # Required once after pulling 2ff45c7+ so node_modules/pyodide exists
npm run dev            # Runs prepare-python.mjs -> vite dev server
npm run typecheck      # tsc --noEmit
npm test               # Node/TS test suite including Python differential and DS ZRAM suites
npm run test:python    # CPython tracer unit tests including NumPy/Pandas serialization and sandbox
npm run test:native    # Compares C++ presets against native g++ (16 presets)
npm run build          # prepare-python.mjs -> tsc --noEmit && vite build -> dist/
npm run preview        # Local production preview on dist/
```

- **Before committing:** Always run `npm run typecheck`, `npm test`, and `npm run test:python` (plus `npm run build` when `node_modules/pyodide` is present and `npm run test:native` when modifying the C++ engine). Verify UI, worker, or header changes in a real browser.
- **Branch policy:** Apply routine changes directly to the intended existing branch (`main` or `oie-inicial`) after checking its current HEAD and preserving branch-specific features. Create a temporary integration branch only for critical changes or a substantial regression risk that requires isolated validation. Do not create redundant branches; once temporary work is merged and verified, remove the temporary branch if authorized and supported. This policy does not override the verification requirements or the requirement for user authorization before pushing.
- **Git etiquette:** Commit cleanly with clear messages and update `CHANGELOG.md` for notable changes. Do **not** run `git push` automatically unless the user asks (the remote uses interactive credentials and is shared with `DavidFB-13`).

---

## 7. Active Roadmap Status (Model Handoff)

- **Completed (Phases 0–4):** Phase 0 (`f4a5e21` C++ structs/comparators/comma), Phase 1 (`34c4b9c` Minimalist Studio UI, cursor zoom/pan `useZoomPan`, canvas 1D/2D `ArrayPointersVisualizer`), Phase 2 (`v3.4.0` Browser ZRAM `traceZram.ts`, `Uint32Array` CoW + hash-consed `ValuePoolBuilder`, 15s/30s worker TTLs & `visibilitychange` RAM reclaim), Phase 3 (`v3.5.0` Tier 1 pure-TS Python VM default + `pyFastTrace.worker` + transparent Tier 2 Pyodide fallback + 16-preset CPython parity suite), Phase 4 (`v3.6.0` Opaque-origin iframe Pyodide sandbox, SHA-256 lazy NumPy/Pandas wheels `< 25 MiB`, bounded `NdArrayValue`/`DataFrameValue` snapshots, `DataFrameVisualizer`, and 4 DS presets).

