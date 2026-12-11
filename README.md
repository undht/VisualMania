# VisualMania

VisualMania lets you step through competitive programming examples in C++ and Python. It runs in the browser, with a CodeMirror editor, breakpoints, predictions, a timeline, side-by-side comparisons and visualizers for recursion, arrays, graphs, dynamic programming and other structures.

## Español

### Límites de ejecución

Abre **Límites** en la barra superior. Elige los valores y pulsa **Guardar**. Se aplican a la próxima ejecución y se conservan en ese navegador. En Comparar, cada programa tiene su propio presupuesto.

| Ajuste | Inicial | Intervalo |
| --- | ---: | ---: |
| Pasos | 5.000 | 1–100.000 |
| Memoria estimada de la traza | 64 MiB | 1–256 MiB |

Al alcanzar un límite se conservan los pasos completos. El presupuesto estima el espacio de los valores, las instantáneas, las diferencias entre pasos y la salida. También se comprueban algunas reservas grandes. La RAM total puede ser mayor por el intérprete, las asignaciones del programa, el navegador y el dibujo. Una asignación individual de Python puede ocurrir antes de que el trazador la observe. El tiempo máximo es de 15 segundos de ejecución y 45 segundos para cargar Python.

### Precisión y privacidad

- C++ utiliza un intérprete parcial. Las conversiones, desbordamientos, plantillas y funciones de biblioteca pueden diferir de un compilador. Contrasta las soluciones con tu juez.
- Python usa Pyodide incluido en la aplicación en un Worker. Las vistas de contenedores se limitan a 128 elementos y cuatro niveles de profundidad.
- El perfil cuenta eventos observados. Una sola ejecución no determina la complejidad asintótica.
- Los enlaces contienen código y entrada comprimidos. Quien tenga el enlace puede leerlos. Se abren en una vista temporal. Revisa el código antes de ejecutarlo y copia las ediciones que quieras conservar.
- Ejecuta solo código de confianza. Un Worker no garantiza aislamiento de seguridad. Las restricciones de red de producción requieren que el alojamiento aplique las cabeceras de `public/_headers`. El sandbox de Python rechaza errores de integridad SHA-256 y metadatos de paquetes inválidos sin recurrir al Worker alternativo.

En grafos, `directed=False` indica aristas no dirigidas. Para listas de aristas con nodos numerados desde 1 usa `base=1, n=n`. En matrices, `absent=0` es el valor por defecto. Puedes elegir otro centinela, por ejemplo `absent=-999`, para admitir pesos cero.

## English

Open **Limits** to set the step count (1–100,000, default 5,000) and estimated trace memory (1–256 MiB, default 64 MiB). Settings persist in this browser and apply separately to each side of a comparison. Completed steps remain available after a limit is reached. Actual browser and program memory can exceed the estimate.

C++ supports a subset of the language. Python loads Pyodide from the application itself in a worker and previews up to 128 container entries. Run only trusted programs. Shared links contain readable code and input and open as temporary drafts. Copy edits before leaving. Production hosts must apply the worker headers in `public/_headers` for network restrictions to take effect. Python sandbox integrity failures and invalid package metadata stop execution rather than triggering the fallback worker.

## Development and verification

Use Node.js 24, npm, Python 3.12+ available as `python`, and GNU g++ for native comparisons.

```sh
npm ci
npm run dev
npm test
npm run test:python
npm run test:native
npm run build
npm run preview
```

GitHub Actions runs the checks on pushes and pull requests. The native comparison compiles only the fixed repository examples. The Python tests use CPython. Check Pyodide in a browser when changing the worker or deployment headers.

## Deployment

Both editions use the same engines and workers. Run `npm run build:standard` for the general workbench or `npm run build:oie` for the OIE Inicial course. Each command replaces `dist/`. Use `npm run preview` to check the selected edition.

The default `npm run build` uses the course interface when the checkout contains `.oie-edition`. Keep that marker on `oie-inicial` when syncing shared changes from `main`. Verify the lesson panel on the course site and the Memory & history tab on the general site after deployment.

Serve the generated `dist/` directory as static assets. The included `wrangler.jsonc` targets Cloudflare Workers Static Assets. Other hosts need equivalent response headers. The checks workflow does not publish the site.
