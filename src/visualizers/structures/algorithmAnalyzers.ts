import type { TracePayload, TraceValue } from '../../types/trace';
import {
  formatTraceValueShort,
  parseTraceNumber,
  readArrayElements,
  resolveStepState,
} from '../../types/traceHelpers';
import { getTraceSourceLines } from '../../utils/traceStepIndex';
import { resolveStructureVid } from './extractor';

export interface DpCellCoord {
  r: number;
  c: number;
}

export interface DpTableAnalysis {
  varPath: string;
  matrix: number[][];
  rawMatrix: string[][];
  numRows: number;
  maxCols: number;
  isSquare: boolean;
  isIntervalDp: boolean;
  minVal: number;
  maxVal: number;
  rowLabels: string[];
  colLabels: string[];
  activeWrite: DpCellCoord | null;
  sourceReads: DpCellCoord[];
  activeReads: DpCellCoord[];
  optimalSet: Set<string>;
  optimalEdges: Array<{ from: DpCellCoord; to: DpCellCoord }>;
}

function getNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  if (vid === undefined) return null;
  return parseTraceNumber(pool[vid]);
}

export function analyzeDpTableState(
  trace: TracePayload,
  stepIndex: number,
  varName: string,
  options: Record<string, string | number | boolean | string[]> = {},
  showOptimal = false
): DpTableAnalysis | null {
  const clamped = Math.max(0, Math.min(stepIndex, Math.max(0, trace.steps.length - 1)));
  const resolved = resolveStepState(trace, clamped);
  if (!resolved) return null;

  const ownerFrameId = typeof options.ownerFrameId === 'string' ? options.ownerFrameId : undefined;
  const vid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
  if (vid === undefined) return null;

  const val = trace.valuePool[vid];
  if (!val || val.kind !== 'array') return null;

  const MAX_DP_DIM = 64;
  const matrix: number[][] = [];
  const rawMatrix: string[][] = [];
  let maxCols = 0;
  let minVal = Infinity;
  let maxVal = -Infinity;

  const allRows = readArrayElements(val);
  for (const rVid of allRows.slice(0, MAX_DP_DIM)) {
    const rowVal = trace.valuePool[rVid];
    if (!rowVal || rowVal.kind !== 'array') continue;
    const elems = readArrayElements(rowVal).slice(0, MAX_DP_DIM);
    const numRow: number[] = [];
    const rawRow: string[] = [];
    for (const cVid of elems) {
      const n = getNum(trace.valuePool, cVid) ?? 0;
      numRow.push(n);
      rawRow.push(n >= 1e8 ? '∞' : formatTraceValueShort(trace.valuePool, cVid));
      if (Number.isFinite(n) && n < 1e8 && n > -1e8) {
        if (n < minVal) minVal = n;
        if (n > maxVal) maxVal = n;
      }
    }
    if (numRow.length > maxCols) maxCols = numRow.length;
    matrix.push(numRow);
    rawMatrix.push(rawRow);
  }

  const numRows = matrix.length;
  if (numRows === 0 || maxCols === 0) return null;
  if (minVal === Infinity) {
    minVal = 0;
    maxVal = 1;
  }

  let weights: number[] | null = null;
  if (typeof options.rows === 'string') {
    const rVid = resolveStructureVid(trace, resolved, options.rows, ownerFrameId);
    const rVal = rVid !== undefined ? trace.valuePool[rVid] : undefined;
    if (rVal?.kind === 'array') {
      weights = readArrayElements(rVal).map((id) => getNum(trace.valuePool, id) ?? 0);
    }
  }

  const rowLabels = Array.from({ length: numRows }, (_, r) => {
    if (r === 0) return '0';
    if (weights && r - 1 < weights.length) return `${r} (w=${weights[r - 1]})`;
    return `${r}`;
  });
  const colLabels = Array.from({ length: maxCols }, (_, c) => `${c}`);

  // 1. Causal access-driven active write and source reads from current step
  let activeWrite: DpCellCoord | null = null;
  const sourceReads: DpCellCoord[] = [];
  const activeReads: DpCellCoord[] = [];

  for (const ev of resolved.step.accesses ?? []) {
    if (ev.target !== varName && !ev.target.endsWith(`.${varName}`)) continue;
    if (ownerFrameId && ev.frameId && ev.frameId !== ownerFrameId) continue;
    if (!ev.indices || ev.indices.length < 2) continue;
    const coord = { r: ev.indices[0], c: ev.indices[1] };
    if (coord.r < 0 || coord.r >= numRows || coord.c < 0 || coord.c >= (matrix[coord.r]?.length ?? 0)) {
      continue;
    }
    if (ev.op === 'write') {
      activeWrite = coord;
    } else {
      activeReads.push(coord);
    }
  }

  if (!activeWrite) {
    for (const m of resolved.step.mutations) {
      if ((m.variableName === varName || m.variableName.endsWith(`.${varName}`)) && m.indices.length >= 2) {
        const coord = { r: m.indices[0], c: m.indices[1] };
        if (coord.r >= 0 && coord.r < numRows && coord.c >= 0 && coord.c < (matrix[coord.r]?.length ?? 0)) {
          activeWrite = coord;
          break;
        }
      }
    }
  }

  // Fallback heuristics only if access reads weren't recorded (e.g. Python/legacy traces)
  if (activeReads.length > 0) {
    sourceReads.push(...activeReads);
  } else if (activeWrite && activeWrite.r > 0) {
    const transitionKind = String(options.transition || 'generic');
    const { r, c } = activeWrite;
    if (transitionKind === 'knapsack') {
      if (r - 1 >= 0 && c < (matrix[r - 1]?.length ?? 0)) sourceReads.push({ r: r - 1, c });
      const itemW = weights && r - 1 < weights.length ? weights[r - 1] : null;
      if (itemW !== null && c - itemW >= 0 && c - itemW < (matrix[r - 1]?.length ?? 0)) {
        sourceReads.push({ r: r - 1, c: c - itemW });
      }
    } else {
      if (r > 0 && c > 0 && c - 1 < (matrix[r - 1]?.length ?? 0)) sourceReads.push({ r: r - 1, c: c - 1 });
      if (r > 0 && c < (matrix[r - 1]?.length ?? 0)) sourceReads.push({ r: r - 1, c });
      if (c > 0 && c - 1 < (matrix[r]?.length ?? 0)) sourceReads.push({ r, c: c - 1 });
    }
  }

  const isSquare = numRows === maxCols && numRows >= 2;
  const leaf = varName.split('.').pop() ?? varName;
  const transitionKind = String(options.transition || 'knapsack');
  const lines = getTraceSourceLines(trace);
  const activeLineText = lines[(resolved.step.line ?? 1) - 1] ?? '';
  const isIntervalDp =
    options.mode === 'intervals' ||
    (isSquare &&
      (/\[\s*l\s*\]\[\s*r\s*\]|\[\s*i\s*\]\[\s*k\s*\]/.test(lines.slice(0, 80).join('\n')) ||
        /interval/i.test(leaf)));

  // Guard optimal backtracking carefully so ragged / min-DP / zero-row doesn't show bogus diagonal paths
  const optimalSet = new Set<string>();
  const optimalEdges: Array<{ from: DpCellCoord; to: DpCellCoord }> = [];
  if (showOptimal && numRows >= 2 && (matrix[numRows - 1]?.length ?? 0) > 0) {
    let r = numRows - 1;
    let c = (matrix[r]?.length ?? 1) - 1;
    optimalSet.add(`${r},${c}`);
    let steps = 0;
    while ((r > 0 || c > 0) && steps < numRows + maxCols + 2) {
      steps++;
      let prevR = r;
      let prevC = c;
      if (transitionKind === 'knapsack' && options.transition === 'knapsack' && r > 0 && c < (matrix[r - 1]?.length ?? 0)) {
        const w = weights && r - 1 < weights.length ? weights[r - 1] : 0;
        if (w > 0 && c - w >= 0 && matrix[r][c] !== matrix[r - 1][c]) {
          prevR = r - 1;
          prevC = c - w;
        } else {
          prevR = r - 1;
        }
      } else if (r > 0 && c > 0 && c - 1 < (matrix[r - 1]?.length ?? 0)) {
        const up = matrix[r - 1][c] ?? 0;
        const left = matrix[r][c - 1] ?? 0;
        const diag = matrix[r - 1][c - 1] ?? 0;
        if (diag >= up && diag >= left) {
          prevR = r - 1;
          prevC = c - 1;
        } else if (up >= left) {
          prevR = r - 1;
        } else {
          prevC = c - 1;
        }
      } else if (r > 0 && c < (matrix[r - 1]?.length ?? 0)) {
        prevR = r - 1;
      } else if (c > 0) {
        prevC = c - 1;
      } else {
        break;
      }
      optimalEdges.push({ from: { r: prevR, c: prevC }, to: { r, c } });
      r = prevR;
      c = prevC;
      optimalSet.add(`${r},${c}`);
    }
  }

  void activeLineText;
  return {
    varPath: varName,
    matrix,
    rawMatrix,
    numRows,
    maxCols,
    isSquare,
    isIntervalDp,
    minVal,
    maxVal,
    rowLabels,
    colLabels,
    activeWrite,
    sourceReads,
    activeReads,
    optimalSet,
    optimalEdges,
  };
}

