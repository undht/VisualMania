import React, { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TestCaseKind } from '../utils/testCaseGen';
import { PlayIcon, ShuffleIcon, TerminalIcon } from './Icons';
import { PanelHeader } from './PanelHeader';

interface StdinPanelProps {
  isMaximized?: boolean;
  embedded?: boolean;
  defaultEditing?: boolean;
}

export const StdinPanel = React.memo(function StdinPanel({
  isMaximized = false,
  embedded = false,
  defaultEditing = false,
}: StdinPanelProps) {
  const stdin = useWorkbenchStore((s) => s.stdin);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const testCases = useWorkbenchStore((s) => s.testCases);
  const activeTestCaseId = useWorkbenchStore((s) => s.activeTestCaseId);
  const batchResults = useWorkbenchStore((s) => s.batchResults);
  const isRunningBatch = useWorkbenchStore((s) => s.isRunningBatch);
  const interactiveStdinMode = useWorkbenchStore((s) => s.interactiveStdinMode);
  const interactiveBuffer = useWorkbenchStore((s) => s.interactiveBuffer);
  const interactiveEofClosed = useWorkbenchStore((s) => s.interactiveEofClosed);
  const compilerOnlyMode = useWorkbenchStore((s) => s.compilerOnlyMode);

  const setStdin = useWorkbenchStore((s) => s.setStdin);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const addTestCase = useWorkbenchStore((s) => s.addTestCase);
  const selectTestCase = useWorkbenchStore((s) => s.selectTestCase);
  const deleteTestCase = useWorkbenchStore((s) => s.deleteTestCase);
  const setTestCaseExpected = useWorkbenchStore((s) => s.setTestCaseExpected);
  const runAllTestCases = useWorkbenchStore((s) => s.runAllTestCases);
  const applyGeneratedTestCase = useWorkbenchStore((s) => s.applyGeneratedTestCase);
  const setInteractiveStdinMode = useWorkbenchStore((s) => s.setInteractiveStdinMode);
  const submitInteractiveLine = useWorkbenchStore((s) => s.submitInteractiveLine);
  const closeInteractiveEof = useWorkbenchStore((s) => s.closeInteractiveEof);
  const runTrace = useWorkbenchStore((s) => s.runTrace);

  const [editing, setEditing] = useState(defaultEditing);
  const [genOpen, setGenOpen] = useState(false);
  const [liveLine, setLiveLine] = useState('');
  const genWrapRef = useRef<HTMLDivElement | null>(null);
  const liveInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (defaultEditing) setEditing(true);
  }, [defaultEditing]);

  useEffect(() => {
    if (!genOpen) return;
    const onDown = (e: MouseEvent) => {
      if (genWrapRef.current && !genWrapRef.current.contains(e.target as Node)) {
        setGenOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setGenOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [genOpen]);

  const isStale = useWorkbenchStore(s => s.isStale);
  const consumed = isStale ? 0 : trace?.steps[stepIndex]?.io.stdinCharsConsumed ?? 0;
  const remaining = stdin.slice(consumed);
  const nextToken = remaining.match(/^\s*\S+/)?.[0] ?? '';
  const activeCase = testCases.find((tc) => tc.id === activeTestCaseId) ?? testCases[0];
  const activeResult = activeCase ? batchResults[activeCase.id] : undefined;
  const isAwaiting = interactiveStdinMode && trace?.status === 'waiting_for_input';

  useEffect(() => {
    if (isAwaiting) {
      liveInputRef.current?.focus();
    }
  }, [isAwaiting, trace]);

  const handleSendLiveLine = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const val = liveLine;
    setLiveLine('');
    void submitInteractiveLine(val);
  };

  const handleGenerate = (kind: TestCaseKind) => {
    setGenOpen(false);
    applyGeneratedTestCase(kind);
  };

  const isEditing = compilerOnlyMode || editing;

  const actionControls = (
    <div className="flex items-center gap-0.5 shrink-0">
      <button
        type="button"
        onClick={() => setGenOpen((o) => !o)}
        title={t(locale, 'panel.genTip')}
        aria-label={t(locale, 'panel.genTip')}
        className={`h-6 w-6 flex items-center justify-center rounded transition-colors duration-100 ${
          genOpen
            ? 'bg-control text-primary'
            : 'text-secondary hover:text-primary hover:bg-hover'
        }`}
      >
        <ShuffleIcon className="w-3.5 h-3.5" />
      </button>

      {!compilerOnlyMode && (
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
      )}
    </div>
  );

  return (
    <div
      ref={genWrapRef}
      className={
        embedded
          ? 'relative h-full min-h-0 flex flex-col bg-panel overflow-hidden'
          : 'relative h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden'
      }
    >
      {!embedded && (
        <PanelHeader
          icon={<TerminalIcon className="w-3.5 h-3.5" />}
          title={t(locale, 'panel.stdin')}
          meta={
            compilerOnlyMode
              ? undefined
              : t(locale, 'panel.stdinChars', { consumed, total: stdin.length })
          }
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize('stdin')}
          rightSlot={actionControls}
        />
      )}

      {genOpen && (
        <div
          className={`absolute right-2 ${
            embedded ? 'top-8' : 'top-9'
          } z-40 w-36 bg-elevated border border-active rounded-md py-1 flex flex-col text-xs`}
        >
          {(
            [
              { kind: 'sorted_array', labelKey: 'panel.genSorted' },
              { kind: 'random_array', labelKey: 'panel.genArray' },
              { kind: 'weighted_graph', labelKey: 'panel.genGraph' },
              { kind: 'tree', labelKey: 'panel.genTree' },
            ] as const
          ).map((item) => (
            <button
              key={item.kind}
              type="button"
              onClick={() => handleGenerate(item.kind)}
              className="px-2.5 py-1 text-left text-primary hover:bg-hover"
            >
              {t(locale, item.labelKey)}
            </button>
          ))}
        </div>
      )}

      {/* Modo de entrada: Fija vs Interactiva */}
      <div className="h-7 shrink-0 bg-elevated/80 border-b border-subtle px-2 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setInteractiveStdinMode(false)}
            className={`h-5 px-2 rounded text-[11px] font-medium transition-colors duration-100 ${
              !interactiveStdinMode
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            {t(locale, 'panel.stdinFixed')}
          </button>
          <button
            type="button"
            onClick={() => setInteractiveStdinMode(true)}
            className={`h-5 px-2 rounded text-[11px] font-medium transition-colors duration-100 ${
              interactiveStdinMode
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            {t(locale, 'panel.stdinInteractive')}
          </button>
        </div>

        {interactiveStdinMode && (
          <button
            type="button"
            onClick={() => {
              useWorkbenchStore.setState({
                interactiveBuffer: '',
                interactiveEofClosed: false,
              });
              void runTrace();
            }}
            className="h-5 px-2 rounded text-[10px] font-medium text-secondary hover:text-primary hover:bg-hover"
          >
            {t(locale, 'panel.restartInteractive')}
          </button>
        )}
      </div>

      {interactiveStdinMode ? (
        <div className="flex-1 min-h-0 p-2 overflow-y-auto flex flex-col gap-2 font-mono text-xs">
          {trace?.fullStdout && (
            <pre
              className="m-0 whitespace-pre-wrap"
              style={{ color: 'var(--accent-success)' }}
            >
              {trace.fullStdout}
            </pre>
          )}

          {interactiveBuffer.length > 0 && (
            <pre className="m-0 whitespace-pre-wrap text-secondary">
              {interactiveBuffer}
            </pre>
          )}

          {isAwaiting ? (
            <form onSubmit={handleSendLiveLine} className="flex flex-col gap-1.5">
              <div className="text-[11px] font-sans text-secondary">
                {t(locale, 'panel.awaitingInput', {
                  line: trace?.stdinRequest?.line ?? 1,
                  target: trace?.stdinRequest?.targetName ?? 'stdin',
                })}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  ref={liveInputRef}
                  type="text"
                  value={liveLine}
                  onChange={(e) => setLiveLine(e.target.value)}
                  placeholder={t(locale, 'panel.interactivePlaceholder')}
                  className="flex-1 h-7 px-2 bg-canvas border border-active rounded font-mono text-xs text-primary outline-none"
                />
                <button
                  type="submit"
                  className="h-7 px-2.5 rounded bg-accent-run text-white font-sans text-[11px] font-medium hover:opacity-90"
                >
                  {t(locale, 'panel.sendInput')}
                </button>
                <button
                  type="button"
                  onClick={() => void closeInteractiveEof()}
                  title={t(locale, 'panel.sendEofTip')}
                  className="h-7 px-2 rounded bg-control text-secondary hover:text-primary font-mono text-[11px]"
                >
                  EOF
                </button>
              </div>
            </form>
          ) : (
            <div className="text-[11px] font-sans text-muted italic">
              {interactiveEofClosed
                ? t(locale, 'panel.eofSent')
                : t(locale, 'panel.interactiveFinished')}
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Test Case Tabs */}
      <div className="h-7 shrink-0 bg-elevated/60 border-b border-subtle px-2 flex items-center gap-1 overflow-x-auto select-none">
        {testCases.map((tc) => {
          const isActive = tc.id === activeTestCaseId;
          const res = batchResults[tc.id];
          const badgeColor =
            res?.status === 'AC'
              ? '#22C55E'
              : res?.status === 'WA'
              ? '#F67070'
              : res?.status === 'ERR'
              ? '#EAB308'
              : res?.status === 'OK'
              ? '#3B82F6'
              : undefined;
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
                className="leading-none inline-flex items-center gap-1"
              >
                <span>{tc.name}</span>
                {res && (
                  <span className="text-[9px] font-bold" style={{ color: badgeColor }}>
                    {res.status}
                  </span>
                )}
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

        <div className="ml-auto flex items-center gap-1 shrink-0">
          {embedded && (
            <>
              <span className="text-[10px] font-mono text-muted tabular-nums hidden sm:inline mr-0.5">
                {t(locale, 'panel.stdinChars', { consumed, total: stdin.length })}
              </span>
              {actionControls}
            </>
          )}
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={() => void runAllTestCases()}
            title={t(locale, 'panel.runAllTests')}
            aria-label={t(locale, 'panel.runAllTests')}
            className="h-5 w-5 rounded flex items-center justify-center text-secondary hover:text-primary hover:bg-hover disabled:opacity-40 shrink-0 transition-colors duration-100"
          >
            <PlayIcon className="w-2.5 h-2.5 fill-current" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 p-2 overflow-y-auto flex flex-col gap-1.5">
        {isEditing ? (
          <>
            <textarea
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              spellCheck={false}
              className="flex-1 min-h-[48px] w-full bg-canvas border border-subtle focus:border-accent-primary rounded p-1.5 font-mono text-xs text-primary outline-none resize-none"
            />
            {activeCase && (
              <div className="shrink-0 flex flex-col gap-0.5">
                <span className="text-[10px] font-medium text-secondary">
                  {t(locale, 'panel.expectedOutput')}
                </span>
                <textarea
                  rows={2}
                  value={activeCase.expectedOutput ?? ''}
                  onChange={(e) => setTestCaseExpected(activeCase.id, e.target.value)}
                  placeholder={t(locale, 'panel.expectedPlaceholder')}
                  spellCheck={false}
                  className="w-full bg-canvas border border-subtle focus:border-accent-primary rounded p-1.5 font-mono text-[11px] text-primary outline-none resize-none"
                />
              </div>
            )}
          </>
        ) : (
          <>
            <pre
              onClick={() => setEditing(true)}
              title={t(locale, 'panel.clickToEditStdin')}
              className="flex-1 font-mono text-xs whitespace-pre-wrap break-all leading-relaxed m-0 cursor-text rounded p-1 hover:bg-elevated/40 transition-colors"
            >
              {stdin.length === 0 ? (
                <span className="text-muted italic">{t(locale, 'panel.clickToEditStdin')}</span>
              ) : (
                <>
                  <span className="text-muted line-through">{stdin.slice(0, consumed)}</span>
                  {nextToken && (
                    <mark title={t(locale, 'panel.nextToken')} className="bg-control text-accent-primary font-bold underline underline-offset-2">{nextToken}</mark>
                  )}
                  <span className="text-primary">{remaining.slice(nextToken.length)}</span>
                </>
              )}
            </pre>
            {activeResult?.status === 'WA' && (
              <div className="mt-1 p-1.5 rounded border border-accent-danger/50 bg-elevated text-[11px] font-mono flex flex-col gap-1">
                <span className="font-sans text-[10px] font-semibold" style={{ color: '#F67070' }}>
                  {t(locale, 'panel.diffTitle')}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <div className="text-[9px] text-muted">{t(locale, 'panel.expectedOutput')}</div>
                    <pre className="m-0 whitespace-pre-wrap text-primary">
                      {activeCase?.expectedOutput?.trim() || '—'}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[9px] text-muted">{t(locale, 'panel.stdout')}</div>
                    <pre className="m-0 whitespace-pre-wrap" style={{ color: '#F67070' }}>
                      {activeResult.actual.trim() || '—'}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </>
        )}      </div>
        </>
      )}    </div>
  );
});
