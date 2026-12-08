import React from 'react';
import { t } from '../i18n';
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

  if (trace.status === 'memory_limit_exceeded' || trace.status === 'timeout') {
    return (
      <div
        role="alert"
        className="h-8 shrink-0 px-3 bg-elevated border-b border-subtle flex items-center gap-2 text-xs"
      >
        <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: '#EAB308' }} />
        <span className="truncate" style={{ color: '#EAB308' }}>
          {t(locale, 'limits.' + trace.status)}
        </span>
      </div>
    );
  }

  if (trace.status === 'compile_error' || trace.status === 'runtime_error') {
    const errMsg =
      trace.status === 'compile_error'
        ? t(locale, 'diagnostics.compileError', {
            line: trace.compileErrors?.[0]?.line ?? 1,
            message: trace.compileErrors?.[0]?.message ?? '',
          })
        : t(locale, 'diagnostics.runtimeError', {
            line: trace.runtimeError?.line ?? 1,
            message: trace.runtimeError?.message ?? '',
          });

    return (
      <div
        role="alert"
        className="h-8 shrink-0 px-3 bg-panel border-b border-accent-danger flex items-center justify-between gap-3 text-xs"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: '#F67070' }} />
          <span className="font-mono truncate" style={{ color: '#F67070' }}>
            {errMsg}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCodeViewMode('full')}
          className="h-6 px-2 rounded border border-subtle hover:border-active text-[11px] font-medium text-primary shrink-0"
        >
          {t(locale, 'panel.modeAll')}
        </button>
      </div>
    );
  }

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

  if (trace.status === 'step_limit_exceeded') {
    return (
      <div className="h-8 shrink-0 px-3 bg-elevated border-b border-subtle flex items-center gap-2 text-xs">
        <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0" style={{ color: '#EAB308' }} />
        <span className="truncate" style={{ color: '#EAB308' }}>
          {t(locale, 'diagnostics.truncated', { max: trace.metadata.totalSteps })}
        </span>
      </div>
    );
  }

  return null;
});
