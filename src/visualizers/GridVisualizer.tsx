import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TracePayload, TraceValue } from '../types/trace';
import { parseTraceNumber, readArrayElements, resolveStepState } from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';
import { ZoomControls } from './ZoomControls';
import { resolveStructureVid } from './structures/extractor';
import { useZoomPan } from './useZoomPan';

const MAX_GRID_DIM = 32;
const CELL = 38;
const GAP = 3;

interface GridSemantics {
  isMaze: boolean;
  isBinary01: boolean;
  hasFireContext: boolean;
}

interface GridFrame {
  cells: string[][];
  dist: (number | null)[][] | null;
  visited: boolean[][] | null;
  rows: number;
  cols: number;
  totalRows: number;
  totalCols: number;
  isPartial: boolean;
  active: { r: number; c: number } | null;
  neighbor: { r: number; c: number } | null;
  mutated: Set<string>;
  semantics: GridSemantics;
}

function parse2DMatrix(
  pool: readonly TraceValue[],
  vid: number | undefined
): (number | null)[][] | null {
  if (vid === undefined) return null;
  const tv = pool[vid];
  if (!tv || tv.kind !== 'array') return null;
  const rows = readArrayElements(tv).slice(0, MAX_GRID_DIM);
  const out: (number | null)[][] = [];
  for (const rVid of rows) {
    const rVal = pool[rVid];
    if (rVal?.kind !== 'array') return null;
    out.push(
      readArrayElements(rVal)
        .slice(0, MAX_GRID_DIM)
        .map((cVid) => parseTraceNumber(pool[cVid], true))
    );
  }
  return out.length > 0 ? out : null;
}

function analyzeGridSemantics(cells: string[][]): GridSemantics {
  let hasStart = false;
  let hasFire = false;
  let hasTree = false;
  let hasWall = false;
  let hasDot = false;
  let countE = 0;
  let nonEmptyCount = 0;
  let isBinary01 = true;

  for (const row of cells) {
    for (const ch of row) {
      if (!ch) continue;
      nonEmptyCount++;
      if (ch !== '0' && ch !== '1') isBinary01 = false;
      if (ch === 'S' || ch === 's') hasStart = true;
      if (ch === 'F') hasFire = true;
      if (ch === 'T') hasTree = true;
      if (ch === '#' || ch === 'X' || ch === '*') hasWall = true;
      if (ch === '.') hasDot = true;
      if (ch === 'E') countE++;
    }
  }

  const hasFireContext = hasFire && !hasStart;
  const isMaze = hasStart || (!hasFireContext && countE === 1 && (hasWall || hasDot));
  return {
    isMaze,
    isBinary01: nonEmptyCount > 0 && isBinary01,
    hasFireContext: hasFireContext || (hasTree && countE > 1 && !hasStart),
  };
}

