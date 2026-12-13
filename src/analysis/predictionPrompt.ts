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
  if (!next) return null;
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
