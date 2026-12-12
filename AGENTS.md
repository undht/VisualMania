# VisualMania — Shared Agent & Contributor Guide

This file is loaded by coding agents (**Antigravity**, **Codex**, etc.) opening this repository. Keep it concise, accurate, and under 24 KB. For full version history, read [CHANGELOG.md](./CHANGELOG.md).

---

## 1. Project Identity

- **Repository:** `https://github.com/undht/VisualMania`
- **Contributors:** `undht` and `DavidFB-13`. Always check `git log` / `origin/main` before assuming state, preserve existing work, and update `CHANGELOG.md` for notable changes.
- **Mission:** A **100% client-side** step-by-step code visualization workbench for **Competitive Programming (CP)** and **Data Science** in **C++** and **Python 3** (ES/EN UI), built from a single `main` branch into two static sites on **Cloudflare Workers**:
  - **Standard (`visualmania` / `wrangler.jsonc`):** `npm run build:standard` (C++ + 2-tier Python + NumPy/Pandas + Versus + Export Studio).
  - **OIE Inicial (`visualmania-enterprise` / `wrangler.oie.jsonc`):** `npm run build:oie` (C++-only 13-topic Spanish course, 81 exercises, `LocalJudge`, lazy theory chunks, no Pyodide assets; institutional self-hosting guide in `docs/SELF_HOSTING_OIE.md`).

---

## 2. Tech Stack & Architecture

- **Frontend:** Vite 6, React 18, strict TypeScript, Tailwind CSS 3, Zustand 5 (edition-namespaced `localStorage`: `visualmania_workbench_v1` vs `visualmania_oie_v1`), **CodeMirror 6** (`@codemirror/lang-cpp` + lazy `@codemirror/lang-python`).
- **Execution Engines (Off Main Thread):**
  - **C++ (`src/engines/cpp/` + `src/workers/cppTrace.worker.ts`):** Custom lexer, parser, AST, and tracer (`connect-src 'none'`, `15s` idle TTL) supporting `<bits/stdc++.h>`, STL, `pair`, `stringstream`, `<random>`, interactive `cin >>` / `getline`, strict-weak-ordering custom `sort()` comparators, structs, lambdas, optional strict 32/64-bit wrap, and 256-bit BigInt guard.
  - **Python 3 (2-Tier Hybrid Engine):**
    - **Tier 1 Default (`src/engines/python/fast/` + `src/workers/pyFastTrace.worker.ts`):** Pure-TS Python 3 VM (`connect-src 'none'`, `15s` idle TTL, interactive `stdinRequest` line tracking, `BigInt`, `@lru_cache` memo hits).
    - **Tier 2 Sandbox (`public/py-sandbox.html` + `src/workers/pyodideSandboxClient.ts` + `src/engines/python/tracer.py`):** Real CPython + lazy SHA-256-verified `numpy` & `pandas` wheels (`prepare-python.mjs` fails fast on download/hash errors; all assets `< 25 MiB`) inside an opaque-origin `<iframe sandbox="allow-scripts">` (`origin === 'null'`, `connect-src 'none'`, `worker-src 'none'`, `15s` bootstrap timeout, releases raw core/wheel buffers after load, `30s` idle TTL). Fails closed when opaque sandbox is supported rather than downgrading to same-origin `pythonTrace.worker.ts`.
- **Trace Data Model & RAM Management (`src/types/trace.ts`, `traceHelpers.ts`, `traceZram.ts`, `src/utils/traceStepIndex.ts`):**
  - `TracePayload` (`schemaVersion: '2.0.0'`), CoW `valuePool` + `Uint32Array` chunked arrays, keyframes every 32 steps, `WeakMap`-cached step/line indices (`getTraceSourceLines`, `getLineFirstSeenMaps`, `analyzeForLoop`), and Browser ZRAM (`attachTraceZram`) compressing cold 256-step pages via `CompressionStream('deflate-raw')`.
  - Streaming GIF export (`gifExport.worker.ts` encodes one RGBA frame at a time instead of buffering all frames).
  - Do **not** rewrite the C++ tracer in Rust/WASM.

---

## 3. Visualizers, Presets & Shared Features

- **15 Lazy-Loaded Visualizers (`src/visualizers/`):** RecursionTree, ArrayPointers, StlContainer, Graph, DpTable, SegmentTree/Fenwick, Ufds, Bitmask, InteractiveJudge, MathSieve, StateConsole, Grid, TreeList, Trie, DataFrame/NumPy Tensor.
- **38 Built-In Presets (`src/presets/`):** 16 C++ + 16 Python CP + 6 offline Python Data Science presets (`np_broadcast_matrix`, `np_mask_normalize`, `np_3d_tensor_ops`, `pd_cleaning_pipeline`, `pd_groupby_merge`, `pd_pivot_timeseries`).
- **Shared Cross-Edition Components:**
  - Unified `CodeEditorPanel.tsx` (with lazy `OieCodeZoom` enabled for C++ in both editions) and unified `ErrorBanner.tsx` (bilingual `src/utils/errorTranslator.ts` for C++ & Python).
  - Shared `CatMascot.tsx` (CSS keyframes in `src/index.css`, zero inline `<style>`) + bilingual `stepExplainer.ts`, always-on in OIE (`OieCatCompanion.tsx`) and lazy opt-in in Standard (`StandardCatCompanion.tsx`, `mascotEnabled: false` by default).
  - `LimitSettings`, `#vm=` URL sharing, and `TraceLab` available in both editions.

---

## 4. UI, Security & Caching Invariants

- **Fonts & Theme:** 100% system UI and monospace stacks (`-apple-system, BlinkMacSystemFont, ...` and `ui-monospace, SFMono-Regular, ...`) with `font-variant-ligatures: none` for code—no external Google Fonts requests.
- **CSP (`public/_headers`):** Document CSPs disallow external fonts and enforce `base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. `/py-sandbox.html` enforces `connect-src 'none'; worker-src 'none'`. Worker bundles have per-worker CSP rules verified in CI by `tests/verifyBuildDist.mjs`.
- **Service Worker (`public/sw.js`):** Subpath-safe (`self.registration.scope`), network-first for HTML navigations, cache-first for immutable `assets/` and `pyodide/`. Bump `APP_CACHE` when changing caching logic.

---

## 5. Development, Verification & Git Workflow

```bash
npm ci
npm run typecheck
npm test
npm run test:python
npm run test:native
npm run build:standard && node tests/verifyBuildDist.mjs --edition standard
npm run build:oie && node tests/verifyBuildDist.mjs --edition oie
```

- Always run `typecheck`, `test`, `test:python`, `test:native`, and both edition builds + `verifyBuildDist.mjs` before pushing.
- Never push automatically unless asked by the user.
