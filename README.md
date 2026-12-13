# VisualMania 4.0

**Step through your C++ and Python code inside the browser—watch variables, memory, and data structures change live without drowning in `cout` debugging.**

- **Try it live:** [VisualMania Standard](https://undht.github.io/VisualMania/) · [OIE Inicial Edition](https://undht.github.io/VisualMania/oie/)
- **Source Code:** [github.com/undht/VisualMania](https://github.com/undht/VisualMania)
- **License:** Free & Open Source under the **[GNU Affero General Public License v3.0 (GNU AGPL-3.0)](./LICENSE)**

## What is VisualMania?

VisualMania runs your C++ or Python program **100% locally in your browser** and records every step of its execution. Paste your code, enter `stdin`, hit **Run**, and use the **arrow keys (`←` / `→`)** to step forward and backward through time—inspecting variables, `stdin`/`stdout`, call stacks, and visual data structures synchronized at the exact same moment. No accounts, no backend servers, nothing to install.

![Sparse table with a highlighted range query](docs/v4-sparse.png)
![Segment tree shown as a tree and an array](docs/v4-segment.png)

### Key Features

- **Time-Travel & Compare:** Step line by line or run two programs side by side in **Compare** mode to spot the exact step where two solutions diverge.
- **Data Structure Views:** Arrays, matrices, pointers, recursion trees, DP tables, graphs (`directed=False`, `base=1, n=n`, `absent=-999`), trees, segment trees, sparse tables, Fenwick trees, tries, DSU, stacks, queues, and priority queues. Pick from the bottom tray or **Variables** (**Auto** resumes focus), and pin up to 3 views or split on `>= 1280px` screens.
- **OIE Inicial Edition:** Dedicated C++ course and local multi-test practice judge for Olympiad training, with a step-by-step cat mascot. Switch via **Más → OIE Inicial** or **VisualMania general**.
- **Shareable Links (`#vm=`):** Compress code and input into the URL fragment; opens as a safe temporary preview without auto-running.

## Español — ¿Qué hace VisualMania?

Depurador y visualizador interactivo de **C++ y Python** 100 % en el navegador. Pega tu código, escribe la entrada (`stdin`), pulsa **Ejecutar** y muévete con las flechas **`←` / `→`** para ver cómo cambian variables, salida y estructuras de datos en cada paso. Incluye **OIE Inicial** con temario de C++, juez local y gato asistente.

- **Límites (barra superior → Límites):** Pasos `1–100.000` (inicial `5.000`), memoria de traza `1–256 MiB` (inicial `64 MiB`), compresión ZRAM automática en trazas `>= 256` pasos, tiempo máximo `15 s` (`45–90 s` al cargar Pyodide/NumPy/Pandas).

## Architecture, Development & Hosting

- **Engines & Security:** C++ AST interpreter in a `connect-src 'none'` Web Worker. Python runs in a fast pure-TS VM worker (Tier 1) or SHA-256-verified local Pyodide/NumPy/Pandas inside an opaque-origin `<iframe sandbox="allow-scripts">` (Tier 2). Production servers should apply `public/_headers`.
- **Commands (Node 22+, Python 3.12+, `g++`):** `npm ci`, `npm run dev`, `npm run typecheck`, `npm test`, `npm run test:python`, `npm run test:native`, `npm run build:standard && node tests/verifyBuildDist.mjs --edition standard`, `npm run build:oie && node tests/verifyBuildDist.mjs --edition oie`, `npm run build:pages`.
- **Deployment:** GitHub Actions publishes `dist/` (Standard) and `dist/oie/` (OIE Inicial) on pushes to `main` (see [revision.txt](https://undht.github.io/VisualMania/revision.txt)). For institutional headers, see [docs/SELF_HOSTING_OIE.md](./docs/SELF_HOSTING_OIE.md).

## Credits, License & Third-Party Attribution

- **Founder:** Cristian Opait ([undht](https://github.com/undht)) · **Co-Founder:** David Fuertes Blanco ([DavidFB-13](https://github.com/DavidFB-13)) · **Contributors:** Everyone who has tested, shared, or contributed.
- **Source Code:** Copyright (C) 2026 Cristian Opait, David Fuertes Blanco — **[GNU AGPL-3.0](./LICENSE)**. Anyone may use, modify, and self-host VisualMania; modified network deployments must provide source code under GNU AGPL-3.0.
- **Cat Mascot (`CatMascot` / `OieCatMascot`):** Dedicated to the community under **[CC0 1.0 Public Domain](https://creativecommons.org/publicdomain/zero/1.0/)**.
- **OIE Manuals & Problems:** Authored by **Jacobo Vilella**, the **Olimpiada Informática Española (OIE)**, and **Acepta el Reto**, credited here strictly for noncommercial educational use.
