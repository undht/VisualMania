import type { TracePayload, TraceValue } from '../../types/trace';
import {
  formatTraceValueShort,
  readArrayElements,
  resolveStepState,
} from '../../types/traceHelpers';
import { getLineFirstSeenMaps, getTraceSourceLines } from '../../utils/traceStepIndex';
import { resolveStructureVid } from './extractor';

export type SegTreeVariant =
  | 'recursive_1idx'
  | 'recursive_0idx'
  | 'iterative'
  | 'fenwick';

export type SegNodeState =
  | 'idle'
  | 'visiting'
  | 'out_of_range'
  | 'partial_overlap'
  | 'total_overlap'
  | 'updated'
  | 'returned';

export interface SegNodeInfo {
  nodeIdx: number;
  parentIdx: number | null;
  childrenIndices: number[];
  depth: number;
  /** Inclusive interval [l, r] when contiguous; for non-contiguous iterative nodes gives bounding span and sets isContiguous=false. */
  l: number;
  r: number;
  isContiguous: boolean;
  coveredLeaves: number[];
  /** Non-contiguous segments when an iterative node combines disconnected index blocks. */
  segments: Array<[number, number]>;
  value: string;
  numValue: number | null;
  lazyValue: string | null;
  hasPendingLazy: boolean;
  state: SegNodeState;
  onActivePath: boolean;
}

export interface SegTreeAnalysis {
  variant: SegTreeVariant;
  varPath: string;
  lazyPath: string | null;
  n: number;
  arrLen: number;
  values: string[];
  lazyValues: string[] | null;
  nodes: SegNodeInfo[];
  activeNodeIdx: number | null;
  activeQueryRange: [number, number] | null;
  activePushFromIdx: number | null;
  fenwickDirection: 'up' | 'down' | null;
  fenwickNextJump: number | null;
  activeIndices: Set<number>;
  updatedIndices: Set<number>;
  returnedIndices: Set<number>;
  readIndices: Set<number>;
}

