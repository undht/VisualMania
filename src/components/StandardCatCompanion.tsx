import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCatDock } from '../hooks/useCatDock';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStepLine } from '../types/traceHelpers';
import { OPEN_COMPANION_EVENT, translateError } from '../utils/errorTranslator';
import { explainCurrentStep, getStandardTips } from '../utils/stepExplainer';
import { CatMascot, type CatPose } from './CatMascot';
import { ChevronLeftIcon, ChevronRightIcon, XIcon, ZapIcon } from './Icons';

const COLLAPSED_KEY = 'vm_std_cat_collapsed_v1';
const CAT_SIZE = 44;

interface StandardCatCompanionProps {
  hidden?: boolean;
  onOpenTour: () => void;
}

export default React.memo(function StandardCatCompanion({
  hidden = false,
  onOpenTour,
}: StandardCatCompanionProps) {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const isRunningBatch = useWorkbenchStore((s) => s.isRunningBatch);
  const isPlaying = useWorkbenchStore((s) => s.isPlaying);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const pendingPredictionStep = useWorkbenchStore((s) => s.pendingPredictionStep);
  const stepForward = useWorkbenchStore((s) => s.stepForward);
  const stepBackward = useWorkbenchStore((s) => s.stepBackward);
  const setCodeViewMode = useWorkbenchStore((s) => s.setCodeViewMode);
  const toggleMascot = useWorkbenchStore((s) => s.toggleMascot);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [followSteps, setFollowSteps] = useState(true);
  const [showRawError, setShowRawError] = useState(false);
  const [tipCursor, setTipCursor] = useState<number | null>(null);
  const [talkPulse, setTalkPulse] = useState(false);

  const trackStep = !hidden && !collapsed && (followSteps || (predictMode && pendingPredictionStep !== null));
  const stepIndex = useWorkbenchStore((s) => (trackStep ? s.stepIndex : -1));

  const cardRef = useRef<HTMLDivElement | null>(null);
  const lastTraceRef = useRef(trace);
  const lastStepRef = useRef(stepIndex);
  const en = locale === 'en';

  const dock = useCatDock('vm_std_cat', CAT_SIZE);

  const setCollapsedPersist = (next: boolean) => {
    setCollapsed(next);
    try {
      window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const handleRemoveCat = () => {
    dock.setMenuOpen(false);
    toggleMascot();
    showToast(
      en
        ? 'Cat hidden. Click Assistant in the top bar anytime to bring it back.'
        : 'Gatito ocultado. Pulsa Asistente en la barra superior para volver a mostrarlo.',
      'info'
    );
  };

  useEffect(() => {
    const onOpen = () => setCollapsedPersist(false);
    window.addEventListener(OPEN_COMPANION_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COMPANION_EVENT, onOpen);
  }, []);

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

  const tips = useMemo(() => getStandardTips(language, locale), [language, locale]);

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
      return translateError(
        'compile',
        trace.compileErrors?.[0]?.message ?? (en ? 'Compile error' : 'Error de compilación'),
        trace.compileErrors?.[0]?.line ?? 1,
        locale
      );
    }
    if (trace.status === 'runtime_error') {
      return translateError(
        'runtime',
        trace.runtimeError?.message ?? (en ? 'Runtime error' : 'Error en tiempo de ejecución'),
        trace.runtimeError?.line ?? 1,
        locale
      );
    }
    if (trace.status === 'step_limit_exceeded') {
      return translateError(
        'step_limit',
        en
          ? `Step limit reached (${trace.metadata.totalSteps})`
          : `Límite de pasos alcanzado (${trace.metadata.totalSteps})`,
        trace.steps.length > 0 ? getStepLine(trace, trace.steps.length - 1) : 1,
        locale
      );
    }
    if (trace.status === 'memory_limit_exceeded') {
      return translateError('memory_limit', 'Memory limit exceeded', 1, locale);
    }
    return translateError('timeout', 'Execution timeout', 1, locale);
  }, [trace, isErrorTrace, locale, en]);

  const stepInfo = useMemo(
    () =>
      !collapsed && followSteps && !isErrorTrace && stepIndex >= 0
        ? explainCurrentStep(trace, stepIndex, locale)
        : null,
    [collapsed, followSteps, isErrorTrace, trace, stepIndex, locale]
  );

  const requestNextTip = () => {
    setTipCursor((prev) => (prev === null ? 0 : (prev + 1) % tips.length));
    setTalkPulse(true);
    setTimeout(() => setTalkPulse(false), 700);
  };

  let pose: CatPose = collapsed ? 'sleepy' : 'idle';
  let badge = en ? 'Assistant' : 'Asistente';
  let accent = 'var(--accent-primary)';
  let headline = en
    ? `Ready to trace ${language === 'python' ? 'Python' : 'C++'}`
    : `Listo para trazar ${language === 'python' ? 'Python' : 'C++'}`;
  let body = en
    ? 'Run your code or step through the timeline and I will explain each line.'
    : 'Ejecuta tu código o avanza en la línea de tiempo y te explicaré cada paso.';
  let showStepNav = false;

  if (isRunning || isRunningBatch) {
    pose = 'thinking';
    badge = isRunningBatch ? (en ? 'Batch judge' : 'Evaluando casos') : en ? 'Running' : 'Ejecutando';
    headline = isRunningBatch
      ? en ? 'Running test cases...' : 'Probando todos los casos...'
      : en ? 'Tracing execution...' : 'Ejecutando paso a paso...';
    body = en ? 'Results will appear shortly.' : 'Enseguida te muestro el resultado.';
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
  } else if (tipCursor !== null) {
    pose = talkPulse ? 'talk' : 'idle';
    accent = 'var(--accent-warn)';
    const idx = tipCursor % tips.length;
    badge = en ? `Tip ${idx + 1}/${tips.length}` : `Consejo ${idx + 1}/${tips.length}`;
    headline = en ? 'Quick workbench tip' : 'Consejo rápido';
    body = tips[idx] ?? tips[0];
  } else if (predictMode && pendingPredictionStep === stepIndex) {
    pose = 'thinking';
    badge = en ? 'Predict Mode' : 'Modo Predice';
    accent = 'var(--accent-warn)';
    headline = en ? 'Predict the next step before advancing' : 'Predice el siguiente paso antes de avanzar';
    body = en
      ? 'Pick your answer in the Predict bar above the visualizer.'
      : 'Elige tu respuesta en la barra de Predice arriba del visualizador.';
  } else if (stepInfo) {
    pose = collapsed ? 'sleepy' : stepInfo.pose === 'idle' && talkPulse ? 'talk' : stepInfo.pose;
    badge = stepInfo.badge;
    accent = stepInfo.pose === 'happy' ? 'var(--accent-run)' : 'var(--accent-primary)';
    headline = stepInfo.headline;
    body = stepInfo.detail;
    showStepNav = Boolean(trace && trace.steps.length > 1 && trace.status === 'ok');
  }

  if (collapsed) {
    if (friendlyError) pose = 'alert';
    else if (isRunning || isRunningBatch) pose = 'thinking';
  }
  if (dock.dragging) pose = 'jump';

  if (hidden) return null;

  const totalSteps = trace?.steps.length ?? 0;

  const handleCatClick = () => {
    if (dock.consumeJustDragged()) return;
    if (dock.menuOpen) {
      dock.setMenuOpen(false);
      return;
    }
    if (collapsed) setCollapsedPersist(false);
    else requestNextTip();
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
      {!collapsed && (
        <div
          ref={cardRef}
          className="pointer-events-auto relative rounded-lg border bg-elevated text-primary shadow-xl overflow-hidden flex flex-col"
          style={{
            width: `min(calc(100vw - 40px), ${dock.bubbleSize.w}px)`,
            height: dock.bubbleSize.h ? `${dock.bubbleSize.h}px` : undefined,
            borderColor: friendlyError ? accent : 'var(--border-active)',
          }}
        >
          <div
            onPointerDown={(e) => dock.onBubbleResizePointerDown(e, cardRef.current)}
            onDoubleClick={dock.resetBubbleSize}
            title={en ? 'Drag to resize · Double-click to reset' : 'Arrastra para redimensionar · Doble clic para restablecer'}
            className={`absolute z-10 w-3.5 h-3.5 flex items-center justify-center opacity-50 hover:opacity-100 ${resizeHandlePosClass}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
          </div>

          <div className="px-2.5 py-1.5 bg-panel border-b border-subtle flex items-center justify-between gap-2 shrink-0">
            <span
              className="text-[10.5px] font-mono font-semibold tracking-tight truncate pl-1"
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
                className={`h-5 px-1.5 rounded text-[10px] font-medium border ${
                  followSteps
                    ? 'bg-control border-active text-primary'
                    : 'bg-elevated border-subtle text-muted hover:text-primary'
                }`}
              >
                {en ? (followSteps ? 'Steps: ON' : 'Steps: OFF') : followSteps ? 'Pasos: ON' : 'Pasos: OFF'}
              </button>
              <button
                type="button"
                onClick={onOpenTour}
                title={en ? 'Start interactive interface tour' : 'Abrir tour guiado de toda la interfaz'}
                className="h-5 px-1.5 rounded text-[10px] font-medium bg-elevated border border-subtle hover:border-active text-secondary hover:text-primary"
              >
                Tour
              </button>
              <button
                type="button"
                onClick={() => setCollapsedPersist(true)}
                aria-label={en ? 'Minimize assistant' : 'Minimizar asistente'}
                className="h-5 w-5 rounded flex items-center justify-center text-secondary hover:text-primary hover:bg-hover"
              >
                <XIcon className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="px-3 py-2.5 flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 text-[12px] leading-snug">
            <div className="font-semibold text-primary">{headline}</div>
            <p className="m-0 text-[11.5px] text-secondary leading-relaxed">{body}</p>

            {friendlyError && showRawError && friendlyError.raw && (
              <code className="mt-0.5 px-2 py-1 rounded bg-panel border border-subtle font-code text-[10.5px] text-secondary break-all">
                {friendlyError.raw}
              </code>
            )}

            <div className="mt-auto pt-1 flex items-center justify-between gap-2 border-t border-subtle/70">
              <div className="flex items-center gap-1">
                {friendlyError ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowRawError((v) => !v)}
                      className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[10.5px] font-medium text-secondary hover:text-primary"
                    >
                      {en ? (showRawError ? 'Hide raw' : 'Raw error') : showRawError ? 'Ocultar técnico' : 'Ver técnico'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeViewMode('full')}
                      className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[10.5px] font-medium text-primary"
                    >
                      {en ? 'Full code' : 'Ver código'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={requestNextTip}
                      className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[10.5px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1"
                    >
                      <ZapIcon className="w-3 h-3" />
                      <span>{en ? 'Tip' : 'Consejo'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveCat}
                      className="h-6 px-2 rounded text-[10px] text-muted hover:text-primary"
                    >
                      {en ? 'Hide' : 'Quitar'}
                    </button>
                  </>
                )}
              </div>

              {showStepNav && (
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={stepIndex <= 0}
                    onClick={stepBackward}
                    aria-label={en ? 'Previous step' : 'Paso anterior'}
                    className="h-6 w-6 rounded bg-panel border border-subtle hover:border-active flex items-center justify-center text-secondary hover:text-primary disabled:opacity-35"
                  >
                    <ChevronLeftIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={stepIndex >= totalSteps - 1}
                    onClick={stepForward}
                    aria-label={en ? 'Next step' : 'Paso siguiente'}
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
            {collapsed ? (en ? 'Open bubble' : 'Abrir bocadillo') : en ? 'Minimize bubble' : 'Minimizar bocadillo'}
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
            {en ? 'Interactive tour' : 'Abrir Tour guiado'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={dock.resetDock}
            className="px-3 py-1.5 text-left hover:bg-hover text-secondary hover:text-primary"
          >
            {en ? 'Reset position & size' : 'Restablecer posición'}
          </button>
          <div className="my-1 border-t border-subtle" />
          <button
            type="button"
            role="menuitem"
            onClick={handleRemoveCat}
            className="px-3 py-1.5 text-left hover:bg-hover font-medium"
            style={{ color: 'var(--accent-danger)' }}
          >
            {en ? 'Remove cat' : 'Quitar gatito'}
          </button>
        </div>
      )}

      <button
        type="button"
        onPointerDown={dock.onCatPointerDown}
        onContextMenu={dock.onCatContextMenu}
        onClick={handleCatClick}
        title={
          en
            ? 'Click: tip/open · Drag: move · Right-click: options/remove'
            : 'Clic: consejo/abrir · Arrastrar: mover · Clic derecho: opciones/quitar'
        }
        aria-label={collapsed ? (en ? 'Open assistant' : 'Abrir asistente') : en ? 'Assistant tip' : 'Consejo del asistente'}
        className={`pointer-events-auto relative bg-transparent border-0 p-0 m-0 outline-none focus:outline-none flex items-center justify-center transition-transform duration-150 ${
          dock.dragging ? 'cursor-grabbing scale-105' : 'cursor-grab hover:scale-105 active:scale-95'
        }`}
        style={{ outline: 'none', boxShadow: 'none', touchAction: 'none' }}
      >
        {collapsed && friendlyError && (
          <span
            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-canvas"
            style={{ backgroundColor: accent }}
          />
        )}
        <CatMascot size={CAT_SIZE} pose={pose} />
      </button>
    </div>
  );
});
