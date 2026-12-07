import React, { useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { resolveStepState } from '../types/traceHelpers';
import type { TestCaseKind } from '../utils/testCaseGen';
import { TerminalIcon } from './Icons';
import { PanelHeader } from './PanelHeader';

interface StdinPanelProps {
  isMaximized?: boolean;
}

export const StdinPanel = React.memo(function StdinPanel({
  isMaximized = false,
}: StdinPanelProps) {
  const stdin = useWorkbenchStore((s) => s.stdin);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const testCases = useWorkbenchStore((s) => s.testCases);
  const activeTestCaseId = useWorkbenchStore((s) => s.activeTestCaseId);

  const setStdin = useWorkbenchStore((s) => s.setStdin);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const addTestCase = useWorkbenchStore((s) => s.addTestCase);
  const selectTestCase = useWorkbenchStore((s) => s.selectTestCase);
  const deleteTestCase = useWorkbenchStore((s) => s.deleteTestCase);
  const applyGeneratedTestCase = useWorkbenchStore((s) => s.applyGeneratedTestCase);

  const [editing, setEditing] = useState(false);

  const resolved = resolveStepState(trace, stepIndex);
  const consumed = resolved?.step.io.stdinCharsConsumed ?? 0;

  return (
    <div className="h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden">
      <PanelHeader
        icon={<TerminalIcon className="w-3.5 h-3.5" />}
        title={t(locale, 'panel.stdin')}
        meta={
          <span className="hidden 2xl:inline">
            {t(locale, 'panel.stdinChars', { consumed, total: stdin.length })}
          </span>
        }
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize('stdin')}
        rightSlot={
          <div className="flex items-center gap-1">
            <select
              aria-label={t(locale, 'panel.genLabel')}
              value=""
              onChange={(e) => {
                const v = e.target.value as TestCaseKind | '';
                if (v) applyGeneratedTestCase(v);
              }}
              className="h-6 px-1.5 bg-stage border border-subtle hover:border-active rounded text-[11px] font-medium text-secondary hover:text-primary outline-none"
            >
              <option value="">{t(locale, 'panel.genLabel')}</option>
              <option value="sorted_array">{t(locale, 'panel.genSorted')}</option>
              <option value="random_array">{t(locale, 'panel.genArray')}</option>
              <option value="weighted_graph">{t(locale, 'panel.genGraph')}</option>
              <option value="tree">{t(locale, 'panel.genTree')}</option>
            </select>

            <button
              type="button"
              onClick={() => setEditing((e) => !e)}
              className={`h-6 px-2 rounded text-[11px] font-medium transition-colors duration-100 ${
                editing
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              {editing ? t(locale, 'panel.done') : t(locale, 'panel.edit')}
            </button>
          </div>
        }
      />

      {/* Test Case Tabs */}
      <div className="h-7 shrink-0 bg-elevated/60 border-b border-subtle px-2 flex items-center gap-1 overflow-x-auto select-none">
        {testCases.map((tc) => {
          const isActive = tc.id === activeTestCaseId;
          return (
            <div
              key={tc.id}
              className={`h-5 px-2 rounded inline-flex items-center gap-1 text-[11px] font-mono shrink-0 transition-colors duration-100 ${
                isActive
                  ? 'bg-control text-primary font-medium'
                  : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              <button
                type="button"
                onClick={() => selectTestCase(tc.id)}
                className="leading-none"
              >
                {tc.name}
              </button>
              {testCases.length > 1 && (
                <button
                  type="button"
                  onClick={() => deleteTestCase(tc.id)}
                  className="text-muted hover:text-accent-danger leading-none"
                  title="Close"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={addTestCase}
          className="h-5 px-1.5 rounded text-[11px] font-mono text-secondary hover:text-primary hover:bg-hover shrink-0"
          title={t(locale, 'panel.newTestCase')}
        >
          +
        </button>
      </div>

      <div className="flex-1 min-h-0 p-2 overflow-y-auto">
        {editing ? (
          <textarea
            value={stdin}
            onChange={(e) => setStdin(e.target.value)}
            spellCheck={false}
            className="w-full h-full min-h-[60px] bg-canvas border border-subtle focus:border-accent-primary rounded p-1.5 font-mono text-xs text-primary outline-none resize-none"
          />
        ) : (
          <pre className="font-mono text-xs whitespace-pre-wrap break-all leading-relaxed m-0">
            {stdin.length === 0 ? (
              <span className="text-muted italic">{t(locale, 'panel.noStdin')}</span>
            ) : (
              <>
                <span className="text-muted line-through">{stdin.slice(0, consumed)}</span>
                <span className="text-primary font-medium">{stdin.slice(consumed)}</span>
              </>
            )}
          </pre>
        )}
      </div>
    </div>
  );
});
