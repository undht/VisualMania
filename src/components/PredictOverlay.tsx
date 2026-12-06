import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import type { Locale, TracePayload } from '../types/trace';

export interface PredictionOption {
  id: string;
  label: string;
  isCorrect: boolean;
}

export interface PredictionPrompt {
  stepIndex: number;
  question: string;
  options: PredictionOption[];
}

export function buildPredictionPrompt(
  trace: TracePayload | null,
  stepIndex: number,
  locale: Locale
): PredictionPrompt | null {
  if (!trace || stepIndex + 1 >= trace.steps.length) return null;
  const next = trace.steps[stepIndex + 1];
  const nk = next.narration.key;

  // 1. Branch / Loop condition prediction
  if (nk === 'narr.ifTrue' || nk === 'narr.ifFalse' || nk === 'narr.whileTrue' || nk === 'narr.whileFalse') {
    const isTrue = nk === 'narr.ifTrue' || nk === 'narr.whileTrue';
    return {
      stepIndex,
      question: t(locale, 'predict.branchQuestion', { line: next.line }),
      options: [
        { id: 'true', label: 'TRUE', isCorrect: isTrue },
        { id: 'false', label: 'FALSE', isCorrect: !isTrue },
      ],
    };
  }

  // 2. Recursive call prediction
  if (next.eventType === 'call' && next.narration.params?.fn && next.narration.params.fn !== 'main') {
    const fn = String(next.narration.params.fn);
    const args = String(next.narration.params.args ?? '');
    const correctLabel = `${fn}(${args})`;
    const numMatch = args.match(/-?\d+/);
    const distractors: string[] = [];
    if (numMatch) {
      const baseNum = Number(numMatch[0]);
      distractors.push(
        `${fn}(${args.replace(numMatch[0], String(baseNum - 1))})`,
        `${fn}(${args.replace(numMatch[0], String(baseNum + 1))})`
      );
    } else {
      distractors.push(`${fn}(...)`, 'return');
    }
    const opts: PredictionOption[] = [
      { id: 'c', label: correctLabel, isCorrect: true },
      ...distractors.map((d, i) => ({ id: `d_${i}`, label: d, isCorrect: false })),
    ];
    // Deterministic rotation based on stepIndex so correct answer isn't always first
    const rot = (stepIndex % opts.length);
    const rotated = [...opts.slice(rot), ...opts.slice(0, rot)];
    return {
      stepIndex,
      question: t(locale, 'predict.callQuestion', { line: next.line }),
      options: rotated,
    };
  }

  // 3. Pointer / mid / lo / hi update prediction
  const ptrMut = next.mutations.find((m) =>
    /^(mid|lo|hi|l|r)$/.test(m.variableName)
  );
  if (ptrMut && /^-?\d+$/.test(ptrMut.newSummary)) {
    const val = Number(ptrMut.newSummary);
    const opts: PredictionOption[] = [
      { id: 'c', label: `${ptrMut.variableName} = ${val}`, isCorrect: true },
      { id: 'd1', label: `${ptrMut.variableName} = ${val + 1}`, isCorrect: false },
      { id: 'd2', label: `${ptrMut.variableName} = ${Math.max(0, val - 1)}`, isCorrect: false },
    ];
    const rot = stepIndex % opts.length;
    return {
      stepIndex,
      question: t(locale, 'predict.ptrQuestion', { var: ptrMut.variableName, line: next.line }),
      options: [...opts.slice(rot), ...opts.slice(0, rot)],
    };
  }

  return null;
}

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
    <div className="shrink-0 bg-elevated border-b border-accent-primary px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span
          className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold uppercase"
          style={{ backgroundColor: 'rgba(59, 130, 246, 0.16)', color: '#3B82F6' }}
        >
          {t(locale, 'predict.badge')} ({stats.correct}/{stats.total})
        </span>
        <span className="font-medium text-primary">{prompt.question}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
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
              disabled={selectedId !== null}
              onClick={() => {
                setSelectedId(opt.id);
                setTimeout(() => onResolve(opt.isCorrect), 420);
              }}
              style={{ borderColor: border, color, backgroundColor: bg }}
              className="h-6 px-2.5 rounded border font-mono text-[11px] font-semibold transition-colors duration-100"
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
          className="h-6 px-2 rounded border border-subtle hover:border-active bg-panel text-[11px] text-secondary hover:text-primary"
        >
          {t(locale, 'predict.skip')}
        </button>
      </div>
    </div>
  );
});
