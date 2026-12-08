import type { TracePayload } from '../types/trace';

export interface OpsProfile {
  comparisons: Uint32Array;
  recursiveCalls: Uint32Array;
  arrayAccesses: Uint32Array;
  stlOps: Uint32Array;
  totalOps: Uint32Array;
}

export interface OpsAtStep {
  comparisons: number;
  recursiveCalls: number;
  arrayAccesses: number;
  stlOps: number;
  totalOps: number;
}

const EMPTY_PROFILE: OpsProfile = {
  comparisons: new Uint32Array(0),
  recursiveCalls: new Uint32Array(0),
  arrayAccesses: new Uint32Array(0),
  stlOps: new Uint32Array(0),
  totalOps: new Uint32Array(0),
};

export function buildOpsProfile(trace: TracePayload | null): OpsProfile {
  if (!trace || trace.steps.length === 0) return EMPTY_PROFILE;
  if (trace.opsProfileData) return trace.opsProfileData;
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

  const stack: string[] = [];
  for (let i = 0; i < len; i++) {
    const st = trace.steps[i];
    if (!st) continue;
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
    if (st.diff.stackPopCount) stack.splice(Math.max(0, stack.length - st.diff.stackPopCount));
    for (const frame of st.diff.stackPushedFrames ?? []) {
      if (stack.includes(frame.functionName)) rec++;
      stack.push(frame.functionName);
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
    totalOps[i] = cmp + rec + arr + stl;
  }

  return {
    comparisons,
    recursiveCalls,
    arrayAccesses,
    stlOps,
    totalOps,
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
    };
  }
  const idx = Math.max(0, Math.min(stepIndex, profile.totalOps.length - 1));
  return {
    comparisons: profile.comparisons[idx],
    recursiveCalls: profile.recursiveCalls[idx],
    arrayAccesses: profile.arrayAccesses[idx],
    stlOps: profile.stlOps[idx],
    totalOps: profile.totalOps[idx],
  };
}

export function packOpsProfileBuffer(profile: OpsProfile): ArrayBuffer {
  const len = profile.totalOps.length;
  const packed = new Uint32Array(len * 5);
  packed.set(profile.comparisons, 0);
  packed.set(profile.recursiveCalls, len);
  packed.set(profile.arrayAccesses, len * 2);
  packed.set(profile.stlOps, len * 3);
  packed.set(profile.totalOps, len * 4);
  return packed.buffer;
}

export function unpackOpsProfileBuffer(
  buffer: ArrayBuffer,
  len: number,
): OpsProfile {
  return {
    comparisons: new Uint32Array(buffer, 0, len),
    recursiveCalls: new Uint32Array(buffer, len * 4, len),
    arrayAccesses: new Uint32Array(buffer, len * 8, len),
    stlOps: new Uint32Array(buffer, len * 12, len),
    totalOps: new Uint32Array(buffer, len * 16, len),
  };
}
