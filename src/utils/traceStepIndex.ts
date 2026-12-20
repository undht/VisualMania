import type { TracePayload } from '../types/trace';
import { getStepEventType, getStepLine } from '../types/traceHelpers';

interface SourceLinesCacheEntry {
  sourceCode: string;
  lines: readonly string[];
}

const sourceLinesCache = new WeakMap<TracePayload, SourceLinesCacheEntry>();

export function getTraceSourceLines(trace: TracePayload): readonly string[] {
  const cached = sourceLinesCache.get(trace);
  // Validate the source string too: a trace object can be reused after an edits/resume cycle.
  if (cached && cached.sourceCode === trace.sourceCode) return cached.lines;
  const lines = trace.sourceCode.split('\n');
  sourceLinesCache.set(trace, { sourceCode: trace.sourceCode, lines });
  return lines;
}

export interface LineFirstSeenIndex {
  stepCount: number;
  /** Identity of the steps array that produced this index; guards against in-place reuse. */
  stepsRef?: readonly unknown[];
  any: Map<number, number>;
  nonCall: Map<number, number>;
}

const firstSeenCache = new WeakMap<TracePayload, LineFirstSeenIndex>();

export function getLineFirstSeenMaps(trace: TracePayload): LineFirstSeenIndex {
  const stepCount = trace.steps.length;
  const stepsRef = trace.steps;
  let cached = firstSeenCache.get(trace);
  if (cached && cached.stepCount === stepCount && cached.stepsRef === stepsRef) return cached;

  const any = new Map<number, number>();
  const nonCall = new Map<number, number>();
  for (let i = 0; i < stepCount; i++) {
    const ln = getStepLine(trace, i);
    if (!any.has(ln)) any.set(ln, i);
    if (!nonCall.has(ln) && getStepEventType(trace, i) !== 'call') {
      nonCall.set(ln, i);
    }
  }
  cached = { stepCount, stepsRef, any, nonCall };
  firstSeenCache.set(trace, cached);
  return cached;
}