export function computeGridFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string,
  options: Record<string, string | number | boolean | string[]> = {}
): GridFrame | null {
  if (!trace) return null;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return null;
  const pool = trace.valuePool;
  const ownerFrameId = options.ownerFrameId as string | number | undefined;
  const targetVid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
  const target = targetVid !== undefined ? pool[targetVid] : undefined;
  if (!target || target.kind !== 'array') return null;

  const allRowVids = readArrayElements(target);
  const totalRows = allRowVids.length;
  let totalCols = 0;
  for (const rVid of allRowVids) {
    const rowVal = pool[rVid];
    if (!rowVal) continue;
    if (rowVal.kind === 'primitive' && typeof rowVal.value === 'string') {
      totalCols = Math.max(totalCols, rowVal.value.length);
    } else if (rowVal.kind === 'array') {
      totalCols = Math.max(totalCols, readArrayElements(rowVal).length);
    }
  }

  const rowVids = allRowVids.slice(0, MAX_GRID_DIM);
  const cells: string[][] = [];
  for (const rVid of rowVids) {
    const rowVal = pool[rVid];
    if (!rowVal) continue;
    if (rowVal.kind === 'primitive' && typeof rowVal.value === 'string') {
      cells.push(rowVal.value.slice(0, MAX_GRID_DIM).split(''));
    } else if (rowVal.kind === 'array') {
      cells.push(
        readArrayElements(rowVal)
          .slice(0, MAX_GRID_DIM)
          .map((cVid) => {
            const cv = pool[cVid];
            if (!cv) return '';
            if (cv.kind === 'primitive') {
              const s = String(cv.value ?? '');
              return s === '\0' ? '' : s;
            }
            return '';
          })
      );
    }
  }
  const rows = cells.length;
  const cols = cells.reduce((acc, r) => Math.max(acc, r.length), 0);
  if (rows === 0) return null;
  const isPartial = totalRows > rows || totalCols > cols;

  const distName = typeof options.dist === 'string' ? options.dist : 'dist';
  const visName =
    typeof options.visited === 'string'
      ? options.visited
      : typeof options.vis === 'string'
      ? options.vis
      : 'vis';
  const dist = parse2DMatrix(pool, resolveStructureVid(trace, resolved, distName, ownerFrameId));
  const rawVis = parse2DMatrix(pool, resolveStructureVid(trace, resolved, visName, ownerFrameId));
  const visited = rawVis ? rawVis.map((r) => r.map((v) => v !== null && v !== 0)) : null;

  const inBounds = (r: number | null, c: number | null) => {
    if (r === null || c === null || cols === 0) return null;
    const ri = Math.trunc(r);
    const ci = Math.trunc(c);
    if (ri >= 0 && ri < rows && ci >= 0 && ci < cols) return { r: ri, c: ci };
    return null;
  };

  const getCoord = (a: string, b: string) =>
    inBounds(
      parseTraceNumber(pool[resolveStructureVid(trace, resolved, a, ownerFrameId) ?? -1]),
      parseTraceNumber(pool[resolveStructureVid(trace, resolved, b, ownerFrameId) ?? -1])
    );

  const getPairCoord = (names: readonly string[]) => {
    for (const nm of names) {
      const pVid = resolveStructureVid(trace, resolved, nm, ownerFrameId);
      const tv = pVid !== undefined ? pool[pVid] : undefined;
      if (!tv) continue;
      if (tv.kind === 'pair') {
        const hit = inBounds(parseTraceNumber(pool[tv.firstVid]), parseTraceNumber(pool[tv.secondVid]));
        if (hit) return hit;
      } else if (tv.kind === 'array') {
        const elems = readArrayElements(tv);
        if (elems.length === 2) {
          const hit = inBounds(parseTraceNumber(pool[elems[0]]), parseTraceNumber(pool[elems[1]]));
          if (hit) return hit;
        }
      }
    }
    return null;
  };

  const active =
    getCoord('r', 'c') ??
    getCoord('row', 'col') ??
    getCoord('cr', 'cc') ??
    getCoord('x', 'y') ??
    getCoord('f', 'c') ??
    getCoord('fil', 'col') ??
    getPairCoord(['cur', 'curr', 'actual', 'pos', 'front', 'x', 'u', 'p', 'cell', 'celda']) ??
    getCoord('i', 'j');

  const neighbor =
    getCoord('nr', 'nc') ??
    getCoord('nx', 'ny') ??
    getCoord('ni', 'nj') ??
    getCoord('nf', 'nc') ??
    getPairCoord(['next', 'nxt', 'sig', 'vecino', 'nb', 'y', 'v']);

  const mutated = new Set<string>();
  for (const m of resolved.step.mutations) {
    if (m.variableName === varName || m.variableName === distName || m.variableName === visName) {
      if (m.indices.length >= 2) {
        const mr = m.indices[0];
        const mc = m.indices[1];
        if (mr >= 0 && mr < rows && mc >= 0 && mc < cols) {
          mutated.add(`${mr}_${mc}`);
        }
      } else if (m.indices.length === 1 && m.variableName === varName && cols > 0) {
        const rowIdx = m.indices[0];
        if (rowIdx >= 0 && rowIdx < rows) {
          const rowLen = Math.min(cols, cells[rowIdx]?.length ?? 0);
          for (let c = 0; c < rowLen; c++) {
            mutated.add(`${rowIdx}_${c}`);
          }
        }
      }
    }
  }

  return {
    cells,
    dist,
    visited,
    rows,
    cols,
    totalRows,
    totalCols,
    isPartial,
    active,
    neighbor,
    mutated,
    semantics: analyzeGridSemantics(cells),
  };
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || '#222226',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#71717A',
  };
}

