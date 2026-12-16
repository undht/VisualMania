import React, { useEffect, useRef, useState } from 'react';
import type { Locale } from '../types/trace';
import { PlayIcon, XIcon } from './Icons';

interface GuideItem {
  name: string;
  tag?: string;
  desc: string;
}

interface GuideSection {
  id: string;
  title: string;
  intro: string;
  items: GuideItem[];
}

const GUIDE_CONTENT: Record<Locale, GuideSection[]> = {
  es: [
    {
      id: 'start',
      title: 'Inicio y Barra Superior',
      intro: 'Controles principales para elegir lenguaje, problema y ejecutar trazas paso a paso 100% en local.',
      items: [
        { name: 'Selector de Presets + < > 🔀', tag: 'Barra superior', desc: 'Cambia entre problemas de Programación Competitiva y Ciencia de Datos, navega al anterior/siguiente o carga uno aleatorio.' },
        { name: 'C++ / Python', tag: 'Motor dual', desc: 'Cada lenguaje guarda su propio borrador y casos de prueba. Python usa una VM rápida en TypeScript (<5 ms) y activa Pyodide aislado automáticamente para NumPy/Pandas.' },
        { name: 'Ejecutar / Detener', tag: 'Ctrl+Enter', desc: 'Compila o interpreta el código en un Web Worker sin congelar la interfaz y genera todos los pasos navegables.' },
        { name: 'Comparar (Versus)', tag: 'Lado a lado', desc: 'Enfrenta dos soluciones (por ejemplo, recursión ingenua vs DP o O(N²) vs Sliding Window) midiendo pasos y operaciones.' },
        { name: 'Predice', tag: 'Didáctico', desc: 'Pausa la traza antes de ramas condicionales, llamadas recursivas o punteros clave para que adivines el siguiente paso.' },
      ],
    },
    {
      id: 'editor',
      title: 'Editor y Directivas @viz',
      intro: 'Editor CodeMirror 6 con depuración visual y sugerencias explícitas de visualización.',
      items: [
        { name: 'Breakpoints (clic en el margen)', tag: 'Punto rojo', desc: 'Haz clic junto al número de línea para fijar una pausa. La reproducción automática se detiene al llegar a esa línea.' },
        { name: 'Inspección al pasar el ratón', tag: 'Hover', desc: 'Coloca el cursor sobre cualquier variable del código para ver su valor exacto en el paso actual.' },
        { name: 'Modos: Todo / Función / Paso', tag: 'Vista código', desc: 'Alterna entre el archivo completo, solo la función activa o las líneas ya ejecutadas más la siguiente.' },
        { name: 'Directivas // @viz o # @viz', tag: 'Opcional', desc: 'Fuerza un visualizador concreto si la autodetección no basta (ej. # @viz graph(adj, dist=dist), # @viz dp(dp), # @viz array(a, pointers=[l, r])).' },
        { name: 'Paneles redimensionables', tag: 'Layout', desc: 'Arrastra los divisores entre tarjetas o haz doble clic sobre un divisor para restaurar su tamaño original.' },
      ],
    },
    {
      id: 'timeline',
      title: 'Línea de Tiempo y Navegación',
      intro: 'Control preciso hacia adelante y atrás en cualquier punto de la ejecución.',
      items: [
        { name: 'Reproducir / Pausa y Velocidad', tag: '0.5x – 4x', desc: 'Avanza automáticamente por la traza con la barra de progreso sincronizada sin re-renders.' },
        { name: 'Paso anterior / siguiente', tag: '← / →', desc: 'Inspecciona mutaciones línea por línea. Los marcadores de color en la barra indican llamadas (azul), retornos (ámbar) y salidas (verde).' },
        { name: 'Saltar (Step Over)', tag: 'Funciones', desc: 'Salta por encima de la llamada actual hasta volver al mismo nivel de pila.' },
        { name: 'Ir a Breakpoint', tag: 'Pausa roja', desc: 'Salta directamente al siguiente paso donde se ejecuta una línea marcada con breakpoint.' },
        { name: 'BP Condicional', tag: 'Expresión', desc: 'Busca el próximo paso donde se cumple una condición (ej. i == 5 && total > 10).' },
      ],
    },
    {
      id: 'visualizers',
      title: 'Visualizadores CP (15 motores)',
      intro: 'Se activan automáticamente según las estructuras de tu programa y permiten zoom/pan con rueda y arrastre.',
      items: [
        { name: 'Árbol de Recursión', tag: 'Canvas', desc: 'Expande llamadas recursivas mostrando casos base, aciertos de memoización (MEMO) y valores de retorno.' },
        { name: 'Arrays, Ventanas y Búsqueda Binaria', tag: '1D / Barras', desc: 'Resalta punteros (l, r, lo, mid, hi), ventanas deslizantes, mitades descartadas y barras monotónicas.' },
        { name: 'Grafos, UFDS, Árboles y Trie', tag: 'Nodos', desc: 'Visualiza BFS/DFS/Dijkstra con relajaciones, MST de Kruskal con DSU, árboles binarios y tries de prefijos.' },
        { name: 'DP 2D, Grid/Laberinto y Criba', tag: 'Matrices', desc: 'Flechas de transición DP, laberintos 2D con distancias y Criba de Eratóstenes.' },
        { name: 'STL, Segment Tree, Fenwick y Bitmask', tag: 'Estructuras', desc: 'Pila, cola, deque, heap binario, map/set, árboles de segmentos con lazy propagation, BIT y bits activos.' },
      ],
    },
    {
      id: 'ds',
      title: 'NumPy y Pandas',
      intro: 'Ejecución real de CPython + wheels locales verificados con SHA-256 en sandbox aislado.',
      items: [
        { name: 'Tensores NumPy 1D / 2D / 3D', tag: 'Canvas', desc: 'Selector de cortes 3D (< [0, :, :] >), mapa de calor divergente (azul positivo / rojo negativo), vista plana y barras 1D.' },
        { name: 'Métricas e Inspector NumPy', tag: 'Hover', desc: 'Muestra shape, dtype, tamaño, min, max, media (μ), desviación (σ), suma (Σ), conteo True, NaN e Inf. Pasa el ratón por cualquier celda para leer su coordenada.' },
        { name: 'Pandas DataFrame y Series', tag: 'Tabla', desc: 'Soporta índices nombrados y MultiIndex, tipos por columna (dtype), valores null/NaN y estadísticas resumidas por columna.' },
        { name: 'Filtro, Ordenación y Diff', tag: 'Interactivo', desc: 'Filtra filas en vivo, haz clic en cualquier cabecera para ordenar y activa Diff para ver columnas nuevas, filas nuevas y celdas modificadas con su valor anterior.' },
      ],
    },
    {
      id: 'cases',
      title: 'Entrada, Salida y Variables',
      intro: 'Panel inferior colapsable y pestaña de variables para depurar sin llenar el código de prints.',
      items: [
        { name: 'Entrada Fija e Interactiva', tag: 'Testcase', desc: 'Resalta qué caracteres de stdin ya se consumieron. En modo Interactivo puedes escribir respuestas línea a línea mientras el programa espera.' },
        { name: 'Múltiples Casos y Juez Batch', tag: 'AC / WA', desc: 'Añade varios casos, define la salida esperada y pulsa "Ejecutar todos" para comparar esperado vs obtenido automáticamente.' },
        { name: 'Generador Aleatorio (Gen)', tag: 'CP', desc: 'Crea arrays ordenados/aleatorios, grafos o árboles con un clic para probar casos borde.' },
        { name: 'Variables y Watchpoints', tag: 'Variables', desc: 'Fija variables importantes (Pin), oculta visualizadores, salta al cambio anterior/siguiente de una variable y evalúa expresiones personalizadas en Observar.' },
      ],
    },
    {
      id: 'advanced',
      title: 'Memoria, Exportar y Atajos',
      intro: 'Herramientas pensadas para consumir poca RAM y compartir explicaciones claras.',
      items: [
        { name: 'Límites y ZRAM', tag: 'Bajo RAM', desc: 'Configura pasos máximos, límite de memoria y overflow estricto de C++. Las trazas largas comprimen páginas frías en ZRAM y el botón "Liberar RAM" limpia workers inactivos.' },
        { name: 'Errores frecuentes y operaciones', tag: 'Barra estado', desc: 'Detecta posibles errores típicos de CP (= en condición, overflow 32-bit, fuera de rango) y cuenta eventos observados.' },
        { name: 'Compartir y Exportar HD', tag: 'SVG/GIF/WebM', desc: 'Genera enlaces #vm= temporales sin sobrescribir borradores o exporta en SVG, GIF, WebM y presentación HTML interactiva.' },
        { name: 'Atajos de teclado', tag: 'Teclado', desc: 'Ctrl/Cmd+Enter: Ejecutar · Espacio: Play/Pausa · ← / →: Paso atrás/adelante · Esc: Restaurar panel o cerrar ventana.' },
      ],
    },
  ],
  en: [
    {
      id: 'start',
      title: 'Getting Started & Top Bar',
      intro: 'Core controls to pick a language, load a preset, and run 100% local step-by-step traces.',
      items: [
        { name: 'Preset Selector + < > 🔀', tag: 'Top bar', desc: 'Switch between Competitive Programming and Data Science presets, cycle previous/next, or jump to a random example.' },
        { name: 'C++ / Python', tag: 'Dual engine', desc: 'Each language keeps its own draft and test cases. Python runs on a fast pure-TS VM (<5 ms) and boots sandboxed Pyodide automatically for NumPy/Pandas.' },
        { name: 'Run & Trace / Stop', tag: 'Ctrl+Enter', desc: 'Executes in a Web Worker off the main thread and records navigable step snapshots.' },
        { name: 'Versus Mode', tag: 'Side by side', desc: 'Compare two implementations (e.g. naive recursion vs DP or O(N²) vs Sliding Window) by step count and observed operations.' },
        { name: 'Predict Mode', tag: 'Didactic', desc: 'Pauses before key branches, recursive calls, or pointer moves so you can predict the next step.' },
      ],
    },
    {
      id: 'editor',
      title: 'Editor & @viz Directives',
      intro: 'CodeMirror 6 editor with visual debugging and explicit visualization hints.',
      items: [
        { name: 'Breakpoints (click gutter)', tag: 'Red dot', desc: 'Click beside a line number to toggle a breakpoint. Playback stops automatically when execution hits it.' },
        { name: 'Hover inspection', tag: 'Hover', desc: 'Hover any variable in the editor to see its exact value at the current step.' },
        { name: 'View modes: Full / Function / Step', tag: 'Code view', desc: 'Toggle between the full file, only the active function, or executed lines plus the next line.' },
        { name: '// @viz or # @viz directives', tag: 'Optional', desc: 'Pin a specific visualizer when auto-detection is not enough (e.g. # @viz graph(adj, dist=dist), # @viz dp(dp), # @viz array(a, pointers=[l, r])).' },
        { name: 'Resizable cards', tag: 'Layout', desc: 'Drag dividers between panels or double-click any divider to reset its default split.' },
      ],
    },
    {
      id: 'timeline',
      title: 'Timeline & Stepping',
      intro: 'Scrub forward and backward through any point in execution.',
      items: [
        { name: 'Play / Pause & Speed', tag: '0.5x – 4x', desc: 'Auto-plays the trace using an imperative playhead with zero React re-renders per frame.' },
        { name: 'Step Back / Forward', tag: '← / →', desc: 'Inspect mutations line by line. Colored ticks mark calls (blue), returns (amber), and stdout writes (green).' },
        { name: 'Step Over', tag: 'Calls', desc: 'Skip over the current function call until execution returns to the same stack depth.' },
        { name: 'Next Breakpoint', tag: 'Red stop', desc: 'Jump straight to the next step landing on a breakpoint line.' },
        { name: 'Conditional Breakpoint', tag: 'Expression', desc: 'Jump to the next step where a custom expression evaluates truthy (e.g. i == 5 && sum > 10).' },
      ],
    },
    {
      id: 'visualizers',
      title: 'CP Visualizers (15 engines)',
      intro: 'Auto-detected from your structures with cursor-centered wheel zoom and drag pan.',
      items: [
        { name: 'Recursion Tree', tag: 'Canvas', desc: 'Shows call tree expansion, base cases, memoization hits (MEMO), and bubbling return values.' },
        { name: 'Arrays, Windows & Binary Search', tag: '1D / Bars', desc: 'Highlights pointers (l, r, lo, mid, hi), sliding windows, eliminated halves, and monotonic bars.' },
        { name: 'Graphs, UFDS, Trees & Trie', tag: 'Nodes', desc: 'Visualizes BFS/DFS/Dijkstra relaxations, Kruskal MST with DSU, binary trees, and prefix tries.' },
        { name: '2D DP, Grid/Maze & Sieve', tag: 'Grids', desc: 'DP transition arrows and optimal path, 2D maze BFS distances, and Sieve of Eratosthenes.' },
        { name: 'STL, Segment Tree, Fenwick & Bitmask', tag: 'Structures', desc: 'Stack, queue, deque, binary heap, map/set, lazy segment trees, Fenwick BIT, and bit subsets.' },
      ],
    },
    {
      id: 'ds',
      title: 'NumPy & Pandas',
      intro: 'Real CPython execution with local SHA-256 verified wheels inside an opaque-origin sandbox.',
      items: [
        { name: 'NumPy 1D / 2D / 3D Tensors', tag: 'Canvas', desc: 'Interactive 3D slice pager (< [0, :, :] >), diverging heatmap (blue positive / red negative), plain grid, and 1D bar chart.' },
        { name: 'NumPy Stats & Cell Inspector', tag: 'Hover', desc: 'Displays shape, dtype, size, min, max, mean (μ), std (σ), sum (Σ), True count, NaN, and Inf. Hover any cell to inspect coordinates.' },
        { name: 'Pandas DataFrame & Series', tag: 'Table', desc: 'Supports named indices and MultiIndex, column dtypes, null/NaN badges, and per-column summary stats.' },
        { name: 'Filter, Sort & Step Diff', tag: 'Interactive', desc: 'Filter rows live, click column headers to sort, and toggle Diff to highlight new columns, new rows, and mutated cells with previous values.' },
      ],
    },
    {
      id: 'cases',
      title: 'Testcases, Output & Variables',
      intro: 'Collapsible bottom drawer and inspector tabs to debug without cluttering code with prints.',
      items: [
        { name: 'Fixed & Interactive Stdin', tag: 'Testcase', desc: 'Highlights consumed stdin characters. Interactive mode lets you type values live as the program waits for input.' },
        { name: 'Multi-Test Batch Judge', tag: 'AC / WA', desc: 'Add multiple test cases with optional expected output and click "Run all" to diff expected vs actual stdout.' },
        { name: 'Random Generator (Gen)', tag: 'CP', desc: 'Generate sorted/random arrays, graphs, or trees in one click to stress-test edge cases.' },
        { name: 'Variables & Watchpoints', tag: 'Inspector', desc: 'Pin key variables, hide visualizers, jump to previous/next write of any variable, and track custom Watch expressions.' },
      ],
    },
    {
      id: 'advanced',
      title: 'Memory, Export & Shortcuts',
      intro: 'Built for low RAM usage and clean educational exports.',
      items: [
        { name: 'Limits & ZRAM Cache', tag: 'Low RAM', desc: 'Configure max steps, trace memory, and strict C++ int wrap. Long traces compress cold pages in ZRAM, and "Free RAM" reclaims idle workers.' },
        { name: 'Common coding mistakes and operations', tag: 'Status bar', desc: 'Flags common pitfalls (= in condition, 32-bit overflow, out-of-bounds) and tracks observed event counts.' },
        { name: 'Share & HD Export', tag: 'SVG/GIF/WebM', desc: 'Create temporary #vm= share links without overwriting drafts, or export SVG, GIF, WebM, and interactive HTML decks.' },
        { name: 'Keyboard Shortcuts', tag: 'Keys', desc: 'Ctrl/Cmd+Enter: Run · Space: Play/Pause · ← / →: Step back/forward · Esc: Restore panel or close modal.' },
      ],
    },
  ],
};

