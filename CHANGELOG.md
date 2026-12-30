# VisualMania — Version History & Evolution

## Executive Overview

**VisualMania** is a 100% client-side, interactive code visualization workbench built for Competitive Programming (CP) in **C++** and **Python 3**. Starting from a recursion-study question in regular Gemini web chats, it evolved through a 4,659-line single-file C++ React prototype into a modular Vite + React + TypeScript + Zustand + CodeMirror 6 workbench with hardened off-main-thread Web Workers, self-hosted on-demand Pyodide (`v0.27.5`) WebAssembly execution, 14 specialized visualizers, deterministic offline learning & debugging tools, PWA offline caching, a LeetCode-style low-RAM UI redesign, and Cloudflare Workers Static Assets deployment ([github.com/undht/VisualMania](https://github.com/undht/VisualMania)).

---

## Evolution Diagram

```mermaid
flowchart LR
    v01["v0.1 Origin & Concept (Gemini Chats)"] --> v10["v1.0 Monolithic Prototype (4,659-line C++ React)"]
    v10 --> v20["v2.0 Modular Workbench + Python 3 + 10 Visualizers (e6b918e)"]
    v20 --> v21["v2.1 GitHub -> Vercel -> Cloudflare Workers (2414859, 1b4a0f1)"]
    v21 --> v30["v3.0 LeetCode UI Debloat + CPU/RAM Overhaul (551efa8)"]
    v30 --> v302["v3.0.1-v3.0.2 Final Polish & Brand Wordmark (2186fe2, dd46913)"]
    v302 --> v31["v3.1 Alicante 3.0 C++ Upgrade + State & Output (7fba104)"]
    v31 --> v32["v3.2 Hardening, 14 Visualizers, Debugging & Inter Polish (81ed16b, 4045eda, 11a9d5b)"]
    v32 --> v321["v3.2.1 Self-Hosted Pyodide & Split Worker CSP (2ff45c7)"]
    v321 --> v322["v3.2.2 Auto 2D String/Char Grids & GridVisualizer Upgrade (75ecb9c)"]
    v322 --> v323["v3.2.3 C++ Struct Methods, Operator Overloads & Custom Comparators (f4a5e21)"]
    v323 --> v330["v3.3.0 Minimalist Studio UI, Unified Cursor Zoom/Pan & Canvas 1D/2D Arrays (34c4b9c)"]
    v330 --> v340["v3.4.0 Active RAM Compression (Browser ZRAM, Uint32Array ValuePool & Worker Reclaim)"]
    v340 --> v350["v3.5.0 Tier 1 Pure-TypeScript Python Engine (CP Fast Path)"]
    v350 --> v360["v3.6.0 Opaque-Origin Pyodide Sandbox, NumPy/Pandas & DataFrameVisualizer (a82e801)"]
    v360 --> v361["v3.6.1 Export Studio, Pure-TS WebM Muxer & Background Tab Rendering"]
    v361 --> v362["v3.6.2 Live Interactive Stdin for C++ & Tier 1 Python (3ff9c03, df929d6)"]
    v362 --> v370["v3.7.0 Workbench redesign, data science views and optional guide"]
    v370 --> v371["v3.7.1 Python trace accuracy, snapshot reuse and license update"]
    v371 --> v372["v3.7.2 Sandbox integrity, cancellation and OIE input limits"]
    v372 --> v380["v3.8.0 Shared editions, local judging and comparison tools"]
    v380 --> v381["v3.8.1 · C++ numeric fixes, native OIE answers and Versus stress tests"]
    v381 --> v3811["v3.8.1.1 · OIE navigation label"]
    v3811 --> v400["v4.0.0 - Structure focus, playback and GitHub Pages"]
    v400 --> v401["v4.0.1 - Stable example visualizations"]
    v401 --> v402["v4.0.2 - Common coding mistakes"]
    v402 --> v404["v4.0.4 - Interactive judge parity"]
```

---

## Version Summary Table

| Version | Date / Time (`+01:00`) | Primary Source(s) | Git Commit(s) | Key Milestone |
|---|---|---|---|---|
| **v0.1** | Pre-`2026-12-06` (exported `2026-12-07 14:49`) | Initial concept | — | Recursion call-stack visualization idea (*Python Tutor* alternative for CP graphs, recursion trees, DP & STL). |
| **v1.0** | Pre-`2026-12-06 22:29` | Uploaded monolith media_1796592622724_ad480896.ts *(user notes Google Sites era)* | — | 4,659-line single-file C++ React prototype (`schemaVersion: '1.0.0'`), 5 presets, `// @viz` directives, 3 visualizers, indigo/slate Tailwind UI. |
| **v2.0** | `2026-12-06 22:29 – 23:37` | Antigravity VisualMania Phase 1 Implementation (Pasos 1–4) | `e6b918e` | Modular 63-file Vite/TS/Zustand/CodeMirror 6 rewrite; C++ Web Worker + Python 3 (Pyodide `v0.27.5`); `TracePayload`; 10 visualizers; 26 presets; 4 didactic tools; URL share & SVG/GIF export. |
| **v2.1** | `2026-12-06 23:37 – 23:59` | Antigravity VisualMania Phase 1 Implementation | `2414859`, `1b4a0f1` | Pushed to GitHub (`undht/VisualMania`); removed GitHub Pages workflow for Vercel (`2414859`); Vercel signup blocked by verification check; deployed on **Cloudflare Workers Static Assets** (`wrangler.jsonc`, `1b4a0f1`). |
| **v3.0** | `2026-12-07 11:15 – 11:50` | UI and performance review | `551efa8` | LeetCode-style 3-tier neutral UI debloat (zero neon/dot-grid/pill clutter) + deep CPU/RAM overhaul (zero-re-render playback, HiDPI `<canvas>` visualizers, 32-element chunked CoW, transferable `ArrayBuffer`s, idle Pyodide reclaim). |
| **v3.0.1 / v3.0.2** | `2026-12-07 12:00 – 12:21` | UI and performance review | `2186fe2`, `dd46913` | Final anti-AI-slop polish (`2186fe2`: disabled code ligatures, muted CTA green, fixed `Entrada` truncation, slimmed narration/footer) + restored blue/red `VisualMania` wordmark (`dd46913`) + RAM benchmark vs. `pythontutor.org`. |
| **v3.1** | `2026-12-07 13:47 – 14:37` | Antigravity Zip File Code Brute-Forcer + alicante_visualmania_report.md | `7fba104` | Tested 20 real Olympiad `.cpp` problems (`Alicante 3.0`), lifting live execution from `2/20` to **`20/20`** (`17/17` deterministic stdout exact match vs. `g++`) and live visualization from `0/20` to **`20/20`**; added `StateConsoleVisualizer`. |
| **v3.2** | `2026-12-07 16:19 – 18:13` | [PR #1](https://github.com/undht/VisualMania/pull/1) (`DavidFB-13`) + `undht` | `a921237`, `81ed16b`, `4045eda`, `11a9d5b`, `cabbcd6` | Configurable per-browser limits & trace reliability audit; strict Worker CSP & Python allowlist sandbox; reusable warm workers; **3 new visualizers** (2D Grid, Binary Tree/Linked List, Trie — **14 total**, **32 presets**); Watch Expressions & conditional breakpoints; batch test runner; Versus visual compare; off-thread GIF + WebM export; PWA offline caching; global **Inter** typography & node-border edge clipping. |
| **v3.2.1** | `2026-12-07 19:32 – 21:23` | [Python loading fix](https://github.com/undht/VisualMania/commit/2ff45c7) (`DavidFB-13`) | `2ff45c7`, `43e994b` | VisualMania serves Pyodide `0.27.5` directly from the same origin (`prepare-python.mjs`), splits document vs. worker CSPs in `public/_headers`, and refreshes the app cache (`vm-app-v3`). |
| **v3.2.2** | `2026-12-07 19:31` *(rebased `19:38`)* | `undht` | `75ecb9c` | Auto-detects `vector<string>`, `vector<vector<char>>`, and Python `list[str]`/`list[list[str]]` character matrices as 2D grids; upgrades `GridVisualizer` (`pair<int, int>` coords, semantic fire/tree/empty/maze colors, non-destructive focus rings) and switches `public/sw.js` HTML navigations to network-first. |
| **v3.2.3** | `2026-12-08 11:18` | Antigravity (`undht`) | `f4a5e21` | Adds C++ `struct`/`class` methods, constructors, `this->field`, `operator()`/`operator<` overloads, custom `priority_queue`/`sort` functor comparators, comma expressions (`u--, v--;`), and expanded `GraphVisualizer` struct edge fallbacks. |
| **v3.3.0** | `2026-12-08 12:00` | Antigravity (`undht`) | `34c4b9c` | Phase 1: Minimalist Low-RAM Studio UI (2-pane layout + single-mounted tabbed `WorkbenchDrawer`), NotebookLM-style cursor-centered mouse-wheel zoom & drag-pan across visualizers (`useZoomPan`), HiDPI `<canvas>` 1D/2D `ArrayPointersVisualizer`, trimmed font weights & lazy CodeMirror chunks. |
| **v3.4.0** | `2026-12-08 12:30` | Antigravity (`undht`) | — | Phase 2: Browser ZRAM (`CompressionStream('deflate-raw')` 256-step cold paging + typed-array O(1) metadata), `Uint32Array` CoW array chunks + bounded structural hash-consing in `ValuePoolBuilder`, tightened worker TTLs (`15s`/`30s`), `visibilitychange` memory reclaim, and ZRAM status inside `LimitSettings`. |
| **v3.5.0** | `2026-12-08 13:01 – 15:55` (commit timestamps) | GitHub commit history | `0ce9aca` (WIP), `a82e801` | Phase 3: Pure-TypeScript Python VM, networkless worker, automatic Pyodide fallback, and 16-preset CPython differential parity suite. |
| **v3.6.0** | `2026-12-08 15:55` (commit timestamp) | GitHub commit history | `a82e801` | Phase 4: Opaque-origin Pyodide sandbox, lazy verified NumPy/Pandas wheels, bounded data science trace model, `DataFrameVisualizer`, and 4 offline DS presets. |
| **v3.6.1** | 2026-12-08 | Git history | 4faa888 | Export Studio and background rendering |
| **v3.6.2** | 2026-12-08 | Git history | 3ff9c03, df929d6 | Interactive standard input |
| **v3.7.0** | 2026-12-09 | Git history | f734b3d, 37c5e31 | Workbench redesign, tensor browsing, Pyodide fixes and optional guide |
| **v3.7.1** | 2026-12-09 | Git history | 77c90b0, ebc2934 | Python trace accuracy, snapshot reuse and license update |
| **v3.7.2** | 2026-12-11 | Git history | 76e90d0, 782823d, e13cd2d, e7b3977 | Pyodide integrity checks, worker cancellation and OIE input limits |
| **v3.8.0** | 2026-12-11 | Git history | c1c4008, 05d7e3f, fa9d48a, fdf617d | Shared builds, OIE judge and drafts, counterexamples, memory and variable views, run history and Versus experiments |
| **v3.8.1** | 2026-12-12 | Git history | [2567122](https://github.com/undht/VisualMania/commit/2567122383ea64840f39de49ce46cba80756ae65) | C++ signed and unsigned comparisons, decimal rounding, 4,888 native OIE cases and reproducible Versus searches |
| **v3.8.1.1** | 2026-12-12 | OIE toolbar | [cd714ad](https://github.com/undht/VisualMania/commit/cd714adf8352b9c6b73e466bb02b113bfeec51b2) | Rename the link to the general edition |
| **v4.0.0** | 2026-12-13 | Workbench and GitHub Pages | [Integration](https://github.com/undht/VisualMania/commit/ba32710d15b8d928756cd4e0bf1a35854a69727d) | Focus and pin structures, inspect data schemas, synchronize playback and publish both editions together |
| **v4.0.1** | 2026-12-16 | Example visualizations | Standard and OIE | Keep annotated structures visible during helper updates and show state before they exist |
| **v4.0.2** | 2026-12-16 | Common coding mistakes | Standard and OIE | Clarify code warnings and improve C++ checks for assignments, initialization and stalled loops |
| **v4.0.3** | 2026-12-29 | Python interactive stdin | Standard | Preserve live input requests and EOF behavior when Python runs through Pyodide |
| **v4.0.4** | 2026-12-30 | Interactive judge visualizations | Standard and OIE | Fix flushed C++/Python judge queries, live stdin verdict separation, directive validation and secret editing |

---

## Detailed Version-by-Version Changelog

### v0.1 — Origin Spark & Niche Validation (Gemini Web Chats)

- **Recursion Study Spark — Técnicas Avanzadas Recursividad**
  - While practicing pure-recursion Competitive Programming C++ problems (*Troll encadenado*, *Pintando fractales*, *Móviles*, *Helados de cucurucho*, *Anélidos* `printan`, and *Viajando con el abuelo* Problema 548), you asked Gemini to simulate a **Python Tutor-style step-by-step call stack visualization** showing `esPosible` recursion frame stacking (descent) and return propagation (ascent) without revealing the solution code.
- **Concept Validation — CP Code Visualizer**
  - You pitched the core problem statement: existing tools like *Python Tutor* excel at Python stack frames and raw heap variables, but cannot semantically visualize graphs, recursion trees, DP states, or competitive programming idioms.
  - Gemini benchmarked existing tools (**VisuAlgo**, **RecurSee**, **PyVisualizer**, **Algorithm Visualizer**) and confirmed the gap for *"paste arbitrary CP code in C++/Python and get semantic CP visualizations."*
  - Established the original blueprint features later built into VisualMania:
    - Auto-inference + explicit comment annotations (e.g. `@viz`) for `graph`, `dp`, and `pointers`.
    - Recursion + memoization DAGs (`base_case` / cache hits) and 1D/2D DP tables.
    - Classic CP idioms: two pointers / sliding windows, monotonic stacks/queues, binary search predicates (`T T T F F`), bitmasks, segment tree indexing (`2*idx`, `2*idx+1`).
    - C++ CP ergonomics (`#include <bits/stdc++.h>`, structs, STL containers).

---

### v1.0 — Pre-Antigravity Monolithic Prototype

- **Artifact:** media_1796592622724_ad480896.ts (`4,659` lines, uploaded `2026-12-06 22:30 +01:00`; `schemaVersion: '1.0.0'`, `document.title = 'VisualMania'`).
- **Architecture & Capabilities:**
  - Single-file React/TypeScript application running C++ tracing (`CppParser`) synchronously in the main browser thread (**no Python support**, **no Web Workers**, **no lazy code splitting**).
  - Contained **5 built-in C++ presets** (`fib_memo`, `sliding_window`, `binary_search`, `monotonic_stack`, `stl_showcase`).
  - Implemented `parseVizDirectives` for `// @viz` comments (`recursion`, `graph`, `array`, `pointers`, `bsearch`, `bars`, `dp`, `segtree`, `ufds`, `stl`).
  - Included **3 core visualizers** (`RecursionTreeVisualizer`, `ArrayAndPointersVisualizer`, `StlContainerVisualizer`) plus `VariableInspector`, `ResizeHandle`, `FullSizeButton`, and inline Lucide-style SVG icons (`SvgIcon`).
  - Used standard AI-generated Tailwind dashboard styling (`bg-indigo-600`, `border-slate-700/80`, `shadow-sm`, `rounded-md`).
- **Hosting Context:** Remembered by you as the early Google Sites era prior to moving development into Antigravity and Cloudflare *(not independently documented inside the exported PDFs or `.ts` file metadata)*.

---

### v2.0 — Modular Workbench, Dual C++ & Python 3, 10 Visualizers & Didactic Tools

- **Date/Time:** `2026-12-06 22:29 – 23:37 +01:00`
- **Source:** Antigravity VisualMania Phase 1 Implementation
- **Git Commit:** `e6b918eb6f0ff69bc02a2ce49a22b2e144f67501` — *"Initial VisualMania release"* (`63 files changed, 19,593 insertions(+)`)

Built sequentially across four specification phases (*Pasos 1–4*) plus an intermediate performance optimization pass:

1. **Paso 1 — Modular Vite Architecture & C++ Web Worker** (`22:29 – 22:43 +01:00`)
   - Migrated the 4,659-line monolith into Vite 6 + React 18 + strict TypeScript + Tailwind CSS 3 + Zustand 5.
   - Replaced Monaco with **CodeMirror 6** (`@codemirror/lang-cpp`), cutting editor RAM/CPU overhead by ~90%, with clickable breakpoints, active/next-line highlights, inline lint squiggles, variable hover tooltips, and `Todo / Active Function / Progressive` display modes (`Todo` by default).
   - Unified tracing on `TracePayload` (`v2.0.0`) with Copy-on-Write `valuePool`, full keyframes every 32 steps + `StepStateDiff` deltas, `Precision Dev Workbench` dark/light themes, transparent `VM` SVG favicon (`public/favicon.svg`), live `ES | EN` localization (`es.json`, `en.json`), `localStorage` persistence, and an off-main-thread C++ Web Worker (`cppTrace.worker.ts`) with zero `COOP`/`COEP` header requirements.
   - Added initial GitHub Pages workflow (`.github/workflows/deploy.yml`).

2. **Paso 2 — On-Demand Python 3 Engine (Pyodide WebAssembly)** (`22:45 – 22:53 +01:00`)
   - Added real CPython 3 (`Pyodide v0.27.5` loaded strictly on demand from `cdn.jsdelivr.net`) inside `pythonTrace.worker.ts` using `sys.settrace` (`pyTracerScript.ts`), capturing `list` (1D/2D), `dict`, `set`, `collections.deque`, `heapq`, `tuple`, classes, recursion/memoization, `input()`, and `print()`.
   - Zero RAM/download cost while working in C++; lazy-loaded `codemirror-python` grammar, `C++ | Python` selector, independent language drafts, and initial Python presets.

3. **Paso 2.5 — Rust/WASM Architecture Review & 5 Targeted RAM/CPU Optimizations** (`22:54 – 23:02 +01:00`)
   - Evaluated rewriting VisualMania in Rust/WASM and rejected it for 20–3,000-step didactic traces because Rust WASM adds JS/DOM bridge overhead, duplicates JS+WASM runtimes alongside CodeMirror 6, and retains linear WASM heap.
   - Implemented 5 targeted TypeScript optimizations instead: single-buffer `fullStdout` + per-step `stdoutLen` (eliminated `stdoutSoFar` duplication), removed double `snapshot_vars()` in Python `emit_post_line`, persistent C++ worker + 3-minute (`180000 ms`) idle Pyodide worker termination, `requestAnimationFrame`-throttled timeline scrubbing, and `O(1)` `resolveStepState` fast-path + memoized breakpoints.

4. **Paso 3 — Phase 2 Lazy-Loaded Visualizers** (`23:02 – 23:11 +01:00`)
   - Added 4 code-split visualizers via `React.lazy`: `GraphVisualizer.tsx` (BFS/DFS/Dijkstra/Kruskal/TopoSort), `DpTableVisualizer.tsx` (2D matrices + transition arrows + optimal path), `SegmentTreeVisualizer.tsx` (`4*N` Segment Trees with lazy tags + Fenwick BIT), and `UfdsVisualizer.tsx` (Disjoint-Set Union forest & path compression).

5. **Paso 4 — Phase 3 Visualizers, Offline Didactic Tools & Pro CP Workflow** (`23:12 – 23:23 +01:00`)
   - Added 3 more lazy visualizers: `BitmaskVisualizer.tsx` (`MSB -> LSB`, changed-bit XOR diff, popcount, subset view), `InteractiveJudgeVisualizer.tsx` (deterministic `? x` / `! x` protocol + `flush`/`endl` check), and `MathSieveVisualizer.tsx` (Sieve of Eratosthenes grid, modular clock, constructive arrays) — bringing the workbench to **10 visualizers** and **26 presets** (`13 C++ + 13 Python`).
   - Added 4 zero-AI deterministic didactic tools: `cpTraps.ts` (5 classic CP bug checks), `opsProfiler.ts` (`Uint32Array` prefix sums for `O(1)` complexity/op counts), `PredictOverlay.tsx`, and `VersusWorkbench.tsx` (side-by-side comparison with synced scrubber).
   - Added multi-test-case `StdinPanel.tsx` + `testCaseGen.ts`, `lz-string` `#vm=...` URL sharing (`urlShare.ts`), and pure-TypeScript `.svg` + animated GIF89a/LZW `.gif` export (`exportVisualizer.ts`).

---

### v2.1 — Public Hosting Migration: GitHub -> Vercel Attempt -> Cloudflare Workers

- **Date/Time:** `2026-12-06 23:37 – 23:59 +01:00`
- **Source:** Antigravity VisualMania Phase 1 Implementation
- **Git Commits:**
  - `24148596b94155df814f861f34fc5f74da716859` (`23:45:05 +01:00`) — *"Remove GitHub Pages workflow (using Vercel)"* (`1 file, 50 deletions(-)`)
  - `1b4a0f1a37372351c88ba5f0a32142b2e39b7173` (`23:59:02 +01:00`) — *"Add Cloudflare Worker static assets config"* ([wrangler.jsonc](./wrangler.jsonc), `7 insertions(+)`)
- **Details:**
  - Pushed initial release `e6b918e` to `https://github.com/undht/VisualMania`.
  - GitHub Actions built the 312 KB bundle, but failed at deploy because GitHub Pages was not enabled in repository settings; removed `.github/workflows/deploy.yml` in `2414859` to deploy on Vercel instead.
  - Vercel blocked login/onboarding with an automated account verification prompt (`vercel.com/accountrecovery`).
  - Switched hosting to **Cloudflare Workers Static Assets**: committed [wrangler.jsonc](./wrangler.jsonc) (`"name": "visualmania"`, `"compatibility_date": "2026-12-06"`, `"assets": { "directory": "./dist" }`) in `1b4a0f1` and configured Cloudflare CI/CD (`npm run build` -> `npx wrangler deploy`).

---

### v3.0 — LeetCode-Style "Anti-AI-Slop" Redesign & Deep CPU/RAM Overhaul

- **Date/Time:** `2026-12-07 11:15 – 11:50 +01:00`
- **Source:** Antigravity VisualMania Phase 1 Implementation
- **Git Commit:** `551efa8deb4318482e9559f2c58e2717bf3279cb` — *"Apply LeetCode-style card UI and CPU/RAM optimizations"* (`37 files changed, 2,844 insertions(+), 1,480 deletions(-)`)

After discussing VisualMania's 100% client-side execution model (`11:15–11:26`), you brought a screenshot and architecture description into Gemini to remove "AI-generated" UI traits and eliminate hidden browser CPU/RAM bottlenecks:

- **LeetCode-Style Card UI (Zero Performance Cost):**
  - Replaced pure-black hairline grids and radial dot backgrounds (`.viz-dot-grid`) with a 3-tier neutral card surface hierarchy (`#0F0F0F` outer gutter, `#1A1A1C` `8px` cards, `#222226` `36px` headers, `#141416` solid stage; light mode `--bg-stage: #FAFAFB`).
  - Eliminated 9 competing saturated-blue controls and 1px bordered boxes in favor of `#2A2A2E` active pills, borderless ghost toolbar buttons, muted green (`#22A354`) reserved for the primary **Ejecutar / Run & Trace** CTA, neutral high-contrast **Play**, sentence-case headers with crisp 14px icons, relocated **Focus Mode** into the Variable Inspector header, collapsed the ops profiler into a `NarrationBar` pill (displaying Big-O only after `stepIndex >= 6`), and unified mixed ES/EN localization strings.
- **CPU & RAM Optimization Pipeline:**
  - **Zero React reconciliation on playback hot path:** Unsubscribed `App`, `TopBar`, `TimelineBar`, and `CodeEditorPanel` (`full` mode) from `stepIndex`, driving CodeMirror line highlights (`setExecLinesEffect`) and compositor-only scrubber `transform` updates imperatively via `useWorkbenchStore.subscribe()`.
  - **HiDPI `<canvas>` 2D visualizers:** Converted `DpTableVisualizer`, `MathSieveVisualizer`, and `RecursionTreeVisualizer` from high-node React SVGs to `devicePixelRatio`-scaled `<canvas>` elements with on-demand `.svg` generation and direct canvas pixel GIF capture (holding page DOM counts to `367–523` elements `< 800`).
  - **Engine & memory bounds:** Added 32-element chunked CoW arrays (`7/8` chunks shared per mutation on large arrays), upgraded `stepCache` to a 24-entry LRU, packed `opsProfile` + `stepMeta` into zero-copy transferable `ArrayBuffer`s in C++ and UTF-8 bytes in Python, tightened Pyodide worker termination (`3s` after switching back to C++ / `120s` idle), added `400ms` debounced `localStorage` persistence, and windowed large DOM panels (`StdoutPanel` 500 lines / 24 KB, `VariableInspector` 50 rows, `ArrayPointersVisualizer` 80 elements).

---

### v3.0.1 & v3.0.2 — Final UI Polish, Colored Brand Wordmark & RAM Benchmark

- **Date/Time:** `2026-12-07 12:00 – 12:21 +01:00`
- **Source:** Antigravity VisualMania Phase 1 Implementation
- **Git Commits:**
  - `2186fe2b7cf9fb1a3593b7ceadac80fb359e560e` (`12:05:58 +01:00`) — *"Polish brand mark, disable code ligatures, and streamline headers/footer"* (`9 files changed, 98 insertions(+), 55 deletions(-)`)
  - `dd469132b602c95c27507ccf7a01323db5668b18` (`12:12:42 +01:00`) — *"Restore VisualMania colored wordmark without header graph icon"* ([TopBar.tsx](./src/components/TopBar.tsx), `25 insertions/deletions`)
- **Details:**
  - Gemini reviewed the v3.0 screenshot (*"Honestly, no—it no longer looks like AI slop"*) and flagged 5 remaining micro-details, all fixed in `2186fe2`: disabled font ligatures (`font-variant-ligatures: none` so `!=` and `==` do not merge), muted `--accent-run` (`#249650` dark / `#1E8E49` light), fixed `Entr...` header truncation in `StdinPanel` (`0/19` + compact shuffle generator button), slimmed `NarrationBar` to `32px` while moving `Paso X / N` imperatively into `TimelineBar`, moved shortcut hints into button tooltips, and temporarily tested a 3-node SVG logo icon.
  - In `dd46913`, at your request, removed the header graph icon and restored the standalone blue (`#3B82F6`) + red (`#F67070`) **`VisualMania`** wordmark while keeping the `VM` browser tab favicon.
  - **RAM Benchmark vs. `pythontutor.org` (`12:21 +01:00`):** On the Fibonacci single-test-case benchmark, VisualMania in C++ consumed **45–50 MB** vs. Python Tutor's **60–65 MB** (`10–15 MB` lower); in Python, VisualMania used **~108 MB** vs. Python Tutor's **49.3 MB** because VisualMania executes real CPython in-browser via Pyodide WASM (`~55–60 MB` reclaimed automatically after switching to C++ or idle timeout) rather than on a remote server.

---

### v3.1 — Alicante 3.0 Olympiad Audit, C++ Engine Compatibility Upgrade & `StateConsoleVisualizer`

- **Date/Time:** `2026-12-07 13:47 – 14:37 +01:00`
- **Sources:**
  - Antigravity Zip File Code Brute-Forcer
  - Full Verification Matrix: alicante_visualmania_report.md
- **Git Commit:** `7fba104ac8c6d22788c0cbdf90567eefa8dcbed6` (`14:37:16 +01:00`) — *"Upgrade C++ engine and add State & Output visualizer"* (`11 files changed, 1,488 insertions(+), 253 deletions(-)`)
- **Problem Identified:** Testing all 20 real student/Olympiad `.cpp` programs from Alicante 3.0 (`I`–`VI Olimpiada`) against VisualMania and native `g++ -std=c++17` showed that initially only **`2 / 20`** programs executed (`Binary_Search.cpp`, `Kengurus.cpp`) and **`0 / 20`** produced a visual representation on the website.
- **Engine & Visualizer Upgrades Implemented:**
  - **Lexer & AST (`lexer.ts`, `ast.ts`):** Added `size_t`, fixed-width integer types (`int32_t`, `int64_t`, `uint32_t`, `uint64_t`, `ptrdiff_t`), `<sstream>` types (`stringstream`, `istringstream`, `ostringstream`), `<random>` types (`random_device`, `mt19937`, `mt19937_64`, `uniform_int_distribution`, `uniform_real_distribution`), and `arraySizes` on `DeclaratorItem` for multi-dimensional C-style arrays.
  - **Parser (`parser.ts`):** Guarded `parseUnary()` and operator/punctuation checks with strict token-type checks so string/char literals like `"*"` are not misparsed as operators; added multi-dimensional `[size1][size2]` declarator parsing and guarded `isTypeStart()`.
  - **Tracer (`tracer.ts`, `traceClient.ts`):** Raised default `maxSteps` to `5000`; normalized `\r\n` stdin; added `cin.ignore()`, `cin.eof()`, `cin.fail()`, `cin.good()`, `cin.clear()`, `cin.peek()`, and `getline()`; implemented `stringstream` (`>>`, `<<`, `.str()`, `.clear()`, `.eof()`), `setw()` output formatting, `string(count, char)` constructor & `insert`/`begin`/`end`/`rbegin`/`rend`/`find`/`clear`, `array::rbegin`/`rend`, `set::begin`/`end`/`clear`, `reverse()`, `sort()` with reverse iterators, `count()`, `tolower`/`toupper`/char helpers, deterministic `<random>` + `srand`/`rand`/`time` + `shuffle()`, and `NULL`/`nullptr`. Fixed nested `map`/`set`/primitive brace initialization (`coerceInitList`), typed `map[missingKey]` default insertion, `char` ASCII arithmetic, block/loop variable shadowing restoration, and range-for reference writeback. Added Spanish sieve detection (`primos`/`criba` -> `math_sieve`).
  - **Visualizers & UI (`StateConsoleVisualizer.tsx`, `ArrayPointersVisualizer.tsx`, `VisualizerStage.tsx`, `App.tsx`, `en.json`, `es.json`):** Added the lazy-loaded **State & Output** (*Estado y Salida*, 11th visualizer) with live variable cards, automatic binary-search range bar (`bajo`/`media`/`alto` & `lo`/`mid`/`hi`), and monospace ASCII/console output; upgraded `ArrayPointersVisualizer` with flexible cell widths, string character-array rendering, 2D column headers, and semantic 2D `char` grid styling (`#`/`x`/`o`/`-`).
- **Verification Results:**
  - `npm run build` (`tsc --noEmit && vite build`): **Pass** (0 errors).
  - Built-in C++ presets: **`13 / 13`** pass (`status = ok`, all visualizers active).
  - Alicante 3.0 in VisualMania (`http://127.0.0.1:5173/`): **`20 / 20`** run with `status = ok` (0 compile/runtime/step-limit/console errors), **`17 / 17`** deterministic programs match `g++ -std=c++17` stdout byte-for-byte, and **`20 / 20`** render live visualizations.

---

### v3.2 — Reliability Audit, Security Hardening, 14 Visualizers, Pro Debugging & Inter Polish

- **Date/Time:** `2026-12-07 16:19 – 18:13 +01:00`
- **Sources:**
  - [PR #1](https://github.com/undht/VisualMania/pull/1) (`codex/visualmania-reliability`, `DavidFB-13`)
  - Antigravity VisualMania Phase 1 Implementation (`undht`)
- **Git Commits:**
  - `a92123747eea6b93cfadd115eb41753d513ff33d` (`16:19:36 +01:00`, `DavidFB-13`) — *"Add per-browser trace budgets and fix execution, sharing and visualization errors"* (`43 files changed, 1,164 insertions(+), 888 deletions(-)`)
  - `320b437d7b9fc83a354f5c44a9cd89b54fd9e0ad` (`16:24:09 +01:00`, `DavidFB-13`) — *"Document execution limits and audit fixes in the changelog"*
  - `81ed16b21d2aa1c3107210935fcdc1f0275b5d70` (`16:28:27 +01:00`, `David`) — *"Merge pull request #1 from undht/codex/visualmania-reliability"*
  - `4045eda86ac93512ee0492ed4e468b425716098a` (`17:53:50 +01:00`, `undht`) — *"Harden security, optimize tracing/workers, polish UX, and add CP visualizers & debugging features"* (`53 files changed, 5,143 insertions(+), 728 deletions(-)`)
  - `11a9d5bc2d254837bbab7600ad776c864ea7ed50` (`18:03:18 +01:00`, `undht`) — *"Switch UI and visualizers to Inter font and clip Trie/Tree/Graph edges to node perimeters"* (`17 files changed, 127 insertions(+), 73 deletions(-)`)
  - `cabbcd66648d8ac05e73b0d6845eefe4f85b7d26` (`18:13:16 +01:00`, `undht`) — *"Document v3.2 release in CHANGELOG.md"*

1. **Reliability Audit & Configurable Trace Budgets (`a921237`, `320b437`, merged in `81ed16b` — `DavidFB-13`)**
   - **Execution limits:** Added the per-browser **Limits** dialog (`LimitSettings.tsx`, `limits.ts`) defaulting to `5,000` steps and `64 MiB` of estimated trace storage (configurable across `1–100,000` steps and `1–256 MiB`); completed steps stay inspectable when a limit is hit.
   - **Sharing & cancellation safety:** Shared `#vm=...` links now open in a temporary preview without auto-running or overwriting the user's saved draft, with a one-click return button; cancelled requests can no longer overwrite newer trace results.
   - **Trace accuracy & inspector fixes:** Fixed C++ block scoping, large integer operations, boolean output (`boolalpha`), and modulo-by-zero handling; fixed deleted variables, Unicode offsets, and arbitrary-precision Python integers in the inspector; replaced single-run Big-O guesses with observed event counts; added manual navigation for long arrays, improved wide bitmasks and graph edge handling, escaped SVG labels, restored step selection on GIF export failure, extracted `src/engines/python/tracer.py`, and added GitHub Actions CI (`.github/workflows/ci.yml`).

2. **Security Hardening, Worker Architecture & C++ Engine Expansions (`4045eda` — `undht`)**
   - **Defense-in-depth headers & sandboxing:** Hardened `public/_headers` with dedicated per-worker `Content-Security-Policy` rules (`cppTrace.worker`, `gifExport.worker`, `pythonTrace.worker`, `sw.js`), `Referrer-Policy: no-referrer`, and `Permissions-Policy`. Locked worker globals in `pythonTrace.worker.ts` before user code execution and enforced an import allowlist, blocked dangerous builtins, and recursion/memory guards inside `src/engines/python/tracer.py`.
   - **Warm reusable workers & memory efficiency:** Upgraded `traceClient.ts` to per-workbench reusable warm C++ and Pyodide workers with automatic idle TTL termination (fast `<50 ms` warm re-runs while reclaiming RAM automatically when idle or returning to C++), added zero-allocation `estimateBytes` tracking (`limits.ts`), migrated step caches to `WeakMap`-keyed per-trace maps (`traceHelpers.ts`), and wrapped panels/Versus in `ErrorBoundary.tsx`.
   - **C++ language & integer semantics:** Added an optional **Strict 32/64-bit integer overflow wrap** mode in `LimitSettings` (`strictIntOverflow`) plus a 256-bit BigInt precision guard (`integers.ts`), and expanded lexer/parser/tracer support for scientific literals, digit separators (`1'000'000`), macros, C++ casts, and lambdas.

3. **3 New CP Visualizers, Pro Debugging, Export & Offline PWA (`4045eda` — `undht`)**
   - **14 visualizers & 32 presets (`16 C++ + 16 Python`):** Added 3 lazy-loaded visualizers (`GridVisualizer.tsx` for 2D grid BFS/DFS, `TreeListVisualizer.tsx` for Binary Trees & Linked Lists, and `TrieVisualizer.tsx` for Prefix Trees / *Árbol de Prefijos*) with `@viz` directives and 6 matching presets (`grid_bfs`, `binary_tree`, `trie_words` in C++ and Python).
   - **Debugging & test workflow:** Added **Watch Expressions** (`src/analysis/watchEval.ts` inside `VariableInspector.tsx`), **Conditional Breakpoints** (`TimelineBar.tsx`), data watchpoints, a **Multi-Test-Case Batch Runner** (`runAllTestCases`) with expected-vs-actual diff output in `StdinPanel.tsx`, and a stale-trace re-run badge in `NarrationBar.tsx`.
   - **Versus, exports & PWA:** Upgraded `VersusWorkbench.tsx` with side-by-side `Visual | Code` tabs (`MiniTraceVisual`) and synchronized scrubbing; offloaded GIF encoding to `src/workers/gifExport.worker.ts` and added **WebM** video export (`exportActiveVisualizerWebm`); added accessible ARIA roles/labels and offline **PWA** support (`public/manifest.webmanifest` + `public/sw.js`).

4. **Inter Typography & Node-Perimeter Edge Clipping (`11a9d5b` — `undht`)**
   - **Unified Inter typography:** Replaced `IBM Plex Sans` and non-editor monospace UI labels with **Inter** across all UI surfaces, panels, SVG/Canvas visualizers, and exports while preserving **JetBrains Mono** (`font-code` / `.cm-workbench-host`, ligatures disabled) strictly for code editors.
   - **Clean node-border edges:** Clipped SVG edges to node circle radii and added opaque `var(--bg-panel)` backing circles behind translucent active/end-of-word nodes across `TrieVisualizer`, `TreeListVisualizer`, `StlContainerVisualizer` (Heap), `UfdsVisualizer`, and `GraphVisualizer` so edges terminate cleanly on circle perimeters without bleeding behind node labels.
   - **Compact batch runner button:** Turned the `StdinPanel` batch Run All button into an icon-only `▶` button with tooltip so it never truncates when multiple test tabs are open.

- **Verification Results:**
  - `npm run build` (`tsc --noEmit && vite build`): **Pass** (0 errors).
  - `npm test`: **`55 / 55`** pass; `npm run test:python`: **`9 / 9`** pass; `npm run test:native` (vs. `g++`): **`16 / 16`** pass.

---

### v3.2.1 — Python Loading Fix (Self-Hosted Pyodide & Split Worker CSP)

- **Date/Time:** `2026-12-07 19:32 – 21:23 +01:00`
- **Contributor:** `DavidFB-13`
- **Git Commits:**
  - [`2ff45c7f4fa0813f2f23c31d644d4fcd4fbb6093`](https://github.com/undht/VisualMania/commit/2ff45c7) (`19:32:00 +01:00`) — *"Serve Python locally, separate worker CSP and refresh the app cache"* (`12 files changed, 78 insertions(+), 22 deletions(-)`)
  - [`43e994bc59724f7f372607234738d1147ffd21a9`](https://github.com/undht/VisualMania/commit/43e994b) (`21:23:25 +01:00`) — *"Document the v3.2.1 Python loading fix"*
- **Details:**
  - Fixed Python startup failures when the browser could not import Pyodide from jsDelivr by adding `"pyodide": "0.27.5"` to `package.json` and `prepare-python.mjs` (`predev` / `prebuild` copying `pyodide.mjs`, `pyodide.asm.js`, `pyodide.asm.wasm`, `pyodide-lock.json`, and `python_stdlib.zip` into gitignored `public/pyodide/`).
  - Updated `traceClient.ts` and `pythonTrace.worker.ts` to load Pyodide on demand from the same origin (`new URL('pyodide/', document.baseURI).href`), and updated `README.md` and `es.json` / `en.json` status copy.
  - Separated document CSP (`/` and `/index.html`) from per-worker CSPs in `public/_headers` with `connect-src 'self'` so the Python worker can initialize WebAssembly without weakening the document policy.
  - Refreshed `public/sw.js` (`vm-app-v3`) to cache the local `./pyodide/` runtime for subsequent runs.

---

### v3.2.2 — Automatic 2D String/Char Grid Detection & `GridVisualizer` Upgrade

- **Date/Time:** `2026-12-07 19:31 +01:00` *(rebased onto `2ff45c7` at `19:38 +01:00`)*
- **Source:** Antigravity VisualMania Phase 1 Implementation (`undht`)
- **Git Commit:** [`75ecb9c087b3b25343282d4441e95931e11f1a25`](https://github.com/undht/VisualMania/commit/75ecb9c) — *"Auto-detect string/char matrices as 2D grids and upgrade GridVisualizer"* (`8 files changed, 509 insertions(+), 63 deletions(-)`)
- **Details:**
  - **Automatic 2D character grid detection (`views.ts`, `tracer.ts`, `tracer.py`):** Auto-detects 2D character grids stored as `vector<string>`, `string[N]`, `vector<vector<char>>`, `char[N][M]`, and Python `list[str]` / `list[list[str]]` (both named grids like `tablero`, `bosque`, `mapa`, `grid`, `maze`, `board` and unnamed rectangular grids mutated at `[r][c]` or using grid alphabets) as `grid_maze`, while preserving ordinary word lists (`words`) as 1D arrays and numeric 2D `grid` matrices as DP tables.
  - **Upgraded `GridVisualizer.tsx` (verified on Olympiad problem *Incendio Forestal*):** Added `pair<int, int>` / 2-tuple coordinate tracking (`x`, `y`, `cur`, `next`, etc.) alongside scalar `(r, c)` / `(i, j)`, context-aware fire (`F`) / tree (`T`) / empty (`E`) / maze cell styling, non-destructive focus and mutation rings (blue active, dashed yellow neighbor, amber mutation), partial row-input rendering, and matching SVG export.
  - **Network-first HTML caching (`public/sw.js`):** Switched HTML navigations to network-first (keeping cache-first for immutable `/assets/` and local `./pyodide/`) so fresh deploys never serve stale HTML referencing deleted chunk hashes.
- **Verification Results:**
  - `npm run typecheck`: **Pass**; `npm test`: **`56 / 56`** pass; `npm run test:python`: **`10 / 10`** pass.
  - Live browser verification confirmed 2D character grid rendering for `vector<string> tablero` (*Incendio Forestal* BFS) with zero console/page errors.

---

### v3.2.3 — C++ Struct Methods, Operator Overloading, Custom Comparators & Comma Operator

- **Date/Time:** `2026-12-08 11:18 +01:00`
- **Source:** Antigravity (`undht`)
- **Details:**
  - **Lexer & AST (`lexer.ts`, `ast.ts`):** Added `operator`, `class`, `public`, `private`, `protected`, `static`, `inline`, `explicit`, and `this` keywords, plus `StructMethodDecl` and `methods` on `StructDecl`.
  - **Parser (`parser.ts`):** Added `parseParamList()`, full `struct`/`class` member parsing (constructors with member initializer lists, `operator()` / `operator<` / comparison & arithmetic operator overloads, member methods, access labels, and early type registration for self-referential method parameters like `const Node &a`), local `struct`/`class` statements, `->` postfix member/method access, and `parseCommaExpression()` in full-expression contexts (`u--, v--;`, `for` clauses, conditionals, returns, and parenthesized expressions).
  - **Tracer (`tracer.ts`):** Added `callStructMethod` / `callStructCtor` execution with `this->field` / `this->method()` resolution, `extractTemplateArgs()` + `extractHeapComparator()` for `priority_queue<T, Container, Comparator>` custom struct functors, `struct` `operator<` fallback in `compareVids` (used by default `priority_queue`, `sort`, `set`/`map`, `min`/`max`, and `BinaryExpr`), `sort(..., Comparator())` functor support, struct field coercion in `coerceInitList` and `emplace`/`emplace_back`, and `const` range-for writeback skipping.
  - **Visualizer (`GraphVisualizer.tsx`):** Expanded adjacency-list `struct` edge fallbacks (`v`/`to`/`node`/`dest`/`vertex`/`first` and `w`/`weight`/`cost`/`dist`/`d`/`second`).
- **Verification Results:**
  - `npm run typecheck`, `npm test` (**`57 / 57`**, including verbatim weighted Dijkstra with `priority_queue<Node, vector<Node>, Comparator>` and `u--, v--;` cross-checked against native `g++ -std=c++17`), `npm run test:python` (**`10 / 10`**), `npm run test:native` (**`16 / 16`** presets vs. `g++`), and `npm run build` (**Pass**).

---

### v3.3.0 — Phase 1: Minimalist Studio UI, Unified Cursor Zoom/Pan & Canvas 1D/2D Arrays

- **Date/Time:** `2026-12-08 12:00 +01:00`
- **Source:** Antigravity (`undht`)
- **Details:**
  - **Shared Cursor-Centered Zoom & Drag-Pan (`src/visualizers/useZoomPan.ts`, `ZoomControls.tsx`):** Added zero-dependency `useZoomPan()` hook (`wheel` cursor-pinned scaling, pointer drag-panning, two-finger touch pinch zoom, double-click reset, imperative `100%` readout ref updates with zero per-gesture React re-renders) + `createSvgViewBoxMapper()` / `getSvgViewBoxScale()`, wired across `ArrayPointersVisualizer`, `DpTableVisualizer`, `GridVisualizer`, `MathSieveVisualizer`, `RecursionTreeVisualizer`, `GraphVisualizer` (with 1:1 zoomed node dragging via `data-no-pan="true"`), `TreeListVisualizer`, `TrieVisualizer`, `UfdsVisualizer`, `SegmentTreeVisualizer`, and `StlContainerVisualizer` (`ZoomableSurface`). Also displays custom `priority_queue` comparator names (e.g. `Comparator`) in `StlContainerVisualizer`.
  - **HiDPI `<canvas>` 1D/2D `ArrayPointersVisualizer`:** Upgraded 1D cell/bar/binary-search arrays (`2,000` windowed elements) and 2D matrices (`128×128`) from individual DOM nodes to viewport-culled HiDPI `<canvas>` rendering with imperative `useWorkbenchStore.subscribe()`, zero-re-render hover `[idx] = value` inspection pill, and standalone SVG export.
  - **Minimalist Low-RAM Studio UI (`WorkbenchDrawer.tsx`, `VisualizerStage.tsx`, `App.tsx`, `StdinPanel.tsx`, `StdoutPanel.tsx`, `VariableInspector.tsx`):** Consolidated the 4 side/bottom panels into a collapsible, single-mounted tabbed bottom drawer (`Variables | Entrada/Testcase | Salida/Output | Observar/Watch`) with imperative stdout activity dot and dedicated `WatchPanel`, dedicating the entire right Workbench column 100% to visualizers.
  - **Font Weight & Lazy CodeMirror Optimization (`index.html`, `vite.config.ts`, `CodeEditorPanel.tsx`):** Trimmed loaded Google Fonts weights to 5 weights (`Inter 400/500/600` + `JetBrains Mono 400/600`) and split `@codemirror/autocomplete` (loaded on first editor focus) and `@codemirror/lint` (loaded on first compile/runtime diagnostic) into separate lazy bundles.

---

### v3.4.0 — Phase 2: Active RAM Compression (Browser ZRAM, Uint32Array ValuePool & Reclamation)

- **Date/Time:** `2026-12-08 12:30 +01:00`
- **Source:** Antigravity (`undht`)
- **Details:**
  - **Browser ZRAM Pager (`src/types/traceZram.ts`):** Zero-dependency `CompressionStream('deflate-raw')` / `DecompressionStream('deflate-raw')` cold-page compressor for traces `>= 256` steps. Evicts cold 256-step pages and their keyframe snapshots into compact `Uint8Array` deflated blobs while maintaining an active `maxHotPages` LRU window (default `3`, shrinking to `1` in background compaction), plus typed-array O(1) indices (`stepLines`, `stdoutLens`, `milestones`, `eventTypes`) and per-page mutated variable sets (`pageHasVarMutation`).
  - **Compact `ValuePoolBuilder` (`src/types/traceHelpers.ts`, `src/engines/limits.ts`, `src/engines/python/tracer.py`):** Packed 32-element CoW array chunks into `Uint32Array`, updated `TraceBudget` to price `ArrayBuffer.isView` accurately (`4 B` vs `8 B` per element), and added bounded structural hash-consing (`MAX_INTERN_ENTRIES = 32,768`) for identical pairs, bitsets, small structs, small arrays, stacks/queues/heaps, and primitives up to 64 characters.
  - **Aggressive Worker & Visibility Reclamation (`src/workers/traceClient.ts`, `src/App.tsx`, `src/store/useWorkbenchStore.ts`, `src/components/LimitSettings.tsx`):** Tightened warm worker idle TTLs (`15s` C++, `30s` Python), added `reclaimIdleMemory()`, compacted ZRAM & cleared LRU step caches immediately when the browser tab becomes hidden (terminating idle workers after `3s`), made step scrubbing/breakpoints/watchpoints/progressive-code ZRAM-safe, and surfaced a live ZRAM summary + manual **Free RAM** action inside the existing Limits dialog.

---

### v3.5.0 — Phase 3: Tier 1 Pure-TypeScript Python Engine (CP Fast Path)

- **Date/Time:** `2026-12-08 13:01 – 15:55 +01:00` (commit timestamps)
- **Source:** GitHub commit history
- **Git Commits:** `0ce9aca` (work in progress), `a82e801` (completed in the combined v3.6.0 commit)
- **Details:**
  - **Pure-TS Python 3 Engine (`src/engines/python/fast/`):** Added `ast.ts`, `parser.ts`, `runtime.ts`, `stdlib.ts`, `vm.ts` (explicit generator-trampoline call stack, arbitrary-precision `BigInt`, Euclidean `//` & `%`, starred unpacking, extended slicing, comprehensions, `yield`, classes/methods, `try/except/finally`, `with`, and CP stdlib modules `sys`, `math`, `heapq`, `bisect`, `collections`, `itertools`, `functools`, `random`, `string`, `copy`, `io`, `operator`, `typing`), and `tracer.ts` emitting `TracePayload 2.0.0` via `ValuePoolBuilder` with view auto-detection parity.
  - **Engine Router & Networkless Worker:** Added `src/engines/python/router.ts` (`classifyPythonEngine`), `src/workers/pyFastTrace.worker.ts` (`connect-src 'none'` in `public/_headers`), and seamless automatic Tier 1 -> Tier 2 Pyodide fallback inside `src/workers/traceClient.ts` with `15s` idle worker TTL.
  - **Differential Parity Suite:** Added `tests/pythonFast.test.ts` verifying all 16 built-in Python presets route to `fast_ts` and match real CPython `stdout` and `detectedViews`, plus BigInt, `@lru_cache` `memo_hit`, limits, sandbox, and fallback tests.

---

### v3.6.0 — Phase 4: Opaque-Origin Pyodide Sandbox, NumPy/Pandas & DataFrameVisualizer

- **Date/Time:** `2026-12-08 15:55 +01:00` (commit timestamp)
- **Source:** GitHub commit history
- **Git Commit:** `a82e801` (combined Phase 3 and Phase 4 implementation)
- **Details:**
  - **Opaque-Origin Sandboxed Pyodide Host (`public/py-sandbox.html`, `src/workers/pyodideSandboxClient.ts`):** Isolated Tier 2 Pyodide execution inside an `<iframe sandbox="allow-scripts">` (without `allow-same-origin`, `origin === 'null'`) with locked network/storage APIs, dedicated `/py-sandbox.html` CSP in `public/_headers`, `vm-app-v4` cache bump in `public/sw.js`, and SHA-256 verified parent-proxied `ArrayBuffer` transfers over `MessageChannel`.
  - **Lazy Self-Hosted NumPy & Pandas Packaging (`prepare-python.mjs`):** Resolves and verifies transitive wheels for `numpy` and `pandas` from `pyodide-lock.json`, enforces Cloudflare Workers' `25 MiB` single-asset ceiling, and loads wheels strictly on demand when imported.
  - **Bounded Data Science Trace Model & `DataFrameVisualizer`:** Extended `TraceValue` (`NdArrayValue`, `DataFrameValue`) and `src/engines/python/tracer.py` with strict `allow_nan=False` JSON serialization, `50×16` / `64×64` viewport bounds, and digest-based `vid` reuse. Added `src/visualizers/DataFrameVisualizer.tsx` (DataFrame/Series diff table + HiDPI `<canvas>` tensor heatmap with `useZoomPan` & SVG export) and 4 offline DS presets grouped in `TopBar.tsx` with full ES/EN localization.

---

### v3.6.1 — Export Studio & Background Tab Rendering
#### Added
- **Export Studio Modal & Interactive HTML Deck (`ExportStudioModal.tsx`, `exportPresentation.ts`):** Manim/Studio themes, 16:9 & 9:16 layouts, 0.25x/0.5x/1x speeds, single-pass typewriter reveal, dynamic recursion framing, and standalone HTML.
- **Pure-TS WebM Muxer (`webmMuxer.ts`):** Client-side Matroska/WebM muxing for WebCodecs `VideoEncoder` streams.

#### Fixed
- **Background Tab Exports & 9:16 Camera (`exportVisualizer.ts`, `exportPresentation.ts`):** Prevented background tab stalls via `MessageChannel` yields, `navigator.locks`, `willReadFrequently: true`, and VP9/VP8 fallbacks; clamped 9:16 camera bounds (`0.5 / zoom`), disabled ligatures (`!=`), sanitized `\n`, and fixed active/next line highlights (`index.css`, `CodeEditorPanel.tsx`).

---

### v3.6.2 — Live Interactive Stdin for C++ & Tier 1 Python
- **Date/Time:** 2026-12-08 22:59 +01:00
- **Git Commits:** `3ff9c03` (*feat: soporte de entrada estandar interactiva en vivo para C++ y Python*), `df929d6` (*chore: eliminar archivo residual node:fs*)
#### Added
- **Live Interactive Stdin Execution (src/types/trace.ts,src/engines/cpp/tracer.ts,src/engines/python/fast/,StdinPanel.tsx):** Added `waiting_for_input` pause/resume trace status (`StdinRequestInfo`) when `cin >>`, `getline(cin, ...)`, `input()`, or `sys.stdin.readline()` reaches EOF in **Interactive** mode, auto-focusing the **Entrada** drawer tab on the waiting line with live line submission and explicit EOF closure.
- **Worker & Store Wiring (cppTrace.worker.ts,pyFastTrace.worker.ts,traceClient.ts,useWorkbenchStore.ts,es.json,en.json):** Propagated `interactiveStdin`, `interactiveBuffer`, and `interactiveEofClosed` across C++ and Tier 1 Python workers while preserving the Tier 2 Pyodide sandbox contract.
#### Fixed
- **Repository Cleanup (df929d6):** Removed residual `node:fs` artifact from the repository root.

---

### v3.7.0 — Workbench redesign and expanded data science views

- **Date:** 2026-12-09
- **Git commits:** f734b3d, 37c5e31

#### Workbench and guide
- Reorganized the editor, preset navigation, run controls and playback timeline. Removed external font requests and isolated layout updates to reduce redraws.
- Added an optional walkthrough available from the help button. The guide and Export Studio load on demand.

#### NumPy, pandas and Pyodide
- Connected array and table serializers to the Python tracer. Browse up to eight slices of a 3D tensor, inspect values and compare changes across steps.
- Added np_3d_tensor_ops and pd_pivot_timeseries for axis reductions and time-series pivot tables.
- Fixed sandbox startup and timeout handling. Combined imports now trigger loading of both NumPy and pandas.

#### Contrast and controls
- **Surface Tokens & Keyboard Focus Rings (src/index.css):** Refined 3-tier neutral dark/light contrast tokens, synced native `color-scheme` for form controls, and added `:focus-visible` outlines while preserving `Inter` UI typography and ligature-free `JetBrains Mono` code surfaces.
- **TopBar & PanelHeader Craft (TopBar.tsx,PanelHeader.tsx):** Added bordered segmented controls for `C++ | Python` and `ES | EN`, hairline section dividers, `aria-pressed` states, refined metadata chips, and a subtle stale-trace indicator on the primary run CTA.

---

### v3.7.1 — Python trace accuracy, snapshot reuse and license update

- **Date:** 2026-12-09
- **License:** Adopted PolyForm Noncommercial 1.0.0 (ebc2934).
- **Execution:** Corrected integer-seeded random sequences, decimal ties, unreachable control-flow diagnostics and stable comparator sorting. Late worker errors can no longer interrupt a newer run.
- **Playback:** Class bodies, multiline constructors and list comprehensions now expose intermediate states. Python lists reuse unchanged chunks after single-cell edits.
- **Data science:** Fingerprint all displayed tensor slices without copying the full array. Series show up to 64 rows. Sandbox requests must resolve to transferred virtual assets and wheel verification fails closed.
- **Regression coverage:** Compare all 16 competitive presets with native Python, including resolved steps and frames on CPython 3.14. Exercise deep recursion, cancellation, rounding, ordering and visible tensor mutations.


### v3.7.2 — Sandbox integrity, cancellation and OIE input limits

- **Date:** 2026-12-11
- **Security:** Port the [OIE sandbox audit (PR #3)](https://github.com/undht/VisualMania/pull/3): reject invalid package metadata, missing or mismatched SHA-256, unavailable verified wheels and non-opaque sandbox origins without downgrading to the compatibility worker on integrity failures.
- **Lifecycle:** Abort pending downloads and settle bootstrap, asset acknowledgement and trace promises on disposal; ignore stale failure callbacks and cancel active Python runs before releasing resources.
- **Regression coverage:** Six focused integrity/cancellation tests and a real Chromium/Chrome smoke test with local Pyodide, NumPy, Pandas and corrupted wheel rejection. Browser test runs when Chrome/Chromium is available.
- **OIE backport:** Brought the Python execution, playback and data science fixes from v3.7.1 to the course edition.
- **OIE input limits:** Scan logical operators at the current cursor and skip condition hints on lines over 4,096 UTF-16 code units. Reject progress imports over 16,384 units before parsing.

### v3.8.0 — Shared editions, local judging and comparison tools

- **Date:** 2026-12-11
- Both editions share one execution core. Use `npm run build:standard` or `npm run build:oie`. The regular build selects OIE when the branch contains the `.oie-edition` marker.
- OIE: keep drafts, custom inputs, previous attempts and the latest locally passing solution per exercise. Example checks, local verification and self-reported official acceptance are separate.
- OIE: check ten additional inputs per standard exercise, search for counterexamples against the reference solution and replay failures. Exercise the interactive judge with twelve secrets.
- Standard: inspect scopes, explore C++ pointer and reference behavior in a simulation, chart sampled numeric values and recover recent local runs. Choose two detected views for a split layout.
- Versus: jump to the first differing output character, compare bubble and insertion sort, run bounded differential tests and measure observed operation counts across input sizes.
- Correct C++ string sorting for mixed-case ties in the series ranking exercise.

---

### 3.8.1 — C++ numeric accuracy, native OIE answers and repeatable stress tests

- **Date:** 2026-12-12
- **Commit:** [2567122](https://github.com/undht/VisualMania/commit/2567122383ea64840f39de49ce46cba80756ae65)
- **C++:** Preserve unsigned declarations, literal suffixes and the unsigned return type of container sizes. Comparing `int i = -1` with `1u` or `v.size()` now gives false in both overflow modes. With `fixed << setprecision(2)`, the exact halfway value `2.125` rounds to `2.12`, matching GNU C++17.
- **OIE:** The local judge now checks submissions against 4,888 additional input/output pairs generated with g++ across 80 non-interactive exercises. The browser loads the bank on demand. A normal check runs the examples and ten extra cases. Counterexample search covers the exercise's bank in seeded order and displays the available count. The interactive exercise keeps its separate judge.
- **Versus:** Choose from twelve input formats and configure a seed, size and value bounds, edge cases, duplicates, sorting and a limit of up to 1,000 distinct inputs. The search reports the actual count. For numbers, strings and arrays, it can reduce a failing input before replaying both programs with full traces. Errors and execution limits stop the search separately from output differences.
- **Performance and examples:** C++ and fast Python skip step snapshots during stress searches. Both Fibonacci examples allocate the memo table from the input size so `n = 12` stays in bounds. Growth measurements keep full event counts and display the correct size for each row.
- **Verification:** [GitHub Actions](https://github.com/undht/VisualMania/actions/runs/48979319065) passed all 142 Node tests, 15 Python tests, native comparisons and both edition builds. Run `npm run generate:oie` after changing reference programs or input templates. The native suite checks for stale answers.

---

### 3.8.1.1 — OIE navigation label

- **Date:** 2026-12-12
- **Commit:** [cd714ad](https://github.com/undht/VisualMania/commit/cd714adf8352b9c6b73e466bb02b113bfeec51b2)

- The upper-right OIE link now reads “VisualMania general” instead of “VisualMania completo”. Its destination and mobile label are unchanged.

---

### 4.0.0 - 2026-12-13

- Publish Standard and OIE together on GitHub Pages after checks pass on main. Link the editions with relative URLs and keep separate offline caches. Embed the supported document and sandbox policies on Pages and document the remaining HTTP header limitations.

- Select a visible structure from Variables. Hover over a cell in a vector or DP table to highlight the corresponding element across the inspector and supported views. Clear highlights on step changes and keep lens choices while maximizing and restoring a panel.
- Resolve maximized views from the current step, including structures inside functions. When the automatic target is hidden, show an available structure instead of an empty slot.

- Integrate the C++ engine updates, automatic structure focus, pinned views and algorithm lenses. Include NumPy arrays and Pandas tables in the structure tray so their data views remain visible after execution, with full dimensions even for sampled values.

- Jump to the last step or seek with the keyboard. Rapid navigation now honors the latest request, waits for compressed steps before displaying them and preserves the previous snapshot for changes across page boundaries.
- Mark the next unread input token and show pending input and available output on their tabs. The example selector identifies edited programs as custom code.
- Show the source line and a suggested fix with expandable technical details. Explain unsupported interpreter operations separately from common code errors.
- Switch between data tables and schemas for Pandas and NumPy. Inspect shapes, dtypes and missing values, with a sample notice for truncated data. Numeric arrays also offer heatmaps and eligible vectors retain bar charts.

- Preserve the original ZRAM page size error when cancelling decompression also closes the writer. Tests check both truncated and oversized pages and verify that a valid retry restores the step.

- On narrow screens the playback controls wrap, the editor keeps its height and the run button uses an icon with an accessible label.

- Standard now places the editor and I/O on the left and a larger canvas on the right. Expand Variables or Watch below the canvas without leaving the visualization. Narration stays above playback controls.
- Group examples by topic. The More menu contains comparison, prediction, memory history, console, sharing, exports, limits, assistant, guide and example navigation. Prediction UI and Standard limit settings load on demand.
- Expand vectors, matrices, strings, pairs, structures and STL containers in the inspector. Large tables page through rows and columns in groups of 24. OIE starts with its assistant collapsed unless a saved preference overrides it. Escape hides the assistant.

- Check Python messages and package metadata before accepting runs. Stop expanding oversized shared links early and reject inherited directive types.
- Exported presentations display diagrams as images and keep each array index with its value when rows wrap.

- Watch and OIE expressions now ignore inherited variables. Watches accept up to 4,096 characters after trimming.

- Each installation now manages its own offline cache. Activating VisualMania leaves other applications' caches intact.
- Validate the Python sandbox parent origin and port count. Run the browser smoke test on Windows with Chrome and CRLF headers.
- Check decompressed trace sizes and page metadata before restoring steps. See the [ongoing security review](./docs/SECURITY_AUDIT_V4.md).

- Removed the tracked 90 MiB concatenation of project files, builds and dependency binaries. The existing ignore rule covers future copies.
- Replaced developer-local links with repository links or plain references. Documented the noncommercial license and the [verification baseline](./docs/V4_BASELINE.md).

### 4.0.1 - 2026-12-16

- Keep live `@viz` targets in automatic focus when a queue, temporary string or helper array changes. Multiple annotated structures still compete by activity. Manual selection and pins remain available.
- Show the state console before a structure exists and start annotated recursion trees at the first call, preserving memo options.
- Mark the OIE frequency map and the C++ monotonic stack explicitly. Cover automatic focus across the 32 competitive programming presets and 13 OIE lessons.

---

### 4.0.4 - 2026-12-30

- Fix interactive judge parsing for flushed C++ and Python queries that end without a newline, preserving query log entries and verdict handling across live and fixed stdin modes.
- Keep live interactive stdin separate from automatic judge responses, including final answer submissions, and validate judge directives and numeric options consistently across engines.
- Improve the interactive visualizer secret editor so it can replace or insert secrets in directives with existing options and case variants.
- Add C++ and Python regression coverage for flushed queries and live manual-response behavior.

---

### 4.0.3 - 2026-12-20

- **Engine correctness:** Fix C++ `vector::erase(unique/remove(...), end())` reading a stale vector snapshot from before argument evaluation, implement `std::remove(first, last, value)`, turn host stack overflows into a normal recursion-depth runtime error, and fix Python `functools.lru_cache` (`cache_info()`, `cache_clear()`, hit/miss counters), `type(e).__name__`, and class/function `__name__` attributes.
- **Differential testing:** Add `tests/differential.test.ts`, a deterministic parity harness against native `g++ -std=c++17` and `python3` covering signed/unsigned wrap, negative division/modulo, recursion depth, shadowing, custom comparators, `stringstream`, `getline` after `cin >>`, STL container edges, `@lru_cache` memo hits, list/dict aliasing, BigInt math, and generated arithmetic fuzz.
- **CP traps:** Expand static detectors with 32-bit int multiplication and prefix-sum overflow risks, O(n²) nested loops, vector erase-in-loop, off-by-one `<= n` indexing (C++/Python), unmarked `visited`/`seen` checks, `cin >>` + `getline` without `cin.ignore()`, and swapped `n`/`m` matrix bounds, with new bilingual EN/ES messages.
- **Explanations:** Improve step explanations for deep recursion, `narr.pyExec`, and mutation details; add EOF and not-callable error translations; add English OIE topic tips and locale support.
- **Visualizers & memory:** Add a lazy-propagation push overlay and status pill to `SegmentTreeVisualizer`, improve Fenwick header metadata, use theme-aware text colors in segment tree, recursion tree, bitmask, and sparse table visualizers for light/dark contrast, validate WeakMap caches in `traceStepIndex`, and remove per-tick array allocations in ZRAM page eviction.
- **Responsive UI & a11y:** Move the desktop split and drawer layout breakpoint to 1280px, add larger touch targets, `aria-label`s and keyboard tab navigation for `WorkbenchDrawer`, transport controls in `TimelineBar`, `TopBar` menu/locale controls, `PredictOverlay` (Escape to skip), modal labelling, and i18n key-parity tests.

### 4.0.2 - 2026-12-16

- Replace the CP traps label with an amber warning count and localized debugging guidance in Spanish and English.
- Check C++ statements in order so printing a value on the same line as its assignment no longer triggers an uninitialized read warning. Locate assignments across multiline conditions, ignoring comments and literals.
- Warn when a C++ while condition keeps succeeding without visible writes or input near the step limit. Cover stalled loops, long counters and skipped loops in regression tests.

---

## Sources & Traceability

- **GitHub Pull Requests & Contributors:**
  - [PR #1 — `codex/visualmania-reliability`](https://github.com/undht/VisualMania/pull/1) (`2026-12-07`, `DavidFB-13`)
  - Shared cross-agent context & coding rules: [AGENTS.md](./AGENTS.md)
- **Local Artifacts, Prototype & Configuration Files:**
  - Pre-Antigravity monolith: media_1796592622724_ad480896.ts
  - Project manifest & hosting config: [package.json](./package.json), [wrangler.jsonc](./wrangler.jsonc), [README.md](./README.md), [AGENTS.md](./AGENTS.md)
  - v3.1 compatibility report: alicante_visualmania_report.md
- **Git Commits in [VisualMania](https://github.com/undht/VisualMania) (`git log --reverse`):**
  - `e6b918e` (`2026-12-06 23:37:34 +0100`, `undht`) — *Initial VisualMania release*
  - `2414859` (`2026-12-06 23:45:05 +0100`, `undht`) — *Remove GitHub Pages workflow (using Vercel)*
  - `1b4a0f1` (`2026-12-06 23:59:02 +0100`, `undht`) — *Add Cloudflare Worker static assets config*
  - `551efa8` (`2026-12-07 11:49:40 +0100`, `undht`) — *Apply LeetCode-style card UI and CPU/RAM optimizations*
  - `2186fe2` (`2026-12-07 12:05:58 +0100`, `undht`) — *Polish brand mark, disable code ligatures, and streamline headers/footer*
  - `dd46913` (`2026-12-07 12:12:42 +0100`, `undht`) — *Restore VisualMania colored wordmark without header graph icon*
  - `7fba104` (`2026-12-07 14:37:16 +0100`, `undht`) — *Upgrade C++ engine and add State & Output visualizer*
  - `6b9bde2` (`2026-12-07 14:55:13 +0100`, `undht`) — *Add version history changelog*
  - `613cfc1` (`2026-12-07 14:58:25 +0100`, `undht`) — *Update introduction and remove repository status note*
  - `e0d40bc` (`2026-12-07 15:00:00 +0100`, `undht`) — *Remove timeline comparison section from CHANGELOG*
  - `a921237` (`2026-12-07 16:19:36 +0100`, `DavidFB-13`) — *Add per-browser trace budgets and fix execution, sharing and visualization errors*
  - `320b437` (`2026-12-07 16:24:09 +0100`, `DavidFB-13`) — *Document execution limits and audit fixes in the changelog*
  - `81ed16b` (`2026-12-07 16:28:27 +0100`, `David`) — *Merge pull request #1 from undht/codex/visualmania-reliability*
  - `4045eda` (`2026-12-07 17:53:50 +0100`, `undht`) — *Harden security, optimize tracing/workers, polish UX, and add CP visualizers & debugging features*
  - `11a9d5b` (`2026-12-07 18:03:18 +0100`, `undht`) — *Switch UI and visualizers to Inter font and clip Trie/Tree/Graph edges to node perimeters*
  - `cabbcd6` (`2026-12-07 18:13:16 +0100`, `undht`) — *Document v3.2 release in CHANGELOG.md*
  - `2ff45c7` (`2026-12-07 19:32:00 +0100`, `DavidFB-13`) — *Serve Python locally, separate worker CSP and refresh the app cache*
  - `75ecb9c` (`2026-12-07 19:31:16 +0100`, `undht`) — *Auto-detect string/char matrices as 2D grids and upgrade GridVisualizer*
  - `43e994b` (`2026-12-07 21:23:25 +0100`, `DavidFB-13`) — *Document the v3.2.1 Python loading fix*
  - `0ce9aca` (`2026-12-08 13:01:14 +0100`) — *v3.5.0-wip: add Tier 1 Python engine error types and lexer*
  - `a82e801` (`2026-12-08 15:55:07 +0100`) — *feat: Phase 3 Tier-1 Python VM & Phase 4 sandboxed NumPy/Pandas visualizer (v3.6.0)*
- e391818 (2026-12-08 16:48:24 +0100, David) — docs: integrate v3.5.0 and v3.6.0 into chronological changelog
- 4faa888 (2026-12-08 18:48:01 +0100, undht) — fix(export): prevent background tab throttling, fix 9:16 camera bounds and disable ligatures
- cd76c1b (2026-12-08 18:55:13 +0100, undht) — docs: document v3.6.1 in CHANGELOG.md
- 3ff9c03 (2026-12-08 22:12:20 +0100, undht) — feat: soporte de entrada estandar interactiva en vivo para C++ y Python
- df929d6 (2026-12-08 22:17:17 +0100, undht) — chore: eliminar archivo residual node:fs
- 03a325e (2026-12-08 23:51:38 +0100, undht) — feat(export): add 9:16 TikTok safe zones, stable recursion camera, and clean HTML deck
- f734b3d (2026-12-09 18:48:45 +0100, undht) — feat(ui): apply anti-AI-slop surface polish and update CHANGELOG (v3.7.0)
- 37c5e31 (2026-12-09 19:47:50 +0100, undht) — feat: LeetCode-style low-RAM UI, expanded NumPy/Pandas visualizer, opt-in guide & Pyodide fixes
- `77c90b0` (`2026-12-09 21:20:04 +0100`, `DavidFB-13`) — Fix Python trace parity, worker cancellation and bounded tensor snapshots
- `ebc2934` (`2026-12-09 23:40:53 +0100`, `undht`) — chore(license): apply PolyForm Noncommercial 1.0.0
- `v4.1` — Fix C++ `stringstream` (delimiters, `eof()`/`fail()`, manipulators, `peek`/`ignore`/`get`/`unget`/`swap`, `vector<stringstream>`, `move`) and expand C++ engine (`switch`/`case`, `enum class`, `static` locals, `std::array`, named casts, `sizeof`, `numeric_limits`, `string::npos`/methods, STL algorithms, `printf`/`cerr`, templates); restore Apple G2 rounded-elbow tree connectors across tree visualizers; add custom filename Save File dialog; add Compiler-Only mode and click-to-edit Stdin UX

