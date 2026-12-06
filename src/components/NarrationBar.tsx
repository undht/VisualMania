import React, { useMemo, useState } from 'react';
import { detectCpTraps } from '../analysis/cpTraps';
import { buildOpsProfile, getOpsAtStep } from '../analysis/opsProfiler';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { resolveStepState } from '../types/traceHelpers';
import { AlertTriangleIcon } from './Icons';

export const NarrationBar = React.memo(function NarrationBar() {
  const locale = useWorkbenchStore((s) => s.locale);
  const language = useWorkbenchStore((s) => s.language);
  const code = useWorkbenchStore((s) => s.code);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const togglePredictMode = useWorkbenchStore((s) => s.togglePredictMode);

  const [trapsOpen, setTrapsOpen] = useState(false);

  const resolved = resolveStepState(trace, stepIndex);
  const step = resolved?.step ?? null;
  const total = trace?.steps.length ?? 0;

  const opsProfile = useMemo(() => buildOpsProfile(trace), [trace]);
  const ops = getOpsAtStep(opsProfile, stepIndex);

  const traps = useMemo(
    () => detectCpTraps(code, language, trace),
    [code, language, trace]
  );

  return (
    <div className="relative h-8 shrink-0 bg-elevated border-b border-subtle px-3 flex items-center justify-between gap-2 select-none">
      <div className="flex items-center gap-2 min-w-0">
        {step ? (
          <>
            <span
              className="font-mono text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded bg-panel border border-subtle shrink-0"
              style={{ color: '#3B82F6' }}
            >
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

      <div className="flex items-center gap-2 shrink-0">
        {total > 0 && (
          <span
            title={t(locale, 'ops.tooltip')}
            className="hidden xl:inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10px] text-secondary tabular-nums"
          >
            <span>cmp:{ops.comparisons}</span>
            <span>rec:{ops.recursiveCalls}</span>
            <span>arr:{ops.arrayAccesses}</span>
            <span className="text-primary font-semibold">{ops.estimatedComplexity}</span>
          </span>
        )}

        {traps.length > 0 && (
          <button
            type="button"
            onClick={() => setTrapsOpen((o) => !o)}
            className="h-5 px-1.5 inline-flex items-center gap-1 rounded border font-mono text-[10px] font-semibold"
            style={{
              borderColor: '#F67070',
              color: '#F67070',
              backgroundColor: 'rgba(246, 112, 112, 0.1)',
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
          className={`h-5 px-2 rounded border text-[10px] font-medium transition-colors duration-100 ${
            predictMode
              ? 'border-accent-primary text-accent-primary bg-panel'
              : 'border-subtle text-secondary hover:text-primary hover:border-active bg-panel'
          }`}
        >
          {t(locale, 'predict.toggle')}
        </button>

        {total > 0 && (
          <span className="text-[11px] font-mono text-secondary tabular-nums shrink-0">
            {t(locale, 'narration.stepCounter', { current: stepIndex + 1, total })}
          </span>
        )}
      </div>

      {trapsOpen && traps.length > 0 && (
        <div className="absolute right-3 top-8 z-40 w-80 bg-elevated border border-accent-danger rounded p-2 flex flex-col gap-1.5">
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
