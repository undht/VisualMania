import type { TracePayload } from '../../types/trace';
import { applyStepDiff, cloneFrame, resolveStepState } from '../../types/traceHelpers';
import {
  extractStructureCandidates,
  getStepActivities,
  interpretCandidateView,
} from './extractor';
import type {
  StructureActivity,
  StructureCandidate,
  StructureKind,
  StructureSlotResolution,
  VisualizationSelection,
} from './types';

export interface FocusEngineConstants {
  readonly recentWindowSize: 3;
  readonly decayWeights: readonly [number, number, number];
  readonly writeBaseWeight: number;
  readonly writeExtraWeight: number;
  readonly writeExtraCap: number;
  readonly readBaseWeight: number;
  readonly readExtraIdxWeight: number;
  readonly readExtraIdxCap: number;
  readonly returnOutputStepWeight: number;
  readonly globalWeight: number;
  readonly globalActiveStepFactor: number;
  readonly outputRecentBonus: number;
  readonly outputPrevStepFactor: number;
  readonly outputCumulFactor: number;
  readonly emptyPenalty: number;
  readonly immediateSwitchMargin: number;
  readonly activeTakeoverMargin: number;
  readonly streakMargin: number;
  readonly streakRequiredSteps: number;
}

export const FOCUS_ENGINE_CONSTANTS: FocusEngineConstants = {
  recentWindowSize: 3,
  decayWeights: [1.0, 0.55, 0.25],
  writeBaseWeight: 4.0,
  writeExtraWeight: 0.8,
  writeExtraCap: 2.4,
  readBaseWeight: 2.2,
  readExtraIdxWeight: 0.5,
  readExtraIdxCap: 1.5,
  returnOutputStepWeight: 3.5,
  globalWeight: 0.45,
  globalActiveStepFactor: 0.6,
  outputRecentBonus: 2.0,
  outputPrevStepFactor: 0.65,
  outputCumulFactor: 0.5,
  emptyPenalty: 3.0,
  immediateSwitchMargin: 4.5,
  activeTakeoverMargin: 1.5,
  streakMargin: 1.5,
  streakRequiredSteps: 2,
};

const KIND_RICHNESS: Record<StructureKind, number> = {
  sparse_table: 1.2,
  segment_tree: 1.2,
  graph: 1.2,
  dp_table: 1.2,
  trie: 1.2,
  grid_maze: 1.2,
  tree_list: 1.2,
  recursion: 1.2,
  fenwick: 0.85,
  ufds: 0.85,
  stl_container: 0.85,
  matrix_2d: 0.85,
  dataframe: 0.85,
  interactive: 0.85,
  math_sieve: 0.85,
  array: 0.35,
  bitmask: 0.3,
  scalar: 0.2,
  struct: 0.2,
  string: 0.1,
};

interface RecentSlot {
  step: number;
  writes: number;
  reads: number;
  returnOutputs: number;
  distinctIndices: number;
}

interface StructureRunningStats {
  writes: number;
  reads: number;
  returnOutputs: number;
  activeSteps: number;
  lastActiveStep: number;
  lastWriteStep: number;
  lastReturnOutputStep: number;
  recent: RecentSlot[];
}

export interface TraceFocusTimeline {
  stepCount: number;
  idTable: string[];
  /** 1-based index into idTable; 0 means no focus candidate on that step. */
  focusedIndexPerStep: Uint16Array;
  /** First step (strictly causal bound recorded during forward pass) at which an ID appeared. */
  firstSeenStep: Map<string, number>;
}

const timelineCache = new WeakMap<TracePayload, TraceFocusTimeline>();

function getStructuralRichness(candidate: StructureCandidate): number {
  const base = KIND_RICHNESS[candidate.kind] ?? 0.2;
  return candidate.isDirective ? base + 1.6 : base;
}

function getEmptyPenalty(candidate: StructureCandidate): number {
  if (candidate.dimensions.length === 0) return 0;
  return candidate.dimensions.some((d) => d === 0) ? FOCUS_ENGINE_CONSTANTS.emptyPenalty : 0;
}

