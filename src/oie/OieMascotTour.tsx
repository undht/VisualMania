import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZapIcon } from '../components/Icons';
import { OieCatMascot, type CatPose } from './OieCatMascot';

interface TourStep {
  id: string;
  title: string;
  body: string;
  tip: string;
  findTarget: () => HTMLElement | null;
}

function findButtonByText(needle: string): HTMLElement | null {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('button'));
  const lower = needle.toLowerCase();
  return (
    buttons.find((b) => {
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      return (b.textContent ?? '').toLowerCase().includes(lower);
    }) ?? null
  );
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'VisualMania · OIE Nivel Inicial (C++)',
    body: 'Esta edición reúne los 13 temas oficiales del curso inicial en C++ con su teoría completa, 81 deberes de AceptaElReto y Project Euler, y un visualizador paso a paso sin instalar compiladores.',
    tip: 'Usa las flechas izquierda y derecha para recorrer la guía o haz clic sobre mí para ver consejos prácticos de C++.',
    findTarget: () => null,
  },
  {
    id: 'topics',
    title: 'Selector de temas y progreso global',
    body: 'Aquí cambias entre los 13 temas agrupados por bloque y ves cuántos ejercicios llevas resueltos en cada uno. El botón de progreso de al lado permite exportar o importar tu avance si cambias de ordenador.',
    tip: 'Las flechas < y > avanzan al tema anterior o siguiente sin abrir el desplegable.',
    findTarget: () => document.querySelector<HTMLElement>('header select'),
  },
  {
    id: 'left_panel',
    title: 'Panel izquierdo: Teoría, Visualizador y Variables',
    body: 'La pantalla se divide en dos columnas. En esta columna izquierda alternas entre la teoría del manual (con botones para probar cada ejemplo y preguntas rápidas), el visualizador animado y el inspector de variables.',
    tip: 'Lee primero los apartados cortos y prueba las 2 preguntas de "¿Qué imprime esto?" antes de abrir los deberes.',
    findTarget: () => findButtonByText('Teoría') ?? findButtonByText('Lección y Sintaxis'),
  },
  {
    id: 'practice',
    title: 'Arena Practicar (81 deberes oficiales)',
    body: 'Desde Practicar lanzas tu solución contra los casos del tema (AC o WA), consultas pistas, abres el enunciado original en AceptaElReto o copias el código limpio con el esqueleto para el juez.',
    tip: 'Si un caso devuelve WA, revisa tu salida esperada frente a la real o pulsa Ver solución animada para compararlo paso a paso.',
    findTarget: () => findButtonByText('Practicar'),
  },
  {
    id: 'editor',
    title: 'Editor C++ y traductor de errores',
    body: 'En la columna derecha escribes tu código. Si cometes un error de compilación o ejecución (como olvidar un punto y coma o salirte de un vector), apareceré arriba para explicártelo en español claro.',
    tip: 'Usa el botón Plantilla en la cabecera del editor si quieres empezar desde un int main() limpio.',
    findTarget: () => document.querySelector<HTMLElement>('.cm-workbench-host'),
  },
  {
    id: 'zoom',
    title: 'Modo Zoom para quitar el relleno de C++',
    body: 'Cuando estés revisando un bucle for, un while o un if, pulsa Zoom para ocultar #include, using namespace std y int main(). Verás solo el bloque activo junto con los valores actuales de las variables.',
    tip: 'Pulsa Editar todo en cualquier momento para volver a modificar el archivo completo.',
    findTarget: () => findButtonByText('Zoom'),
  },
  {
    id: 'run',
    title: 'Ejecutar (Ctrl+Enter) y modo Predice',
    body: 'Ejecutar compila tu programa y graba todos sus pasos. Si activas Predice, el visualizador se detendrá antes de cada condición o salto para retarte a adivinar qué hará el programa.',
    tip: 'El punto naranja junto a Ejecutar avisa de que editaste el código y conviene volver a ejecutar.',
    findTarget: () => findButtonByText('Ejecutar') ?? findButtonByText('Detener'),
  },
  {
    id: 'drawer',
    title: 'Cajón inferior: Entrada, Salida y Observar',
    body: 'Debajo del editor configuras los datos que leerá cin (en modo Fija para casos completos o Interactiva para escribir en directo), revisas cout y añades expresiones en Observar.',
    tip: 'En problemas interactivos usa siempre endl o cout.flush() después de imprimir.',
    findTarget: () => findButtonByText('Entrada'),
  },
  {
    id: 'timeline',
    title: 'Línea de tiempo paso a paso',
    body: 'Abajo controlas la animación: avanza o retrocede con las flechas del teclado, pulsa Espacio para reproducir, ajusta la velocidad (0.5x a 4x) o haz clic en el margen del editor para poner puntos de ruptura.',
    tip: 'Pulsa mi icono en la esquina inferior derecha siempre que quieras repetir esta guía.',
    findTarget: () => document.querySelector<HTMLElement>('footer'),
  },
];

