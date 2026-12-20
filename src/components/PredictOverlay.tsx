import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import type { Locale } from '../types/trace';
import type { PredictionPrompt } from '../analysis/predictionPrompt';

interface PredictOverlayProps {
  prompt: PredictionPrompt;
  locale: Locale;
  stats: { correct: number; total: number };
  onResolve: (wasCorrect: boolean) => void;
  onSkip: () => void;
}

export const PredictOverlay = React.memo(function PredictOverlay({
  prompt,
  locale,
  stats,
  onResolve,
  onSkip,
}: PredictOverlayProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedId(null);
  }, [prompt.stepIndex]);

  const picked = useMemo(
    () => prompt.options.find((o) => o.id === selectedId) ?? null,
    [prompt.options, selectedId]
  );

  return (
    <div
      role="region"
      aria-label={t(locale, 'predict.badge')}
      aria-live="polite"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onSkip();
        }
      }}
      className="shrink-0 bg-elevated border-b border-accent-primary px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="px-2 py-0.5 rounded bg-control font-mono text-[11px] font-medium text-primary">
          {t(locale, 'predict.badge')} ({stats.correct}/{stats.total})
        </span>
        <span className="font-medium text-primary">{prompt.question}</span>
      </div>

      <div role="group" aria-label={prompt.question} className="flex flex-wrap items-center gap-1.5">
        {prompt.options.map((opt) => {
          const isSelected = selectedId === opt.id;
          let border = 'var(--border-subtle)';
          let color = 'var(--text-primary)';
          let bg = 'var(--bg-panel)';
          if (selectedId !== null) {
            if (opt.isCorrect) {
              border = '#22C55E';
              color = '#22C55E';
              bg = 'rgba(34, 197, 94, 0.1)';
            } else if (isSelected) {
              border = '#F67070';
              color = '#F67070';
              bg = 'rgba(246, 112, 112, 0.12)';
            }
          }
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isSelected}
              disabled={selectedId !== null}
              onClick={() => {
                setSelectedId(opt.id);
                setTimeout(() => onResolve(opt.isCorrect), 420);
              }}
              style={{ borderColor: border, color, backgroundColor: bg }}
              className="h-7 px-2.5 rounded border font-mono text-[11px] font-semibold transition-colors duration-100"
            >
              {opt.label}
            </button>
          );
        })}

        {picked && (
          <span
            className="text-[11px] font-mono font-semibold"
            style={{ color: picked.isCorrect ? '#22C55E' : '#F67070' }}
          >
            {picked.isCorrect ? t(locale, 'predict.correct') : t(locale, 'predict.wrong')}
          </span>
        )}

        <button
          type="button"
          onClick={onSkip}
          className="h-7 px-2 rounded text-[11px] font-medium text-secondary hover:text-primary hover:bg-hover"
        >
          {t(locale, 'predict.skip')}
        </button>
      </div>
    </div>
  );
});
