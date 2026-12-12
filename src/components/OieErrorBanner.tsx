import React from 'react';
import { t } from '../i18n';
import { OIE_OPEN_COMPANION_EVENT } from '../oie/OieCatCompanion';
import { translateCppError } from '../oie/oieErrorTranslator';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStepLine } from '../types/traceHelpers';
import { AlertTriangleIcon } from './Icons';

export const ErrorBanner = React.memo(function ErrorBanner() {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const pyodideStatus = useWorkbenchStore((s) => s.pyodideStatus);
  const pyodideError = useWorkbenchStore((s) => s.pyodideError);
  const setCodeViewMode = useWorkbenchStore((s) => s.setCodeViewMode);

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
          trace.steps.length > 0 ? getStepLine(trace, trace.steps.length - 1) : 1
        )
      : trace.status === 'memory_limit_exceeded'
      ? translateCppError('memory_limit', 'Memory limit exceeded', 1)
      : translateCppError('timeout', 'Execution timeout', 1);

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
          onClick={() => window.dispatchEvent(new Event(OIE_OPEN_COMPANION_EVENT))}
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
});