const CPP_OIE_TIPS = [
  'División entera: 7 / 2 en int da 3, no 3.5. Usa double o 7.0 / 2 si necesitas decimales.',
  'Overflow en int: si una suma o producto supera 2 * 10^9, declara la variable como long long.',
  'Asignación vs comparación: = guarda un valor y == compara. Un if (x = 5) siempre será cierto.',
  'cin vs getline: cin >> s corta en el primer espacio; usa cin.ignore() y getline(cin, s) para líneas enteras.',
  'Índices en C++: un vector<int> v(n) va de v[0] a v[n - 1]. Acceder a v[n] sale fuera de rango.',
  'Problemas interactivos: escribe endl (no solo "\\n") para vaciar el búfer antes de leer la respuesta del juez.',
];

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

export interface OieMascotTourProps {
  open?: boolean;
  onClose: () => void;
}

export const OieMascotTour = React.memo(function OieMascotTour({
  open = true,
  onClose,
}: OieMascotTourProps) {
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
    const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];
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
      const isFinal = stepIdx === TOUR_STEPS.length - 1;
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
  }, [open, stepIdx, jumpCatTo]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        setStepIdx((i) => (i < TOUR_STEPS.length - 1 ? i + 1 : i));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const cycleCppTip = () => {
    setTipIndex((prev) => (prev === null ? 0 : (prev + 1) % CPP_OIE_TIPS.length));
    setPose('talk');
    timersRef.current.push(
      setTimeout(() => setPose(stepIdx === TOUR_STEPS.length - 1 ? 'happy' : 'idle'), 1100)
    );
  };

  if (!open) return null;

  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[100] select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Guía interactiva de VisualMania OIE Inicial"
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
              Paso {stepIdx + 1} de {TOUR_STEPS.length} · Guía OIE
            </span>
            <h3 className="text-[14px] font-semibold text-primary m-0 leading-snug">
              {step.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar guía"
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
            {tipIndex !== null ? 'Consejo C++:' : 'En práctica:'}
          </span>
          <span className="text-primary">
            {tipIndex !== null ? CPP_OIE_TIPS[tipIndex] : step.tip}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={cycleCppTip}
            title="Ver un consejo práctico de C++ para la OIE"
            className="h-7 px-2 rounded-md border border-subtle bg-panel hover:border-active text-[11px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1"
          >
            <ZapIcon className="w-3 h-3" />
            <span>Consejo C++</span>
          </button>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="h-7 px-2 rounded-md border border-subtle bg-panel hover:border-active text-[11.5px] font-medium text-primary inline-flex items-center gap-0.5"
              >
                <ChevronLeftIcon className="w-3.5 h-3.5" />
                <span>Atrás</span>
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                onClick={onClose}
                className="h-7 px-3 rounded-md bg-accent-run text-white text-[11.5px] font-semibold hover:opacity-90"
              >
                Empezar
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
                className="h-7 px-3 rounded-md bg-accent-run text-white text-[11.5px] font-semibold hover:opacity-90 inline-flex items-center gap-0.5"
              >
                <span>Siguiente</span>
                <ChevronRightIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div
        onClick={cycleCppTip}
        title="Haz clic para ver un consejo práctico de C++"
        className="fixed z-[103] cursor-pointer"
        style={{
          left: catPos.x,
          top: catPos.y,
          width: CAT_SIZE,
          height: CAT_SIZE,
        }}
      >
        <OieCatMascot size={CAT_SIZE} pose={pose} facing={facing} />
      </div>
    </div>
  );
});
