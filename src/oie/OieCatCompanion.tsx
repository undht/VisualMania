import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  XIcon,
  ZapIcon,
} from '../components/Icons';
import { useCatDock } from '../hooks/useCatDock';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStepLine } from '../types/traceHelpers';
import { OieCatMascot, type CatPose } from './OieCatMascot';
import {
  OIE_ACTIVE_EXERCISE_EVENT,
  buildExerciseHints,
  getActiveOieExercise,
  setActiveOieExercise,
} from './oieActiveExercise';
import { translateCppError } from './oieErrorTranslator';
import type { OieExercise } from './oieExercises';
import { explainCurrentStep, getTopicTips } from './oieStepExplainer';

export interface OieVerdictDetail {
  kind: 'ac' | 'wa' | 'err' | 'quiz_ok' | 'quiz_wrong';
  title: string;
  detail: string;
}

export const OIE_VERDICT_EVENT = 'vm-oie-verdict';
export const OIE_OPEN_COMPANION_EVENT = 'vm-oie-open-companion';

const COLLAPSED_KEY = 'vm_oie_cat_collapsed_v1';

const OIE_CAT_SIZE = 46;

interface OieCatCompanionProps {
  hidden?: boolean;
  onOpenTour: () => void;
  onRemove?: () => void;
}