export default React.memo(function GuideModal({
  locale,
  onClose,
  onStartTour,
}: {
  locale: Locale;
  onClose: () => void;
  onStartTour?: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sections = GUIDE_CONTENT[locale];
  const [activeId, setActiveId] = useState(sections[0].id);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) dlg.showModal();
  }, []);

  const current = sections.find((s) => s.id === activeId) ?? sections[0];

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current?.close();
      }}
      aria-labelledby="vm-guide-title"
      className="m-auto w-[min(94vw,48rem)] max-h-[84vh] rounded-lg border border-active bg-panel text-primary p-0 overflow-hidden backdrop:bg-black/65"
    >
      <div className="flex flex-col max-h-[84vh]">
        {/* Header */}
        <div className="h-11 shrink-0 bg-elevated border-b border-subtle px-4 flex items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-5 h-5 rounded flex items-center justify-center font-mono text-[11px] font-bold bg-panel border border-subtle"
              style={{ color: 'var(--accent-primary)' }}
              aria-hidden="true"
            >
              ?
            </span>
            <h2 id="vm-guide-title" className="text-[13px] font-semibold text-primary m-0 truncate">
              {locale === 'es'
                ? 'Guía rápida de VisualMania — ¿Qué hace cada función?'
                : 'VisualMania Quick Guide — What each feature does'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onStartTour && (
              <button
                type="button"
                onClick={onStartTour}
                className="h-7 px-2.5 rounded-md bg-accent-primary text-white text-[11.5px] font-semibold hover:opacity-90 inline-flex items-center gap-1.5 shrink-0"
              >
                <PlayIcon className="w-3 h-3 fill-current" />
                <span>{locale === 'es' ? 'Ver tutorial de la interfaz' : 'Interactive interface tour'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label={locale === 'es' ? 'Cerrar' : 'Close'}
              className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <XIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Sidebar tabs + Content */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          <nav
            aria-label={locale === 'es' ? 'Secciones de la guía' : 'Guide sections'}
            className="sm:w-48 shrink-0 bg-elevated/60 border-b sm:border-b-0 sm:border-r border-subtle p-2 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto"
          >
            {sections.map((sec) => {
              const active = sec.id === current.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveId(sec.id)}
                  className={`px-2.5 py-1.5 rounded text-left text-[12px] whitespace-nowrap sm:whitespace-normal shrink-0 ${
                    active
                      ? 'bg-control text-primary font-semibold'
                      : 'text-secondary hover:text-primary hover:bg-hover'
                  }`}
                >
                  {sec.title}
                </button>
              );
            })}
          </nav>

          <div className="flex-1 min-w-0 overflow-y-auto p-4 flex flex-col gap-3">
            <div>
              <h3 className="text-[14px] font-semibold text-primary m-0">{current.title}</h3>
              <p className="text-[12px] text-secondary mt-1 mb-0">{current.intro}</p>
            </div>

            <div className="flex flex-col divide-y divide-subtle border border-subtle rounded-md bg-elevated/30">
              {current.items.map((item) => (
                <div key={item.name} className="px-3 py-2.5 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-primary">{item.name}</span>
                    {item.tag && (
                      <span className="px-1.5 py-0.5 rounded bg-elevated border border-subtle font-mono text-[10px] text-secondary shrink-0">
                        {item.tag}
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-secondary leading-relaxed m-0">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="h-9 shrink-0 bg-elevated border-t border-subtle px-4 flex items-center justify-between gap-2 text-[11px] text-muted select-none">
          <span className="truncate">
            © 2026 <strong className="text-secondary font-medium">Cristian Opait, David Fuertes Blanco</strong> · GNU AGPL-3.0
          </span>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="h-6 px-2.5 rounded bg-control text-primary font-medium hover:bg-hover"
          >
            {locale === 'es' ? 'Cerrar (Esc)' : 'Close (Esc)'}
          </button>
        </div>
      </div>
    </dialog>
  );
});
