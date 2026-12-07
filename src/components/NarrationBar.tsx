import React, { useMemo, useState } from 'react';
import { detectCpTraps } from '../analysis/cpTraps';
import { buildOpsProfile, getOpsAtStep } from '../analysis/opsProfiler';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { resolveStepState } from '../types/traceHelpers';
import { ActivityIcon, AlertTriangleIcon, TargetIcon } from './Icons';

export const NarrationBar = React.memo(function NarrationBar() {
  const locale = useWorkbenchStore((s) => s.locale);
  const language = useWorkbenchStore((s) => s.language);
  const code = useWorkbenchStore((s) => s.code);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const togglePredictMode = useWorkbenchStore((s) => s.togglePredictMode);

  const [trapsOpen, setTrapsOpen] = useState(false);
  const [opsOpen, setOpsOpen] = useState(false);

  const resolved = resolveStepState(trace, stepIndex);
  const step = resolved?.step ?? null;
  const total = trace?.steps.length ?? 0;

  const opsProfile = useMemo(() => buildOpsProfile(trace), [trace]);
  const ops = getOpsAtStep(opsProfile, stepIndex);
  const meaningfulOps = ops.comparisons + ops.recursiveCalls + ops.arrayAccesses > 0;
  const showComplexity = stepIndex >= 6 && meaningfulOps;

  const traps = useMemo(
    () => detectCpTraps(code, language, trace),
    [code, language, trace]
  );

  return (
    <div className="relative h-9 shrink-0 bg-elevated border-b border-subtle px-3 flex items-center justify-between gap-2 select-none">
      <div className="flex items-center gap-2 min-w-0">
        {step ? (
          <>
            <span className="font-mono text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded bg-control text-primary shrink-0">
              L{step.line}
            </span>
            <p className="text-xs text-primary truncate m-0">
              {t(locale, step.narration.key, step.narration.params)}
            </p>
          </>
        ) : (
          <p className="text-xs text-secondary truncate m-0">{t(locale, 'narration.empty')}</p>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {total > 0 && (
          <button
            type="button"
            onClick={() => setOpsOpen((o) => !o)}
            title={t(locale, 'ops.tooltip')}
            className={`hidden md:inline-flex items-center gap-1 h-6 px-2 rounded text-[11px] font-mono tabular-nums transition-colors duration-100 ${
              opsOpen
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            <ActivityIcon className="w-3 h-3" />
            <span>{ops.totalOps}</span>
            {showComplexity && (
              <span className="text-primary font-semibold ml-0.5">{ops.estimatedComplexity}</span>
            )}
          </button>
        )}

        {traps.length > 0 && (
          <button
            type="button"
            onClick={() => setTrapsOpen((o) => !o)}
            className="h-6 px-2 inline-flex items-center gap-1 rounded font-mono text-[11px] font-medium"
            style={{
              color: '#F67070',
              backgroundColor: 'rgba(246, 112, 112, 0.12)',
            }}
          >
            <AlertTriangleIcon className="w-3 h-3" />
            <span>
              {t(locale, 'traps.badge', { count: traps.length })}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={togglePredictMode}
          title={t(locale, 'predict.toggleTip')}
          className={`h-6 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium transition-colors duration-100 ${
            predictMode
              ? 'bg-control text-primary'
              : 'text-secondary hover:text-primary hover:bg-hover'
          }`}
        >
          <TargetIcon className="w-3 h-3" />
          <span>{t(locale, 'predict.toggle')}</span>
        </button>

        {total > 0 && (
          <span className="text-[11px] font-mono text-secondary tabular-nums shrink-0 pl-1">
            {t(locale, 'narration.stepCounter', { current: stepIndex + 1, total })}
          </span>
        )}
      </div>

      {opsOpen && total > 0 && (
        <div className="absolute right-24 top-9 z-40 w-60 bg-elevated border border-active rounded-md p-2.5 flex flex-col gap-1.5 text-[11px] font-mono">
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
            <span>cmp: <strong className="text-primary">{ops.comparisons}</strong></span>
            <span>rec: <strong className="text-primary">{ops.recursiveCalls}</strong></span>
            <span>arr: <strong className="text-primary">{ops.arrayAccesses}</strong></span>
            <span>stl: <strong className="text-primary">{ops.stlOps}</strong></span>
          </div>
          {showComplexity && (
            <div className="pt-1 border-t border-subtle text-primary">
              Big-O: <strong>{ops.estimatedComplexity}</strong>
            </div>
          )}
        </div>
      )}

      {trapsOpen && traps.length > 0 && (
        <div className="absolute right-3 top-9 z-40 w-80 bg-elevated border border-accent-danger rounded-md p-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: '#F67070' }}>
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
              <span style={{ color: trap.severity === 'error' ? '#F67070' : '#EAB308' }}>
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