export const OieCatCompanion = React.memo(function OieCatCompanion({
  hidden = false,
  onOpenTour,
  onRemove,
}: OieCatCompanionProps) {
  const trace = useWorkbenchStore((s) => s.trace);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const isRunningBatch = useWorkbenchStore((s) => s.isRunningBatch);
  const isPlaying = useWorkbenchStore((s) => s.isPlaying);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const pendingPredictionStep = useWorkbenchStore((s) => s.pendingPredictionStep);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const stepForward = useWorkbenchStore((s) => s.stepForward);
  const stepBackward = useWorkbenchStore((s) => s.stepBackward);
  const setCodeViewMode = useWorkbenchStore((s) => s.setCodeViewMode);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(COLLAPSED_KEY) !== '0';
    } catch {
      return false;
    }
  });
  const [followSteps, setFollowSteps] = useState(true);
  const trackStep = !hidden && !collapsed && (followSteps || (predictMode && pendingPredictionStep !== null));
  const stepIndex = useWorkbenchStore((s) => (trackStep ? s.stepIndex : -1));
  const [showRawError, setShowRawError] = useState(false);
  const [verdict, setVerdict] = useState<OieVerdictDetail | null>(null);
  const [tipCursor, setTipCursor] = useState<number | null>(null);
  const [talkPulse, setTalkPulse] = useState(false);
  const [activeExercise, setActiveExercise] = useState<OieExercise | null>(() =>
    getActiveOieExercise()
  );

  const cardRef = useRef<HTMLDivElement | null>(null);
  const lastTraceRef = useRef(trace);
  const lastStepRef = useRef(stepIndex);
  const dock = useCatDock('vm_oie_cat', OIE_CAT_SIZE);

  const setCollapsedPersist = (next: boolean) => {
    setCollapsed(next);
    try {
      window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  // Sync active AceptaElReto / Project Euler exercise from PracticePanel
  useEffect(() => {
    const onActiveEx = (ev: Event) => {
      const ex = (ev as CustomEvent<OieExercise | null>).detail ?? null;
      setActiveExercise(ex);
      setTipCursor(null);
    };
    window.addEventListener(OIE_ACTIVE_EXERCISE_EVENT, onActiveEx);
    return () => window.removeEventListener(OIE_ACTIVE_EXERCISE_EVENT, onActiveEx);
  }, []);

  // Clear active exercise if the user switches to a different topic
  useEffect(() => {
    if (activeExercise && activeExercise.lessonId !== selectedPresetId) {
      setActiveOieExercise(null);
      setActiveExercise(null);
    }
    setTipCursor(null);
    setVerdict(null);
  }, [selectedPresetId, activeExercise]);

  // Listen to AC / WA / Quiz events from OiePracticePanel & OieLessonPanel
  useEffect(() => {
    const onVerdict = (ev: Event) => {
      const detail = (ev as CustomEvent<OieVerdictDetail>).detail;
      if (!detail) return;
      setVerdict(detail);
      setTipCursor(null);
      setShowRawError(false);
      if (detail.kind === 'ac' || detail.kind === 'wa' || detail.kind === 'err') {
        setCollapsed(false);
      }
    };
    const onOpen = () => {
      setCollapsedPersist(false);
    };
    window.addEventListener(OIE_VERDICT_EVENT, onVerdict);
    window.addEventListener(OIE_OPEN_COMPANION_EVENT, onOpen);
    return () => {
      window.removeEventListener(OIE_VERDICT_EVENT, onVerdict);
      window.removeEventListener(OIE_OPEN_COMPANION_EVENT, onOpen);
    };
  }, []);

  // Open on compile/runtime/limit errors
  useEffect(() => {
    if (trace !== lastTraceRef.current) {
      lastTraceRef.current = trace;
      setShowRawError(false);
      if (
        trace &&
        (trace.status === 'compile_error' ||
          trace.status === 'runtime_error' ||
          trace.status === 'step_limit_exceeded' ||
          trace.status === 'memory_limit_exceeded' ||
          trace.status === 'timeout')
      ) {
        setVerdict(null);
        setTipCursor(null);
        setCollapsed(false);
      }
    }
  }, [trace]);

  useEffect(() => {
    if (stepIndex < 0) {
      lastStepRef.current = -1;
      return undefined;
    }
    if (lastStepRef.current >= 0 && stepIndex !== lastStepRef.current) {
      lastStepRef.current = stepIndex;
      setVerdict(null);
      setTipCursor(null);
      if (!isPlaying && followSteps && !collapsed) {
        setTalkPulse(true);
        const id = setTimeout(() => setTalkPulse(false), 650);
        return () => clearTimeout(id);
      }
    } else {
      lastStepRef.current = stepIndex;
    }
    return undefined;
  }, [stepIndex, isPlaying, followSteps, collapsed]);

  const tips = useMemo(() => getTopicTips(selectedPresetId), [selectedPresetId]);
  const exerciseHints = useMemo(() => {
    if (!activeExercise) return [];
    const currentCode = useWorkbenchStore.getState().code;
    return buildExerciseHints(activeExercise, currentCode);
    // Re-evaluate lazily when user asks for a hint or gets a new trace/verdict (0 cost while typing)
  }, [activeExercise, tipCursor, trace, verdict]);

  const isErrorTrace = Boolean(
    trace &&
      (trace.status === 'compile_error' ||
        trace.status === 'runtime_error' ||
        trace.status === 'step_limit_exceeded' ||
        trace.status === 'memory_limit_exceeded' ||
        trace.status === 'timeout')
  );

  const friendlyError = useMemo(() => {
    if (!trace || !isErrorTrace) return null;
    if (trace.status === 'compile_error') {
      return translateCppError(
        'compile',
        trace.compileErrors?.[0]?.message ?? 'Error de compilación',
        trace.compileErrors?.[0]?.line ?? 1
      );
    }
    if (trace.status === 'runtime_error') {
      return translateCppError(
        'runtime',
        trace.runtimeError?.message ?? 'Error en tiempo de ejecución',
        trace.runtimeError?.line ?? 1
      );
    }
    if (trace.status === 'step_limit_exceeded') {
      return translateCppError(
        'step_limit',
        `Límite de pasos alcanzado (${trace.metadata.totalSteps})`,
        trace.steps.length > 0 ? getStepLine(trace, trace.steps.length - 1) : 1
      );
    }
    if (trace.status === 'memory_limit_exceeded') {
      return translateCppError('memory_limit', 'Memory limit exceeded', 1);
    }
    return translateCppError('timeout', 'Execution timeout', 1);
  }, [trace, isErrorTrace]);

  const stepInfo = useMemo(
    () => (!collapsed && followSteps && !isErrorTrace && stepIndex >= 0 ? explainCurrentStep(trace, stepIndex) : null),
    [collapsed, followSteps, isErrorTrace, trace, stepIndex]
  );

  const requestNextHintOrTip = () => {
    const count = activeExercise ? Math.max(1, exerciseHints.length) : tips.length;
    setVerdict(null);
    setTipCursor((prev) => (prev === null ? 0 : (prev + 1) % count));
    setTalkPulse(true);
    setTimeout(() => setTalkPulse(false), 700);
  };

  // Determine current companion state (emotion, badge, headline, body, accent)
  let pose: CatPose = collapsed ? 'sleepy' : 'idle';
  let badge = activeExercise ? activeExercise.source : 'Asistente OIE';
  let accent = 'var(--accent-primary)';
  let headline = activeExercise
    ? `Resolviendo: ${activeExercise.title}`
    : 'Listo para ayudarte con C++';
  let body = activeExercise
    ? 'Pulsa Pista (o haz clic sobre mí) si quieres una ayuda paso a paso para este problema.'
    : 'Ejecuta tu código o avanza en el visualizador y te explicaré qué ocurre en cada línea.';
  let showStepNav = false;

  if (isRunning || isRunningBatch) {
    pose = 'thinking';
    badge = isRunningBatch ? 'Evaluando casos' : 'Compilando';
    accent = 'var(--accent-primary)';
    headline = isRunningBatch
      ? 'Probando tu solución contra los casos...'
      : 'Ejecutando tu programa paso a paso...';
    body = 'Enseguida te muestro el resultado.';
  } else if (friendlyError) {
    const isWarn =
      trace?.status === 'step_limit_exceeded' ||
      trace?.status === 'memory_limit_exceeded' ||
      trace?.status === 'timeout';
    pose = 'alert';
    badge = `Error · L${friendlyError.line}`;
    accent = isWarn ? 'var(--accent-warn)' : 'var(--accent-danger)';
    headline = friendlyError.headline;
    body = `${friendlyError.explanation} ${friendlyError.fixHint}`;
  } else if (verdict) {
    if (verdict.kind === 'ac' || verdict.kind === 'quiz_ok') {
      pose = 'celebrate';
      badge = verdict.kind === 'ac' ? 'Accepted' : 'Correcto';
      accent = 'var(--accent-run)';
    } else if (verdict.kind === 'err') {
      pose = 'alert';
      badge = 'Error en caso';
      accent = 'var(--accent-danger)';
    } else {
      pose = 'wrong';
      badge = verdict.kind === 'wa' ? 'Wrong Answer' : 'Revisa la respuesta';
      accent = 'var(--accent-warn)';
    }
    headline = verdict.title;
    body = verdict.detail;
  } else if (tipCursor !== null) {
    pose = talkPulse ? 'talk' : 'idle';
    accent = 'var(--accent-warn)';
    if (activeExercise && exerciseHints.length > 0) {
      const idx = tipCursor % exerciseHints.length;
      const h = exerciseHints[idx];
      badge = `${activeExercise.source} · Pista ${idx + 1}/${exerciseHints.length}`;
      headline = h.headline;
      body = h.text;
    } else {
      const idx = tipCursor % tips.length;
      badge = `Consejo ${idx + 1}/${tips.length}`;
      headline = 'Consejo del tema actual';
      body = tips[idx] ?? tips[0];
    }
  } else if (predictMode && pendingPredictionStep === stepIndex) {
    pose = 'thinking';
    badge = 'Modo Predice';
    accent = 'var(--accent-warn)';
    headline = 'Antes de avanzar, predice el siguiente paso';
    body = 'Elige tu respuesta en la barra de Predice arriba del visualizador.';
  } else if (stepInfo) {
    pose = collapsed
      ? 'sleepy'
      : stepInfo.pose === 'idle' && talkPulse
      ? 'talk'
      : stepInfo.pose;
    badge = activeExercise ? `${activeExercise.source} · ${stepInfo.badge}` : stepInfo.badge;
    accent = stepInfo.pose === 'happy' ? 'var(--accent-run)' : 'var(--accent-primary)';
    headline = stepInfo.headline;
    body = stepInfo.detail;
    showStepNav = Boolean(trace && trace.steps.length > 1 && trace.status === 'ok');
  }

  // Keep important reactions visible on the cat's face even while collapsed
  if (collapsed) {
    if (friendlyError) pose = 'alert';
    else if (verdict?.kind === 'ac' || verdict?.kind === 'quiz_ok') pose = 'celebrate';
    else if (verdict?.kind === 'wa' || verdict?.kind === 'quiz_wrong') pose = 'wrong';
    else if (isRunning || isRunningBatch) pose = 'thinking';
  }
  if (dock.dragging) pose = 'jump';

  if (hidden) return null;

  const totalSteps = trace?.steps.length ?? 0;
  const hasUnreadAlert = Boolean(friendlyError || verdict);

  const handleCatClick = () => {
    if (dock.consumeJustDragged()) return;
    if (dock.menuOpen) {
      dock.setMenuOpen(false);
      return;
    }
    if (collapsed) {
      setCollapsedPersist(false);
    } else {
      requestNextHintOrTip();
    }
  };

  const resizeHandlePosClass = dock.placeBelow
    ? dock.alignLeft
      ? 'bottom-0 right-0 cursor-nwse-resize'
      : 'bottom-0 left-0 cursor-nesw-resize'
    : dock.alignLeft
    ? 'top-0 right-0 cursor-nesw-resize'
    : 'top-0 left-0 cursor-nwse-resize';

  return (
    <div
      ref={dock.rootRef}
      className={`absolute z-30 flex gap-1.5 pointer-events-none select-none ${
        dock.placeBelow ? 'flex-col-reverse' : 'flex-col'
      } ${dock.alignLeft ? 'items-start' : 'items-end'}`}
      style={{ right: dock.pos.right, bottom: dock.pos.bottom }}
      aria-live="polite"
    >
      {/* Compact, resizable speech card */}
      {!collapsed && (
        <div
          ref={cardRef}
          className="pointer-events-auto relative rounded-lg border bg-elevated text-primary shadow-xl overflow-hidden flex flex-col"
          style={{
            width: `min(calc(100vw - 40px), ${dock.bubbleSize.w}px)`,
            height: dock.bubbleSize.h ? `${dock.bubbleSize.h}px` : undefined,
            borderColor:
              friendlyError || verdict?.kind === 'ac' || verdict?.kind === 'wa'
                ? accent
                : 'var(--border-active)',
          }}
        >
          <div
            onPointerDown={(e) => dock.onBubbleResizePointerDown(e, cardRef.current)}
            onDoubleClick={dock.resetBubbleSize}
            title="Arrastra para redimensionar · Doble clic para restablecer"
            className={`absolute z-10 w-3.5 h-3.5 flex items-center justify-center opacity-50 hover:opacity-100 ${resizeHandlePosClass}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
          </div>

          {/* Slim header */}
          <div className="px-2.5 py-1.5 bg-panel border-b border-subtle flex items-center justify-between gap-2 shrink-0">
            <span
              className="text-[10.5px] font-mono font-semibold tracking-tight truncate"
              style={{ color: accent }}
              title={badge}
            >
              {badge}
            </span>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setFollowSteps((v) => !v);
                  setTipCursor(null);
                }}
                title={
                  followSteps
                    ? 'Desactivar explicación automática paso a paso'
                    : 'Activar explicación automática paso a paso'
                }
                className={`h-5 px-1.5 rounded text-[10px] font-medium border ${
                  followSteps
                    ? 'bg-control border-active text-primary'
                    : 'bg-elevated border-subtle text-muted hover:text-primary'
                }`}
              >
                {followSteps ? 'Pasos: ON' : 'Pasos: OFF'}
              </button>

              <button
                type="button"
                onClick={onOpenTour}
                title="Abrir tour guiado de toda la interfaz"
                className="h-5 px-1.5 rounded text-[10px] font-medium bg-elevated border border-subtle hover:border-active text-secondary hover:text-primary"
              >
                Tour
              </button>

              <button
                type="button"
                onClick={() => setCollapsedPersist(true)}
                title="Minimizar bocadillo (el gatito se queda en la esquina)"
                aria-label="Minimizar asistente"
                className="h-5 w-5 rounded flex items-center justify-center text-secondary hover:text-primary hover:bg-hover"
              >
                <XIcon className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Concise message body */}
          <div className="px-3 py-2.5 flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 text-[12px] leading-snug">
            <div className="font-semibold text-primary">{headline}</div>
            <p className="m-0 text-[11.5px] text-secondary leading-relaxed">{body}</p>

            {friendlyError && showRawError && friendlyError.raw && (
              <code className="mt-0.5 px-2 py-1 rounded bg-panel border border-subtle font-code text-[10.5px] text-secondary break-all">
                {friendlyError.raw}
              </code>
            )}

            {/* Action row */}
            <div className="pt-1 flex items-center justify-between gap-2 border-t border-subtle/70">
              <div className="flex items-center gap-1">
                {friendlyError ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowRawError((v) => !v)}
                      className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[10.5px] font-medium text-secondary hover:text-primary"
                    >
                      {showRawError ? 'Ocultar técnico' : 'Ver técnico'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeViewMode('full')}
                      className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[10.5px] font-medium text-primary"
                    >
                      Ver código
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={requestNextHintOrTip}
                      title={
                        activeExercise
                          ? `Pedir pista para ${activeExercise.source} · ${activeExercise.title}`
                          : 'Ver un consejo del tema actual'
                      }
                      className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[10.5px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1"
                    >
                      <ZapIcon className="w-3 h-3" />
                      <span>
                        {activeExercise
                          ? tipCursor !== null
                            ? 'Otra pista'
                            : 'Pista del problema'
                          : 'Consejo'}
                      </span>
                    </button>
                    {onRemove && (
                      <button
                        type="button"
                        onClick={onRemove}
                        title="Ocultar el gatito (puedes volver a activarlo en Asistente arriba)"
                        className="h-6 px-2 rounded text-[10px] text-muted hover:text-primary"
                      >
                        Quitar
                      </button>
                    )}
                  </>
                )}
              </div>

              {showStepNav && (
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={stepIndex <= 0}
                    onClick={stepBackward}
                    title="Paso anterior (←)"
                    aria-label="Paso anterior"
                    className="h-6 w-6 rounded bg-panel border border-subtle hover:border-active flex items-center justify-center text-secondary hover:text-primary disabled:opacity-35"
                  >
                    <ChevronLeftIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={stepIndex >= totalSteps - 1}
                    onClick={stepForward}
                    title="Paso siguiente (→)"
                    aria-label="Paso siguiente"
                    className="h-6 w-6 rounded bg-panel border border-subtle hover:border-active flex items-center justify-center text-secondary hover:text-primary disabled:opacity-35"
                  >
                    <ChevronRightIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Right-click context menu */}
      {dock.menuOpen && (
        <div
          role="menu"
          className="pointer-events-auto min-w-[168px] rounded-md border border-active bg-elevated text-primary shadow-2xl py-1 text-[11.5px] flex flex-col"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              dock.setMenuOpen(false);
              setCollapsedPersist(!collapsed);
            }}
            className="px-3 py-1.5 text-left hover:bg-hover text-primary"
          >
            {collapsed ? 'Abrir bocadillo' : 'Minimizar bocadillo'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              dock.setMenuOpen(false);
              onOpenTour();
            }}
            className="px-3 py-1.5 text-left hover:bg-hover text-primary"
          >
            Abrir Tour guiado
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={dock.resetDock}
            className="px-3 py-1.5 text-left hover:bg-hover text-secondary hover:text-primary"
          >
            Restablecer posición
          </button>
          {onRemove && (
            <>
              <div className="my-1 border-t border-subtle" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  dock.setMenuOpen(false);
                  onRemove();
                }}
                className="px-3 py-1.5 text-left hover:bg-hover font-medium"
                style={{ color: 'var(--accent-danger)' }}
              >
                Quitar gatito
              </button>
            </>
          )}
        </div>
      )}

      {/* Draggable docked pixel cat inside code window */}
      <button
        type="button"
        onPointerDown={dock.onCatPointerDown}
        onContextMenu={dock.onCatContextMenu}
        onClick={handleCatClick}
        title="Clic: pista/abrir · Arrastrar: mover · Clic derecho: opciones/quitar"
        aria-label={collapsed ? 'Abrir asistente de C++' : 'Pedir pista o consejo a la mascota OIE'}
        className={`pointer-events-auto relative bg-transparent border-0 p-0 m-0 outline-none focus:outline-none focus-visible:outline-none flex items-center justify-center transition-transform duration-150 ${
          dock.dragging ? 'cursor-grabbing scale-105' : 'cursor-grab hover:scale-105 active:scale-95'
        }`}
        style={{ outline: 'none', boxShadow: 'none', touchAction: 'none' }}
      >
        {collapsed && hasUnreadAlert && (
          <span
            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-canvas"
            style={{ backgroundColor: accent }}
          />
        )}
        <OieCatMascot size={OIE_CAT_SIZE} pose={pose} />
      </button>
    </div>
  );
});
