# VisualMania

Open-source, 100% client-side step-by-step code visualizer for Competitive Programming (C++ & Python), engineered for low RAM/CPU usage and smooth 60 FPS interaction.

Herramienta web open-source de visualización paso a paso para Programación Competitiva (C++ y Python), ejecutada al 100% en el navegador con bajo consumo de RAM/CPU y fluidez a 60 FPS.

---

## English

### Features (Phase 1)
- **100% Client-Side C++ Tracer in Web Worker**: Deterministic execution off the UI thread with instant Stop/cancel for infinite loops and Copy-on-Write structural sharing (`valuePool` + 32-step keyframes + diffs).
- **Precision Dev Workbench UI**: Carbon Ink dark theme & Technical Paper light theme, edge-to-edge 1px hairline panels, CodeMirror 6 IDE editor (`Todo | Función | Paso a paso`, breakpoints, hover variable tooltips), and DAW-style timeline scrubber.
- **Lazy-Loaded Phase 1 Visualizers**: Decision/Recursion Tree (pan & zoom), 1D Arrays / Sliding Window / Binary Search / Monotonic Bars, and STL Containers (`vector`, `stack`, `queue`, `deque`, `priority_queue`, `map`, `set`, `bitset`).
- **ES | EN Internationalization & Persistence**: Live language switching (including step-by-step narration) and automatic `localStorage` persistence.

### Local Development
```bash
npm install
npm run dev
```

Production build check:
```bash
npm run build
npm run preview
```

### Deploy to GitHub Pages (2 clicks)
This repository already includes `.github/workflows/deploy.yml` and `base: './'` in `vite.config.ts`.
1. Push your code to the `main` branch on GitHub.
2. Open **Settings → Pages** in your GitHub repository and set **Source** to **GitHub Actions**.

Every push to `main` will automatically build and publish VisualMania.

---

## Español

### Características (Fase 1)
- **Motor C++ determinista en Web Worker**: Ejecución fuera del hilo de UI con botón Stop para bucles infinitos y almacenamiento eficiente mediante Copy-on-Write (`valuePool` + keyframes cada 32 pasos + diffs).
- **Interfaz Precision Dev Workbench**: Temas Carbon Ink (oscuro) y Technical Paper (claro), paneles acoplados con divisores de 1px, editor CodeMirror 6 (`Todo | Función | Paso a paso`, breakpoints, tooltips de variables al pasar el ratón) y timeline inferior estilo DAW.
- **Visualizadores Fase 1 con Lazy Loading**: Árbol de Decisión / Recursión (pan & zoom), Arrays 1D / Sliding Window / Binary Search / Monotonic Bars y Contenedores STL (`vector`, `stack`, `queue`, `deque`, `priority_queue`, `map`, `set`, `bitset`).
- **Selector ES | EN y Persistencia**: Cambio instantáneo de idioma (incluida la narración paso a paso) y guardado automático en `localStorage`.

### Uso Local
```bash
npm install
npm run dev
```

Compilación de producción:
```bash
npm run build
npm run preview
```

### Despliegue en GitHub Pages (en 2 clics)
El repositorio ya incluye `.github/workflows/deploy.yml` y `base: './'` en `vite.config.ts`.
1. Sube el código a la rama `main` en GitHub.
2. Ve a **Settings → Pages** en tu repositorio y selecciona **Source → GitHub Actions**.

Cada `push` a `main` compilará y publicará VisualMania automáticamente.
