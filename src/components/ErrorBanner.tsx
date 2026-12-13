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

  const uiLocale = friendlyMode ? 'es' : locale;
  const accent = isWarn ? 'var(--accent-warn)' : 'var(--accent-danger)';
  const canExplain = friendlyMode || mascotEnabled;

  return (
    <div role="alert" className="shrink-0 max-h-[28vh] overflow-auto px-3 py-1.5 bg-panel border-b text-xs" style={{ borderColor: accent }}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex items-start gap-2 min-w-0 flex-1 basis-64">
          <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: accent }} />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            {!isWarn && (
              <span className="font-mono font-semibold mr-2" style={{ color: accent }}>
                {t(uiLocale, 'diagnostics.sourceLine', { line: friendly.line })}
              </span>
            )}
            <strong className="text-primary">{friendly.headline}</strong>
            <p className="text-secondary">{friendly.fixHint}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-expanded={showExplain} onClick={() => setShowExplain(v => !v)}
            className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-primary">
            {t(uiLocale, showExplain ? 'diagnostics.hideExplain' : 'diagnostics.technical')}
          </button>
          {canExplain && (
            <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_COMPANION_EVENT))}
              className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-primary">
              {t(uiLocale, 'diagnostics.explain')}
            </button>
          )}
          {!isWarn && (
            <button type="button" onClick={() => setCodeViewMode('full')}
              className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-primary">
              {friendlyMode ? 'Ver código' : t(locale, 'panel.modeAll')}
            </button>
          )}
        </div>
      </div>
      {showExplain && (
        <div className="mt-1 text-secondary [overflow-wrap:anywhere]">
          <p>{friendly.explanation}</p>
          <pre className="whitespace-pre-wrap select-text text-primary">{friendly.raw}</pre>
        </div>
      )}
    </div>
  );
});
