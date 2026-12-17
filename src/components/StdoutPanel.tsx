import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStdoutAtStep } from '../types/traceHelpers';
import { FileOutputIcon } from './Icons';
import { PanelHeader } from './PanelHeader';

const MAX_STDOUT_CHARS = 24000;
const MAX_STDOUT_LINES = 500;

interface StdoutPanelProps {
  isMaximized?: boolean;
  embedded?: boolean;
}

export const StdoutPanel = React.memo(function StdoutPanel({
  isMaximized = false,
  embedded = false,
}: StdoutPanelProps) {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const compilerOnlyMode = useWorkbenchStore((s) => s.compilerOnlyMode);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setShowAll(false);
  }, [trace]);

  const stdoutText = compilerOnlyMode
    ? trace?.fullStdout ?? ''
    : getStdoutAtStep(trace, stepIndex);
  const emptyHint =
    language === 'python' ? t(locale, 'panel.stdoutEmptyPy') : t(locale, 'panel.stdoutEmpty');
  const compilerMeta = compilerOnlyMode
    ? isRunning
      ? t(locale, 'panel.compilerRunning')
      : trace
      ? trace.status === 'ok'
        ? t(locale, 'panel.compilerSuccess', {
            ms: Math.max(1, Math.round(trace.metadata.executionTimeMs)),
          })
        : t(locale, 'panel.compilerError')
      : undefined
    : undefined;

  const { visibleText, isTruncated, totalChars } = useMemo(() => {
    if (!stdoutText || showAll) {
      return { visibleText: stdoutText, isTruncated: false, totalChars: stdoutText.length };
    }
    let slice = stdoutText;
    let truncated = false;
    if (slice.length > MAX_STDOUT_CHARS) {
      slice = slice.slice(-MAX_STDOUT_CHARS);
      truncated = true;
    }
    const lines = slice.split('\n');
    if (lines.length > MAX_STDOUT_LINES) {
      slice = lines.slice(-MAX_STDOUT_LINES).join('\n');
      truncated = true;
    }
    return { visibleText: slice, isTruncated: truncated, totalChars: stdoutText.length };
  }, [stdoutText, showAll]);

  const showAllButton = isTruncated ? (
    <button
      type="button"
      onClick={() => setShowAll(true)}
      className="h-6 px-2 rounded text-[11px] font-medium text-secondary hover:text-primary hover:bg-hover"
    >
      {t(locale, 'panel.showAll', { count: totalChars })}
    </button>
  ) : undefined;

  return (
    <div
      className={
        embedded
          ? 'h-full min-h-0 flex flex-col bg-panel overflow-hidden'
          : 'h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden'
      }
    >
      {!embedded ? (
        <PanelHeader
          icon={<FileOutputIcon className="w-3.5 h-3.5" />}
          title={t(locale, 'panel.stdout')}
          meta={compilerMeta}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize('stdout')}
          rightSlot={showAllButton}
        />
      ) : (
        isTruncated && (
          <div className="h-7 shrink-0 px-2 border-b border-subtle bg-elevated/40 flex items-center justify-end">
            {showAllButton}
          </div>
        )
      )}

      <pre
        className="flex-1 min-h-0 p-2.5 m-0 font-mono text-xs overflow-y-auto whitespace-pre-wrap"
        style={{ color: visibleText ? 'var(--accent-success)' : 'var(--text-muted)' }}
      >
        {visibleText ? (isTruncated ? `…\n${visibleText}` : visibleText) : emptyHint}
      </pre>
    </div>
  );
});
