import React, { useEffect, useMemo, useRef, useState } from 'react';
import { detectCpTraps } from '../analysis/cpTraps';
import { buildOpsProfile, getOpsAtStep } from '../analysis/opsProfiler';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { resolveStepState } from '../types/traceHelpers';
import { ActivityIcon, AlertTriangleIcon, TargetIcon } from './Icons';

export const NarrationBar = React.memo(function NarrationBar({ docked = false }: { docked?: boolean }) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isStale = useWorkbenchStore((s) => s.isStale);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const togglePredictMode = useWorkbenchStore((s) => s.togglePredictMode);
  const runTrace = useWorkbenchStore((s) => s.runTrace);

  const [trapsOpen, setTrapsOpen] = useState(false);
  const [opsOpen, setOpsOpen] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!opsOpen && !trapsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpsOpen(false);
        setTrapsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpsOpen(false);
        setTrapsOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [opsOpen, trapsOpen]);

  const resolved = resolveStepState(trace, stepIndex);
  const step = resolved?.step ?? null;
  const total = trace?.steps.length ?? 0;

  const opsProfile = useMemo(() => buildOpsProfile(trace), [trace]);
  const ops = getOpsAtStep(opsProfile, stepIndex);

  const traps = useMemo(
    () => (trace ? detectCpTraps(trace.sourceCode, trace.language, trace) : []),
    [trace]
  );

  return (
    <div
      ref={barRef}
      className="relative h-8 shrink-0 bg-panel border-b border-subtle px-2.5 flex items-center justify-between gap-2 select-none"
    >
      <div className="flex items-center gap-2 min-w-0">
        {step ? (
          <>
            <span className="font-mono text-[11px] font-medium tabular-nums px-1.5 py-0.5 rounded bg-elevated border border-subtle text-secondary shrink-0">
              L{step.line}
            </span>
            <p className="text-[12px] text-primary truncate m-0">
              {t(locale, step.narration.key, step.narration.params)}
            </p>
          </>
        ) : (
          <p className="text-[12px] text-muted truncate m-0">{t(locale, 'narration.empty')}</p>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {isStale && trace && (
          <button
            type="button"
            onClick={() => void runTrace()}
            title={t(locale, 'limits.staleTip')}
            className="h-5 px-1.5 rounded text-[10px] font-medium"
            style={{
              color: 'var(--accent-warn)',
              backgroundColor: 'rgba(255, 161, 22, 0.12)',
            }}
          >
            {t(locale, 'limits.staleBadge')}
          </button>
        )}

        {total > 0 && (
          <button
            type="button"
            onClick={() => {
              setTrapsOpen(false);
              setOpsOpen((o) => !o);
            }}
            title={t(locale, 'ops.tooltip')}
            className={`hidden md:inline-flex items-center gap-1 h-6 px-1.5 rounded text-[11px] font-mono tabular-nums ${
              opsOpen
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            <ActivityIcon className="w-3 h-3" />
            <span>{ops.totalOps}</span>
          </button>
        )}

        {traps.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setOpsOpen(false);
              setTrapsOpen((o) => !o);
            }}
            className="h-6 px-1.5 inline-flex items-center gap-1 rounded font-mono text-[11px] font-medium"
            style={{
              color: 'var(--accent-warn)',
              backgroundColor: 'color-mix(in srgb, var(--accent-warn) 12%, transparent)',
            }}
          >
            <AlertTriangleIcon className="w-3 h-3" />
            <span>{t(locale, 'traps.badge', { count: traps.length })}</span>
          </button>
        )}

        {(!docked || predictMode) && <button
          type="button"
          onClick={togglePredictMode}
          title={t(locale, 'predict.toggleTip')}
          className={`h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium ${
            predictMode
              ? 'bg-control text-primary'
              : 'text-secondary hover:text-primary hover:bg-hover'
          }`}
        >
          <TargetIcon className="w-3 h-3" />
          <span className="hidden sm:inline">{t(locale, 'predict.toggle')}</span>
        </button>}
      </div>

      {opsOpen && total > 0 && (
        <div className={`absolute right-12 ${docked ? 'bottom-8' : 'top-8'} z-40 w-56 bg-elevated border border-active rounded-md p-2.5 flex flex-col gap-1.5 text-[11px] font-mono`}>
          <div className="flex items-center justify-between font-sans font-medium text-primary">
            <span>{t(locale, 'ops.label')}</span>
            <button
              type="button"
              onClick={() => setOpsOpen(false)}
              className="text-secondary hover:text-primary text-[10px]"
            >
              Esc
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1 text-secondary">
            <span>
              {t(locale, 'ops.conditions')} <strong className="text-primary">{ops.comparisons}</strong>
            </span>
            <span>
              {t(locale, 'ops.recursion')} <strong className="text-primary">{ops.recursiveCalls}</strong>
            </span>
            <span>
              {t(locale, 'ops.writes')} <strong className="text-primary">{ops.arrayAccesses}</strong>
            </span>
            <span>
              STL <strong className="text-primary">{ops.stlOps}</strong>
            </span>
          </div>
        </div>
      )}

      {trapsOpen && traps.length > 0 && (
        <div className={`absolute right-2.5 ${docked ? 'bottom-8' : 'top-8'} z-40 w-80 bg-elevated border border-accent-danger rounded-md p-2 flex flex-col gap-1.5`}>
          <div
            className="flex items-center justify-between text-[11px] font-semibold"
            style={{ color: 'var(--accent-danger)' }}
          >
            <span>{t(locale, 'traps.title')}</span>
            <button
              type="button"
              onClick={() => setTrapsOpen(false)}
              className="text-secondary hover:text-primary text-[10px]"
            >
              Esc
            </button>
          </div>
          {traps.map((trap) => (
            <div
              key={trap.id}
              className="px-2 py-1 rounded bg-panel border border-subtle text-[11px] font-mono text-primary"
            >
              <span
                style={{
                  color: trap.severity === 'error' ? 'var(--accent-danger)' : 'var(--accent-warn)',
                }}
              >
                L{trap.line}:{' '}
              </span>
              <span className="font-sans">{t(locale, trap.key, trap.params)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