function getScalarNum(val: TraceValue | undefined): number | null {
  if (!val || val.kind !== 'primitive') return null;
  if (typeof val.value === 'boolean') return val.value ? 1 : 0;
  const n = Number(val.value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function getArrayDisplayValues(trace: TracePayload, vid: number): string[] {
  const val = trace.valuePool[vid];
  if (!val || val.kind !== 'array') return [];
  return readArrayElements(val).map((ev) => formatTraceValueShort(trace.valuePool, ev));
}

function getArrayNumValues(trace: TracePayload, vid: number): Array<number | null> {
  const val = trace.valuePool[vid];
  if (!val || val.kind !== 'array') return [];
  return readArrayElements(val).map((ev) => getScalarNum(trace.valuePool[ev]));
}

function getExecutedCodeUpTo(trace: TracePayload, stepIndex: number): string {
  const lines = getTraceSourceLines(trace);
  const { any } = getLineFirstSeenMaps(trace);
  const parts: string[] = [];
  for (let ln = 1; ln <= lines.length; ln++) {
    const fs = any.get(ln);
    if (fs !== undefined && fs <= stepIndex) parts.push(lines[ln - 1]);
  }
  return parts.join('\n');
}

function getLeafName(p: string): string {
  const dot = p.lastIndexOf('.');
  return dot >= 0 ? p.slice(dot + 1) : p;
}

function compressSegments(sortedLeaves: number[]): Array<[number, number]> {
  if (sortedLeaves.length === 0) return [];
  const segs: Array<[number, number]> = [];
  let start = sortedLeaves[0];
  let end = sortedLeaves[0];
  for (let i = 1; i < sortedLeaves.length; i++) {
    const cur = sortedLeaves[i];
    if (cur === end + 1) {
      end = cur;
    } else if (cur > end + 1) {
      segs.push([start, end]);
      start = cur;
      end = cur;
    }
  }
  segs.push([start, end]);
  return segs;
}

function findVarNumInScopes(
  trace: TracePayload,
  resolved: ReturnType<typeof resolveStepState>,
  names: string[],
  ownerFrameId?: string,
  prefixDot = ''
): number | null {
  if (!resolved) return null;
  for (const name of names) {
    const candidates = prefixDot ? [`${prefixDot}${name}`, name] : [name];
    for (const path of candidates) {
      const vid = resolveStructureVid(trace, resolved, path, ownerFrameId);
      if (vid !== undefined) {
        const n = getScalarNum(trace.valuePool[vid]);
        if (n !== null) return n;
      }
    }
  }
  const top = resolved.callStack[resolved.callStack.length - 1];
  if (top) {
    for (const name of names) {
      const vid = top.args[name] ?? top.locals[name];
      if (vid !== undefined) {
        const n = getScalarNum(trace.valuePool[vid]);
        if (n !== null) return n;
      }
    }
  }
  return null;
}

export function analyzeSegTreeState(
  trace: TracePayload,
  stepIndex: number,
  varPath: string,
  options?: Record<string, unknown>
): SegTreeAnalysis | null {
  const clamped = Math.max(0, Math.min(stepIndex, Math.max(0, trace.steps.length - 1)));
  const resolved = resolveStepState(trace, clamped);
  if (!resolved) return null;

  const ownerFrameId =
    typeof options?.ownerFrameId === 'string' ? options.ownerFrameId : undefined;
  const arrVid = resolveStructureVid(trace, resolved, varPath, ownerFrameId);
  if (arrVid === undefined) return null;
  const arrVal = trace.valuePool[arrVid];
  if (!arrVal || arrVal.kind !== 'array') return null;

  const values = getArrayDisplayValues(trace, arrVid);
  const numValues = getArrayNumValues(trace, arrVid);
  const arrLen = values.length;

  const prefixDot = varPath.includes('.') ? varPath.slice(0, varPath.lastIndexOf('.') + 1) : '';
  const lazyOpt =
    typeof options?.lazyPath === 'string'
      ? options.lazyPath
      : typeof options?.lazy === 'string'
      ? `${prefixDot}${options.lazy}`
      : null;

  let lazyPath: string | null = null;
  let lazyVid: number | undefined;
  for (const cand of [
    ...(lazyOpt ? [lazyOpt] : []),
    `${prefixDot}lazy`,
    'lazy',
    `${prefixDot}tag`,
    'tag',
    `${prefixDot}add`,
  ]) {
    if (cand === varPath) continue;
    const lv = resolveStructureVid(trace, resolved, cand, ownerFrameId);
    if (lv !== undefined && trace.valuePool[lv]?.kind === 'array') {
      lazyVid = lv;
      lazyPath = cand;
      break;
    }
  }
  const lazyValues = lazyVid !== undefined ? getArrayDisplayValues(trace, lazyVid) : null;
  const lazyNums = lazyVid !== undefined ? getArrayNumValues(trace, lazyVid) : null;

  const executedCode = getExecutedCodeUpTo(trace, clamped);
  const leafName = getLeafName(varPath);

  // Determine variant strictly causally
  let variant: SegTreeVariant = 'recursive_1idx';
  const hasBitLowbit = /&\s*-|\(\s*\w+\s*\+\s*1\s*\)\s*&\s*-\s*\(/.test(executedCode);
  if (options?.mode === 'fenwick' || (/^(bit|fenwick)$/i.test(leafName) && options?.variant !== 'segment_tree') || hasBitLowbit) {
    variant = 'fenwick';
  } else {
    const hasZeroIdxMul = /\b2\s*\*\s*\w+\s*\+\s*2\b|\b\w+\s*\*\s*2\s*\+\s*2\b|\(\s*\w+\s*<<\s*1\s*\)\s*\+\s*2\b/.test(executedCode);
    const hasRecSplit = /\b(tm|mid)\s*=\s*\(?[\w\s+]+\)?\s*(?:\/|>>)\s*2|\+\s*\(\w+\s*-\s*\w+\)\s*(?:\/|>>)\s*2/.test(executedCode);
    const hasShiftIter = /\b\w+\s*(?:<<\s*1(?:\s*\|\s*1)?|>>\s*1)\b/.test(executedCode);

    // Check if recursive stack frames exist up to stepIndex
    let hasRecFrames = false;
    let sawZeroRootCall = false;
    for (const f of resolved.callStack) {
      const rootNodeArg = f.args['v'] ?? f.args['node'] ?? f.args['idx'] ?? f.args['u'] ?? f.args['p'] ?? f.args['id'];
      const rootNum = rootNodeArg !== undefined ? getScalarNum(trace.valuePool[rootNodeArg]) : null;
      if (rootNum === 0 && (f.args['tl'] !== undefined || f.args['l'] !== undefined || f.args['start'] !== undefined)) {
        sawZeroRootCall = true;
      }
      if (resolved.callStack.filter((x) => x.functionName === f.functionName).length >= 2) {
        hasRecFrames = true;
      }
    }
    if (!hasRecFrames) {
      for (const node of Object.values(trace.callGraphNodes)) {
        if (node.createdAtStep <= clamped && node.parentFrameId) {
          const parent = trace.callGraphNodes[node.parentFrameId];
          if (parent && parent.functionName === node.functionName) {
            hasRecFrames = true;
            break;
          }
        }
      }
    }

    if (hasZeroIdxMul || sawZeroRootCall) {
      variant = 'recursive_0idx';
    } else if (hasShiftIter && !hasRecSplit && !hasRecFrames && arrLen >= 2 && arrLen % 2 === 0) {
      variant = 'iterative';
    } else if (!hasRecSplit && !hasRecFrames && arrLen >= 2 && arrLen % 2 === 0 && !/4\s*\*\s*\w+/.test(executedCode)) {
      variant = 'iterative';
    } else {
      variant = 'recursive_1idx';
    }
  }

  // Infer exact base sequence size `n`
  let n = 0;
  if (typeof options?.n === 'number' && options.n > 0) {
    n = options.n;
  } else if (typeof options?.n === 'string') {
    n = findVarNumInScopes(trace, resolved, [options.n], ownerFrameId, prefixDot) ?? 0;
  }
  if (n <= 0) {
    if (variant === 'fenwick') {
      n = Math.max(0, arrLen - 1);
    } else if (variant === 'iterative') {
      const explicitN = findVarNumInScopes(trace, resolved, ['n', 'N', 'sz'], ownerFrameId, prefixDot);
      if (explicitN !== null && explicitN > 0 && explicitN * 2 === arrLen) {
        n = explicitN;
      } else {
        n = Math.max(1, Math.floor(arrLen / 2));
      }
    } else {
      const explicitN = findVarNumInScopes(trace, resolved, ['n', 'N', 'sz'], ownerFrameId, prefixDot);
      if (explicitN !== null && explicitN > 0 && arrLen >= explicitN) {
        n = explicitN;
      } else {
        n = Math.max(1, Math.floor(arrLen / 4));
      }
    }
  }

  // Collect step accesses / mutations strictly at clamped stepIndex
  const curStep = trace.steps[clamped];
  const updatedIndices = new Set<number>();
  const returnedIndices = new Set<number>();
  const readIndices = new Set<number>();

  if (curStep) {
    for (const ev of curStep.accesses ?? []) {
      const isTreeTarget = ev.target === varPath || ev.target.endsWith(`.${varPath}`);
      const isLazyTarget = lazyPath !== null && (ev.target === lazyPath || ev.target.endsWith(`.${lazyPath}`));
      if (!isTreeTarget && !isLazyTarget) continue;
      if (ownerFrameId && ev.frameId && ev.frameId !== ownerFrameId) continue;
      if (ev.indices && ev.indices.length === 1) {
        const idx = ev.indices[0];
        if (ev.op === 'write') updatedIndices.add(idx);
        else if (ev.op === 'return') returnedIndices.add(idx);
        else readIndices.add(idx);
      }
    }
    for (const mut of curStep.mutations ?? []) {
      const isTreeTarget = mut.variableName === varPath || mut.variableName.endsWith(`.${varPath}`);
      const isLazyTarget = lazyPath !== null && (mut.variableName === lazyPath || mut.variableName.endsWith(`.${lazyPath}`));
      if (!isTreeTarget && !isLazyTarget) continue;
      if (mut.indices.length === 1) updatedIndices.add(mut.indices[0]);
    }
  }

  // Extract active recursion frame variables cleanly without confusing build [tl,tr] with query [ql,qr]
  const topFrame = resolved.callStack[resolved.callStack.length - 1];
  const nodeParamNames = ['v', 'node', 'idx', 'u', 'p', 'pos', 'id', 'cur', 'k', 'i'];
  const activeNodeIdx = findVarNumInScopes(trace, resolved, nodeParamNames, ownerFrameId, '');

  const activeIndices = new Set<number>();
  for (const frame of resolved.callStack) {
    for (const pn of nodeParamNames) {
      const nv = frame.args[pn];
      if (nv !== undefined) {
        const num = getScalarNum(trace.valuePool[nv]);
        if (num !== null && num >= 0 && num < arrLen) activeIndices.add(num);
        break;
      }
    }
  }

  // Determine active query range [ql, qr] only if distinct query bounds exist (not build [tl, tr] alone)
  let activeQueryRange: [number, number] | null = null;
  if (topFrame) {
    const args = topFrame.args;
    const qlVal = args['ql'] ?? (args['tl'] !== undefined ? args['l'] : undefined) ?? (args['start'] !== undefined ? args['l'] : undefined);
    const qrVal = args['qr'] ?? (args['tr'] !== undefined ? args['r'] : undefined) ?? (args['end'] !== undefined ? args['r'] : undefined);
    if (qlVal !== undefined && qrVal !== undefined) {
      const qL = getScalarNum(trace.valuePool[qlVal]);
      const qR = getScalarNum(trace.valuePool[qrVal]);
      if (qL !== null && qR !== null && qL <= qR) {
        activeQueryRange = [qL, qR];
      }
    } else if (/query|upd|update|modify|add|range/i.test(topFrame.functionName)) {
      const lVal = args['l'] ?? args['left'] ?? args['lo'];
      const rVal = args['r'] ?? args['right'] ?? args['hi'];
      if (lVal !== undefined && rVal !== undefined) {
        const qL = getScalarNum(trace.valuePool[lVal]);
        const qR = getScalarNum(trace.valuePool[rVal]);
        if (qL !== null && qR !== null && qL <= qR) {
          activeQueryRange = [qL, qR];
        }
      }
    }
  }

  // Detect active push() from lazy[v] to children
  let activePushFromIdx: number | null = null;
  if (
    lazyPath &&
    topFrame &&
    /push|prop/i.test(topFrame.functionName) &&
    activeNodeIdx !== null
  ) {
    activePushFromIdx = activeNodeIdx;
  } else if (lazyPath && curStep) {
    const srcLines = getTraceSourceLines(trace);
    const lineText = srcLines[(curStep.line ?? 1) - 1] ?? '';
    if (lineText.includes(getLeafName(lazyPath)) && activeNodeIdx !== null && (updatedIndices.has(activeNodeIdx * 2) || updatedIndices.has(activeNodeIdx * 2 + 1) || updatedIndices.has(activeNodeIdx * 2 + 2))) {
      activePushFromIdx = activeNodeIdx;
    }
  }

  // Fenwick direction check (prefix query goes down `-= idx & -idx`, update goes up `+= idx & -idx`)
  let fenwickDirection: 'up' | 'down' | null = null;
  let fenwickNextJump: number | null = null;
  if (variant === 'fenwick' && activeNodeIdx !== null && activeNodeIdx > 0) {
    const srcLines = getTraceSourceLines(trace);
    const lineText = curStep ? (srcLines[(curStep.line ?? 1) - 1] ?? '') : '';
    const fnName = topFrame?.functionName ?? '';
    const isDown =
      /-=/.test(lineText) ||
      /-\s*\(\s*\w+\s*&\s*-/.test(lineText) ||
      (/query|sum|pref|get/i.test(fnName) && !updatedIndices.size);
    fenwickDirection = isDown ? 'down' : 'up';
    const lb = activeNodeIdx & -activeNodeIdx;
    const candidate = isDown ? activeNodeIdx - lb : activeNodeIdx + lb;
    if (isDown ? candidate >= 0 : candidate <= n) {
      fenwickNextJump = candidate;
    }
  }

  // Build SegNodeInfo list
  const nodes: SegNodeInfo[] = [];
  if (variant !== 'fenwick' && n > 0 && arrLen > 0) {
    const MAX_N = 64;
    const cappedN = Math.min(n, MAX_N);

    const resolveState = (
      nodeIdx: number,
      l: number,
      r: number,
      isContig: boolean
    ): SegNodeState => {
      if (updatedIndices.has(nodeIdx)) return 'updated';
      if (returnedIndices.has(nodeIdx)) return 'returned';
      if (activeNodeIdx === nodeIdx || readIndices.has(nodeIdx)) return 'visiting';
      if (activeQueryRange && isContig) {
        const [ql, qr] = activeQueryRange;
        if (r < ql || l > qr) {
          return activeIndices.has(nodeIdx) ? 'out_of_range' : 'idle';
        }
        if (l >= ql && r <= qr) return 'total_overlap';
        return activeIndices.has(nodeIdx) ? 'partial_overlap' : 'idle';
      }
      if (activeIndices.has(nodeIdx)) return 'visiting';
      return 'idle';
    };

    if (variant === 'iterative') {
      const covered = new Map<number, number[]>();
      const maxIterNode = Math.min(arrLen - 1, 2 * cappedN - 1);
      for (let i = cappedN; i <= maxIterNode; i++) {
        covered.set(i, [i - cappedN]);
      }
      for (let i = cappedN - 1; i >= 1; i--) {
        const lc = covered.get(i * 2) ?? [];
        const rc = covered.get(i * 2 + 1) ?? [];
        covered.set(i, [...lc, ...rc]);
      }

      // BFS levels starting at root = 1
      const queue: Array<{ idx: number; parent: number | null; depth: number }> = [
        { idx: 1, parent: null, depth: 0 },
      ];
      while (queue.length > 0) {
        const { idx, parent, depth } = queue.shift()!;
        if (idx > maxIterNode) continue;
        const leaves = [...(covered.get(idx) ?? [])].sort((a, b) => a - b);
        const segs = compressSegments(leaves);
        const l = leaves.length > 0 ? leaves[0] : -1;
        const r = leaves.length > 0 ? leaves[leaves.length - 1] : -1;
        const isContig = segs.length === 1;
        const leftChild = idx * 2 <= maxIterNode ? idx * 2 : -1;
        const rightChild = idx * 2 + 1 <= maxIterNode ? idx * 2 + 1 : -1;
        const childrenIndices: number[] = [];
        if (idx < cappedN && leftChild > 0) {
          childrenIndices.push(leftChild);
          queue.push({ idx: leftChild, parent: idx, depth: depth + 1 });
        }
        if (idx < cappedN && rightChild > 0) {
          childrenIndices.push(rightChild);
          queue.push({ idx: rightChild, parent: idx, depth: depth + 1 });
        }

        const lazyStr = lazyValues && idx < lazyValues.length ? lazyValues[idx] : null;
        const lazyNum = lazyNums && idx < lazyNums.length ? lazyNums[idx] : null;
        nodes.push({
          nodeIdx: idx,
          parentIdx: parent,
          childrenIndices,
          depth,
          l,
          r,
          isContiguous: isContig,
          coveredLeaves: leaves,
          segments: segs,
          value: values[idx] ?? '0',
          numValue: numValues[idx] ?? null,
          lazyValue: lazyStr,
          hasPendingLazy: lazyNum !== null && lazyNum !== 0,
          state: resolveState(idx, l, r, isContig),
          onActivePath: activeIndices.has(idx) || updatedIndices.has(idx) || returnedIndices.has(idx),
        });
      }
    } else {
      const isZero = variant === 'recursive_0idx';
      const buildRec = (
        nodeIdx: number,
        l: number,
        r: number,
        depth: number,
        parentIdx: number | null
      ) => {
        if (nodeIdx >= arrLen || l > r) return;
        const lc = isZero ? 2 * nodeIdx + 1 : 2 * nodeIdx;
        const rc = isZero ? 2 * nodeIdx + 2 : 2 * nodeIdx + 1;
        const childrenIndices: number[] = [];
        if (l < r) {
          if (lc < arrLen) childrenIndices.push(lc);
          if (rc < arrLen) childrenIndices.push(rc);
        }
        const leaves = Array.from({ length: r - l + 1 }, (_, k) => l + k);
        const lazyStr = lazyValues && nodeIdx < lazyValues.length ? lazyValues[nodeIdx] : null;
        const lazyNum = lazyNums && nodeIdx < lazyNums.length ? lazyNums[nodeIdx] : null;
        nodes.push({
          nodeIdx,
          parentIdx,
          childrenIndices,
          depth,
          l,
          r,
          isContiguous: true,
          coveredLeaves: leaves,
          segments: [[l, r]],
          value: values[nodeIdx] ?? '0',
          numValue: numValues[nodeIdx] ?? null,
          lazyValue: lazyStr,
          hasPendingLazy: lazyNum !== null && lazyNum !== 0,
          state: resolveState(nodeIdx, l, r, true),
          onActivePath:
            activeIndices.has(nodeIdx) ||
            updatedIndices.has(nodeIdx) ||
            returnedIndices.has(nodeIdx),
        });
        if (l === r) return;
        const mid = Math.floor((l + r) / 2);
        buildRec(lc, l, mid, depth + 1, nodeIdx);
        buildRec(rc, mid + 1, r, depth + 1, nodeIdx);
      };
      buildRec(isZero ? 0 : 1, 0, cappedN - 1, 0, null);
    }
  }

  return {
    variant,
    varPath,
    lazyPath,
    n,
    arrLen,
    values,
    lazyValues,
    nodes,
    activeNodeIdx,
    activeQueryRange,
    activePushFromIdx,
    fenwickDirection,
    fenwickNextJump,
    activeIndices,
    updatedIndices,
    returnedIndices,
    readIndices,
  };
}
