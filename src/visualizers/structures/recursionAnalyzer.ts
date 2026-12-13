import type { CallGraphNode, TracePayload } from '../../types/trace';
import {
  formatTraceValueShort,
  getArrayElementAt,
  getArrayLength,
  readArrayElements,
  resolveStepState,
} from '../../types/traceHelpers';

export type RecursionNodeVisualState =
  | 'active'
  | 'waiting'
  | 'base_case'
  | 'memo_hit'
  | 'returned';

export interface RecursionTreeNodeLayout {
  frameId: string;
  parentFrameId: string | null;
  functionName: string;
  compactArgs: string;
  fullArgs: string;
  returnValue: string | null;
  state: RecursionNodeVisualState;
  depth: number;
  x: number;
  y: number;
  width: number;
  callCount: number;
  createdAtStep: number;
  endStep: number;
  isLive: boolean;
}

export interface RecursionTreeEdge {
  fromId: string;
  toId: string;
  count: number;
  isActivePath: boolean;
}

export interface StackFrameSnapshot {
  frameId: string;
  functionName: string;
  args: Array<{ name: string; value: string }>;
  locals: Array<{ name: string; value: string }>;
  depth: number;
  isTop: boolean;
}

export interface FlameBarItem {
  frameId: string;
  functionName: string;
  compactArgs: string;
  returnValue: string | null;
  depth: number;
  startStep: number;
  endStep: number;
  durationSteps: number;
  state: RecursionNodeVisualState;
}

export interface MemoCacheEntry {
  sourceName: string;
  keyLabel: string;
  valueLabel: string;
  isComputed: boolean;
  isActive: boolean;
}

export interface RecursionAnalysis {
  fnName: string;
  totalCallsSoFar: number;
  currentDepth: number;
  maxDepthSoFar: number;
  liveFrameIds: Set<string>;
  topFrameId: string | null;
  treeNodes: RecursionTreeNodeLayout[];
  treeEdges: RecursionTreeEdge[];
  treeSvgW: number;
  treeSvgH: number;
  dagNodes: RecursionTreeNodeLayout[];
  dagEdges: RecursionTreeEdge[];
  dagSvgW: number;
  dagSvgH: number;
  canGroupDag: boolean;
  dagDisabledReason: string | null;
  callStackFrames: StackFrameSnapshot[];
  flameBars: FlameBarItem[];
  flameMaxStep: number;
  flameMaxDepth: number;
  memoSourceName: string | null;
  memoEntries: MemoCacheEntry[];
}

export function cleanArgsSummary(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/(?:^|,\s*)self=[^,]+/g, '')
    .replace(/^,\s*/, '')
    .trim();
}

