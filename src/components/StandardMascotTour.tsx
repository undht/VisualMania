import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { Locale } from '../types/trace';
import { getStandardTips } from '../utils/stepExplainer';
import { CatMascot, type CatPose } from './CatMascot';
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZapIcon } from './Icons';

interface TourStep {
  id: string;
  title: string;
  body: string;
  tip: string;
  findTarget: () => HTMLElement | null;
}

function findButtonByAnyText(needles: string[]): HTMLElement | null {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('button'));
  const lowers = needles.map((n) => n.toLowerCase());
  return (
    buttons.find((b) => {
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const txt = (b.textContent ?? '').toLowerCase();
      return lowers.some((needle) => txt.includes(needle));
    }) ?? null
  );
}

function buildStandardTourSteps(locale: Locale): TourStep[] {
  const en = locale === 'en';
  if (en) {
    return [
      {
        id: 'welcome',
        title: 'Welcome to VisualMania',
        body: 'VisualMania runs C++ and Python 3 (including NumPy and Pandas) 100% locally in your browser with step-by-step tracing, 15 algorithm visualizers, Versus comparisons, and HD export.',
        tip: 'Use Left/Right arrow keys to walk through this tour, or click on me anytime for a quick tip.',
        findTarget: () => null,
      },
      {
        id: 'presets',
        title: 'Presets & C++ / Python switcher',
        body: 'Pick from 38 built-in Competitive Programming and Data Science presets, cycle with < > or shuffle, and switch between C++ and Python while keeping separate drafts and test cases.',
        tip: 'Standard Python runs on the instant pure-TS VM (<5 ms); importing NumPy or Pandas boots sandboxed Pyodide automatically.',
        findTarget: () => document.querySelector<HTMLElement>('header select'),
      },
      {
        id: 'run',
        title: 'Run & Trace (Ctrl+Enter)',
        body: 'Execute your code off the main thread in an isolated worker and record every line, variable mutation, call frame, and stdout write.',
        tip: 'The amber dot next to Run indicates your code or input changed since the last trace.',
        findTarget: () => findButtonByAnyText(['Run & Trace', 'Stop']),
      },
      {
        id: 'versus_predict',
        title: 'Versus & Predict modes',
        body: 'Compare two algorithms side by side in Versus mode (measuring steps and observed operations), or enable Predict mode to pause before key branches and test your intuition.',
        tip: 'Versus mode includes stress testing and growth measurement across input sizes.',
        findTarget: () => findButtonByAnyText(['Versus', 'Predict']),
      },
      {
        id: 'left_panel',
        title: 'Visualizer, Variables, Memory & Console',
        body: 'The left panel auto-detects 15 specialized views (recursion trees, graphs, DP tables, segment trees, NumPy heatmaps, Pandas tables), plus full variable inspection, memory history, and console.',
        tip: 'Scroll to zoom and drag to pan inside any visualizer canvas; double-click to reset the camera.',
        findTarget: () => findButtonByAnyText(['Visualizer', 'Variables']),
      },
      {
        id: 'editor',
        title: 'CodeMirror 6 Editor, Breakpoints & Zoom',
        body: 'Write code on the right, click the line-number gutter to set red breakpoints, hover any variable to inspect its live value, or switch between Full, Function, Step, and Zoom views.',
        tip: 'Add // @viz or # @viz directives if you want to pin a specific visualizer manually.',
        findTarget: () => document.querySelector<HTMLElement>('.cm-workbench-host'),
      },
      {
        id: 'drawer',
        title: 'Testcases, Interactive Stdin & Output',
        body: 'Manage multiple test cases with expected output diffing (AC / WA), switch stdin to Interactive mode to answer prompts live, or add custom Watch expressions.',
        tip: 'Use the Gen menu inside Testcase to generate random arrays, graphs, or trees in one click.',
        findTarget: () => findButtonByAnyText(['Testcase', 'Output']),
      },
      {
        id: 'tools',
        title: 'Limits (ZRAM), Share #vm= & HD Export',
        body: 'Adjust step/memory budgets or free idle RAM in Limits, copy a temporary #vm= share link, export interactive HTML decks / WebM / GIF / SVG, or toggle this pixel cat assistant.',
        tip: 'Shared #vm= links open in a temporary preview without overwriting your saved draft.',
        findTarget: () => findButtonByAnyText(['Limits', 'Share', 'Export']),
      },
      {
        id: 'timeline',
        title: 'Step-by-step Timeline',
        body: 'Scrub smoothly to any step, use Left/Right arrows or Space to play/pause, Step Over function calls, or jump directly to a Conditional Breakpoint (e.g. i == 5 && sum > 10).',
        tip: 'Open the ? button in the bottom-right corner or click Tour in my card whenever you want to replay this walkthrough.',
        findTarget: () => document.querySelector<HTMLElement>('footer'),
      },
    ];
  }

  return [
    {
      id: 'welcome',
      title: 'Bienvenido a VisualMania',
      body: 'VisualMania ejecuta C++ y Python 3 (incluyendo NumPy y Pandas) 100 % en tu navegador con traza paso a paso, 15 visualizadores de algoritmos, comparador Versus y exportación HD.',
      tip: 'Usa las flechas izquierda y derecha para recorrer el tutorial o haz clic sobre mí para ver consejos prácticos.',
      findTarget: () => null,
    },
    {
      id: 'presets',
      title: 'Selector de Presets y motor C++ / Python',
      body: 'Explora 38 problemas de Programación Competitiva y Ciencia de Datos, navega con < > o aleatorio, y cambia entre C++ y Python conservando borradores y casos independientes.',
      tip: 'Python normal corre en la VM rápida (<5 ms); si importas NumPy o Pandas, Pyodide aislado arranca automáticamente.',
      findTarget: () => document.querySelector<HTMLElement>('header select'),
    },
    {
      id: 'run',
      title: 'Ejecutar (Ctrl+Enter)',
      body: 'Ejecuta tu código en un Web Worker aislado sin congelar la interfaz y registra cada línea, mutación de variables, llamada y salida en consola.',
      tip: 'El punto naranja junto a Ejecutar indica que editaste el código o la entrada y conviene volver a ejecutar.',
      findTarget: () => findButtonByAnyText(['Ejecutar', 'Detener']),
    },
    {
      id: 'versus_predict',
      title: 'Modo Comparar (Versus) y Predice',
      body: 'Enfrenta dos soluciones lado a lado en Comparar midiendo pasos y operaciones observadas, o activa Predice para pausar antes de ramas clave y adivinar el siguiente paso.',
      tip: 'En Comparar puedes lanzar pruebas de estrés y medir el crecimiento de operaciones al variar n.',
      findTarget: () => findButtonByAnyText(['Comparar', 'Predice']),
    },
    {
      id: 'left_panel',
      title: 'Visualizador, Variables, Memoria y Consola',
      body: 'El panel izquierdo detecta automáticamente 15 vistas (árboles de recursión, grafos, tablas DP, segment trees, tensores NumPy y tablas Pandas) junto con variables e historial.',
      tip: 'Usa la rueda del ratón para hacer zoom y arrastra para mover la vista; doble clic restablece la cámara.',
      findTarget: () => findButtonByAnyText(['Visualizador', 'Variables']),
    },
    {
      id: 'editor',
      title: 'Editor CodeMirror 6, Breakpoints y Zoom',
      body: 'Escribe código a la derecha, haz clic en el margen para poner breakpoints rojos, pasa el ratón por una variable para ver su valor actual o alterna entre Todo, Función, Paso y Zoom.',
      tip: 'Añade directivas // @viz o # @viz si quieres fijar manualmente un visualizador concreto.',
      findTarget: () => document.querySelector<HTMLElement>('.cm-workbench-host'),
    },
    {
      id: 'drawer',
      title: 'Cajón inferior: Entrada, Salida y Observar',
      body: 'Gestiona múltiples casos de prueba con comprobación AC/WA, cambia a Entrada Interactiva para responder en directo o añade expresiones en Observar.',
      tip: 'El botón Gen dentro de Entrada crea arrays, grafos o árboles aleatorios en un clic.',
      findTarget: () => findButtonByAnyText(['Entrada', 'Salida']),
    },
    {
      id: 'tools',
      title: 'Límites (ZRAM), Compartir #vm= y Exportar HD',
      body: 'Configura pasos máximos o libera RAM desde Límites, comparte un enlace temporal #vm=, exporta presentaciones HTML / WebM / GIF / SVG o activa este asistente gatito.',
      tip: 'Los enlaces #vm= se abren como vista temporal sin sobrescribir tu borrador guardado.',
      findTarget: () => findButtonByAnyText(['Límites', 'Compartir', 'Exportar']),
    },
    {
      id: 'timeline',
      title: 'Línea de tiempo paso a paso',
      body: 'Arrastra la barra a cualquier paso, usa ← / → o Espacio para reproducir, salta funciones con Step Over o busca condiciones con BP Cond. (ej. i == 5 && sum > 10).',
      tip: 'Puedes repetir este tutorial cuando quieras desde el botón ? abajo a la derecha o pulsando Tour en mi bocadillo.',
      findTarget: () => document.querySelector<HTMLElement>('footer'),
    },
  ];
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const CAT_SIZE = 66;
const BUBBLE_W = 342;

function computePerch(rect: Rect | null): {
  catX: number;
  catY: number;
  bubbleX: number;
  bubbleY: number;
} {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!rect) {
    const bx = Math.max(16, Math.round((vw - BUBBLE_W) / 2));
    const by = Math.max(96, Math.round(vh * 0.34));
    return {
      catX: Math.round(bx + BUBBLE_W / 2 - CAT_SIZE / 2),
      catY: by - CAT_SIZE + 8,
      bubbleX: bx,
      bubbleY: by,
    };
  }

  const spaceBelow = vh - (rect.top + rect.height);
  const placeBelow = spaceBelow >= 235 || rect.top < 220;

  let bubbleX = Math.round(rect.left + rect.width / 2 - BUBBLE_W / 2);
  bubbleX = Math.max(16, Math.min(vw - BUBBLE_W - 16, bubbleX));

  let bubbleY = placeBelow
    ? Math.round(rect.top + rect.height + 20)
    : Math.round(rect.top - 225);
  bubbleY = Math.max(84, Math.min(vh - 220, bubbleY));

  let catX = Math.round(rect.left + Math.min(rect.width * 0.5, 90) - CAT_SIZE / 2);
  let catY = Math.round(rect.top - CAT_SIZE + 8);

  if (catY < 6) {
    catX = Math.round(bubbleX + 22);
    catY = Math.round(bubbleY - CAT_SIZE + 10);
  }
  catX = Math.max(10, Math.min(vw - CAT_SIZE - 10, catX));
  catY = Math.max(6, Math.min(vh - CAT_SIZE - 10, catY));

  return { catX, catY, bubbleX, bubbleY };
}

