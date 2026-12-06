import type { TracePayload } from '../types/trace';

export interface OpsProfile {
  comparisons: Uint32Array;
  recursiveCalls: Uint32Array;
  arrayAccesses: Uint32Array;
  stlOps: Uint32Array;
  totalOps: Uint32Array;
  estimatedComplexity: string;
}

export interface OpsAtStep {
  comparisons: number;
  recursiveCalls: number;
  arrayAccesses: number;
  stlOps: number;
  totalOps: number;
  estimatedComplexity: string;
}

const EMPTY_PROFILE: OpsProfile = {
  comparisons: new Uint32Array(0),
  recursiveCalls: new Uint32Array(0),
  arrayAccesses: new Uint32Array(0),
  stlOps: new Uint32Array(0),
  totalOps: new Uint32Array(0),
  estimatedComplexity: 'O(1)',
};

export function buildOpsProfile(trace: TracePayload | null): OpsProfile {
  if (!trace || trace.steps.length === 0) return EMPTY_PROFILE;
  const len = trace.steps.length;
  const comparisons = new Uint32Array(len);
  const recursiveCalls = new Uint32Array(len);
  const arrayAccesses = new Uint32Array(len);
  const stlOps = new Uint32Array(len);
  const totalOps = new Uint32Array(len);

  let cmp = 0;
  let rec = 0;
  let arr = 0;
  let stl = 0;

  for (let i = 0; i < len; i++) {
    const st = trace.steps[i];
    const nk = st.narration.key;
    if (
      nk === 'narr.ifTrue' ||
      nk === 'narr.ifFalse' ||
      nk === 'narr.whileTrue' ||
      nk === 'narr.whileFalse' ||
      nk === 'narr.forCheckTrue' ||
      nk === 'narr.forCheckFalse'
    ) {
      cmp++;
    }
    if (st.eventType === 'call' && st.narration.params?.fn !== 'main') {
      rec++;
    }
    for (const m of st.mutations) {
      if (m.indices.length > 0) arr++;
      if (m.action === 'push' || m.action === 'pop' || m.action === 'insert' || m.action === 'erase' || m.action === 'sort') {
        stl++;
      }
    }

    comparisons[i] = cmp;
    recursiveCalls[i] = rec;
    arrayAccesses[i] = arr;
    stlOps[i] = stl;
    totalOps[i] = cmp + rec + arr + stl + (i + 1);
  }

  // Empirical asymptotic class intuition based on ops relative to input scale
  let nScale = 8;
  for (const val of trace.valuePool) {
    if (val.kind === 'array' && val.elementVids.length > 1) {
      nScale = Math.max(nScale, val.elementVids.length);
      break;
    }
  }
  const finalOps = totalOps[len - 1];
  let estimatedComplexity = '~O(N)';
  if (finalOps <= Math.max(8, Math.log2(nScale) * 4)) {
    estimatedComplexity = '~O(log N)';
  } else if (finalOps <= nScale * 8) {
    estimatedComplexity = '~O(N)';
  } else if (finalOps <= nScale * Math.log2(nScale) * 12) {
    estimatedComplexity = '~O(N log N)';
  } else if (finalOps <= nScale * nScale * 8) {
    estimatedComplexity = '~O(N²)';
  } else {
    estimatedComplexity = '~O(2^N)';
  }

  return {
    comparisons,
    recursiveCalls,
    arrayAccesses,
    stlOps,
    totalOps,
    estimatedComplexity,
  };
}

export function getOpsAtStep(profile: OpsProfile, stepIndex: number): OpsAtStep {
  if (profile.totalOps.length === 0) {
    return {
      comparisons: 0,
      recursiveCalls: 0,
      arrayAccesses: 0,
      stlOps: 0,
      totalOps: 0,
      estimatedComplexity: profile.estimatedComplexity,
    };
  }
  const idx = Math.max(0, Math.min(stepIndex, profile.totalOps.length - 1));
  return {
    comparisons: profile.comparisons[idx],
    recursiveCalls: profile.recursiveCalls[idx],
    arrayAccesses: profile.arrayAccesses[idx],
    stlOps: profile.stlOps[idx],
    totalOps: profile.totalOps[idx],
    estimatedComplexity: profile.estimatedComplexity,
  };
}