function updateStatsForStep(
  statsMap: Map<string, StructureRunningStats>,
  activities: StructureActivity[],
  stepIndex: number
): void {
  const grouped = new Map<
    string,
    { w: number; r: number; ro: number; idxSet: Set<string> }
  >();

  for (const act of activities) {
    let entry = grouped.get(act.structureId);
    if (!entry) {
      entry = { w: 0, r: 0, ro: 0, idxSet: new Set() };
      grouped.set(act.structureId, entry);
    }
    if (act.operation === 'write') entry.w++;
    else if (act.operation === 'return' || act.operation === 'output') entry.ro++;
    else entry.r++;

    if (act.indices && act.indices.length > 0) {
      entry.idxSet.add(act.indices.join(','));
    } else if (act.range) {
      entry.idxSet.add(`${act.range[0]}..${act.range[1]}`);
    }
  }

  for (const [id, counts] of grouped.entries()) {
    let st = statsMap.get(id);
    if (!st) {
      st = {
        writes: 0,
        reads: 0,
        returnOutputs: 0,
        activeSteps: 0,
        lastActiveStep: -1,
        lastWriteStep: -1,
        lastReturnOutputStep: -1,
        recent: [],
      };
      statsMap.set(id, st);
    }
    st.writes += counts.w;
    st.reads += counts.r;
    st.returnOutputs += counts.ro;
    st.activeSteps += 1;
    st.lastActiveStep = stepIndex;
    if (counts.w > 0) st.lastWriteStep = stepIndex;
    if (counts.ro > 0) st.lastReturnOutputStep = stepIndex;

    st.recent.push({
      step: stepIndex,
      writes: counts.w,
      reads: counts.r,
      returnOutputs: counts.ro,
      distinctIndices: counts.idxSet.size,
    });
    const minKeep = stepIndex - (FOCUS_ENGINE_CONSTANTS.recentWindowSize - 1);
    while (st.recent.length > 0 && st.recent[0].step < minKeep) {
      st.recent.shift();
    }
  }
}

function scoreStructure(
  candidate: StructureCandidate,
  st: StructureRunningStats | undefined,
  stepIndex: number
): number {
  const C = getStructuralRichness(candidate);
  const emptyPen = getEmptyPenalty(candidate);
  if (!st) return C - emptyPen;

  let R = 0;
  for (const slot of st.recent) {
    const delta = stepIndex - slot.step;
    if (delta < 0 || delta >= FOCUS_ENGINE_CONSTANTS.recentWindowSize) continue;
    const decay = FOCUS_ENGINE_CONSTANTS.decayWeights[delta];
    const wScore =
      slot.writes > 0
        ? FOCUS_ENGINE_CONSTANTS.writeBaseWeight +
          Math.min(FOCUS_ENGINE_CONSTANTS.writeExtraCap, Math.max(0, slot.writes - 1) * FOCUS_ENGINE_CONSTANTS.writeExtraWeight)
        : 0;
    const rScore =
      slot.reads > 0
        ? FOCUS_ENGINE_CONSTANTS.readBaseWeight +
          Math.min(FOCUS_ENGINE_CONSTANTS.readExtraIdxCap, Math.max(0, slot.distinctIndices - 1) * FOCUS_ENGINE_CONSTANTS.readExtraIdxWeight)
        : 0;
    const roScore =
      slot.returnOutputs > 0 ? FOCUS_ENGINE_CONSTANTS.returnOutputStepWeight : 0;
    R += decay * (wScore + rScore + roScore);
  }

  const G =
    Math.log1p(2 * st.writes + st.reads) +
    FOCUS_ENGINE_CONSTANTS.globalActiveStepFactor * Math.log1p(st.activeSteps);

  let O = FOCUS_ENGINE_CONSTANTS.outputCumulFactor * Math.log1p(st.returnOutputs);
  if (st.lastReturnOutputStep === stepIndex) {
    O += FOCUS_ENGINE_CONSTANTS.outputRecentBonus;
  } else if (st.lastReturnOutputStep === stepIndex - 1) {
    O += FOCUS_ENGINE_CONSTANTS.outputRecentBonus * FOCUS_ENGINE_CONSTANTS.outputPrevStepFactor;
  }

  return R + FOCUS_ENGINE_CONSTANTS.globalWeight * G + C + O - emptyPen;
}

/**
 * Computes and caches the strictly causal auto-focus timeline for a trace.
 * Uses only steps 0..t to decide step t, and avoids forcing ZRAM page decompression.
 */