function cellStyle(frame: GridFrame, r: number, c: number, pal: ReturnType<typeof readPalette>) {
  const ch = frame.cells[r]?.[c] ?? '';
  const dVal = frame.dist?.[r]?.[c] ?? null;
  const { isMaze, isBinary01, hasFireContext } = frame.semantics;

  const isWall =
    ch === '#' ||
    ch === 'X' ||
    ch === '*' ||
    (isBinary01 && ch === '1' && frame.dist !== null);
  const isEmptySpace = ch === 'E' && !isMaze;
  const isFire = ch === 'F' && hasFireContext;
  const isTree = ch === 'T' && (hasFireContext || !isMaze);
  const isStart = ch === 'S' || ch === 's';
  const isEnd = ch === 'G' || (isMaze && (ch === 'E' || ch === 'T'));
  const isActive = frame.active?.r === r && frame.active?.c === c;
  const isNeighbor = frame.neighbor?.r === r && frame.neighbor?.c === c;
  const isMut = frame.mutated.has(`${r}_${c}`);
  const isVisited =
    (frame.visited?.[r]?.[c] ?? false) || (dVal !== null && dVal >= 0 && dVal < 1e8);

  let fill = pal.bgPanel;
  let stroke = pal.borderSubtle;
  let text = pal.textPrimary;

  if (isWall || isEmptySpace) {
    fill = pal.bgElevated;
    stroke = pal.borderSubtle;
    text = pal.textMuted;
  } else if (isFire) {
    fill = 'rgba(239, 68, 68, 0.2)';
    stroke = 'rgba(239, 68, 68, 0.72)';
    text = '#EF4444';
  } else if (isTree || isEnd || ch === 'O' || ch === 'o') {
    fill = 'rgba(34, 197, 94, 0.15)';
    stroke = 'rgba(34, 197, 94, 0.65)';
    text = '#22C55E';
  } else if (isStart) {
    fill = 'rgba(59, 130, 246, 0.16)';
    stroke = '#3B82F6';
    text = '#3B82F6';
  } else if (isBinary01 && ch === '1') {
    fill = 'rgba(59, 130, 246, 0.15)';
    stroke = 'rgba(59, 130, 246, 0.55)';
    text = '#3B82F6';
  } else if (isBinary01 && ch === '0') {
    fill = pal.bgPanel;
    stroke = pal.borderSubtle;
    text = pal.textMuted;
  } else if (isVisited) {
    fill = 'rgba(59, 130, 246, 0.1)';
    stroke = 'rgba(59, 130, 246, 0.45)';
    text = pal.textPrimary;
  }

  // Overlay focus / mutation rings without erasing the underlying semantic state
  let ringStroke: string | null = null;
  let ringWidth = 0;
  let ringDashed = false;
  if (isMut) {
    ringStroke = '#F59E0B';
    ringWidth = 2.2;
    if (!isFire && !isTree && !isStart && !isEnd) {
      fill = 'rgba(245, 158, 11, 0.16)';
    }
  } else if (isActive) {
    ringStroke = '#3B82F6';
    ringWidth = 2.2;
    if (!isFire && !isTree && !isStart && !isEnd && !isWall && !isEmptySpace) {
      fill = 'rgba(59, 130, 246, 0.18)';
      text = '#3B82F6';
    }
  } else if (isNeighbor) {
    ringStroke = '#EAB308';
    ringWidth = 1.8;
    ringDashed = true;
  }

  let label = ch;
  if (isWall) label = ch === '1' ? '#' : ch;
  else if (dVal !== null && dVal >= 0 && dVal < 1e8 && !isStart && !isEnd) label = String(dVal);
  else if (ch === '.') label = '';

  return { fill, stroke, text, label, isStart, isEnd, dVal, ringStroke, ringWidth, ringDashed };
}