export interface StandardMascotTourProps {
  open?: boolean;
  locale: Locale;
  onClose: () => void;
}

export default React.memo(function StandardMascotTour({
  open = true,
  locale,
  onClose,
}: StandardMascotTourProps) {
  const language = useWorkbenchStore((s) => s.language);
  const steps = useMemo(() => buildStandardTourSteps(locale), [locale]);
  const tips = useMemo(() => getStandardTips(language, locale), [language, locale]);
  const en = locale === 'en';

  const [stepIdx, setStepIdx] = useState(0);
  const [tipIndex, setTipIndex] = useState<number | null>(null);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [catPos, setCatPos] = useState<{ x: number; y: number }>({ x: 200, y: 200 });
  const [bubblePos, setBubblePos] = useState<{ x: number; y: number }>({ x: 200, y: 260 });
  const [pose, setPose] = useState<CatPose>('idle');
  const [facing, setFacing] = useState<'right' | 'left'>('right');

  const catPosRef = useRef(catPos);
  catPosRef.current = catPos;
  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const hasMountedPos = useRef(false);

  const clearAnimations = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [];
  }, []);

  useEffect(() => {
    if (!open) {
      clearAnimations();
      hasMountedPos.current = false;
      setTipIndex(null);
      return;
    }
    setStepIdx(0);
    setTipIndex(null);
  }, [open, clearAnimations]);

  const jumpCatTo = useCallback(
    (destX: number, destY: number, isFinal: boolean) => {
      clearAnimations();
      const start = catPosRef.current;
      const dx = destX - start.x;
      const dy = destY - start.y;
      const dist = Math.hypot(dx, dy);

      if (Math.abs(dx) > 12) {
        setFacing(dx < 0 ? 'left' : 'right');
      }

      if (!hasMountedPos.current || dist < 10) {
        hasMountedPos.current = true;
        setCatPos({ x: destX, y: destY });
        setPose(isFinal ? 'happy' : 'talk');
        timersRef.current.push(
          setTimeout(() => setPose(isFinal ? 'happy' : 'idle'), 1100)
        );
        return;
      }

      setPose('crouch');
      timersRef.current.push(
        setTimeout(() => {
          setPose('jump');
          const duration = Math.max(340, Math.min(580, 280 + dist * 0.34));
          const arcHeight = Math.max(44, Math.min(135, dist * 0.26));
          const t0 = performance.now();

          const frame = (now: number) => {
            const raw = Math.min(1, (now - t0) / duration);
            const ease = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
            const x = start.x + dx * ease;
            const y = start.y + dy * ease - Math.sin(Math.PI * raw) * arcHeight;
            setCatPos({ x, y });

            if (raw < 1) {
              rafRef.current = requestAnimationFrame(frame);
            } else {
              rafRef.current = null;
              setPose('land');
              timersRef.current.push(
                setTimeout(() => {
                  setPose(isFinal ? 'happy' : 'talk');
                  timersRef.current.push(
                    setTimeout(() => setPose(isFinal ? 'happy' : 'idle'), 1150)
                  );
                }, 135)
              );
            }
          };
          rafRef.current = requestAnimationFrame(frame);
        }, 110)
      );
    },
    [clearAnimations]
  );

  useEffect(() => {
    if (!open) return;
    const step = steps[stepIdx] ?? steps[0];
    setTipIndex(null);

    const measureAndLeap = (instant = false) => {
      const el = step.findTarget();
      const r = el ? el.getBoundingClientRect() : null;
      const rect: Rect | null =
        r && r.width > 0 && r.height > 0
          ? { left: r.left, top: r.top, width: r.width, height: r.height }
          : null;
      setTargetRect(rect);
      const perch = computePerch(rect);
      setBubblePos({ x: perch.bubbleX, y: perch.bubbleY });
      const isFinal = stepIdx === steps.length - 1;
      if (instant) {
        setCatPos({ x: perch.catX, y: perch.catY });
      } else {
        jumpCatTo(perch.catX, perch.catY, isFinal);
      }
    };

    measureAndLeap(false);
    const onResize = () => measureAndLeap(true);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, stepIdx, steps, jumpCatTo]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        setStepIdx((i) => (i < steps.length - 1 ? i + 1 : i));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, steps.length, onClose]);

  const cycleTip = () => {
    setTipIndex((prev) => (prev === null ? 0 : (prev + 1) % tips.length));
    setPose('talk');
    timersRef.current.push(
      setTimeout(() => setPose(stepIdx === steps.length - 1 ? 'happy' : 'idle'), 1100)
    );
  };

  if (!open) return null;

  const step = steps[stepIdx] ?? steps[0];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === steps.length - 1;

  return (
    <div
      className="fixed inset-0 z-[100] select-none"
      role="dialog"
      aria-modal="true"
      aria-label={en ? 'VisualMania interactive tour' : 'Guía interactiva de VisualMania'}
    >
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/55 transition-opacity duration-200"
      />

      {targetRect && (
        <div
          className="fixed pointer-events-none rounded-lg transition-all duration-300"
          style={{
            left: Math.max(2, targetRect.left - 5),
            top: Math.max(2, targetRect.top - 5),
            width: targetRect.width + 10,
            height: targetRect.height + 10,
            border: '2px solid var(--accent-primary)',
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.42)',
          }}
        />
      )}

      <div
        className="fixed z-[102] rounded-lg border border-active bg-elevated text-primary shadow-2xl p-4 flex flex-col gap-2.5 transition-all duration-300"
        style={{
          left: bubblePos.x,
          top: bubblePos.y,
          width: BUBBLE_W,
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <span
              className="text-[10.5px] font-mono font-semibold uppercase tracking-wide"
              style={{ color: 'var(--accent-primary)' }}
            >
              {en
                ? `Step ${stepIdx + 1} of ${steps.length} · Tour`
                : `Paso ${stepIdx + 1} de ${steps.length} · Tutorial`}
            </span>
            <h3 className="text-[14px] font-semibold text-primary m-0 leading-snug">
              {step.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={en ? 'Close tour' : 'Cerrar tutorial'}
            className="h-6 w-6 shrink-0 rounded flex items-center justify-center text-secondary hover:text-primary hover:bg-hover"
          >
            <XIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-[12.5px] leading-relaxed text-secondary m-0">{step.body}</p>

        <div
          className="rounded-md px-2.5 py-2 text-[11.5px] leading-relaxed border"
          style={{
            borderColor: tipIndex !== null ? 'var(--accent-warn)' : 'var(--border-subtle)',
            backgroundColor: 'var(--bg-panel)',
          }}
        >
          <span
            className="font-semibold mr-1.5"
            style={{ color: tipIndex !== null ? 'var(--accent-warn)' : 'var(--accent-primary)' }}
          >
            {tipIndex !== null
              ? en ? 'Quick tip:' : 'Consejo:'
              : en ? 'In practice:' : 'En práctica:'}
          </span>
          <span className="text-primary">
            {tipIndex !== null ? tips[tipIndex] : step.tip}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={cycleTip}
            title={en ? 'Show a quick workbench tip' : 'Ver un consejo rápido'}
            className="h-7 px-2 rounded-md border border-subtle bg-panel hover:border-active text-[11px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1"
          >
            <ZapIcon className="w-3 h-3" />
            <span>{en ? 'Tip' : 'Consejo'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="h-7 px-2 rounded-md border border-subtle bg-panel hover:border-active text-[11.5px] font-medium text-primary inline-flex items-center gap-0.5"
              >
                <ChevronLeftIcon className="w-3.5 h-3.5" />
                <span>{en ? 'Back' : 'Atrás'}</span>
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                onClick={onClose}
                className="h-7 px-3 rounded-md bg-accent-run text-white text-[11.5px] font-semibold hover:opacity-90"
              >
                {en ? 'Finish' : 'Empezar'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                className="h-7 px-3 rounded-md bg-accent-run text-white text-[11.5px] font-semibold hover:opacity-90 inline-flex items-center gap-0.5"
              >
                <span>{en ? 'Next' : 'Siguiente'}</span>
                <ChevronRightIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div
        onClick={cycleTip}
        title={en ? 'Click for a quick tip' : 'Haz clic para ver un consejo'}
        className="fixed z-[103] cursor-pointer"
        style={{
          left: catPos.x,
          top: catPos.y,
          width: CAT_SIZE,
          height: CAT_SIZE,
        }}
      >
        <CatMascot size={CAT_SIZE} pose={pose} facing={facing} />
      </div>
    </div>
  );
});