export function buildFocusTimeline(trace: TracePayload): TraceFocusTimeline {
  const stepCount = trace.steps.length;
  const cached = timelineCache.get(trace);
  if (cached && cached.stepCount === stepCount) return cached;

  const idTable: string[] = [];
  const idToIndex = new Map<string, number>();
  const focusedIndexPerStep = new Uint16Array(stepCount);
  const firstSeenStep = new Map<string, number>();

  const getIndexForId = (id: string): number => {
    const existing = idToIndex.get(id);
    if (existing !== undefined) return existing;
    idTable.push(id);
    const oneBased = idTable.length;
    idToIndex.set(id, oneBased);
    return oneBased;
  };

  let curGlobals: Record<string, number> = {};
  let curStack: ReturnType<typeof cloneFrame>[] = [];
  const statsMap = new Map<string, StructureRunningStats>();

  let activeFocusId: string | null = null;
  let challengerId: string | null = null;
  let challengerStreak = 0;

  for (let t = 0; t < stepCount; t++) {
    const step = trace.steps[t];
    if (!step) {
      // Cold ZRAM page: gracefully carry forward without forced decompression.
      focusedIndexPerStep[t] = activeFocusId ? getIndexForId(activeFocusId) : 0;
      continue;
    }

    const kf = trace.keyframes[t];
    if (kf) {
      curGlobals = { ...kf.globals };
      curStack = kf.callStack.map(cloneFrame);
    } else {
      applyStepDiff(curGlobals, curStack, step.diff);
    }

    const resolvedState = {
      step,
      globals: curGlobals,
      callStack: curStack,
      activeVarVids: {},
    };
    const candidates = extractStructureCandidates(trace, t, resolvedState);
    for (const c of candidates) {
      if (!firstSeenStep.has(c.id)) firstSeenStep.set(c.id, t);
    }

    const activities = getStepActivities(trace, t, candidates, resolvedState);
    updateStatsForStep(statsMap, activities, t);

    if (candidates.length === 0) {
      activeFocusId = null;
      challengerId = null;
      challengerStreak = 0;
      focusedIndexPerStep[t] = 0;
      continue;
    }

    const byId = new Map<string, StructureCandidate>();
    const scores = new Map<string, number>();
    // Keep helpers selectable and track their activity, but prefer live @viz targets.
    const directed = candidates.filter(c => c.isDirective);
    const eligible = directed.length ? directed : candidates;
    let bestCand: StructureCandidate = eligible[0];
    let bestScore = -Infinity;

    for (const c of eligible) {
      byId.set(c.id, c);
      const st = statsMap.get(c.id);
      const sc = scoreStructure(c, st, t);
      scores.set(c.id, sc);

      if (sc > bestScore + 1e-6) {
        bestScore = sc;
        bestCand = c;
      } else if (Math.abs(sc - bestScore) <= 1e-6) {
        const bestLast = statsMap.get(bestCand.id)?.lastActiveStep ?? -1;
        const curLast = st?.lastActiveStep ?? -1;
        if (
          curLast > bestLast ||
          (curLast === bestLast &&
            (getStructuralRichness(c) > getStructuralRichness(bestCand) ||
              (getStructuralRichness(c) === getStructuralRichness(bestCand) && c.id < bestCand.id)))
        ) {
          bestScore = sc;
          bestCand = c;
        }
      }
    }

    if (activeFocusId === null || !byId.has(activeFocusId)) {
      activeFocusId = bestCand.id;
      challengerId = null;
      challengerStreak = 0;
    } else if (bestCand.id === activeFocusId) {
      challengerId = null;
      challengerStreak = 0;
    } else {
      const prevScore = scores.get(activeFocusId) ?? -Infinity;
      const margin = bestScore - prevScore;
      const prevSt = statsMap.get(activeFocusId);
      const bestSt = statsMap.get(bestCand.id);

      const bestMutatedOrReturnedNow =
        bestSt !== undefined &&
        (bestSt.lastWriteStep === t || bestSt.lastReturnOutputStep === t);
      const prevIdleRecently =
        prevSt === undefined || prevSt.lastActiveStep < t - 1;

      if (
        margin >= FOCUS_ENGINE_CONSTANTS.immediateSwitchMargin ||
        (bestMutatedOrReturnedNow &&
          prevIdleRecently &&
          margin >= FOCUS_ENGINE_CONSTANTS.activeTakeoverMargin)
      ) {
        activeFocusId = bestCand.id;
        challengerId = null;
        challengerStreak = 0;
      } else if (margin >= FOCUS_ENGINE_CONSTANTS.streakMargin) {
        if (challengerId === bestCand.id) {
          challengerStreak += 1;
        } else {
          challengerId = bestCand.id;
          challengerStreak = 1;
        }
        if (challengerStreak >= FOCUS_ENGINE_CONSTANTS.streakRequiredSteps) {
          activeFocusId = bestCand.id;
          challengerId = null;
          challengerStreak = 0;
        }
      } else {
        challengerId = null;
        challengerStreak = 0;
      }
    }

    focusedIndexPerStep[t] = activeFocusId ? getIndexForId(activeFocusId) : 0;
  }

  const timeline: TraceFocusTimeline = {
    stepCount,
    idTable,
    focusedIndexPerStep,
    firstSeenStep,
  };
  timelineCache.set(trace, timeline);
  return timeline;
}

