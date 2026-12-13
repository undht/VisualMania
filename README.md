# VisualMania 4.0

VisualMania is source-available under the [PolyForm Noncommercial License 1.0.0](./LICENSE).
El código fuente está disponible bajo la [licencia PolyForm Noncommercial 1.0.0](./LICENSE) para los usos permitidos por sus términos.

VisualMania runs C++ and Python programs locally in your browser. Step through code and compare variables, input, output and data structures at the same point in the execution.

Paste a program, press **Run**, then use the arrow keys to step through it. Select a structure in the tray or click its name in **Variables**. Choose **Auto** to resume automatic focus. Pin up to three structures or split supported views on screens at least 1280 pixels wide.

The C++ interpreter supports a subset of the language and standard library. Check unsupported operations and final answers with your own compiler. Python uses a fast interpreter or sandboxed Pyodide with bundled packages. Large NumPy and Pandas views show samples. OIE Inicial is a separate C++ course with a local practice judge.

![Sparse table with a highlighted range query](docs/v4-sparse.png)
![Segment tree shown as a tree and an array](docs/v4-segment.png)

# Credits
Founder: Cristian Opait (undht).
Co-Founder: David Fuertes Blanco (DavidFB-13).
Everyone who has tried, shared or contributed to this project.
## Español

### Límites de ejecución

Abre **Límites** en la barra superior. Elige los valores y pulsa **Guardar**. Se aplican a la próxima ejecución y se conservan en ese navegador. En Comparar, cada programa tiene su propio presupuesto.

| Ajuste | Inicial | Intervalo |
| --- | ---: | ---: |
| Pasos | 5.000 | 1–100.000 |
| Memoria estimada de la traza | 64 MiB | 1–256 MiB |

Al alcanzar un límite se conservan los pasos completos. Las trazas largas (≥ 256 pasos) comprimen automáticamente páginas frías en memoria ZRAM del navegador. El tiempo máximo es de 15 segundos de ejecución (45–90 segundos para cargar Pyodide/NumPy/Pandas).

### Motores, precisión y privacidad

- **C++:** Intérprete propio en Web Worker (`connect-src 'none'`) con soporte para STL, `pair`, `stringstream`, lambdas, structs y desbordamiento estricto opcional. Contrasta siempre soluciones finales con tu juez.
- **Python (arquitectura en 2 niveles):**
  - *Nivel 1 (por defecto):* VM pura en TypeScript en Web Worker (`connect-src 'none'`) para Python CP rápido.
  - *Nivel 2 (bajo demanda):* CPython real vía Pyodide + wheels locales de NumPy y Pandas verificados con SHA-256 dentro de un `<iframe>` de origen opaco (`sandbox="allow-scripts"`, sin `allow-same-origin`, `connect-src 'none'`). Los errores de sandbox o integridad detienen la ejecución de forma segura sin degradar al Worker de mismo origen.
- **Enlaces `#vm=`:** Contienen código y entrada comprimidos; cualquiera con el enlace puede leerlos. Se abren en vista temporal sin sobrescribir borradores ni auto-ejecutarse.
- **Cabeceras de seguridad:** Las restricciones de red requieren que el servidor aplique las cabeceras de `public/_headers` (o sus equivalentes en Nginx/Apache).

En grafos, `directed=False` indica aristas no dirigidas. Para listas de aristas con nodos numerados desde 1 usa `base=1, n=n`. En matrices, `absent=0` es el valor por defecto (`absent=-999` permite pesos cero).

## English

Open **Limits** to set max steps (1–100,000, default 5,000) and estimated trace memory (1–256 MiB, default 64 MiB). Long traces (>= 256 steps) automatically compress cold pages in browser ZRAM.

C++ executes in an isolated `connect-src 'none'` Web Worker. Standard Python executes in a fast pure-TS VM worker; NumPy/Pandas and unsupported syntax automatically boot local SHA-256-verified Pyodide inside an opaque-origin `<iframe sandbox="allow-scripts">` (failing closed rather than downgrading to a same-origin worker). Shared `#vm=` links open as temporary previews without auto-running. Production hosts must apply the response headers in `public/_headers`.

## Development and verification

Use Node.js 22+, npm, Python 3.12+ (`python3` or `python`), and GNU `g++` for native comparisons.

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

## GitHub Pages

Open [VisualMania Standard](https://undht.github.io/VisualMania/) or [OIE Inicial](https://undht.github.io/VisualMania/oie/). Use **Más → OIE Inicial** in Standard or **VisualMania general** in OIE to switch editions.

Select **GitHub Actions** in **Settings → Pages → Source**. After tests pass, pushes to `main` and manual runs on `main` publish a single artifact. Pull requests only run checks. Compare [revision.txt](https://undht.github.io/VisualMania/revision.txt) with the deployed commit.

Run `npm run build:pages` and `npm run preview` to test the combined site locally. Standard lives in `dist/`, OIE in `dist/oie/`. The standalone commands above replace that directory.

Pages ignores Cloudflare's `_headers`. The combined build embeds document and sandbox CSP and a no-referrer policy in HTML. Worker response policies, framing restrictions and other HTTP-only protections require a host that supports custom headers. For institutional hosting use the standalone OIE build and the [self-hosting guide](./docs/SELF_HOSTING_OIE.md). The Wrangler configurations remain available for standalone deployments.
