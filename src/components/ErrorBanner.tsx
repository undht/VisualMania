import React, { useEffect, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStepLine } from '../types/traceHelpers';
import { OPEN_COMPANION_EVENT, translateError } from '../utils/errorTranslator';
import { AlertTriangleIcon } from './Icons';

interface ErrorBannerProps {
  friendlyMode?: boolean;
}

export const ErrorBanner = React.memo(function ErrorBanner({
  friendlyMode = false,
}: ErrorBannerProps) {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const pyodideStatus = useWorkbenchStore((s) => s.pyodideStatus);
  const pyodideError = useWorkbenchStore((s) => s.pyodideError);
  const mascotEnabled = useWorkbenchStore((s) => s.mascotEnabled);
  const setCodeViewMode = useWorkbenchStore((s) => s.setCodeViewMode);
  const [showExplain, setShowExplain] = useState(false);

  useEffect(() => {
    setShowExplain(false);
  }, [trace]);

  if (language === 'python' && isRunning && (pyodideStatus === 'loading' || pyodideStatus === 'loading_ds')) {
    return (
      <div className="h-8 shrink-0 px-3 bg-elevated border-b border-subtle flex items-center gap-2 text-xs">
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: '#3B82F6' }}
        />
        <span className="truncate text-primary">
          {t(locale, pyodideStatus === 'loading_ds' ? 'diagnostics.dsLoading' : 'diagnostics.pyodideLoading')}
        </span>
      </div>
    );
  }

  if (language === 'python' && pyodideStatus === 'error' && pyodideError) {
    return (
      <div
        role="alert"
        className="h-8 shrink-0 px-3 bg-panel border-b border-accent-danger flex items-center gap-2 text-xs"
      >
        <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: '#F67070' }} />
        <span className="font-mono truncate" style={{ color: '#F67070' }}>
          {t(locale, 'diagnostics.pyodideError', { message: pyodideError })}
        </span>
      </div>
    );
  }

  if (!trace) return null;

  if (trace.status === 'aborted') {
    return (
      <div className="h-8 shrink-0 px-3 bg-panel border-b border-accent-danger flex items-center gap-2 text-xs">
        <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: '#F67070' }} />
        <span className="truncate" style={{ color: '#F67070' }}>
          {t(locale, 'diagnostics.aborted')}
        </span>
      </div>
    );
  }

  const isErrorOrLimit =
    trace.status === 'compile_error' ||
    trace.status === 'runtime_error' ||
    trace.status === 'step_limit_exceeded' ||
    trace.status === 'memory_limit_exceeded' ||
    trace.status === 'timeout';

  if (!isErrorOrLimit) return null;

  const isWarn =
    trace.status === 'step_limit_exceeded' ||
    trace.status === 'memory_limit_exceeded' ||
    trace.status === 'timeout';

  const friendly =
    trace.status === 'compile_error'
      ? translateError(
          'compile',
          trace.compileErrors?.[0]?.message ?? 'Compile error',
          trace.compileErrors?.[0]?.line ?? 1,
          friendlyMode ? 'es' : locale
        )
      : trace.status === 'runtime_error'
      ? translateError(
          'runtime',
          trace.runtimeError?.message ?? 'Runtime error',
          trace.runtimeError?.line ?? 1,
          friendlyMode ? 'es' : locale
        )
      : trace.status === 'step_limit_exceeded'
      ? translateError(
          'step_limit',
          `Step limit (${trace.metadata.totalSteps})`,
          trace.steps.length > 0 ? getStepLine(trace, trace.steps.length - 1) : 1,
          friendlyMode ? 'es' : locale
        )
      : trace.status === 'memory_limit_exceeded'
      ? translateError('memory_limit', 'Memory limit exceeded', 1, friendlyMode ? 'es' : locale)
      : translateError('timeout', 'Execution timeout', 1, friendlyMode ? 'es' : locale);

  if (friendlyMode) {
    const accent = isWarn ? 'var(--accent-warn)' : 'var(--accent-danger)';
    return (
      <div
        role="alert"
        className="h-8 shrink-0 px-3 bg-panel border-b flex items-center justify-between gap-2 text-xs"
        style={{ borderColor: accent }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
          <span className="font-mono text-[11px] font-semibold shrink-0" style={{ color: accent }}>
            L{friendly.line}
          </span>
          <span className="truncate text-primary font-medium">{friendly.headline}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event(OPEN_COMPANION_EVENT))}
            className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-secondary hover:text-primary"
          >
            Explicar
          </button>
          {(trace.status === 'compile_error' || trace.status === 'runtime_error') && (
            <button
              type="button"
              onClick={() => setCodeViewMode('full')}
              className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-primary"
            >
              Ver código
            </button>
          )}
        </div>
      </div>
    );
  }

  const rawBannerText =
    trace.status === 'compile_error'
      ? t(locale, 'diagnostics.compileError', {
          line: trace.compileErrors?.[0]?.line ?? 1,
          message: trace.compileErrors?.[0]?.message ?? '',
        })
      : trace.status === 'runtime_error'
      ? t(locale, 'diagnostics.runtimeError', {
          line: trace.runtimeError?.line ?? 1,
          message: trace.runtimeError?.message ?? '',
        })
      : trace.status === 'step_limit_exceeded'
      ? t(locale, 'diagnostics.truncated', { max: trace.metadata.totalSteps })
      : t(locale, 'limits.' + trace.status);

  const colorHex = isWarn ? '#EAB308' : '#F67070';

  const handleExplainClick = () => {
    if (mascotEnabled) {
      window.dispatchEvent(new Event(OPEN_COMPANION_EVENT));
    } else {
      setShowExplain((v) => !v);
    }
  };

  return (
    <div role="alert" className="shrink-0 flex flex-col">
      <div
        className={`h-8 px-3 border-b flex items-center justify-between gap-3 text-xs ${
          isWarn ? 'bg-elevated border-subtle' : 'bg-panel border-accent-danger'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: colorHex }} />
          <span
            className={`${isWarn ? '' : 'font-mono '}truncate`}
            style={{ color: colorHex }}
          >
            {rawBannerText}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleExplainClick}
            className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-secondary hover:text-primary"
          >
            {showExplain && !mascotEnabled ? t(locale, 'diagnostics.hideExplain') : t(locale, 'diagnostics.explain')}
          </button>
          {(trace.status === 'compile_error' || trace.status === 'runtime_error') && (
            <button
              type="button"
              onClick={() => setCodeViewMode('full')}
              className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-primary"
            >
              {t(locale, 'panel.modeAll')}
            </button>
          )}
        </div>
      </div>
      {showExplain && !mascotEnabled && (
        <div className="px-3 py-1.5 bg-elevated border-b border-subtle text-[11.5px] text-secondary flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <strong className="text-primary">{friendly.headline}:</strong>
          <span>{friendly.explanation}</span>
          <span className="text-primary/90">{friendly.fixHint}</span>
        </div>
      )}
    </div>
  );
});
