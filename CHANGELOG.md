# VisualMania — Version History & Evolution

## Executive Overview

**VisualMania** is a 100% client-side, open-source interactive code visualization workbench built for Competitive Programming (CP) in **C++** and **Python 3**. Starting from a recursion-study question in regular Gemini web chats, it evolved through a 4,659-line single-file C++ React prototype into a modular Vite + React + TypeScript + Zustand + CodeMirror 6 workbench with off-main-thread Web Workers, on-demand Pyodide (`v0.27.5`) WebAssembly execution, 11 specialized visualizers, deterministic offline learning tools, a LeetCode-style low-RAM UI redesign, and Cloudflare Workers Static Assets deployment ([github.com/undht/VisualMania](https://github.com/undht/VisualMania)).

> [!NOTE]
> **Repository Status (`main`):** As of `2026-12-07 14:37 +01:00`, commit `7fba104` (**v3.1** — *Upgrade C++ engine and add State & Output visualizer*) is cleanly committed locally on `main` in [VisualMania](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania) and is ahead of `origin/main` by 1 commit, awaiting a manual `git push origin main` (HTTPS credentials).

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
```

---

## Version Summary Table

| Version | Date / Time (`+01:00`) | Primary Source(s) | Git Commit(s) | Key Milestone |
|---|---|---|---|---|
| **v0.1** | Pre-`2026-12-06` (exported `2026-12-07 14:49`) | Gemini Web Chats (`bd11ed68dc56d220`, `4339b49ccd6cf789`) | — | Recursion call-stack visualization idea (*Python Tutor* alternative for CP graphs, recursion trees, DP & STL). |
| **v1.0** | Pre-`2026-12-06 22:29` | Uploaded monolith [media_1796592622724_ad480896.ts](file:///home/linuxbetter/.gemini/antigravity/brain/2e355009-7c5b-43c7-ae8c-280935178c42/.user_uploaded/media_1796592622724_ad480896.ts) *(user notes Google Sites era)* | — | 4,659-line single-file C++ React prototype (`schemaVersion: '1.0.0'`), 5 presets, `// @viz` directives, 3 visualizers, indigo/slate Tailwind UI. |
| **v2.0** | `2026-12-06 22:29 – 23:37` | Antigravity [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42) (Pasos 1–4) | `e6b918e` | Modular 63-file Vite/TS/Zustand/CodeMirror 6 rewrite; C++ Web Worker + Python 3 (Pyodide `v0.27.5`); `TracePayload`; 10 visualizers; 26 presets; 4 didactic tools; URL share & SVG/GIF export. |
| **v2.1** | `2026-12-06 23:37 – 23:59` | Antigravity [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42) | `2414859`, `1b4a0f1` | Pushed to GitHub (`undht/VisualMania`); removed GitHub Pages workflow for Vercel (`2414859`); Vercel signup blocked by verification check; deployed on **Cloudflare Workers Static Assets** (`wrangler.jsonc`, `1b4a0f1`). |
| **v3.0** | `2026-12-07 11:15 – 11:50` | Gemini Chat (`9da943ab4d12cce1`, Turn 1) + Antigravity `2e355009` | `551efa8` | LeetCode-style 3-tier neutral UI debloat (zero neon/dot-grid/pill clutter) + deep CPU/RAM overhaul (zero-re-render playback, HiDPI `<canvas>` visualizers, 32-element chunked CoW, transferable `ArrayBuffer`s, idle Pyodide reclaim). |
| **v3.0.1 / v3.0.2** | `2026-12-07 12:00 – 12:21` | Gemini Chat (`9da943ab4d12cce1`, Turn 2) + Antigravity `2e355009` | `2186fe2`, `dd46913` | Final anti-AI-slop polish (`2186fe2`: disabled code ligatures, muted CTA green, fixed `Entrada` truncation, slimmed narration/footer) + restored blue/red `VisualMania` wordmark (`dd46913`) + RAM benchmark vs. `pythontutor.org`. |
| **v3.1** | `2026-12-07 13:47 – 14:37` | Antigravity [Zip File Code Brute-Forcer](conversation://fdc11a8c-fdba-4616-926b-16413a1e5da1) + [alicante_visualmania_report.md](file:///home/linuxbetter/.gemini/antigravity/brain/fdc11a8c-fdba-4616-926b-16413a1e5da1/alicante_visualmania_report.md) | `7fba104` *(local `main`)* | Tested 20 real Olympiad `.cpp` problems (`Alicante 3.0`), lifting live execution from `2/20` to **`20/20`** (`17/17` deterministic stdout exact match vs. `g++`) and live visualization from `0/20` to **`20/20`**; added `StateConsoleVisualizer`. |

---

## Actual Timeline vs. Initial Estimate

Your initial rough estimate (*Google Sites -> Cloudflare -> Python+C++ & UI debloat -> 3.1 bug fixes*) captured the main themes accurately, while the conversation logs and Git history clarify the exact sequence and separation between **v2.0/v2.1** and **v3.0**:

| Aspect | Rough Estimate | Verified Reality from History & Commits |
|---|---|---|
| **Google Sites Origin (`v1.0`)** | First version was built on Google Sites | Remembered by you as the pre-Antigravity v1 hosting context. Note: no Google Sites URL or config appears inside the exported Gemini PDFs or inside the uploaded `media_1796592622724_ad480896.ts` monolith (`v1.0` single-file C++ React code). |
| **Python + C++ Support (`v2.0`) vs. Cloudflare (`v2.1`)** | Cloudflare came in v2, Python + C++ came later in v3 | **Dual Python + C++ support actually came first in `v2.0` (`e6b918e`, `2026-12-06 23:37 +01:00`)** alongside modularization into Antigravity Pasos 1–4. Publishing happened right afterward (`v2.1`): GitHub (`e6b918e`) -> GitHub Pages build succeeded but Pages was disabled -> Vercel (`2414859`, blocked by new-account verification) -> **Cloudflare Workers Static Assets (`1b4a0f1`, `23:59 +01:00`)**. |
| **Lightweight & UI Debloat (`v3.0`)** | Grouped together with Python + C++ support in v3 | Happened **the next morning (`2026-12-07 11:49 +01:00`, commit `551efa8`)** after the codebase was already live on Cloudflare. You pasted the full v2 project description and UI screenshot into Gemini (*Optimizing VisualMania UI/RAM*), then applied the LeetCode-style anti-AI-slop redesign and HiDPI `<canvas>` / hot-path RAM overhaul across 37 files (`551efa8`), followed by `v3.0.1` (`2186fe2`) and `v3.0.2` (`dd46913`). |
| **3.1 Bug-Fix Patch (`v3.1`)** | 3.1 patch fixed bugs | **Accurate!** At `2026-12-07 13:47 +01:00`, auditing 20 real Olympiad C++ files (`Alicante 3.0`) revealed only `2/20` worked (`0/20` visualized). Commit `7fba104` fixed parser/lexer/tracer bugs and added `StateConsoleVisualizer`, reaching **`20/20`** execution and visualization. |

---

## Detailed Version-by-Version Changelog

### v0.1 — Origin Spark & Niche Validation (Gemini Web Chats)

- **Recursion Study Spark — [Técnicas Avanzadas Recursividad](https://gemini.google.com/app/bd11ed68dc56d220)**
  - While practicing pure-recursion Competitive Programming C++ problems (*Troll encadenado*, *Pintando fractales*, *Móviles*, *Helados de cucurucho*, *Anélidos* `printan`, and *Viajando con el abuelo* Problema 548), you asked Gemini to simulate a **Python Tutor-style step-by-step call stack visualization** showing `esPosible` recursion frame stacking (descent) and return propagation (ascent) without revealing the solution code.
- **Concept Validation — [CP Code Visualizer](https://gemini.google.com/app/4339b49ccd6cf789)**
  - You pitched the core problem statement: existing tools like *Python Tutor* excel at Python stack frames and raw heap variables, but cannot semantically visualize graphs, recursion trees, DP states, or competitive programming idioms.
  - Gemini benchmarked existing tools (**VisuAlgo**, **RecurSee**, **PyVisualizer**, **Algorithm Visualizer**) and confirmed the gap for *"paste arbitrary CP code in C++/Python and get semantic CP visualizations."*
  - Established the original blueprint features later built into VisualMania:
    - Auto-inference + explicit comment annotations (e.g. `@viz`) for `graph`, `dp`, and `pointers`.
    - Recursion + memoization DAGs (`base_case` / cache hits) and 1D/2D DP tables.
    - Classic CP idioms: two pointers / sliding windows, monotonic stacks/queues, binary search predicates (`T T T F F`), bitmasks, segment tree indexing (`2*idx`, `2*idx+1`).
    - C++ CP ergonomics (`#include <bits/stdc++.h>`, structs, STL containers).

---

### v1.0 — Pre-Antigravity Monolithic Prototype

- **Artifact:** [media_1796592622724_ad480896.ts](file:///home/linuxbetter/.gemini/antigravity/brain/2e355009-7c5b-43c7-ae8c-280935178c42/.user_uploaded/media_1796592622724_ad480896.ts) (`4,659` lines, uploaded `2026-12-06 22:30 +01:00`; `schemaVersion: '1.0.0'`, `document.title = 'VisualMania'`).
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
- **Source:** Antigravity [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42)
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
- **Source:** Antigravity [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42)
- **Git Commits:**
  - `24148596b94155df814f861f34fc5f74da716859` (`23:45:05 +01:00`) — *"Remove GitHub Pages workflow (using Vercel)"* (`1 file, 50 deletions(-)`)
  - `1b4a0f1a37372351c88ba5f0a32142b2e39b7173` (`23:59:02 +01:00`) — *"Add Cloudflare Worker static assets config"* ([wrangler.jsonc](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania/wrangler.jsonc), `7 insertions(+)`)
- **Details:**
  - Pushed initial release `e6b918e` to `https://github.com/undht/VisualMania`.
  - GitHub Actions built the 312 KB bundle, but failed at deploy because GitHub Pages was not enabled in repository settings; removed `.github/workflows/deploy.yml` in `2414859` to deploy on Vercel instead.
  - Vercel blocked login/onboarding with an automated account verification prompt (`vercel.com/accountrecovery`).
  - Switched hosting to **Cloudflare Workers Static Assets**: committed [wrangler.jsonc](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania/wrangler.jsonc) (`"name": "visualmania"`, `"compatibility_date": "2026-12-06"`, `"assets": { "directory": "./dist" }`) in `1b4a0f1` and configured Cloudflare CI/CD (`npm run build` -> `npx wrangler deploy`).

---

### v3.0 — LeetCode-Style "Anti-AI-Slop" Redesign & Deep CPU/RAM Overhaul

- **Date/Time:** `2026-12-07 11:15 – 11:50 +01:00`
- **Sources:**
  - Gemini Chat Turn 1: [Optimizing VisualMania UI/RAM](https://gemini.google.com/app/9da943ab4d12cce1)
  - Antigravity [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42)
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
- **Sources:**
  - Gemini Chat Turn 2: [Optimizing VisualMania UI/RAM](https://gemini.google.com/app/9da943ab4d12cce1)
  - Antigravity [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42)
- **Git Commits:**
  - `2186fe2b7cf9fb1a3593b7ceadac80fb359e560e` (`12:05:58 +01:00`) — *"Polish brand mark, disable code ligatures, and streamline headers/footer"* (`9 files changed, 98 insertions(+), 55 deletions(-)`)
  - `dd469132b602c95c27507ccf7a01323db5668b18` (`12:12:42 +01:00`) — *"Restore VisualMania colored wordmark without header graph icon"* ([TopBar.tsx](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania/src/components/TopBar.tsx), `25 insertions/deletions`)
- **Details:**
  - Gemini reviewed the v3.0 screenshot (*"Honestly, no—it no longer looks like AI slop"*) and flagged 5 remaining micro-details, all fixed in `2186fe2`: disabled font ligatures (`font-variant-ligatures: none` so `!=` and `==` do not merge), muted `--accent-run` (`#249650` dark / `#1E8E49` light), fixed `Entr...` header truncation in `StdinPanel` (`0/19` + compact shuffle generator button), slimmed `NarrationBar` to `32px` while moving `Paso X / N` imperatively into `TimelineBar`, moved shortcut hints into button tooltips, and temporarily tested a 3-node SVG logo icon.
  - In `dd46913`, at your request, removed the header graph icon and restored the standalone blue (`#3B82F6`) + red (`#F67070`) **`VisualMania`** wordmark while keeping the `VM` browser tab favicon.
  - **RAM Benchmark vs. `pythontutor.org` (`12:21 +01:00`):** On the Fibonacci single-test-case benchmark, VisualMania in C++ consumed **45–50 MB** vs. Python Tutor's **60–65 MB** (`10–15 MB` lower); in Python, VisualMania used **~108 MB** vs. Python Tutor's **49.3 MB** because VisualMania executes real CPython in-browser via Pyodide WASM (`~55–60 MB` reclaimed automatically after switching to C++ or idle timeout) rather than on a remote server.

---

### v3.1 — Alicante 3.0 Olympiad Audit, C++ Engine Compatibility Upgrade & `StateConsoleVisualizer`

- **Date/Time:** `2026-12-07 13:47 – 14:37 +01:00`
- **Sources:**
  - Antigravity [Zip File Code Brute-Forcer](conversation://fdc11a8c-fdba-4616-926b-16413a1e5da1)
  - Full Verification Matrix: [alicante_visualmania_report.md](file:///home/linuxbetter/.gemini/antigravity/brain/fdc11a8c-fdba-4616-926b-16413a1e5da1/alicante_visualmania_report.md)
- **Git Commit:** `7fba104ac8c6d22788c0cbdf90567eefa8dcbed6` (`14:37:16 +01:00`) — *"Upgrade C++ engine and add State & Output visualizer"* (`11 files changed, 1,488 insertions(+), 253 deletions(-)`, committed on local `main`, pending `git push origin main`)
- **Problem Identified:** Testing all 20 real student/Olympiad `.cpp` programs from [Alicante 3.0](file:///home/linuxbetter/.gemini/antigravity/scratch/Alicante%203.0) (`I`–`VI Olimpiada`) against VisualMania and native `g++ -std=c++17` showed that initially only **`2 / 20`** programs executed (`Binary_Search.cpp`, `Kengurus.cpp`) and **`0 / 20`** produced a visual representation on the website.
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

## Sources & Traceability

- **Regular Gemini Web Chats (Exported PDFs provided in this session):**
  - [Técnicas Avanzadas Recursividad](https://gemini.google.com/app/bd11ed68dc56d220)
  - [CP Code Visualizer](https://gemini.google.com/app/4339b49ccd6cf789)
  - [Optimizing VisualMania UI/RAM](https://gemini.google.com/app/9da943ab4d12cce1)
- **Antigravity Conversations:**
  - [VisualMania Phase 1 Implementation](conversation://2e355009-7c5b-43c7-ae8c-280935178c42) (`2026-12-06T22:29 +01:00` – `2026-12-07T12:22 +01:00`)
  - [Zip File Code Brute-Forcer](conversation://fdc11a8c-fdba-4616-926b-16413a1e5da1) (`2026-12-07T13:47 +01:00` – present)
- **Local Artifacts, Prototype & Configuration Files:**
  - Pre-Antigravity monolith: [media_1796592622724_ad480896.ts](file:///home/linuxbetter/.gemini/antigravity/brain/2e355009-7c5b-43c7-ae8c-280935178c42/.user_uploaded/media_1796592622724_ad480896.ts)
  - Project manifest & hosting config: [package.json](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania/package.json), [wrangler.jsonc](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania/wrangler.jsonc), [README.md](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania/README.md)
  - v3.1 compatibility report: [alicante_visualmania_report.md](file:///home/linuxbetter/.gemini/antigravity/brain/fdc11a8c-fdba-4616-926b-16413a1e5da1/alicante_visualmania_report.md)
- **Git Commits in [VisualMania](file:///home/linuxbetter/.gemini/antigravity/scratch/VisualMania) (`git log --reverse`):**
  - `e6b918e` (`2026-12-06 23:37:34 +0100`) — *Initial VisualMania release*
  - `2414859` (`2026-12-06 23:45:05 +0100`) — *Remove GitHub Pages workflow (using Vercel)*
  - `1b4a0f1` (`2026-12-06 23:59:02 +0100`) — *Add Cloudflare Worker static assets config*
  - `551efa8` (`2026-12-07 11:49:40 +0100`) — *Apply LeetCode-style card UI and CPU/RAM optimizations*
  - `2186fe2` (`2026-12-07 12:05:58 +0100`) — *Polish brand mark, disable code ligatures, and streamline headers/footer*
  - `dd46913` (`2026-12-07 12:12:42 +0100`) — *Restore VisualMania colored wordmark without header graph icon*
  - `7fba104` (`2026-12-07 14:37:16 +0100`) — *Upgrade C++ engine and add State & Output visualizer* *(local `main`)*
