import type { TracePayload } from '../types/trace';
import { getStepEventType, getStepLine } from '../types/traceHelpers';

const sourceLinesCache = new WeakMap<TracePayload, readonly string[]>();

export function getTraceSourceLines(trace: TracePayload): readonly string[] {
  let cached = sourceLinesCache.get(trace);
  if (!cached) {
    cached = trace.sourceCode.split('\n');
    sourceLinesCache.set(trace, cached);
  }
  return cached;
}

export interface LineFirstSeenIndex {
  stepCount: number;
  any: Map<number, number>;
  nonCall: Map<number, number>;
}

const firstSeenCache = new WeakMap<TracePayload, LineFirstSeenIndex>();

export function getLineFirstSeenMaps(trace: TracePayload): LineFirstSeenIndex {
  const stepCount = trace.steps.length;
  let cached = firstSeenCache.get(trace);
  if (cached && cached.stepCount === stepCount) return cached;

  const any = new Map<number, number>();
  const nonCall = new Map<number, number>();
  for (let i = 0; i < stepCount; i++) {
    const ln = getStepLine(trace, i);
    if (!any.has(ln)) any.set(ln, i);
    if (!nonCall.has(ln) && getStepEventType(trace, i) !== 'call') {
      nonCall.set(ln, i);
    }
  }
  cached = { stepCount, any, nonCall };
  firstSeenCache.set(trace, cached);
  return cached;
}
