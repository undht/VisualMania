import React, { useMemo, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';

const CELL_W = 50;
const CELL_H = 34;
const GAP = 4;
const ROW_LABEL_W = 52;
const COL_LABEL_H = 24;

interface DpCellProps {
  r: number;
  c: number;
  valueText: string;
  isActive: boolean;
  isSource: boolean;
  isOptimal: boolean;
}

const DpCell = React.memo(function DpCell({
  valueText,
  isActive,
  isSource,
  isOptimal,
}: DpCellProps) {
  let bg = 'var(--bg-panel)';
  let border = 'var(--border-subtle)';
  let color = 'var(--text-primary)';

  if (isActive) {
    bg = 'rgba(246, 112, 112, 0.14)';
    border = '#F67070';
    color = '#F67070';
  } else if (isOptimal) {
    bg = 'rgba(34, 197, 94, 0.14)';
    border = '#22C55E';
    color = '#22C55E';
  } else if (isSource) {
    bg = 'rgba(234, 179, 8, 0.12)';
    border = '#EAB308';
    color = '#EAB308';
  }

  return (
    <div
      style={{
        width: `${CELL_W}px`,
        height: `${CELL_H}px`,
        backgroundColor: bg,
        borderColor: border,
        color,
      }}
      className="border rounded flex items-center justify-center font-mono text-xs font-semibold tabular-nums shrink-0"
    >
      {valueText}
    </div>
  );
});

function getNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  if (vid === undefined) return null;
  const v = pool[vid];
  return v?.kind === 'primitive' && typeof v.value === 'number' ? v.value : null;
}

function cellCenter(r: number, c: number): { x: number; y: number } {
  return {
    x: ROW_LABEL_W + GAP + c * (CELL_W + GAP) + CELL_W / 2,
    y: COL_LABEL_H + GAP + r * (CELL_H + GAP) + CELL_H / 2,
  };
}