function buildGridSvg(frame: GridFrame | null): string {
  const pal = readPalette();
  if (!frame || frame.cols === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="${pal.bgStage}"/></svg>`;
  }
  const pad = 24;
  const w = pad + frame.cols * (CELL + GAP) + 12;
  const h = pad + frame.rows * (CELL + GAP) + 12;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];
  for (let c = 0; c < frame.cols; c++) {
    parts.push(
      `<text x="${pad + c * (CELL + GAP) + CELL / 2}" y="14" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="9" font-weight="500" fill="${pal.textMuted}">${c}</text>`
    );
  }
  for (let r = 0; r < frame.rows; r++) {
    parts.push(
      `<text x="11" y="${pad + r * (CELL + GAP) + CELL / 2 + 3}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="9" font-weight="500" fill="${pal.textMuted}">${r}</text>`
    );
  }
  for (let r = 0; r < frame.rows; r++) {
    for (let c = 0; c < frame.cols; c++) {
      const x = pad + c * (CELL + GAP);
      const y = pad + r * (CELL + GAP);
      const st = cellStyle(frame, r, c, pal);
      const stroke = st.ringStroke ?? st.stroke;
      const strokeW = st.ringStroke ? st.ringWidth : 1.2;
      const dash = st.ringDashed ? ' stroke-dasharray="4 2"' : '';
      const hasBadge = (st.isStart || st.isEnd) && st.dVal !== null && st.dVal >= 0 && st.dVal < 1e8;
      const shown = st.label.length > 5 ? `${st.label.slice(0, 4)}…` : st.label;
      const fSize = shown.length > 3 ? 9.5 : 12;
      parts.push(
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="4" fill="${st.fill}" stroke="${stroke}" stroke-width="${strokeW}"${dash}/>`,
        `<text x="${x + CELL / 2}" y="${y + CELL / 2 + (hasBadge ? 0.5 : 4)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${fSize}" font-weight="600" fill="${st.text}">${escapeXml(shown)}</text>`
      );
      if (hasBadge) {
        parts.push(
          `<text x="${x + CELL - 4}" y="${y + CELL - 4}" text-anchor="end" font-family="Inter, system-ui, sans-serif" font-size="8" font-weight="600" fill="${pal.textSecondary}">${st.dVal}</text>`
        );
      }
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

export interface GridVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function GridVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: GridVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [meta, setMeta] = useState('');
  const metaRef = useRef(meta);
  metaRef.current = meta;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<GridFrame | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const drawRef = useRef<() => void>(() => {});
  const scheduleDrawRef = useRef<() => void>(() => {});

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, resetView } = useZoomPan({
    minScale: 0.3,
    maxScale: 5,
    onTransform: useCallback(() => scheduleDrawRef.current(), []),
    resetKey: viewId,
  });

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = viewportElRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeGridFrame(st.trace, st.stepIndex, varName, optionsRef.current);
    frameRef.current = frame;

    const nextMeta = frame ? `${frame.rows}×${frame.cols}` : '';
    if (nextMeta !== metaRef.current) setMeta(nextMeta);

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(180, Math.floor(rect.width));
    const cssH = Math.max(140, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = readPalette();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bgStage;
    ctx.fillRect(0, 0, cssW, cssH);
    if (!frame) {
      ctx.font = '500 12px "Inter", system-ui, sans-serif';
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(varName, cssW / 2, cssH / 2);
      return;
    }

    if (frame.cols === 0) {
      ctx.font = '500 12px "Inter", system-ui, sans-serif';
      ctx.fillStyle = pal.textMuted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${varName} (${frame.rows}×0)`, cssW / 2, cssH / 2);
      return;
    }

    const pad = 22;
    const logicalW = pad + frame.cols * (CELL + GAP) + 8;
    const logicalH = pad + frame.rows * (CELL + GAP) + 8;
    const scale = Math.min(1.15, (cssW - 16) / logicalW, (cssH - 16) / logicalH);
    const offX = Math.max(8, (cssW - logicalW * scale) / 2);
    const offY = Math.max(8, (cssH - logicalH * scale) / 2);

    const cam = getState();
    ctx.save();
    ctx.translate(cam.tx, cam.ty);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);

    ctx.font = '500 9px "Inter", system-ui, sans-serif';
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < frame.cols; c++) {
      ctx.fillText(String(c), pad + c * (CELL + GAP) + CELL / 2, 10);
    }
    for (let r = 0; r < frame.rows; r++) {
      ctx.fillText(String(r), 10, pad + r * (CELL + GAP) + CELL / 2);
    }

    for (let r = 0; r < frame.rows; r++) {
      for (let c = 0; c < frame.cols; c++) {
        const x = pad + c * (CELL + GAP);
        const y = pad + r * (CELL + GAP);
        const cs = cellStyle(frame, r, c, pal);

        ctx.beginPath();
        ctx.roundRect(x, y, CELL, CELL, 4);
        ctx.fillStyle = cs.fill;
        ctx.fill();
        ctx.strokeStyle = cs.ringStroke ?? cs.stroke;
        ctx.lineWidth = cs.ringStroke ? cs.ringWidth : 1.2;
        if (cs.ringDashed) ctx.setLineDash([4, 2]);
        ctx.stroke();
        if (cs.ringDashed) ctx.setLineDash([]);

        const hasBadge = (cs.isStart || cs.isEnd) && cs.dVal !== null && cs.dVal >= 0 && cs.dVal < 1e8;
        if (cs.label) {
          const shown = cs.label.length > 5 ? `${cs.label.slice(0, 4)}…` : cs.label;
          ctx.font = `600 ${shown.length > 3 ? 9.5 : 12}px "Inter", system-ui, sans-serif`;
          ctx.fillStyle = cs.text;
          ctx.fillText(shown, x + CELL / 2, y + CELL / 2 + (hasBadge ? -3.5 : 0.5));
        }
        if (hasBadge) {
          ctx.font = '600 8px "Inter", system-ui, sans-serif';
          ctx.fillStyle = pal.textSecondary;
          ctx.fillText(String(cs.dVal), x + CELL - 8, y + CELL - 6);
        }
      }
    }
    ctx.restore();
  };

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(
        canvasRef.current,
        () => buildGridSvg(frameRef.current),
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
    const unsub = useWorkbenchStore.subscribe((st) => {
      if (st.trace === prevTrace && st.stepIndex === prevStep) return;
      prevTrace = st.trace;
      prevStep = st.stepIndex;
      scheduleDraw();
    });
    const ro = new ResizeObserver(scheduleDraw);
    if (viewportElRef.current) ro.observe(viewportElRef.current);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      unsub();
      ro.disconnect();
    };
  }, [varName, theme, viewportElRef]);

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.gridTitle')} · ${varName}`}
        meta={meta}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-0.5 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-end gap-1.5 shrink-0">
        <ZoomControls
          locale={locale}
          zoomLabelRef={zoomLabelRef}
          onZoomOut={() => zoomBy(1 / 1.25)}
          onZoomIn={() => zoomBy(1.25)}
          onReset={resetView}
        />
      </div>
      <div
        ref={viewportRef}
        className="viz-dot-grid flex-1 min-h-0 relative overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
});
