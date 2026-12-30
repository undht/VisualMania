import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangleIcon } from '../components/Icons';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { InteractiveExchange } from '../types/trace';

const ExchangeRow = React.memo(function ExchangeRow({
  item,
  programLabel,
  judgeLabel,
  missingFlushLabel,
}: {
  item: InteractiveExchange;
  programLabel: string;
  judgeLabel: string;
  missingFlushLabel: string;
}) {
  const isProgram = item.direction === 'program';
  const borderColor =
    item.verdict === 'AC'
      ? '#22C55E'
      : item.verdict === 'WA' || item.verdict === 'QLE'
      ? '#F67070'
      : isProgram
      ? '#3B82F6'
      : 'var(--border-active)';

  return (
    <div className={`flex ${isProgram ? 'justify-start' : 'justify-end'}`}>
      <div
        className="max-w-[78%] px-2.5 py-1.5 rounded border bg-panel flex flex-col gap-0.5"
        style={{
          borderColor,
          borderLeftWidth: isProgram ? '3px' : '1px',
          borderRightWidth: !isProgram ? '3px' : '1px',
        }}
      >
        <div className="flex items-center justify-between gap-3 text-[10px] font-mono text-secondary">
          <span>
            {isProgram ? programLabel : judgeLabel} · #{item.queryIndex}
          </span>
          <span className="tabular-nums text-muted">S{item.stepIndex + 1}</span>
        </div>
        <div
          className="font-mono text-xs font-semibold"
          style={{
            color:
              item.verdict === 'AC'
                ? '#22C55E'
                : item.verdict === 'WA' || item.verdict === 'QLE'
                ? '#F67070'
                : 'var(--text-primary)',
          }}
        >
          {item.text}
        </div>
        {item.missingFlush && (
          <div className="flex items-center gap-1 text-[10px] font-mono" style={{ color: '#F67070' }}>
            <AlertTriangleIcon className="w-3 h-3 shrink-0" />
            <span>{missingFlushLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
});

export interface InteractiveJudgeVisualizerProps {
  viewId: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function InteractiveJudgeVisualizer({
  viewId,
  options = {},
  isMaximized = false,
}: InteractiveJudgeVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const code = useWorkbenchStore((s) => s.code);
  const setCode = useWorkbenchStore((s) => s.setCode);
  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const currentSecret = Number(options.secret ?? 42);
  const maxQueries = Number(options.max_queries ?? 10);
  const [secretInput, setSecretInput] = useState(String(currentSecret));

  useEffect(() => {
    setSecretInput(String(currentSecret));
  }, [currentSecret]);

  const visibleLog = useMemo(() => {
    if (!trace?.interactiveLog) return [];
    return trace.interactiveLog.filter((item) => item.stepIndex <= stepIndex);
  }, [trace?.interactiveLog, stepIndex]);

  const queriesUsed = useMemo(
    () => visibleLog.reduce((max, item) => Math.max(max, item.queryIndex ?? 0), 0),
    [visibleLog]
  );

  const hasMissingFlush = visibleLog.some((item) => item.missingFlush);

  const handleApplySecret = () => {
    const num = Number(secretInput);
    if (!Number.isFinite(num) || !Number.isInteger(num)) return;
    let updated = code.replace(
      /(@viz\s+interactive\s*\([^)]*?\bsecret\s*=\s*)(-?\d+)/,
      `$1${num}`
    );
    if (updated === code) {
      updated = code.replace(
        /(@viz\s+interactive\s*\(\s*judge)([^)]*)(\))/gi,
        (_match, prefix: string, suffix: string, closing: string) => {
          const trimmedSuffix = suffix.trim();
          const separator = trimmedSuffix
            ? trimmedSuffix.startsWith(',')
              ? `${trimmedSuffix},`
              : `,${trimmedSuffix},`
            : '';
          return `${prefix}${separator ? separator : ''} secret=${num}${closing}`;
        }
      );
    }
    if (updated !== code) {
      setCode(updated);
      setTimeout(() => void runTrace(), 0);
    }
  };

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={t(locale, 'viz.interactiveTitle')}
        meta={`${queriesUsed}/${maxQueries}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            {hasMissingFlush && (
              <span
                className="px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold"
                style={{ borderColor: '#F67070', color: '#F67070' }}
              >
                {t(locale, 'viz.missingFlush')}
              </span>
            )}
            <label className="text-[11px] font-mono text-secondary flex items-center gap-1">
              <span>{t(locale, 'viz.secretLabel')}:</span>
              <input
                type="number"
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                className="w-12 h-6 px-1.5 bg-stage border border-subtle rounded text-[11px] font-mono text-primary outline-none"
              />
            </label>
            <button
              type="button"
              onClick={handleApplySecret}
              className="h-6 px-2 rounded text-[11px] font-medium bg-control text-primary hover:bg-hover transition-colors duration-100"
            >
              {t(locale, 'viz.applySecret')}
            </button>
          </div>
        }
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-y-auto flex flex-col gap-2">
        {visibleLog.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted">
            {t(locale, 'viz.interactiveEmpty')}
          </div>
        ) : (
          visibleLog.map((item, idx) => (
            <ExchangeRow
              key={`${item.stepIndex}_${item.direction}_${idx}`}
              item={item}
              programLabel={t(locale, 'viz.programLabel')}
              judgeLabel={t(locale, 'viz.judgeLabel')}
              missingFlushLabel={t(locale, 'viz.missingFlush')}
            />
          ))
        )}
      </div>
    </div>
  );
});