export interface DpTableVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function DpTableVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: DpTableVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [showOptimal, setShowOptimal] = useState(false);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);

  const { matrix, numRows, numCols, rowLabels, colLabels, weights } = useMemo(() => {
    if (!trace || !resolved) {
      return {
        matrix: [] as number[][],
        numRows: 0,
        numCols: 0,
        rowLabels: [] as string[],
        colLabels: [] as string[],
        weights: null as number[] | null,
      };
    }
    const pool = trace.valuePool;
    const vid = resolved.activeVarVids[varName];
    const val = vid !== undefined ? pool[vid] : undefined;
    if (!val || val.kind !== 'array') {
      return { matrix: [], numRows: 0, numCols: 0, rowLabels: [], colLabels: [], weights: null };
    }

    const mat: number[][] = [];
    for (const rVid of val.elementVids) {
      const row = pool[rVid];
      if (row?.kind === 'array') {
        mat.push(row.elementVids.map((cVid) => getNum(pool, cVid) ?? 0));
      }
    }
    const rowsCount = mat.length;
    const colsCount = mat[0]?.length ?? 0;

    let wtArr: number[] | null = null;
    if (typeof options.rows === 'string') {
      const rVid = resolved.activeVarVids[options.rows];
      const rVal = rVid !== undefined ? pool[rVid] : undefined;
      if (rVal?.kind === 'array') {
        wtArr = rVal.elementVids.map((id) => getNum(pool, id) ?? 0);
      }
    }

    const rLabels = Array.from({ length: rowsCount }, (_, r) => {
      if (r === 0) return '0';
      if (wtArr && r - 1 < wtArr.length) return `${r} (w=${wtArr[r - 1]})`;
      return `r${r}`;
    });

    const cLabels = Array.from({ length: colsCount }, (_, c) => String(c));

    return {
      matrix: mat,
      numRows: rowsCount,
      numCols: colsCount,
      rowLabels: rLabels,
      colLabels: cLabels,
      weights: wtArr,
    };
  }, [trace, resolved, varName, options.rows]);

  // Active target cell (mutated cell or loop indices)
  const activeCell = useMemo(() => {
    if (!resolved || !trace) return null;
    for (const m of resolved.step.mutations) {
      if (m.variableName === varName && m.indices.length >= 2) {
        return { r: m.indices[0], c: m.indices[1] };
      }
    }
    const r = getNum(trace.valuePool, resolved.activeVarVids['i']);
    const c =
      getNum(trace.valuePool, resolved.activeVarVids['w']) ??
      getNum(trace.valuePool, resolved.activeVarVids['j']);
    if (r !== null && c !== null && r >= 0 && r < numRows && c >= 0 && c < numCols) {
      return { r, c };
    }
    return null;
  }, [resolved, trace, varName, numRows, numCols]);

  // Transition source cells for activeCell
  const transitionKind = String(options.transition || 'knapsack');
  const sourceCells = useMemo(() => {
    if (!activeCell || activeCell.r <= 0) return [];
    const { r, c } = activeCell;
    const sources: Array<{ r: number; c: number }> = [];
    if (transitionKind === 'knapsack') {
      sources.push({ r: r - 1, c });
      const itemW = weights && r - 1 < weights.length ? weights[r - 1] : null;
      if (itemW !== null && c - itemW >= 0) {
        sources.push({ r: r - 1, c: c - itemW });
      }
    } else {
      if (r > 0 && c > 0) sources.push({ r: r - 1, c: c - 1 });
      if (r > 0) sources.push({ r: r - 1, c });
      if (c > 0) sources.push({ r, c: c - 1 });
    }
    return sources.filter((s) => s.r >= 0 && s.r < numRows && s.c >= 0 && s.c < numCols);
  }, [activeCell, transitionKind, weights, numRows, numCols]);

  // Optimal path backtracking from (numRows - 1, numCols - 1)
  const { optimalSet, optimalEdges } = useMemo(() => {
    const cellSet = new Set<string>();
    const edgeList: Array<{ from: { r: number; c: number }; to: { r: number; c: number } }> = [];
    if (!showOptimal || numRows === 0 || numCols === 0) {
      return { optimalSet: cellSet, optimalEdges: edgeList };
    }

    let r = numRows - 1;
    let c = numCols - 1;
    cellSet.add(`${r},${c}`);

    while (r > 0 || c > 0) {
      let prevR = r;
      let prevC = c;
      if (transitionKind === 'knapsack' && r > 0) {
        const w = weights && r - 1 < weights.length ? weights[r - 1] : 0;
        if (w > 0 && c - w >= 0 && matrix[r][c] !== matrix[r - 1][c]) {
          prevR = r - 1;
          prevC = c - w;
        } else {
          prevR = r - 1;
          prevC = c;
        }
      } else if (r > 0 && c > 0) {
        const up = matrix[r - 1][c];
        const left = matrix[r][c - 1];
        const diag = matrix[r - 1][c - 1];
        if (diag >= up && diag >= left) {
          prevR = r - 1;
          prevC = c - 1;
        } else if (up >= left) {
          prevR = r - 1;
          prevC = c;
        } else {
          prevR = r;
          prevC = c - 1;
        }
      } else if (r > 0) {
        prevR = r - 1;
      } else {
        prevC = c - 1;
      }
      edgeList.push({ from: { r: prevR, c: prevC }, to: { r, c } });
      r = prevR;
      c = prevC;
      cellSet.add(`${r},${c}`);
    }

    return { optimalSet: cellSet, optimalEdges: edgeList };
  }, [showOptimal, matrix, numRows, numCols, transitionKind, weights]);

  const totalW = ROW_LABEL_W + GAP + numCols * (CELL_W + GAP);
  const totalH = COL_LABEL_H + GAP + numRows * (CELL_H + GAP);

  const sourceSet = useMemo(
    () => new Set(sourceCells.map((s) => `${s.r},${s.c}`)),
    [sourceCells]
  );

  const formatDpCell = (val: number) => (val >= 1e8 ? '∞' : String(val));

  return (
    <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
      <PanelHeader
        title={`${t(locale, 'viz.dpTitle')} · ${varName}`}
        meta={`${numRows}×${numCols}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <button
            type="button"
            onClick={() => setShowOptimal((s) => !s)}
            className={`h-5 px-2 rounded border text-[10px] font-medium transition-colors duration-100 ${
              showOptimal
                ? 'border-accent-success text-accent-success bg-panel'
                : 'border-subtle text-secondary hover:text-primary hover:border-active bg-panel'
            }`}
          >
            {t(locale, 'viz.optimalPath')}
          </button>
        }
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex items-center justify-center">
        {numRows === 0 || numCols === 0 ? (
          <div className="text-xs text-muted">{t(locale, 'viz.stagePlaceholder')}</div>
        ) : (
          <div
            className="relative select-none"
            style={{ width: `${totalW}px`, height: `${totalH}px` }}
          >
            {/* Column Headers */}
            <div
              className="flex items-center"
              style={{ marginLeft: `${ROW_LABEL_W + GAP}px`, height: `${COL_LABEL_H}px`, gap: `${GAP}px` }}
            >
              {colLabels.map((lbl, idx) => (
                <div
                  key={idx}
                  style={{ width: `${CELL_W}px` }}
                  className="text-center text-[10px] font-mono text-muted tabular-nums"
                >
                  [{lbl}]
                </div>
              ))}
            </div>

            {/* Matrix Rows */}
            <div className="flex flex-col" style={{ gap: `${GAP}px`, marginTop: `${GAP}px` }}>
              {matrix.map((row, r) => (
                <div key={r} className="flex items-center" style={{ gap: `${GAP}px` }}>
                  <div
                    style={{ width: `${ROW_LABEL_W}px`, height: `${CELL_H}px` }}
                    className="pr-1.5 flex items-center justify-end text-[10px] font-mono text-muted tabular-nums truncate"
                  >
                    {rowLabels[r]}
                  </div>
                  {row.map((val, c) => (
                    <DpCell
                      key={c}
                      r={r}
                      c={c}
                      valueText={formatDpCell(val)}
                      isActive={activeCell?.r === r && activeCell?.c === c}
                      isSource={sourceSet.has(`${r},${c}`)}
                      isOptimal={optimalSet.has(`${r},${c}`)}
                    />
                  ))}
                </div>
              ))}
            </div>

            {/* Purely mathematical SVG overlay for transition arrows & optimal path */}
            <svg
              width={totalW}
              height={totalH}
              className="absolute inset-0 pointer-events-none"
            >
              <defs>
                <marker
                  id="dp-arrow-warn"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#EAB308" />
                </marker>
                <marker
                  id="dp-arrow-opt"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#22C55E" />
                </marker>
              </defs>

              {activeCell &&
                sourceCells.map((src, idx) => {
                  const p1 = cellCenter(src.r, src.c);
                  const p2 = cellCenter(activeCell.r, activeCell.c);
                  const mx = (p1.x + p2.x) / 2;
                  const my = (p1.y + p2.y) / 2 - 10;
                  return (
                    <path
                      key={`tr_${idx}`}
                      d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                      fill="none"
                      stroke="#EAB308"
                      strokeWidth="1.75"
                      strokeDasharray="4 2"
                      markerEnd="url(#dp-arrow-warn)"
                    />
                  );
                })}

              {optimalEdges.map((edge, idx) => {
                const p1 = cellCenter(edge.from.r, edge.from.c);
                const p2 = cellCenter(edge.to.r, edge.to.c);
                return (
                  <line
                    key={`opt_${idx}`}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="#22C55E"
                    strokeWidth="2"
                    markerEnd="url(#dp-arrow-opt)"
                  />
                );
              })}
            </svg>
          </div>
        )}
      </div>
    </div>
  );
});
