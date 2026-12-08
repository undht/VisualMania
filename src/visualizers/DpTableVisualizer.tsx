import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TracePayload, TraceValue } from '../types/trace';
import { parseTraceNumber, readArrayElements, resolveStepState } from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';
import { ZoomControls } from './ZoomControls';
import { useZoomPan } from './useZoomPan';

const CELL_W = 50;
const CELL_H = 34;
const GAP = 4;
const ROW_LABEL_W = 56;
const COL_LABEL_H = 22;

function getNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  if (vid === undefined) return null;
  return parseTraceNumber(pool[vid]);
}

function cellCenter(r: number, c: number): { x: number; y: number } {
  return {
    x: ROW_LABEL_W + GAP + c * (CELL_W + GAP) + CELL_W / 2,
    y: COL_LABEL_H + GAP + r * (CELL_H + GAP) + CELL_H / 2,
  };
}

function formatDpCell(val: number): string {
  return val >= 1e8 ? '∞' : String(val);
}

interface DpFrameData {
  matrix: number[][];
  numRows: number;
  numCols: number;
  rowLabels: string[];
  colLabels: string[];
  activeCell: { r: number; c: number } | null;
  sourceCells: Array<{ r: number; c: number }>;
  optimalSet: Set<string>;
  optimalEdges: Array<{ from: { r: number; c: number }; to: { r: number; c: number } }>;
}

function computeDpFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string,
  options: Record<string, string | number | boolean | string[]>,
  showOptimal: boolean
): DpFrameData {
  const empty: DpFrameData = {
    matrix: [],
    numRows: 0,
    numCols: 0,
    rowLabels: [],
    colLabels: [],
    activeCell: null,
    sourceCells: [],
    optimalSet: new Set(),
    optimalEdges: [],
  };
  if (!trace) return empty;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return empty;

  const pool = trace.valuePool;
  const vid = resolved.activeVarVids[varName];
  const val = vid !== undefined ? pool[vid] : undefined;
  if (!val || val.kind !== 'array') return empty;

  const MAX_DP_DIM = 64;
  const matrix: number[][] = [];
  const allRows = readArrayElements(val);
  for (const rVid of allRows.slice(0, MAX_DP_DIM)) {
    const row = pool[rVid];
    if (row?.kind === 'array') {
      matrix.push(
        readArrayElements(row)
          .slice(0, MAX_DP_DIM)
          .map((cVid) => getNum(pool, cVid) ?? 0)
      );
    }
  }
  const numRows = matrix.length;
  const numCols = matrix[0]?.length ?? 0;
  if (numRows === 0 || numCols === 0) return empty;

  let weights: number[] | null = null;
  if (typeof options.rows === 'string') {
    const rVid = resolved.activeVarVids[options.rows];
    const rVal = rVid !== undefined ? pool[rVid] : undefined;
    if (rVal?.kind === 'array') {
      weights = readArrayElements(rVal).map((id) => getNum(pool, id) ?? 0);
    }
  }

  const rowLabels = Array.from({ length: numRows }, (_, r) => {
    if (r === 0) return '0';
    if (weights && r - 1 < weights.length) return `${r} (w=${weights[r - 1]})`;
    return `r${r}`;
  });
  const colLabels = Array.from({ length: numCols }, (_, c) => `[${c}]`);

  let activeCell: { r: number; c: number } | null = null;
  for (const m of resolved.step.mutations) {
    if (m.variableName === varName && m.indices.length >= 2) {
      activeCell = { r: m.indices[0], c: m.indices[1] };
      break;
    }
  }
  if (!activeCell) {
    const r = getNum(pool, resolved.activeVarVids['i']);
    const c =
      getNum(pool, resolved.activeVarVids['w']) ??
      getNum(pool, resolved.activeVarVids['j']);
    if (r !== null && c !== null && r >= 0 && r < numRows && c >= 0 && c < numCols) {
      activeCell = { r, c };
    }
  }

  const transitionKind = String(options.transition || 'knapsack');
  const sourceCells: Array<{ r: number; c: number }> = [];
  if (activeCell && activeCell.r > 0) {
    const { r, c } = activeCell;
    if (transitionKind === 'knapsack') {
      sourceCells.push({ r: r - 1, c });
      const itemW = weights && r - 1 < weights.length ? weights[r - 1] : null;
      if (itemW !== null && c - itemW >= 0) {
        sourceCells.push({ r: r - 1, c: c - itemW });
      }
    } else {
      if (r > 0 && c > 0) sourceCells.push({ r: r - 1, c: c - 1 });
      if (r > 0) sourceCells.push({ r: r - 1, c });
      if (c > 0) sourceCells.push({ r, c: c - 1 });
    }
  }
  const filteredSources = sourceCells.filter(
    (s) => s.r >= 0 && s.r < numRows && s.c >= 0 && s.c < numCols
  );

  const optimalSet = new Set<string>();
  const optimalEdges: Array<{ from: { r: number; c: number }; to: { r: number; c: number } }> = [];
  if (showOptimal) {
    let r = numRows - 1;
    let c = numCols - 1;
    optimalSet.add(`${r},${c}`);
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
      optimalEdges.push({ from: { r: prevR, c: prevC }, to: { r, c } });
      r = prevR;
      c = prevC;
      optimalSet.add(`${r},${c}`);
    }
  }

  return {
    matrix,
    numRows,
    numCols,
    rowLabels,
    colLabels,
    activeCell,
    sourceCells: filteredSources,
    optimalSet,
    optimalEdges,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  angle: number,
  color: string
): void {
  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-7, -3.5);
  ctx.lineTo(-7, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function readThemePalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#71717A',
  };
}