export function getAutoFocusedStructureId(
  trace: TracePayload | null,
  stepIndex: number
): string | null {
  if (!trace || trace.steps.length === 0) return null;
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  const timeline = buildFocusTimeline(trace);
  const idx = timeline.focusedIndexPerStep[clamped];
  return idx > 0 ? timeline.idTable[idx - 1] ?? null : null;
}

export function getCausalStructureScoreSnapshot(
  trace: TracePayload,
  stepIndex: number
): Array<{ id: string; label: string; kind: string; score: number }> {
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  const statsMap = new Map<string, StructureRunningStats>();
  let curGlobals: Record<string, number> = {};
  let curStack: ReturnType<typeof cloneFrame>[] = [];
  let lastCandidates: StructureCandidate[] = [];

  for (let t = 0; t <= clamped; t++) {
    const step = trace.steps[t];
    if (!step) continue;
    const kf = trace.keyframes[t];
    if (kf) {
      curGlobals = { ...kf.globals };
      curStack = kf.callStack.map(cloneFrame);
    } else {
      applyStepDiff(curGlobals, curStack, step.diff);
    }
    const resolvedState = { step, globals: curGlobals, callStack: curStack, activeVarVids: {} };
    lastCandidates = extractStructureCandidates(trace, t, resolvedState);
    const activities = getStepActivities(trace, t, lastCandidates, resolvedState);
    updateStatsForStep(statsMap, activities, t);
  }

  return lastCandidates
    .map((c) => ({
      id: c.id,
      label: c.label,
      kind: c.kind,
      score: Number(scoreStructure(c, statsMap.get(c.id), clamped).toFixed(3)),
    }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Resolves the primary slot (auto or manual) plus up to 3 pinned slots for stepIndex,
 * strictly respecting causality when a selected/pinned structure is not live at stepIndex.
 */
export function resolveVisualizationSlots(
  trace: TracePayload | null,
  stepIndex: number,
  selection: VisualizationSelection,
  candidatesInput?: StructureCandidate[]
): {
  candidates: StructureCandidate[];
  autoFocusedId: string | null;
  primarySlot: StructureSlotResolution | null;
  pinnedSlots: StructureSlotResolution[];
} {
  if (!trace || trace.steps.length === 0) {
    return { candidates: [], autoFocusedId: null, primarySlot: null, pinnedSlots: [] };
  }

  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  const resolvedState = resolveStepState(trace, clamped);
  const candidates =
    candidatesInput ?? extractStructureCandidates(trace, clamped, resolvedState);
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const autoFocusedId = getAutoFocusedStructureId(trace, clamped);
  const timeline = buildFocusTimeline(trace);

  const buildSlot = (
    slotKind: 'auto' | 'manual' | 'pin',
    id: string | undefined
  ): StructureSlotResolution | null => {
    if (!id) return null;
    const cand = byId.get(id) ?? null;
    const interpretation = selection.interpretations?.[id] ?? 'auto';
    if (cand) {
      return {
        slotKind,
        structureId: id,
        candidate: cand,
        interpretation,
        resolvedView: interpretCandidateView(cand, interpretation),
      };
    }
    const firstSeen = timeline.firstSeenStep.get(id);
    const missingReason: StructureSlotResolution['missingReason'] =
      firstSeen === undefined
        ? 'not_found'
        : clamped < firstSeen
        ? 'not_created_yet'
        : 'out_of_scope';
    return {
      slotKind,
      structureId: id,
      candidate: null,
      missingReason,
      interpretation,
      resolvedView: null,
    };
  };

  let primarySlot: StructureSlotResolution | null = null;
  if (selection.mode === 'manual' && selection.primaryId) {
    primarySlot = buildSlot('manual', selection.primaryId);
  } else {
    const autoId = autoFocusedId && byId.has(autoFocusedId) ? autoFocusedId : candidates[0]?.id;
    primarySlot = buildSlot('auto', autoId);
  }

  const pinnedIds = selection.pinnedIds.slice(0, 3);
  const pinnedSlots: StructureSlotResolution[] = [];
  for (const pid of pinnedIds) {
    const slot = buildSlot('pin', pid);
    if (slot) pinnedSlots.push(slot);
  }

  return {
    candidates,
    autoFocusedId,
    primarySlot,
    pinnedSlots,
  };
}