function truncateMiddleOrEnd(s: string, maxLen: number): string {
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 1))}…`;
}

function layoutForest(
  nodes: Array<{
    id: string;
    parentId: string | null;
    functionName: string;
    compactArgs: string;
    fullArgs: string;
    returnValue: string | null;
    state: RecursionNodeVisualState;
    createdAtStep: number;
    endStep: number;
    isLive: boolean;
    callCount: number;
  }>,
  edgesInput: Array<{ fromId: string; toId: string; count: number; isActivePath: boolean }>
): {
  layouts: RecursionTreeNodeLayout[];
  edges: RecursionTreeEdge[];
  svgW: number;
  svgH: number;
} {
  if (nodes.length === 0) {
    return { layouts: [], edges: [], svgW: 520, svgH: 220 };
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenMap = new Map<string, string[]>();
  const roots: string[] = [];

  for (const n of nodes) childrenMap.set(n.id, []);
  for (const n of nodes) {
    if (n.parentId && byId.has(n.parentId)) {
      childrenMap.get(n.parentId)!.push(n.id);
    } else {
      roots.push(n.id);
    }
  }

  // Deterministic child ordering by creation step
  for (const list of childrenMap.values()) {
    list.sort((a, b) => (byId.get(a)!.createdAtStep ?? 0) - (byId.get(b)!.createdAtStep ?? 0));
  }
  roots.sort((a, b) => (byId.get(a)!.createdAtStep ?? 0) - (byId.get(b)!.createdAtStep ?? 0));

  // Estimate individual card width dynamically so wide args / self-free signatures never collide
  const nodeWidthMap = new Map<string, number>();
  for (const n of nodes) {
    const shortFn = n.functionName.split('::').pop() ?? n.functionName;
    const line1 = `${shortFn}(${truncateMiddleOrEnd(n.compactArgs, 16)})`;
    const charW = Math.max(line1.length, (n.returnValue?.length ?? 0) + 2);
    nodeWidthMap.set(n.id, Math.max(76, Math.min(184, charW * 6.8 + 20)));
  }

  const H_GAP = 16;
  const V_GAP = 72;
  const PAD_X = 24;
  const PAD_Y = 30;

  const subtreeW = new Map<string, number>();
  const visitedW = new Set<string>();
  const computeSubtreeW = (id: string): number => {
    if (visitedW.has(id)) return nodeWidthMap.get(id) ?? 90;
    visitedW.add(id);
    const ch = childrenMap.get(id) ?? [];
    const ownW = nodeWidthMap.get(id) ?? 90;
    if (ch.length === 0) {
      subtreeW.set(id, ownW);
      return ownW;
    }
    const chSum =
      ch.reduce((acc, cid) => acc + computeSubtreeW(cid), 0) +
      Math.max(0, ch.length - 1) * H_GAP;
    const w = Math.max(ownW, chSum);
    subtreeW.set(id, w);
    return w;
  };
  for (const r of roots) computeSubtreeW(r);

  const layouts: RecursionTreeNodeLayout[] = [];
  const placed = new Set<string>();
  let maxDepth = 0;

  const place = (id: string, leftX: number, depth: number) => {
    if (placed.has(id)) return;
    placed.add(id);
    if (depth > maxDepth) maxDepth = depth;

    const n = byId.get(id)!;
    const sw = subtreeW.get(id) ?? 96;
    const ch = (childrenMap.get(id) ?? []).filter((cid) => !placed.has(cid));
    const cx = leftX + sw / 2;
    const cy = PAD_Y + depth * V_GAP + 20;

    layouts.push({
      frameId: n.id,
      parentFrameId: n.parentId,
      functionName: n.functionName,
      compactArgs: n.compactArgs,
      fullArgs: n.fullArgs,
      returnValue: n.returnValue,
      state: n.state,
      depth,
      x: cx,
      y: cy,
      width: nodeWidthMap.get(id) ?? 90,
      callCount: n.callCount,
      createdAtStep: n.createdAtStep,
      endStep: n.endStep,
      isLive: n.isLive,
    });

    if (ch.length > 0) {
      const childrenTotalW =
        ch.reduce((acc, cid) => acc + (subtreeW.get(cid) ?? 90), 0) +
        Math.max(0, ch.length - 1) * H_GAP;
      let cursor = cx - childrenTotalW / 2;
      for (const cid of ch) {
        const cw = subtreeW.get(cid) ?? 90;
        place(cid, cursor, depth + 1);
        cursor += cw + H_GAP;
      }
    }
  };

  let rootCursor = PAD_X;
  for (const r of roots) {
    const rw = subtreeW.get(r) ?? 96;
    place(r, rootCursor, 0);
    rootCursor += rw + H_GAP * 2;
  }

  const totalW = Math.max(520, rootCursor - H_GAP + PAD_X);
  const totalH = Math.max(220, PAD_Y * 2 + (maxDepth + 1) * V_GAP + 16);

  return {
    layouts,
    edges: edgesInput,
    svgW: totalW,
    svgH: totalH,
  };
}

export function analyzeRecursionState(
  trace: TracePayload,
  stepIndex: number,
  targetFnName: string
): RecursionAnalysis | null {
  const clamped = Math.max(0, Math.min(stepIndex, Math.max(0, trace.steps.length - 1)));
  const resolved = resolveStepState(trace, clamped);
  if (!resolved) return null;

  const liveFrameIds = new Set<string>(resolved.callStack.map((f) => f.frameId));
  const topFrame = resolved.callStack[resolved.callStack.length - 1] ?? null;
  const topFrameId = topFrame ? topFrame.frameId : null;

  // Include all causal nodes belonging to targetFnName OR mutual-recursion descendants/ancestors created up to clamped stepIndex
  const allNodes = Object.values(trace.callGraphNodes);
  const causalNodes = allNodes.filter((n) => n.createdAtStep <= clamped);

  // Collect connected recursion cluster containing targetFnName (handles both self & mutual recursion cleanly)
  const targetSeedIds = new Set<string>(
    causalNodes.filter((n) => n.functionName === targetFnName).map((n) => n.frameId)
  );
  const causalById = new Map<string, CallGraphNode>(causalNodes.map((n) => [n.frameId, n]));
  const includedIds = new Set<string>(targetSeedIds);

  // Also include intermediate parents/children in mutual recursion chains between same functions if any
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of causalNodes) {
      if (n.parentFrameId && includedIds.has(n.parentFrameId) && n.functionName === targetFnName && !includedIds.has(n.frameId)) {
        includedIds.add(n.frameId);
        changed = true;
      }
      if (
        n.parentFrameId &&
        includedIds.has(n.frameId) &&
        !includedIds.has(n.parentFrameId) &&
        causalById.get(n.parentFrameId)?.functionName === targetFnName
      ) {
        includedIds.add(n.parentFrameId);
        changed = true;
      }
    }
  }

  // Mutual recursion bridge: if any recursive child calls back into targetFnName via an intermediate helper, include helper too
  for (const n of causalNodes) {
    if (
      n.parentFrameId &&
      includedIds.has(n.frameId) &&
      !includedIds.has(n.parentFrameId)
    ) {
      const parent = causalById.get(n.parentFrameId);
      if (parent && parent.parentFrameId && includedIds.has(parent.parentFrameId)) {
        includedIds.add(parent.frameId);
      }
    }
  }

  const relevantNodes = causalNodes
    .filter((n) => includedIds.has(n.frameId))
    .sort((a, b) => a.createdAtStep - b.createdAtStep);

  const getVisualState = (n: CallGraphNode): { state: RecursionNodeVisualState; hasReturned: boolean } => {
    const hasReturned = n.returnedAtStep !== null && n.returnedAtStep <= clamped;
    if (!hasReturned) {
      return {
        state: n.frameId === topFrameId ? 'active' : 'waiting',
        hasReturned: false,
      };
    }
    if (n.outcome === 'memo_hit') return { state: 'memo_hit', hasReturned: true };
    if (n.outcome === 'base_case') return { state: 'base_case', hasReturned: true };
    return { state: 'returned', hasReturned: true };
  };

  // Build raw tree nodes & edges
  const rawTreeNodes = relevantNodes.map((n) => {
    const { state, hasReturned } = getVisualState(n);
    const fullArgs = cleanArgsSummary(n.argsSummary);
    return {
      id: n.frameId,
      parentId: n.parentFrameId && includedIds.has(n.parentFrameId) ? n.parentFrameId : null,
      functionName: n.functionName,
      compactArgs: truncateMiddleOrEnd(fullArgs, 18),
      fullArgs,
      returnValue: hasReturned ? (n.returnValueSummary ?? null) : null,
      state,
      createdAtStep: n.createdAtStep,
      endStep: hasReturned ? n.returnedAtStep! : clamped,
      isLive: liveFrameIds.has(n.frameId),
      callCount: 1,
    };
  });

  const rawTreeEdges: Array<{ fromId: string; toId: string; count: number; isActivePath: boolean }> = [];
  for (const n of rawTreeNodes) {
    if (!n.parentId) continue;
    rawTreeEdges.push({
      fromId: n.parentId,
      toId: n.id,
      count: 1,
      isActivePath: n.isLive && liveFrameIds.has(n.parentId),
    });
  }

  const treeLayout = layoutForest(rawTreeNodes, rawTreeEdges);

  // Check Safe DAG Grouping Guard strictly causally up to stepIndex
  let canGroupDag = relevantNodes.length >= 2;
  let dagDisabledReason: string | null = null;

  // 1. Check conflicting returns for same (functionName, fullArgs)
  const returnBySig = new Map<string, string>();
  for (const n of rawTreeNodes) {
    if (n.returnValue === null) continue;
    const sig = `${n.functionName}(${n.fullArgs})`;
    const prev = returnBySig.get(sig);
    if (prev !== undefined && prev !== n.returnValue) {
      canGroupDag = false;
      dagDisabledReason = 'conflicting_returns';
      break;
    }
    returnBySig.set(sig, n.returnValue);
  }

  // 2. Check non-memo global/struct state mutations inside recursive call window [minCreated..clamped]
  if (canGroupDag && relevantNodes.length > 0) {
    const minStep = relevantNodes[0].createdAtStep;
    const activeFnSteps = new Set<number>();
    for (const n of relevantNodes) {
      const end = n.returnedAtStep !== null ? Math.min(n.returnedAtStep, clamped) : clamped;
      for (let t = Math.max(minStep, n.createdAtStep); t <= end; t++) {
        activeFnSteps.add(t);
      }
    }
    for (const t of activeFnSteps) {
      const st = trace.steps[t];
      if (!st) continue;
      if ((st.io?.stdoutDelta?.length ?? 0) > 0) {
        canGroupDag = false;
        dagDisabledReason = 'io_side_effect';
        break;
      }
      for (const ev of st.accesses ?? []) {
        if (ev.op === 'write' && !/memo|dp|cache/i.test(ev.target)) {
          // Writing external state (unless it's a pure local scalar inside a single call)
          if (ev.indices && ev.indices.length > 0) {
            canGroupDag = false;
            dagDisabledReason = 'external_mutation';
            break;
          }
        }
      }
      if (!canGroupDag) break;
    }
  }

  // Build DAG grouped layout if safe (preserving original tree fallback if unsafe)
  let dagLayout = treeLayout;
  if (canGroupDag) {
    const dagBySig = new Map<string, (typeof rawTreeNodes)[number]>();
    const nodeToDagId = new Map<string, string>();
    for (const n of rawTreeNodes) {
      const sig = `${n.functionName}(${n.fullArgs})`;
      const existing = dagBySig.get(sig);
      if (!existing) {
        dagBySig.set(sig, {
          ...n,
          id: `dag:${sig}`,
          parentId: n.parentId,
        });
      } else {
        existing.callCount += 1;
        if (n.isLive) existing.isLive = true;
        if (n.state === 'active') existing.state = 'active';
        else if (n.state === 'memo_hit' && existing.state === 'returned') existing.state = 'memo_hit';
      }
      nodeToDagId.set(n.id, `dag:${sig}`);
    }

    const dagNodeList = Array.from(dagBySig.values()).map((dn) => {
      const mappedParent = dn.parentId ? nodeToDagId.get(dn.parentId) ?? null : null;
      return {
        ...dn,
        parentId: mappedParent === dn.id ? null : mappedParent,
      };
    });

    const dagEdgeMap = new Map<string, { fromId: string; toId: string; count: number; isActivePath: boolean }>();
    for (const n of rawTreeNodes) {
      if (!n.parentId) continue;
      const fromDag = nodeToDagId.get(n.parentId);
      const toDag = nodeToDagId.get(n.id);
      if (!fromDag || !toDag || fromDag === toDag) continue;
      const ek = `${fromDag}->${toDag}`;
      const existingEdge = dagEdgeMap.get(ek);
      if (existingEdge) {
        existingEdge.count += 1;
        if (n.isLive) existingEdge.isActivePath = true;
      } else {
        dagEdgeMap.set(ek, {
          fromId: fromDag,
          toId: toDag,
          count: 1,
          isActivePath: n.isLive && liveFrameIds.has(n.parentId),
        });
      }
    }

    dagLayout = layoutForest(dagNodeList, Array.from(dagEdgeMap.values()));
  }

  // Call Stack Snapshot (top active frame first)
  const callStackFrames: StackFrameSnapshot[] = resolved.callStack
    .slice()
    .reverse()
    .map((f, idx, arr) => ({
      frameId: f.frameId,
      functionName: f.functionName,
      args: Object.entries(f.args)
        .filter(([k]) => !(trace.language === 'python' && k === 'self'))
        .map(([name, vid]) => ({
          name,
          value: formatTraceValueShort(trace.valuePool, vid),
        })),
      locals: Object.entries(f.locals)
        .filter(([k]) => !k.startsWith('__'))
        .map(([name, vid]) => ({
          name,
          value: formatTraceValueShort(trace.valuePool, vid),
        })),
      depth: arr.length - idx,
      isTop: idx === 0,
    }));

  // Flamegraph items
  const depthMap = new Map<string, number>();
  for (const n of relevantNodes) {
    const pd = n.parentFrameId && depthMap.has(n.parentFrameId) ? depthMap.get(n.parentFrameId)! : 0;
    depthMap.set(n.frameId, pd + (n.parentFrameId && includedIds.has(n.parentFrameId) ? 1 : 0));
  }
  const flameBars: FlameBarItem[] = rawTreeNodes.map((n) => ({
    frameId: n.id,
    functionName: n.functionName,
    compactArgs: n.compactArgs,
    returnValue: n.returnValue,
    depth: depthMap.get(n.id) ?? 0,
    startStep: n.createdAtStep,
    endStep: n.endStep,
    durationSteps: Math.max(1, n.endStep - n.createdAtStep + 1),
    state: n.state,
  }));
  const flameMaxDepth = flameBars.reduce((mx, b) => Math.max(mx, b.depth), 0);

  // Max depth seen causally up to stepIndex
  let maxDepthSoFar = resolved.callStack.length;
  for (const b of flameBars) {
    if (b.depth + 1 > maxDepthSoFar) maxDepthSoFar = b.depth + 1;
  }

  // Memoization cache inspection (C++ arrays/maps & Python dicts/memo)
  let memoSourceName: string | null = null;
  const memoEntries: MemoCacheEntry[] = [];
  const candidateNames = ['memo', 'dp', 'cache'];
  const allScopeMaps = [
    resolved.globals,
    ...resolved.callStack.map((f) => f.locals),
  ];
  outerMemo: for (const scope of allScopeMaps) {
    for (const [k, vid] of Object.entries(scope)) {
      if (!candidateNames.some((cn) => k.toLowerCase().includes(cn))) continue;
      const val = trace.valuePool[vid];
      if (!val) continue;
      if (val.kind === 'array' && !val.is2D) {
        memoSourceName = k;
        const elems = readArrayElements(val);
        const cap = Math.min(elems.length, 64);
        for (let i = 0; i < cap; i++) {
          const ev = trace.valuePool[elems[i]];
          const strVal = formatTraceValueShort(trace.valuePool, elems[i]);
          const isUnset =
            ev?.kind === 'primitive' &&
            (ev.value === -1 || ev.value === 0 || ev.value === 'None');
          memoEntries.push({
            sourceName: k,
            keyLabel: `[${i}]`,
            valueLabel: strVal,
            isComputed: !isUnset,
            isActive: false,
          });
        }
        break outerMemo;
      } else if (val.kind === 'array' && val.is2D) {
        memoSourceName = k;
        const rowVids = readArrayElements(val);
        for (let r = 0; r < Math.min(rowVids.length, 16); r++) {
          const rv = trace.valuePool[rowVids[r]];
          if (!rv || rv.kind !== 'array') continue;
          const cols = Math.min(getArrayLength(rv), 16);
          for (let c = 0; c < cols; c++) {
            const cvId = getArrayElementAt(rv, c)!;
            const cv = trace.valuePool[cvId];
            const strVal = formatTraceValueShort(trace.valuePool, cvId);
            const isUnset =
              cv?.kind === 'primitive' &&
              (cv.value === -1 || cv.value === 0 || cv.value === 'None');
            if (!isUnset || memoEntries.length < 32) {
              memoEntries.push({
                sourceName: k,
                keyLabel: `[${r}][${c}]`,
                valueLabel: strVal,
                isComputed: !isUnset,
                isActive: false,
              });
            }
          }
        }
        break outerMemo;
      } else if (val.kind === 'stl_associative') {
        memoSourceName = k;
        for (const entry of val.entries.slice(0, 48)) {
          memoEntries.push({
            sourceName: k,
            keyLabel: formatTraceValueShort(trace.valuePool, entry.keyVid),
            valueLabel:
              entry.valueVid !== undefined
                ? formatTraceValueShort(trace.valuePool, entry.valueVid)
                : '•',
            isComputed: true,
            isActive: false,
          });
        }
        break outerMemo;
      }
    }
  }

  return {
    fnName: targetFnName,
    totalCallsSoFar: relevantNodes.length,
    currentDepth: resolved.callStack.filter((f) => includedIds.has(f.frameId)).length,
    maxDepthSoFar,
    liveFrameIds,
    topFrameId,
    treeNodes: treeLayout.layouts,
    treeEdges: treeLayout.edges,
    treeSvgW: treeLayout.svgW,
    treeSvgH: treeLayout.svgH,
    dagNodes: dagLayout.layouts,
    dagEdges: dagLayout.edges,
    dagSvgW: dagLayout.svgW,
    dagSvgH: dagLayout.svgH,
    canGroupDag,
    dagDisabledReason,
    callStackFrames,
    flameBars,
    flameMaxStep: Math.max(1, clamped),
    flameMaxDepth,
    memoSourceName,
    memoEntries,
  };
}
