import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZapIcon } from '../components/Icons';

export interface OieMascotTourProps {
  open?: boolean;
  onClose: () => void;
}

interface TourStep {
  title: string;
  body: string;
  tip: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Qué hace cada panel',
    body: 'A la izquierda tienes la lección y los ejercicios del tema. En el centro editas el código C++ y los casos de prueba. A la derecha ves cada variable y la memoria paso a paso.',
    tip: 'Si necesitas más espacio para leer una traza larga, pulsa el icono de maximizar en la esquina de cualquier panel.',
  },
  {
    title: 'Entrada Fija frente a Interactiva',
    body: 'En entrada Fija escribes todos los datos antes de ejecutar. Si un problema conversa paso a paso con cin y cout, cambia a modo Interactiva en la pestaña Entrada (stdin).',
    tip: 'En modo interactivo usa endl (o flush) después de imprimir para que la salida llegue al instante.',
  },
  {
    title: 'Zoom para ocultar el relleno de C++',
    body: 'Pulsa Zoom en la barra del editor para esconder #include, using namespace std y int main(). Así te centras solo en el bucle o la función que estás estudiando.',
    tip: 'Puedes volver al archivo completo en cualquier momento pulsando Editar todo.',
  },
  {
    title: 'Verificar ejercicios (AC / WA)',
    body: 'En la pestaña Practicar del panel izquierdo puedes lanzar tu código contra los casos oficiales del tema y ver al instante si obtienes AC (correcto) o WA (respuesta incorrecta).',
    tip: 'Si falla un caso, haz clic sobre él para cargar su entrada en el visualizador y depurarlo paso a paso.',
  },
  {
    title: 'Atajos de teclado esenciales',
    body: 'Usa las flechas izquierda y derecha para retroceder o avanzar en la ejecución paso a paso sin soltar el teclado. Pulsa Esc para cerrar esta ventana o cualquier diálogo.',
    tip: 'Pulsa Consejo C++ abajo si quieres repasar errores frecuentes antes de empezar un problema.',
  },
];

const CPP_OIE_TIPS = [
  'División entera: 7 / 2 en int da 3, no 3.5. Usa double o 7.0 / 2 si necesitas decimales.',
  'Cuándo usar long long: si una suma o producto supera 2 * 10^9, int desborda; declara long long.',
  'Diferencia entre = y ==: = asigna un valor y == compara. En un if (x = 5) la condición siempre será cierta.',
  'cin vs getline: cin >> s se detiene en el primer espacio; usa getline(cin, s) para leer una línea entera.',
  'endl en interactivos: endl vacía el búfer de salida; úsalo cuando el juez espere tu respuesta antes de responder.',
];

export const OieMascotTour = React.memo(function OieMascotTour({
  open = true,
  onClose,
}: OieMascotTourProps) {
  const [step, setStep] = useState(0);
  const [tipIndex, setTipIndex] = useState<number | null>(null);

  const goToStep = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, next));
      if (clamped !== step) {
        setStep(clamped);
        setTipIndex(null);
      }
    },
    [step]
  );

  const handleNextTip = useCallback(() => {
    setTipIndex((prev) => (prev === null ? 0 : (prev + 1) % CPP_OIE_TIPS.length));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToStep(step + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToStep(step - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, goToStep, step]);

  if (!open) return null;

  const current = TOUR_STEPS[step];
  const isFirst = step === 0;
  const isLast = step === TOUR_STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guía rápida de VisualMania OIE Inicial"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-lg border border-active bg-elevated text-primary shadow-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-subtle flex items-center justify-between gap-3 bg-panel">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wide text-secondary">
              Guía OIE Inicial
            </span>
            <span className="px-1.5 py-0.5 rounded bg-elevated border border-subtle font-mono text-[10.5px] text-secondary tabular-nums">
              {step + 1} / {TOUR_STEPS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar guía"
            className="h-7 w-7 flex items-center justify-center rounded-[6px] text-secondary hover:text-primary hover:bg-hover"
          >
            <XIcon className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h2 className="text-[15px] font-semibold text-primary m-0 leading-snug">
              {current.title}
            </h2>
            <p className="text-[13px] text-secondary m-0 leading-relaxed">
              {current.body}
            </p>
          </div>

          <div
            className="rounded-md border px-3 py-2.5 text-[12px] leading-relaxed"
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
              {tipIndex !== null ? CPP_OIE_TIPS[tipIndex] : current.tip}
            </span>
          </div>

          <div className="flex items-center justify-center gap-1.5 pt-1">
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Ir al paso ${idx + 1}`}
                onClick={() => goToStep(idx)}
                className={`h-1.5 rounded-[3px] transition-all ${
                  idx === step ? 'w-5 bg-accent-run' : 'w-2 bg-subtle hover:bg-secondary'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="px-4 py-3 border-t border-subtle bg-panel flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isFirst}
              onClick={() => goToStep(step - 1)}
              className="h-8 px-3 rounded-[6px] bg-elevated border border-subtle hover:border-active text-[12px] font-medium text-primary disabled:opacity-35 inline-flex items-center gap-1"
            >
              <ChevronLeftIcon className="w-3.5 h-3.5" />
              <span>Atrás</span>
            </button>
            <button
              type="button"
              onClick={handleNextTip}
              className="h-8 px-2.5 rounded-[6px] bg-elevated border border-subtle hover:border-active text-[12px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1"
              title="Ver un consejo rápido de C++ para la OIE"
            >
              <ZapIcon className="w-3.5 h-3.5" />
              <span>Consejo C++</span>
            </button>
          </div>

          {isLast ? (
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-4 rounded-[6px] bg-accent-run text-white text-[12px] font-semibold hover:opacity-90"
            >
              Empezar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => goToStep(step + 1)}
              className="h-8 px-4 rounded-[6px] bg-accent-run text-white text-[12px] font-semibold hover:opacity-90 inline-flex items-center gap-1"
            >
              <span>Siguiente</span>
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
