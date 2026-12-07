import React, { useEffect, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TracePayload, TraceValue } from '../types/trace';
import { parseTraceNumber, readArrayElements, resolveStepState } from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';

const MAX_GRID_DIM = 32;
const CELL = 38;
const GAP = 3;

interface GridFrame {
  cells: string[][];
  dist: (number | null)[][] | null;
  visited: boolean[][] | null;
  rows: number;
  cols: number;
  active: { r: number; c: number } | null;
  neighbor: { r: number; c: number } | null;
  mutated: Set<string>;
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

function computeGridFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string,
  options: Record<string, string | number | boolean | string[]>
): GridFrame | null {
  if (!trace) return null;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return null;
  const pool = trace.valuePool;
  const target = pool[resolved.activeVarVids[varName]];
  if (!target || target.kind !== 'array') return null;

  const rowVids = readArrayElements(target).slice(0, MAX_GRID_DIM);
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
            if (cv.kind === 'primitive') return String(cv.value);
            return '';
          })
      );
    }
  }
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  if (rows === 0 || cols === 0) return null;

  const distName = typeof options.dist === 'string' ? options.dist : 'dist';
  const visName = typeof options.visited === 'string' ? options.visited : typeof options.vis === 'string' ? options.vis : 'vis';
  const dist = parse2DMatrix(pool, resolved.activeVarVids[distName]);
  const rawVis = parse2DMatrix(pool, resolved.activeVarVids[visName]);
  const visited = rawVis ? rawVis.map((r) => r.map((v) => v !== null && v !== 0)) : null;

  const getCoord = (a: string, b: string) => {
    const r = parseTraceNumber(pool[resolved.activeVarVids[a]]);
    const c = parseTraceNumber(pool[resolved.activeVarVids[b]]);
    if (r !== null && c !== null && r >= 0 && r < rows && c >= 0 && c < cols) {
      return { r: Math.trunc(r), c: Math.trunc(c) };
    }
    return null;
  };

  const active = getCoord('r', 'c') ?? getCoord('row', 'col') ?? getCoord('x', 'y') ?? getCoord('cr', 'cc');
  const neighbor = getCoord('nr', 'nc') ?? getCoord('nx', 'ny');

  const mutated = new Set<string>();
  for (const m of resolved.step.mutations) {
    if ((m.variableName === varName || m.variableName === distName || m.variableName === visName) && m.indices.length >= 2) {
      mutated.add(`${m.indices[0]}_${m.indices[1]}`);
    }
  }

  return { cells, dist, visited, rows, cols, active, neighbor, mutated };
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
  const isWall = ch === '#' || ch === 'X' || ch === '1' && frame.dist !== null && frame.cells.every((row) => row.every((x) => x === '0' || x === '1'));
  const isStart = ch === 'S' || ch === 's';
  const isEnd = ch === 'E' || ch === 'T' || ch === 'G';
  const isActive = frame.active?.r === r && frame.active?.c === c;
  const isNeighbor = frame.neighbor?.r === r && frame.neighbor?.c === c;
  const isMut = frame.mutated.has(`${r}_${c}`);
  const isVisited =
    (frame.visited?.[r]?.[c] ?? false) || (dVal !== null && dVal >= 0 && dVal < 1e8);

  let fill = pal.bgPanel;
  let stroke = pal.borderSubtle;
  let text = pal.textPrimary;

  if (isWall) {
    fill = pal.bgElevated;
    stroke = pal.borderSubtle;
    text = pal.textMuted;
  } else if (isMut || isNeighbor) {
    fill = 'rgba(246, 112, 112, 0.2)';
    stroke = '#F67070';
    text = '#F67070';
  } else if (isActive) {
    fill = 'rgba(59, 130, 246, 0.22)';
    stroke = '#3B82F6';
    text = '#3B82F6';
  } else if (isEnd) {
    fill = 'rgba(34, 197, 94, 0.16)';
    stroke = '#22C55E';
    text = '#22C55E';
  } else if (isStart) {
    fill = 'rgba(59, 130, 246, 0.14)';
    stroke = '#3B82F6';
    text = '#3B82F6';
  } else if (isVisited) {
    fill = 'rgba(59, 130, 246, 0.1)';
    stroke = 'rgba(59, 130, 246, 0.45)';
    text = pal.textPrimary;
  }

  let label = ch;
  if (isWall) label = '#';
  else if (dVal !== null && dVal >= 0 && dVal < 1e8 && !isStart && !isEnd) label = String(dVal);
  else if (ch === '.') label = '';

  return { fill, stroke, text, label, isStart, isEnd, dVal };
}

function buildGridSvg(frame: GridFrame | null): string {
  const pal = readPalette();
  if (!frame) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="${pal.bgStage}"/></svg>`;
  }
  const pad = 24;
  const w = pad + frame.cols * (CELL + GAP) + 12;
  const h = pad + frame.rows * (CELL + GAP) + 12;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];
  for (let r = 0; r < frame.rows; r++) {
    for (let c = 0; c < frame.cols; c++) {
      const x = pad + c * (CELL + GAP);
      const y = pad + r * (CELL + GAP);
      const st = cellStyle(frame, r, c, pal);
      parts.push(
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="4" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.2"/>`,
        `<text x="${x + CELL / 2}" y="${y + CELL / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="600" fill="${st.text}">${escapeXml(st.label)}</text>`
      );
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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<GridFrame | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const drawRef = useRef<() => void>(() => {});
  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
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
    if (!frame) return;

    const pad = 22;
    const logicalW = pad + frame.cols * (CELL + GAP) + 8;
    const logicalH = pad + frame.rows * (CELL + GAP) + 8;
    const scale = Math.min(1.15, (cssW - 16) / logicalW, (cssH - 16) / logicalH);
    const offX = Math.max(8, (cssW - logicalW * scale) / 2);
    const offY = Math.max(8, (cssH - logicalH * scale) / 2);

    ctx.save();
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
        ctx.strokeStyle = cs.stroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        if (cs.label) {
          ctx.font = '600 12px "Inter", system-ui, sans-serif';
          ctx.fillStyle = cs.text;
          ctx.fillText(cs.label, x + CELL / 2, y + CELL / 2 + 0.5);
        }
        if ((cs.isStart || cs.isEnd) && cs.dVal !== null && cs.dVal >= 0 && cs.dVal < 1e8) {
          ctx.font = '600 8px "Inter", system-ui, sans-serif';
          ctx.fillStyle = pal.textSecondary;
          ctx.fillText(String(cs.dVal), x + CELL - 8, y + CELL - 7);
        }
      }
    }
    ctx.restore();
  };

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(canvasRef.current, () => buildGridSvg(frameRef.current));
    }
    drawRef.current();
    let prevTrace = useWorkbenchStore.getState().trace;
    let prevStep = useWorkbenchStore.getState().stepIndex;
    const unsub = useWorkbenchStore.subscribe((st) => {
      if (st.trace === prevTrace && st.stepIndex === prevStep) return;
      prevTrace = st.trace;
      prevStep = st.stepIndex;
      drawRef.current();
    });
    const ro = new ResizeObserver(() => drawRef.current());
    if (containerRef.current) ro.observe(containerRef.current);
    return () => {
      unsub();
      ro.disconnect();
    };
  }, [varName, theme]);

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
      <div ref={containerRef} className="viz-dot-grid flex-1 min-h-0 relative overflow-hidden">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
});