export interface UfdsAnalysis {
  parentArr: number[];
  rankArr: number[] | null;
  sizeArr: number[] | null;
  rootCount: number;
  inFindCall: boolean;
  findActiveNodes: Set<number>;
  mutatedIndices: Set<number>;
  hasCycle: boolean;
  nodes: Array<{
    id: number;
    parentId: number;
    isRoot: boolean;
    badge: string | null;
    x: number;
    y: number;
  }>;
  svgW: number;
  svgH: number;
}

export function analyzeUfdsState(
  trace: TracePayload,
  stepIndex: number,
  varName: string,
  options: Record<string, string | number | boolean | string[]> = {}
): UfdsAnalysis | null {
  const clamped = Math.max(0, Math.min(stepIndex, Math.max(0, trace.steps.length - 1)));
  const resolved = resolveStepState(trace, clamped);
  if (!resolved) return null;

  const ownerFrameId = typeof options.ownerFrameId === 'string' ? options.ownerFrameId : undefined;
  const pVid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
  if (pVid === undefined) return null;
  const pVal = trace.valuePool[pVid];
  if (!pVal || pVal.kind !== 'array') return null;

  const parentArr = readArrayElements(pVal).map((id) => getNum(trace.valuePool, id) ?? 0);
  if (parentArr.length === 0) return null;

  const prefixDot = varName.includes('.') ? varName.slice(0, varName.lastIndexOf('.') + 1) : '';
  const resolveNumArr = (name: string): number[] | null => {
    const v = resolveStructureVid(trace, resolved, name, ownerFrameId);
    const val = v !== undefined ? trace.valuePool[v] : undefined;
    if (!val || val.kind !== 'array') return null;
    return readArrayElements(val).map((id) => getNum(trace.valuePool, id) ?? 0);
  };

  const rankArr =
    typeof options.rank === 'string'
      ? resolveNumArr(options.rank)
      : resolveNumArr(`${prefixDot}rk`) ?? resolveNumArr(`${prefixDot}rank`) ?? resolveNumArr('rk') ?? resolveNumArr('rank');
  const sizeArr =
    typeof options.size === 'string'
      ? resolveNumArr(options.size)
      : resolveNumArr(`${prefixDot}sz`) ?? resolveNumArr(`${prefixDot}size`) ?? resolveNumArr('sz') ?? resolveNumArr('size');

  const n = Math.min(parentArr.length, 256);
  const children: number[][] = Array.from({ length: n }, () => []);
  const roots: number[] = [];

  for (let i = 0; i < n; i++) {
    const p = parentArr[i];
    if (p === i || p < 0 || p >= n) {
      roots.push(i);
    } else {
      children[p].push(i);
    }
  }

  let hasCycle = false;
  const nodes: UfdsAnalysis['nodes'] = [];
  const placed = new Set<number>();
  const xGap = 58;
  const yGap = 64;
  let leafCursor = 0;

  const getBadge = (i: number, isRoot: boolean): string | null => {
    if (parentArr[i] < 0 && isRoot) return `sz=${-parentArr[i]}`;
    if (rankArr && i < rankArr.length) return `rk=${rankArr[i]}`;
    if (sizeArr && i < sizeArr.length) return `sz=${sizeArr[i]}`;
    return null;
  };

  const placeTree = (root: number, depth: number, recursionStack: Set<number>): number => {
    if (recursionStack.has(root)) {
      hasCycle = true;
      return leafCursor * xGap + 38;
    }
    if (placed.has(root)) return leafCursor * xGap + 38;
    placed.add(root);
    recursionStack.add(root);

    const kids = children[root].filter((k) => !recursionStack.has(k) && !placed.has(k));
    if (kids.length < children[root].length) hasCycle = true;

    let x: number;
    if (kids.length === 0) {
      x = leafCursor * xGap + 38;
      leafCursor++;
    } else {
      const xs = kids.map((k) => placeTree(k, depth + 1, recursionStack));
      x = (xs[0] + xs[xs.length - 1]) / 2;
    }
    recursionStack.delete(root);

    const isRoot = parentArr[root] === root || parentArr[root] < 0 || parentArr[root] >= n;
    nodes.push({
      id: root,
      parentId: parentArr[root],
      isRoot,
      badge: getBadge(root, isRoot),
      x,
      y: depth * yGap + 38,
    });
    return x;
  };

  for (const r of roots) {
    placeTree(r, 0, new Set());
    leafCursor += 0.35;
  }
  // Cycle safeguard: place any detached cycle nodes that had no root ancestor
  for (let i = 0; i < n; i++) {
    if (!placed.has(i)) {
      hasCycle = true;
      placeTree(i, 0, new Set());
      leafCursor += 0.35;
    }
  }

  const inFindCall = resolved.callStack.some((f) => /find/i.test(f.functionName));
  const findActiveNodes = new Set<number>();
  for (const f of resolved.callStack) {
    if (!/find/i.test(f.functionName)) continue;
    for (const [k, aVid] of Object.entries(f.args)) {
      if (k === 'self') continue;
      const num = getNum(trace.valuePool, aVid);
      if (num !== null) {
        findActiveNodes.add(num);
        break;
      }
    }
  }

  const mutatedIndices = new Set<number>();
  for (const ev of resolved.step.accesses ?? []) {
    if ((ev.target === varName || ev.target.endsWith(`.${varName}`)) && ev.op === 'write' && ev.indices?.length) {
      mutatedIndices.add(ev.indices[0]);
    }
  }
  for (const m of resolved.step.mutations) {
    if ((m.variableName === varName || m.variableName.endsWith(`.${varName}`)) && m.indices.length > 0) {
      mutatedIndices.add(m.indices[0]);
    }
  }

  const svgW = Math.max(460, ...nodes.map((nd) => nd.x + 40));
  const svgH = Math.max(180, ...nodes.map((nd) => nd.y + 36));

  return {
    parentArr,
    rankArr,
    sizeArr,
    rootCount: roots.length,
    inFindCall,
    findActiveNodes,
    mutatedIndices,
    hasCycle,
    nodes,
    svgW,
    svgH,
  };
}
