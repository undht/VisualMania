import React from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStdoutAtStep } from '../types/traceHelpers';
import { PanelHeader } from './PanelHeader';

interface StdoutPanelProps {
  isMaximized?: boolean;
}

export const StdoutPanel = React.memo(function StdoutPanel({
  isMaximized = false,
}: StdoutPanelProps) {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const stdoutText = getStdoutAtStep(trace, stepIndex);
  const emptyHint =
    language === 'python' ? t(locale, 'panel.stdoutEmptyPy') : t(locale, 'panel.stdoutEmpty');

  return (
    <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
      <PanelHeader
        title={t(locale, 'panel.stdout')}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize('stdout')}
      />

      <pre
        className="flex-1 min-h-0 p-2 m-0 font-mono text-xs overflow-y-auto whitespace-pre-wrap"
        style={{ color: stdoutText ? 'var(--accent-success)' : 'var(--text-muted)' }}
      >
        {stdoutText || emptyHint}
      </pre>
    </div>
  );
});
