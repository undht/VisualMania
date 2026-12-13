# VisualMania 4.0

**Step through your C++ and Python code inside the browser—watch variables, memory, and data structures change live without drowning in `cout` debugging.**

- **Try it live:** [VisualMania Standard](https://undht.github.io/VisualMania/) · [OIE Inicial Edition](https://undht.github.io/VisualMania/oie/)
- **Source Code:** [github.com/undht/VisualMania](https://github.com/undht/VisualMania)
- **License:** Free & Open Source under the **[GNU Affero General Public License v3.0 (GNU AGPL-3.0)](./LICENSE)**

---

## What is VisualMania?

When a binary search loops forever, a DP transition reads the wrong cell, or a segment tree updates the wrong range, printing values to the console quickly turns into noise.

VisualMania runs your C++ or Python program **100% locally in your browser** and records every step of its execution. Paste your code, enter test input, hit **Run**, and use the **arrow keys (`←` / `→`)** to step forward and backward through time—inspecting variables, `stdin`/`stdout`, call stacks, and visual data structures synchronized at the exact same moment.

No accounts, no backend servers, and nothing to install.

![Sparse table with a highlighted range query](docs/v4-sparse.png)
![Segment tree shown as a tree and an array](docs/v4-segment.png)

---

## Key Features

- **Time-Travel Debugging:** Step forward and backward line by line, or run two programs side by side in **Compare** mode to see the exact step where a brute-force solution and an optimized one diverge.
- **Automatic Data Structure Views:** Visualizes arrays, matrices, strings, pointers/iterators, recursion trees, DP tables, graphs, trees, segment trees, sparse tables, Fenwick trees (BIT), tries, disjoint-set unions (DSU), stacks, queues, and priority queues.
  - Pick any structure from the bottom tray or click its name in **Variables** (choose **Auto** to let VisualMania follow active changes automatically).
  - Pin up to **3 structures** at once or split supported views side by side on screens at least `1280px` wide.
- **OIE Inicial Edition:** A dedicated C++ learning environment tailored for competitive programming beginners and Olympiad training, complete with structured lessons, a local multi-test practice judge, and a cat mascot that guides you through execution steps. Switch anytime via **Más → OIE Inicial** (or **VisualMania general** to return).
- **Zero-Setup Shareable Links (`#vm=`):** Share a reproducible bug or algorithm walkthrough with a single URL. Code and input are compressed directly into the link fragment and open in a safe temporary preview without overwriting local drafts or auto-running.

### Quick Tips for Graphs & Matrices

- **Undirected graphs:** Pass `directed=False` to draw undirected edges.
- **1-indexed edge lists:** Use `base=1, n=n` when nodes are numbered `1..n`.
- **Adjacency matrices:** `absent=0` is treated as no edge by default (pass `absent=-999` if `0` is a valid edge weight).

---

## Español — ¿Qué hace VisualMania?

VisualMania es un depurador y visualizador interactivo de **C++ y Python** que se ejecuta por completo en tu navegador, sin servidores externos ni instalación.

1. **Pega tu código** y escribe la entrada estándar (`stdin`).
2. Pulsa **Ejecutar** y muévete paso a paso hacia delante o hacia atrás con las **flechas del teclado (`←` / `→`)**.
3. **Observa qué ocurre por dentro:** compara el estado de las variables, la salida por pantalla y tus estructuras de datos (vectores, matrices, árboles de recursión, tablas DP, grafos, *segment trees*, *sparse tables*, DSU, pilas o colas) en el mismo instante de la ejecución.

Además incluye **OIE Inicial**, una edición pensada para aprender C++ desde cero y entrenar para olimpiadas informáticas con temario guiado, juez local de múltiples casos de prueba y un gato asistente que comenta los pasos del programa.

### Límites de ejecución

Abre **Límites** en la barra superior para ajustar el presupuesto de ejecución (se guarda localmente en tu navegador; en **Comparar**, cada programa tiene su propio límite):

| Ajuste | Inicial | Intervalo |
| --- | ---: | ---: |
| Pasos máximos | 5.000 | 1–100.000 |
| Memoria estimada de la traza | 64 MiB | 1–256 MiB |

- Si un programa alcanza un límite, se conservan todos los pasos completados hasta ese punto.
- Las trazas largas (`>= 256` pasos) comprimen automáticamente las páginas antiguas en memoria **ZRAM** dentro del navegador.
- Tiempo máximo: **15 segundos** por ejecución (**45–90 segundos** al inicializar Pyodide, NumPy o Pandas).

---

## How It Works Under the Hood

- **C++ Engine:** Custom parser and AST interpreter running inside an isolated Web Worker (`connect-src 'none'`). Supports core STL containers, `pair`, `stringstream`, lambdas, structs, and optional strict integer overflow semantics. Because it implements a focused language subset, always double-check final contest submissions against your local compiler or judge.
- **Two-Tier Python Architecture:**
  - **Tier 1 (Default):** Fast pure-TypeScript deterministic VM inside a `connect-src 'none'` Web Worker for instant competitive programming traces.
  - **Tier 2 (On Demand):** Full CPython via Pyodide with local SHA-256-verified NumPy and Pandas wheels running inside an opaque-origin `<iframe sandbox="allow-scripts">` (no `allow-same-origin`, `connect-src 'none'`). Large arrays and DataFrames render sampled previews; any sandbox or integrity failure stops safely instead of downgrading to a same-origin worker.
- **Privacy & Security:** Code and inputs never leave your machine unless you explicitly generate a `#vm=` share link (which anyone with the URL can decode). Production servers with custom header support should apply `public/_headers` (or equivalent Nginx/Apache rules).

---

## Local Development & Verification

Requires **Node.js 22+**, **npm**, **Python 3.12+** (`python3` or `python`), and **GNU `g++`** for native parity tests.

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run test:python
npm run test:native
npm run build:standard && node tests/verifyBuildDist.mjs --edition standard
npm run build:oie && node tests/verifyBuildDist.mjs --edition oie
```

### Building & Hosting

- **Combined GitHub Pages build:** Run `npm run build:pages` and `npm run preview` to test locally (`dist/` serves Standard; `dist/oie/` serves OIE Inicial; standalone build commands overwrite `dist/`).
- **CI/CD:** In **Settings → Pages → Source**, select **GitHub Actions**. Pushes to `main` publish a single combined artifact after all tests pass (pull requests run checks only). Check the live build commit anytime at [revision.txt](https://undht.github.io/VisualMania/revision.txt).
- **Custom & Institutional Hosts:** GitHub Pages ignores `public/_headers`, so the combined build embeds document/sandbox CSP and `no-referrer` policies directly in HTML. For institutional deployments requiring HTTP-level framing and worker headers, use the standalone OIE build, Wrangler configs, and the [self-hosting guide](./docs/SELF_HOSTING_OIE.md).

---

## Credits, License & Third-Party Attribution

### Creators & Community

- **Founder:** Cristian Opait ([undht](https://github.com/undht))
- **Co-Founder:** David Fuertes Blanco ([DavidFB-13](https://github.com/DavidFB-13))
- **Contributors:** Everyone who has tested, shared, reported edge cases, or contributed to VisualMania.

### Open Source License & Assets

- **VisualMania Source Code:** Copyright (C) 2026 Cristian Opait, David Fuertes Blanco. Licensed under the **[GNU Affero General Public License v3.0 (GNU AGPL-3.0)](./LICENSE)**. Anyone—including students, educators, and olympiad organizations—is free to use, study, modify, and self-host VisualMania. Any modified version deployed over a network must make its corresponding source code available under GNU AGPL-3.0.
- **The VisualMania Cat Mascot (`CatMascot` / `OieCatMascot`):** Dedicated to the community under **[CC0 1.0 Universal (Public Domain)](https://creativecommons.org/publicdomain/zero/1.0/)** — it belongs to all of us; feel free to use, remix, and share it anywhere.
- **OIE Manuals & Problem Sets:** The C++ training manuals and competitive programming problems referenced or integrated in the OIE edition are the work of **Jacobo Vilella**, the **Olimpiada Informática Española (OIE)**, and **Acepta el Reto**. All rights to those materials remain with their respective authors and organizations, and they are credited here strictly for noncommercial educational use.
