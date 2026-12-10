import React, { useState } from 'react';
import { t } from '../i18n';
import { OieCatMascot } from '../oie/OieCatMascot';
import { translateCppError } from '../oie/oieErrorTranslator';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { AlertTriangleIcon } from './Icons';

export const ErrorBanner = React.memo(function ErrorBanner() {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const pyodideStatus = useWorkbenchStore((s) => s.pyodideStatus);
  const pyodideError = useWorkbenchStore((s) => s.pyodideError);
  const setCodeViewMode = useWorkbenchStore((s) => s.setCodeViewMode);
  const [showRaw, setShowRaw] = useState(false);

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
      ? translateCppError(
          'compile',
          trace.compileErrors?.[0]?.message ?? 'Error de compilación',
          trace.compileErrors?.[0]?.line ?? 1
        )
      : trace.status === 'runtime_error'
      ? translateCppError(
          'runtime',
          trace.runtimeError?.message ?? 'Error en tiempo de ejecución',
          trace.runtimeError?.line ?? 1
        )
      : trace.status === 'step_limit_exceeded'
      ? translateCppError(
          'step_limit',
          `Límite de pasos alcanzado (${trace.metadata.totalSteps})`,
          trace.steps[trace.steps.length - 1]?.line ?? 1
        )
      : trace.status === 'memory_limit_exceeded'
      ? translateCppError('memory_limit', 'Memory limit exceeded', 1)
      : translateCppError('timeout', 'Execution timeout', 1);

  const accent = isWarn ? 'var(--accent-warn)' : 'var(--accent-danger)';

  return (
    <div
      role="alert"
      className="shrink-0 px-3 py-2 bg-elevated border-b flex items-start justify-between gap-3 text-xs"
      style={{ borderColor: accent }}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <div className="shrink-0 mt-0.5">
          <OieCatMascot size={32} pose="alert" />
        </div>
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10.5px] font-semibold tabular-nums"
              style={{ color: accent }}
            >
              L{friendly.line}
            </span>
            <span className="font-semibold text-primary text-[12.5px]">
              {friendly.headline}
            </span>
          </div>
          <p className="m-0 text-[12px] text-secondary leading-snug">
            {friendly.explanation}{' '}
            <strong className="text-primary font-medium">{friendly.fixHint}</strong>
          </p>
          {showRaw && friendly.raw && (
            <code className="mt-1 px-2 py-1 rounded bg-panel border border-subtle font-code text-[11px] text-secondary break-all">
              {friendly.raw}
            </code>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
        {friendly.raw && (
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-secondary hover:text-primary"
          >
            {showRaw ? 'Ocultar técnico' : 'Ver técnico'}
          </button>
        )}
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
});