function buildDpSvg(frame: DpFrameData): string {
  const pal = readThemePalette();
  const totalW = Math.max(240, ROW_LABEL_W + GAP + frame.numCols * (CELL_W + GAP) + 12);
  const totalH = Math.max(120, COL_LABEL_H + GAP + frame.numRows * (CELL_H + GAP) + 12);
  const srcSet = new Set(frame.sourceCells.map((s) => `${s.r},${s.c}`));
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
    `<defs>`,
    `<marker id="dp-svg-warn" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#EAB308"/></marker>`,
    `<marker id="dp-svg-opt" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#22C55E"/></marker>`,
    `</defs>`,
  ];

  frame.colLabels.forEach((lbl, c) => {
    const x = ROW_LABEL_W + GAP + c * (CELL_W + GAP) + CELL_W / 2;
    parts.push(
      `<text x="${x}" y="14" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" fill="${pal.textMuted}">${escapeXml(lbl)}</text>`
    );
  });

  frame.matrix.forEach((row, r) => {
    const y = COL_LABEL_H + GAP + r * (CELL_H + GAP);
    parts.push(
      `<text x="${ROW_LABEL_W - 4}" y="${y + CELL_H / 2 + 3.5}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="10" fill="${pal.textMuted}">${escapeXml(frame.rowLabels[r])}</text>`
    );
    row.forEach((val, c) => {
      const x = ROW_LABEL_W + GAP + c * (CELL_W + GAP);
      const isAct = frame.activeCell?.r === r && frame.activeCell?.c === c;
      const isOpt = frame.optimalSet.has(`${r},${c}`);
      const isSrc = srcSet.has(`${r},${c}`);
      const fill = isAct
        ? 'rgba(246,112,112,0.14)'
        : isOpt
        ? 'rgba(34,197,94,0.14)'
        : isSrc
        ? 'rgba(234,179,8,0.12)'
        : pal.bgPanel;
      const stroke = isAct ? '#F67070' : isOpt ? '#22C55E' : isSrc ? '#EAB308' : pal.borderSubtle;
      const color = isAct ? '#F67070' : isOpt ? '#22C55E' : isSrc ? '#EAB308' : pal.textPrimary;
      parts.push(
        `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
        `<text x="${x + CELL_W / 2}" y="${y + CELL_H / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="${color}">${escapeXml(formatDpCell(val))}</text>`
      );
    });
  });

  if (frame.activeCell) {
    const p2 = cellCenter(frame.activeCell.r, frame.activeCell.c);
    for (const src of frame.sourceCells) {
      const p1 = cellCenter(src.r, src.c);
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2 - 10;
      parts.push(
        `<path d="M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}" fill="none" stroke="#EAB308" stroke-width="1.75" stroke-dasharray="4 2" marker-end="url(#dp-svg-warn)"/>`
      );
    }
  }

  for (const edge of frame.optimalEdges) {
    const p1 = cellCenter(edge.from.r, edge.from.c);
    const p2 = cellCenter(edge.to.r, edge.to.c);
    parts.push(
      `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#22C55E" stroke-width="2" marker-end="url(#dp-svg-opt)"/>`
    );
  }

  parts.push('</svg>');
  return parts.join('');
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
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [showOptimal, setShowOptimal] = useState(false);
  const [dims, setDims] = useState<{ rows: number; cols: number }>({ rows: 0, cols: 0 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<DpFrameData | null>(null);
  const showOptimalRef = useRef(showOptimal);
  showOptimalRef.current = showOptimal;
  const dimsRef = useRef(dims);
  dimsRef.current = dims;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const drawRef = useRef<() => void>(() => {});
  const scheduleDrawRef = useRef<() => void>(() => {});

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, resetView } = useZoomPan({
    minScale: 0.3,
    maxScale: 5,
    onTransform: useCallback(() => scheduleDrawRef.current(), []),
    resetKey: varName,
  });

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = viewportElRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeDpFrame(
      st.trace,
      st.stepIndex,
      varName,
      optionsRef.current,
      showOptimalRef.current
    );
    lastFrameRef.current = frame;

    if (
      frame.numRows !== dimsRef.current.rows ||
      frame.numCols !== dimsRef.current.cols
    ) {
      setDims({ rows: frame.numRows, cols: frame.numCols });
    }

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(160, Math.floor(rect.width));
    const cssH = Math.max(120, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = readThemePalette();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bgStage;
    ctx.fillRect(0, 0, cssW, cssH);

    if (frame.numRows === 0 || frame.numCols === 0) return;

    const totalW = ROW_LABEL_W + GAP + frame.numCols * (CELL_W + GAP);
    const totalH = COL_LABEL_H + GAP + frame.numRows * (CELL_H + GAP);
    const scale = Math.min(1, (cssW - 24) / totalW, (cssH - 24) / totalH);
    const offsetX = Math.max(12, (cssW - totalW * scale) / 2);
    const offsetY = Math.max(12, (cssH - totalH * scale) / 2);

    const cam = getState();
    ctx.save();
    ctx.translate(cam.tx, cam.ty);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    const srcSet = new Set(frame.sourceCells.map((s) => `${s.r},${s.c}`));

    // Column labels
    ctx.font = '500 10px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.textMuted;
    for (let c = 0; c < frame.numCols; c++) {
      const cx = ROW_LABEL_W + GAP + c * (CELL_W + GAP) + CELL_W / 2;
      ctx.fillText(frame.colLabels[c], cx, COL_LABEL_H / 2);
    }

    // Rows + Cells
    for (let r = 0; r < frame.numRows; r++) {
      const y = COL_LABEL_H + GAP + r * (CELL_H + GAP);
      ctx.font = '500 10px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(frame.rowLabels[r], ROW_LABEL_W - 4, y + CELL_H / 2);

      for (let c = 0; c < frame.numCols; c++) {
        const x = ROW_LABEL_W + GAP + c * (CELL_W + GAP);
        const isActive = frame.activeCell?.r === r && frame.activeCell?.c === c;
        const isOpt = frame.optimalSet.has(`${r},${c}`);
        const isSrc = srcSet.has(`${r},${c}`);

        let bg = pal.bgPanel;
        let border = pal.borderSubtle;
        let color = pal.textPrimary;

        if (isActive) {
          bg = 'rgba(246, 112, 112, 0.14)';
          border = '#F67070';
          color = '#F67070';
        } else if (isOpt) {
          bg = 'rgba(34, 197, 94, 0.14)';
          border = '#22C55E';
          color = '#22C55E';
        } else if (isSrc) {
          bg = 'rgba(234, 179, 8, 0.12)';
          border = '#EAB308';
          color = '#EAB308';
        }

        drawRoundedRect(ctx, x, y, CELL_W, CELL_H, 4);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.lineWidth = isActive || isOpt || isSrc ? 1.25 : 1;
        ctx.strokeStyle = border;
        ctx.stroke();

        ctx.font = '600 12px "Inter", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = color;
        ctx.fillText(formatDpCell(frame.matrix[r][c]), x + CELL_W / 2, y + CELL_H / 2 + 0.5);
      }
    }

    // Transition arrows
    if (frame.activeCell) {
      const p2 = cellCenter(frame.activeCell.r, frame.activeCell.c);
      for (const src of frame.sourceCells) {
        const p1 = cellCenter(src.r, src.c);
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2 - 10;
        ctx.save();
        ctx.strokeStyle = '#EAB308';
        ctx.lineWidth = 1.75;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
        ctx.stroke();
        ctx.restore();
        const angle = Math.atan2(p2.y - my, p2.x - mx);
        drawArrowHead(ctx, p2.x, p2.y, angle, '#EAB308');
      }
    }

    // Optimal path arrows
    for (const edge of frame.optimalEdges) {
      const p1 = cellCenter(edge.from.r, edge.from.c);
      const p2 = cellCenter(edge.to.r, edge.to.c);
      ctx.save();
      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
      const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      drawArrowHead(ctx, p2.x, p2.y, angle, '#22C55E');
    }

    ctx.restore();
  };

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(
        canvasRef.current,
        () =>
          lastFrameRef.current
            ? buildDpSvg(lastFrameRef.current)
            : '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"></svg>',
        () => drawRef.current()
      );
    }

    let rafId: number | null = null;
    const scheduleDraw = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        drawRef.current();
      });
    };
    scheduleDrawRef.current = scheduleDraw;

    scheduleDraw();

    let prevTrace = useWorkbenchStore.getState().trace;
    let prevStep = useWorkbenchStore.getState().stepIndex;
    const unsub = useWorkbenchStore.subscribe((s) => {
      if (s.trace === prevTrace && s.stepIndex === prevStep) return;
      prevTrace = s.trace;
      prevStep = s.stepIndex;
      scheduleDraw();
    });

    const ro = new ResizeObserver(scheduleDraw);
    if (viewportElRef.current) ro.observe(viewportElRef.current);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      unsub();
      ro.disconnect();
    };
  }, [varName, viewportElRef]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => drawRef.current());
    return () => cancelAnimationFrame(rafId);
  }, [showOptimal, theme, options]);

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.dpTitle')} · ${varName}`}
        meta={`${dims.rows}×${dims.cols}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowOptimal((s) => !s)}
              className={`h-6 px-2 rounded text-[11px] font-medium transition-colors duration-100 ${
                showOptimal
                  ? 'bg-control text-accent-success'
                  : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              {t(locale, 'viz.optimalPath')}
            </button>
            <ZoomControls
              locale={locale}
              zoomLabelRef={zoomLabelRef}
              onZoomOut={() => zoomBy(1 / 1.25)}
              onZoomIn={() => zoomBy(1.25)}
              onReset={resetView}
            />
          </div>
        }
      />

      <div
        ref={viewportRef}
        className="viz-dot-grid relative flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
        {(dims.rows === 0 || dims.cols === 0) && (
          <div className="absolute inset-0 flex items-center justify-center p-3 text-xs text-muted pointer-events-none">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        )}
      </div>
    </div>
  );
});
