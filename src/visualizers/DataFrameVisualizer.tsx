import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { ChevronLeftIcon, ChevronRightIcon } from '../components/Icons';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { DataFrameValue, NdArrayValue, TracePayload } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';
import { ZoomControls, ZoomableSurface } from './ZoomControls';
import { useZoomPan } from './useZoomPan';
import { useWorkbenchSelection } from './WorkbenchSelection';

const CELL_W = 58;
const CELL_H = 34;
const GAP = 3;

type NdViewMode = 'heat' | 'plain' | 'bars';
type SortDir = 'asc' | 'desc';

export function areDataFrameCellsEqual(
  a: number | string | boolean | null | undefined,
  b: number | string | boolean | null | undefined
): boolean {
  if (a === b) return true;
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true;
  }
  return false;
}

function formatCellValue(v: number | string | boolean | null | undefined): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return String(v);
    if (Number.isInteger(v)) return String(v);
    const abs = Math.abs(v);
    if (abs !== 0 && (abs >= 1e6 || abs < 1e-3)) return v.toExponential(2);
    return Number(v.toFixed(3)).toString();
  }
  return String(v);
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#1a1a1a',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1a1a1a',
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || '#262626',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#2d2d2d',
    borderActive: styles.getPropertyValue('--border-active').trim() || '#454545',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#eff1f6',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#9c9c9c',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#6b6b6b',
    accentPrimary: styles.getPropertyValue('--accent-primary').trim() || '#0a84ff',
    accentRun: styles.getPropertyValue('--accent-run').trim() || '#2cbb5d',
    accentDanger: styles.getPropertyValue('--accent-danger').trim() || '#ef4743',
    accentWarn: styles.getPropertyValue('--accent-warn').trim() || '#ffa116',
  };
}

function cellFillColor(
  cell: number | string | boolean | null | undefined,
  min: number | null | undefined,
  max: number | null | undefined,
  mode: NdViewMode,
  isDark: boolean,
  pal: ReturnType<typeof readPalette>
): string {
  if (cell === null || cell === undefined) return pal.bgElevated;
  if (mode === 'plain') return pal.bgPanel;
  if (typeof cell === 'boolean') {
    return cell
      ? isDark
        ? 'rgba(44, 187, 93, 0.28)'
        : 'rgba(44, 187, 93, 0.22)'
      : pal.bgElevated;
  }
  if (typeof cell === 'number' && Number.isFinite(cell) && typeof min === 'number' && typeof max === 'number') {
    // Diverging palette when data spans negative and positive values
    if (min < 0 && max > 0) {
      const maxAbs = Math.max(Math.abs(min), Math.abs(max), 1e-9);
      const norm = Math.min(1, Math.abs(cell) / maxAbs);
      const alpha = isDark ? 0.1 + norm * 0.44 : 0.08 + norm * 0.34;
      return cell >= 0
        ? `rgba(10, 132, 255, ${alpha.toFixed(3)})`
        : `rgba(239, 71, 67, ${alpha.toFixed(3)})`;
    }
    const span = max > min ? max - min : 1;
    const ratio = Math.max(0, Math.min(1, (cell - min) / span));
    const alpha = isDark ? 0.1 + ratio * 0.42 : 0.08 + ratio * 0.34;
    return `rgba(10, 132, 255, ${alpha.toFixed(3)})`;
  }
  return pal.bgPanel;
}

interface NdFrame {
  val: NdArrayValue;
  activeValues: readonly (number | string | boolean | null)[];
  sliceIndex: number;
  sliceCount: number;
  sliceLabel: string | null;
  mutatedCells: Set<number>;
}

interface CanvasLayout {
  padX: number;
  padY: number;
  fitScale: number;
  baseOffX: number;
  baseOffY: number;
  sampleRows: number;
  sampleCols: number;
}

function computeNdFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string,
  requestedSlice: number
): NdFrame | null {
  if (!trace) return null;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return null;
  const curVid = resolved.activeVarVids[varName];
  const cur = curVid !== undefined ? trace.valuePool[curVid] : undefined;
  if (!cur || cur.kind !== 'ndarray') return null;

  const slices = cur.slices && cur.slices.length > 0 ? cur.slices : null;
  const sliceCount = slices ? slices.length : 1;
  const sliceIndex = Math.max(0, Math.min(requestedSlice, sliceCount - 1));
  const activeValues = slices ? slices[sliceIndex] : cur.values;
  const sliceLabel =
    cur.sliceLabels?.[sliceIndex] ??
    (cur.shape.length >= 3
      ? `[${Array(cur.shape.length - 2).fill('0').join(', ')}, :, :]`
      : null);

  let prevValues: readonly (number | string | boolean | null)[] | null = null;
  if (stepIndex > 0) {
    const prevResolved = resolveStepState(trace, stepIndex - 1);
    const prevVid = prevResolved?.activeVarVids[varName];
    const pv = prevVid !== undefined ? trace.valuePool[prevVid] : undefined;
    if (
      pv?.kind === 'ndarray' &&
      pv.sampleRows === cur.sampleRows &&
      pv.sampleCols === cur.sampleCols
    ) {
      prevValues =
        pv.slices && pv.slices[sliceIndex] ? pv.slices[sliceIndex] : pv.values;
    }
  }

  const mutatedCells = new Set<number>();
  if (prevValues) {
    const len = Math.min(activeValues.length, prevValues.length);
    for (let i = 0; i < len; i++) {
      if (!areDataFrameCellsEqual(activeValues[i], prevValues[i])) mutatedCells.add(i);
    }
  }

  return { val: cur, activeValues, sliceIndex, sliceCount, sliceLabel, mutatedCells };
}

function buildNdArraySvg(frame: NdFrame | null, mode: NdViewMode, isDark: boolean): string {
  const pal = readPalette();
  if (!frame || frame.val.sampleRows === 0 || frame.val.sampleCols === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="100%" height="100%" fill="${pal.bgStage}"/></svg>`;
  }
  const { sampleRows, sampleCols, min, max } = frame.val;
  const values = frame.activeValues;
  const padX = 28;
  const padY = 22;
  const w = padX + sampleCols * (CELL_W + GAP) + 12;
  const h = padY + sampleRows * (CELL_H + GAP) + 12;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];

  for (let c = 0; c < sampleCols; c++) {
    parts.push(
      `<text x="${padX + c * (CELL_W + GAP) + CELL_W / 2}" y="14" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.5" fill="${pal.textMuted}">${c}</text>`
    );
  }
  for (let r = 0; r < sampleRows; r++) {
    parts.push(
      `<text x="14" y="${padY + r * (CELL_H + GAP) + CELL_H / 2 + 3}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.5" fill="${pal.textMuted}">${r}</text>`
    );
    for (let c = 0; c < sampleCols; c++) {
      const idx = r * sampleCols + c;
      const cell = values[idx];
      const x = padX + c * (CELL_W + GAP);
      const y = padY + r * (CELL_H + GAP);
      const isMut = frame.mutatedCells.has(idx);
      const fill = cellFillColor(cell, min, max, mode, isDark, pal);
      const stroke = isMut ? pal.accentDanger : pal.borderSubtle;
      const textFill = cell === null ? pal.textMuted : isMut ? pal.accentDanger : pal.textPrimary;
      parts.push(
        `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="${isMut ? 2 : 1}"/>`,
        `<text x="${x + CELL_W / 2}" y="${y + CELL_H / 2 + 4}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" font-weight="600" fill="${textFill}">${escapeXml(formatCellValue(cell))}</text>`
      );
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

const NdArrayCanvasView = React.memo(function NdArrayCanvasView({
  viewId,
  varName,
  isMaximized,
  viewMode,
}: {
  viewId: string;
  varName: string;
  isMaximized: boolean;
  viewMode: NdViewMode;
}) {
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [sliceIdx, setSliceIdx] = useState(0);
  const [metaText, setMetaText] = useState('');
  const [statsBar, setStatsBar] = useState('');
  const [sliceMeta, setSliceMeta] = useState<{ count: number; label: string | null; truncated: boolean }>({
    count: 1,
    label: null,
    truncated: false,
  });

  const metaRef = useRef('');
  const statsRef = useRef('');
  const sliceKeyRef = useRef('');
  const viewModeRef = useRef<NdViewMode>(viewMode);
  viewModeRef.current = viewMode;
  const sliceIdxRef = useRef(sliceIdx);
  sliceIdxRef.current = sliceIdx;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverLabelRef = useRef<HTMLSpanElement | null>(null);
  const lastFrameRef = useRef<NdFrame | null>(null);
  const lastLayoutRef = useRef<CanvasLayout | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const scheduleDrawRef = useRef<() => void>(() => {});
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, resetView } = useZoomPan({
    minScale: 0.25,
    maxScale: 6,
    onTransform: useCallback(() => scheduleDrawRef.current(), []),
    resetKey: varName,
  });

  useEffect(() => {
    setSliceIdx(0);
  }, [varName]);

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = viewportElRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeNdFrame(st.trace, st.stepIndex, varName, sliceIdxRef.current);
    lastFrameRef.current = frame;

    const nextMeta = frame
      ? `${frame.val.shape.join('×')} · ${frame.val.dtype}${
          typeof frame.val.size === 'number' ? ` (${frame.val.size})` : ''
        }`
      : '';
    if (nextMeta !== metaRef.current) {
      metaRef.current = nextMeta;
      setMetaText(nextMeta);
    }

    const canBars = Boolean(
      frame &&
        frame.val.sampleRows === 1 &&
        frame.val.sampleCols > 1 &&
        typeof frame.val.min === 'number' &&
        typeof frame.val.max === 'number'
    );
    let nextStats = '';
    if (frame) {
      const parts: string[] = [];
      if (typeof frame.val.trueCount === 'number') {
        const totalSample = frame.val.slices
          ? frame.val.slices.reduce((a, b) => a + b.length, 0)
          : frame.activeValues.length;
        parts.push(`True=${frame.val.trueCount}/${totalSample}`);
      } else if (typeof frame.val.min === 'number' && typeof frame.val.max === 'number') {
        parts.push(`min=${formatCellValue(frame.val.min)}`);
        parts.push(`max=${formatCellValue(frame.val.max)}`);
        if (typeof frame.val.mean === 'number') parts.push(`μ=${formatCellValue(frame.val.mean)}`);
        if (typeof frame.val.std === 'number') parts.push(`σ=${formatCellValue(frame.val.std)}`);
        if (typeof frame.val.sum === 'number') parts.push(`Σ=${formatCellValue(frame.val.sum)}`);
      }
      if (frame.val.nanCount) parts.push(`NaN=${frame.val.nanCount}`);
      if (frame.val.infCount) parts.push(`Inf=${frame.val.infCount}`);
      nextStats = parts.join('  ·  ');
    }
    if (nextStats !== statsRef.current) {
      statsRef.current = nextStats;
      setStatsBar(nextStats);
    }

    const nextSliceKey = frame
      ? `${frame.sliceCount}|${frame.sliceLabel ?? ''}|${Boolean(frame.val.truncated)}`
      : '1||false';
    if (nextSliceKey !== sliceKeyRef.current) {
      sliceKeyRef.current = nextSliceKey;
      setSliceMeta({
        count: frame?.sliceCount ?? 1,
        label: frame?.sliceLabel ?? null,
        truncated: Boolean(frame?.val.truncated),
      });
    }

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(180, Math.floor(rect.width));
    const cssH = Math.max(130, Math.floor(rect.height));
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

    if (!frame || frame.val.sampleRows === 0 || frame.val.sampleCols === 0) {
      lastLayoutRef.current = null;
      return;
    }

    const { sampleRows, sampleCols, min, max } = frame.val;
    const values = frame.activeValues;
    const mode = viewModeRef.current === 'bars' && !canBars ? 'heat' : viewModeRef.current;
    const isDark = themeRef.current === 'dark';
    const cam = getState();

    // 1D Bar Chart mode
    if (mode === 'bars' && typeof min === 'number' && typeof max === 'number') {
      lastLayoutRef.current = null;
      const barW = 44;
      const barGap = 8;
      const chartH = 150;
      const padX = 24;
      const padY = 26;
      const logicalW = padX * 2 + sampleCols * (barW + barGap);
      const logicalH = padY * 2 + chartH + 20;
      const fitScale = Math.min(1.15, (cssW - 16) / logicalW, (cssH - 16) / logicalH);
      const baseOffX = Math.max(8, (cssW - logicalW * fitScale) / 2);
      const baseOffY = Math.max(8, (cssH - logicalH * fitScale) / 2);

      const lo = Math.min(0, min);
      const hi = Math.max(0, max);
      const span = Math.max(hi - lo, 1e-9);
      const zeroY = padY + (hi / span) * chartH;

      ctx.save();
      ctx.translate(cam.tx, cam.ty);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(baseOffX, baseOffY);
      ctx.scale(fitScale, fitScale);

      ctx.strokeStyle = pal.borderActive;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX - 8, zeroY);
      ctx.lineTo(logicalW - padX + 8, zeroY);
      ctx.stroke();

      for (let c = 0; c < sampleCols; c++) {
        const cell = values[c];
        const x = padX + c * (barW + barGap);
        const isMut = frame.mutatedCells.has(c);
        if (typeof cell === 'number' && Number.isFinite(cell)) {
          const h = (Math.abs(cell) / span) * chartH;
          const y = cell >= 0 ? zeroY - h : zeroY;
          ctx.fillStyle = isMut
            ? pal.accentDanger
            : cell >= 0
            ? pal.accentPrimary
            : pal.accentWarn;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, Math.max(2, h), 3);
          ctx.fill();

          ctx.font = '600 10.5px ui-monospace, monospace';
          ctx.fillStyle = isMut ? pal.accentDanger : pal.textPrimary;
          ctx.textAlign = 'center';
          ctx.textBaseline = cell >= 0 ? 'bottom' : 'top';
          ctx.fillText(formatCellValue(cell), x + barW / 2, cell >= 0 ? y - 4 : y + h + 4);
        }
        ctx.font = '500 10px ui-monospace, monospace';
        ctx.fillStyle = pal.textMuted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(String(c), x + barW / 2, padY + chartH + 8);
      }
      ctx.restore();
      return;
    }

    const padX = 28;
    const padY = 22;
    const logicalW = padX + sampleCols * (CELL_W + GAP) + 10;
    const logicalH = padY + sampleRows * (CELL_H + GAP) + 10;
    const fitScale = Math.min(1.15, (cssW - 16) / logicalW, (cssH - 16) / logicalH);
    const baseOffX = Math.max(8, (cssW - logicalW * fitScale) / 2);
    const baseOffY = Math.max(8, (cssH - logicalH * fitScale) / 2);
    lastLayoutRef.current = { padX, padY, fitScale, baseOffX, baseOffY, sampleRows, sampleCols };

    const effectiveCellW = CELL_W * fitScale * cam.scale;

    ctx.save();
    ctx.translate(cam.tx, cam.ty);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(baseOffX, baseOffY);
    ctx.scale(fitScale, fitScale);

    ctx.font = '500 10px ui-monospace, monospace';
    ctx.fillStyle = pal.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < sampleCols; c++) {
      ctx.fillText(String(c), padX + c * (CELL_W + GAP) + CELL_W / 2, 11);
    }
    for (let r = 0; r < sampleRows; r++) {
      ctx.fillText(String(r), 13, padY + r * (CELL_H + GAP) + CELL_H / 2);
    }

    for (let r = 0; r < sampleRows; r++) {
      for (let c = 0; c < sampleCols; c++) {
        const idx = r * sampleCols + c;
        const cell = values[idx];
        const x = padX + c * (CELL_W + GAP);
        const y = padY + r * (CELL_H + GAP);
        const isMut = frame.mutatedCells.has(idx);

        ctx.beginPath();
        ctx.roundRect(x, y, CELL_W, CELL_H, 4);
        ctx.fillStyle = cellFillColor(cell, min, max, mode, isDark, pal);
        ctx.fill();
        ctx.strokeStyle = isMut ? pal.accentDanger : pal.borderSubtle;
        ctx.lineWidth = isMut ? 2 : 1;
        ctx.stroke();

        if (effectiveCellW >= 24) {
          ctx.font = '600 11px ui-monospace, monospace';
          ctx.fillStyle =
            cell === null
              ? pal.textMuted
              : isMut
              ? pal.accentDanger
              : typeof cell === 'boolean' && cell
              ? pal.accentRun
              : pal.textPrimary;
          const label = formatCellValue(cell);
          const clipped = label.length > 8 ? `${label.slice(0, 7)}…` : label;
          ctx.fillText(clipped, x + CELL_W / 2, y + CELL_H / 2 + 0.5);
        }
      }
    }

    ctx.restore();
  };

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(
        canvasRef.current,
        () => buildNdArraySvg(lastFrameRef.current, viewModeRef.current, themeRef.current === 'dark'),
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
  }, [varName, theme, locale, viewMode, sliceIdx, viewportElRef]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const labelEl = hoverLabelRef.current;
      const layout = lastLayoutRef.current;
      const frame = lastFrameRef.current;
      const container = viewportElRef.current;
      if (!labelEl || !layout || !frame || !container) return;
      const rect = container.getBoundingClientRect();
      const cam = getState();
      const lx = ((e.clientX - rect.left - cam.tx) / cam.scale - layout.baseOffX) / layout.fitScale;
      const ly = ((e.clientY - rect.top - cam.ty) / cam.scale - layout.baseOffY) / layout.fitScale;
      const c = Math.floor((lx - layout.padX) / (CELL_W + GAP));
      const r = Math.floor((ly - layout.padY) / (CELL_H + GAP));
      if (r >= 0 && r < layout.sampleRows && c >= 0 && c < layout.sampleCols) {
        const val = frame.activeValues[r * layout.sampleCols + c];
        const coords =
          frame.val.shape.length === 1
            ? `[${c}]`
            : frame.sliceCount > 1
            ? `[${frame.sliceIndex}, ${r}, ${c}]`
            : `[${r}, ${c}]`;
        labelEl.textContent = `${varName}${coords} = ${formatCellValue(val)}`;
      } else {
        labelEl.textContent = '';
      }
    },
    [getState, varName, viewportElRef]
  );

  const handlePointerLeave = useCallback(() => {
    if (hoverLabelRef.current) hoverLabelRef.current.textContent = '';
  }, []);

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.ndarrayTitle')} · ${varName}`}
        meta={metaText}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            {sliceMeta.count > 1 && (
              <div className="flex items-center bg-stage border border-subtle rounded px-0.5 h-6">
                <button
                  type="button"
                  onClick={() => setSliceIdx((i) => Math.max(0, i - 1))}
                  disabled={sliceIdx <= 0}
                  className="h-5 w-5 flex items-center justify-center rounded text-secondary hover:text-primary disabled:opacity-30"
                  aria-label="Prev slice"
                >
                  <ChevronLeftIcon className="w-3 h-3" />
                </button>
                <span className="px-1 font-mono text-[10.5px] text-primary tabular-nums">
                  {sliceMeta.label ?? `[${sliceIdx}, :, :]`}
                </span>
                <button
                  type="button"
                  onClick={() => setSliceIdx((i) => Math.min(sliceMeta.count - 1, i + 1))}
                  disabled={sliceIdx >= sliceMeta.count - 1}
                  className="h-5 w-5 flex items-center justify-center rounded text-secondary hover:text-primary disabled:opacity-30"
                  aria-label="Next slice"
                >
                  <ChevronRightIcon className="w-3 h-3" />
                </button>
              </div>
            )}

            {sliceMeta.truncated && sliceMeta.count === 1 && (
              <span className="px-1.5 py-0.5 rounded bg-control text-[10.5px] text-secondary">
                {t(locale, 'viz.partialView')}
              </span>
            )}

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

      <div className="h-7 shrink-0 px-2.5 bg-elevated/50 border-b border-subtle flex items-center justify-between gap-2 text-[11px] font-mono text-secondary tabular-nums">
        <span className="truncate">{statsBar || '—'}</span>
        <span ref={hoverLabelRef} className="text-primary font-semibold shrink-0" />
      </div>

      <div
        ref={viewportRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="viz-dot-grid flex-1 min-h-0 relative overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
});

const DataFrameTableView = React.memo(function DataFrameTableView({
  viewId,
  varName,
  val,
  prevVal,
  isMaximized,
}: {
  viewId: string;
  varName: string;
  val: DataFrameValue;
  prevVal: DataFrameValue | null;
  isMaximized: boolean;
}) {
  const locale = useWorkbenchStore((s) => s.locale);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [filterText, setFilterText] = useState('');
  const [showStats, setShowStats] = useState(true);
  const [showDiff, setShowDiff] = useState(true);
  const [sortState, setSortState] = useState<{ colIdx: number; dir: SortDir } | null>(null);

  useEffect(() => {
    setFilterText('');
    setSortState(null);
  }, [varName]);

  const { viewportRef, zoomLabelRef, zoomBy, resetView } = useZoomPan({
    minScale: 0.4,
    maxScale: 3,
    onTransform: useCallback((s) => {
      if (contentRef.current) {
        contentRef.current.style.transform = `translate3d(${s.tx}px, ${s.ty}px, 0) scale(${s.scale})`;
      }
    }, []),
    resetKey: varName,
  });

  const colSummaries = useMemo(() => {
    if (val.colStats && val.colStats.length === val.columns.length) {
      return val.colStats.map((st) => ({
        hasNum: typeof st.min === 'number' && typeof st.mean === 'number',
        min: st.min ?? null,
        max: st.max ?? null,
        mean: st.mean ?? null,
        std: st.std ?? null,
        uniqueCount: st.uniqueCount ?? 0,
        nulls: st.nullCount,
      }));
    }
    return val.columns.map((_, cIdx) => {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      let numCount = 0;
      let nulls = 0;
      const uniq = new Set<string>();
      for (let r = 0; r < val.rows.length; r++) {
        const cell = val.rows[r]?.[cIdx];
        if (cell === null || cell === undefined) {
          nulls++;
        } else {
          uniq.add(String(cell));
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            if (cell < min) min = cell;
            if (cell > max) max = cell;
            sum += cell;
            numCount++;
          }
        }
      }
      return {
        hasNum: numCount > 0,
        min: numCount > 0 ? min : null,
        max: numCount > 0 ? max : null,
        mean: numCount > 0 ? sum / numCount : null,
        std: null as number | null,
        uniqueCount: uniq.size,
        nulls,
      };
    });
  }, [val]);

  const prevColIdxByName = useMemo(() => {
    const m = new Map<string, number>();
    prevVal?.columns.forEach((c, i) => m.set(c, i));
    return m;
  }, [prevVal]);

  const prevRowIdxByLabel = useMemo(() => {
    const m = new Map<string, number>();
    prevVal?.indexLabels.forEach((lbl, i) => m.set(lbl, i));
    return m;
  }, [prevVal]);

  const displayedRowIndices = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    const indices: number[] = [];
    for (let r = 0; r < val.rows.length; r++) {
      if (!needle) {
        indices.push(r);
        continue;
      }
      const idxLbl = (val.indexLabels[r] ?? String(r)).toLowerCase();
      if (idxLbl.includes(needle)) {
        indices.push(r);
        continue;
      }
      const row = val.rows[r];
      if (row.some((cell) => formatCellValue(cell).toLowerCase().includes(needle))) {
        indices.push(r);
      }
    }
    if (sortState && sortState.colIdx < val.columns.length) {
      const { colIdx, dir } = sortState;
      const mul = dir === 'asc' ? 1 : -1;
      indices.sort((a, b) => {
        const va = val.rows[a]?.[colIdx];
        const vb = val.rows[b]?.[colIdx];
        if (va === vb) return a - b;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mul;
        return String(va).localeCompare(String(vb)) * mul;
      });
    }
    return indices;
  }, [val, filterText, sortState]);

  const cycleSort = (colIdx: number) => {
    setSortState((cur) => {
      if (!cur || cur.colIdx !== colIdx) return { colIdx, dir: 'asc' };
      if (cur.dir === 'asc') return { colIdx, dir: 'desc' };
      return null;
    });
  };

  const title =
    val.typeName === 'Series'
      ? `${t(locale, 'viz.seriesTitle')} · ${varName}`
      : `${t(locale, 'viz.dataframeTitle')} · ${varName}`;

  const meta = `${val.totalRows}×${val.totalCols}${
    val.nullCount ? ` · ${val.nullCount} null` : ''
  }`;

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={title}
        meta={meta}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              className={`h-6 px-1.5 rounded text-[11px] font-medium ${
                showStats ? 'bg-control text-primary' : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              {t(locale, 'viz.dfStatsToggle')}
            </button>
            <button
              type="button"
              onClick={() => setShowDiff((v) => !v)}
              className={`h-6 px-1.5 rounded text-[11px] font-medium ${
                showDiff ? 'bg-control text-primary' : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              {t(locale, 'viz.dfDiffToggle')}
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

      <div className="h-8 shrink-0 px-2.5 bg-elevated/50 border-b border-subtle flex items-center justify-between gap-2 text-[11px]">
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder={t(locale, 'viz.dfFilterPlaceholder')}
          className="h-6 w-48 max-w-[50%] px-2 rounded bg-panel border border-subtle focus:border-active text-[11px] text-primary placeholder:text-muted outline-none"
        />
        <span className="text-secondary font-mono tabular-nums truncate">
          {val.truncatedRows || val.truncatedCols
            ? t(locale, 'viz.dfTruncated', {
                shownRows: displayedRowIndices.length,
                totalRows: val.totalRows,
                shownCols: val.columns.length,
                totalCols: val.totalCols,
              })
            : t(locale, 'viz.dfRowsShown', {
                shown: displayedRowIndices.length,
                total: val.rows.length,
              })}
        </span>
      </div>

      <ZoomableSurface viewportRef={viewportRef} contentRef={contentRef} className="p-2.5">
        <div className="inline-block min-w-full align-top rounded-md border border-subtle bg-panel overflow-hidden">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-elevated border-b border-subtle">
                <th className="sticky top-0 left-0 z-10 px-2.5 py-1.5 text-left font-mono text-[11px] font-semibold text-muted bg-elevated border-r border-subtle whitespace-nowrap">
                  {val.indexName || 'idx'}
                </th>
                {val.columns.map((col, cIdx) => {
                  const isNewCol = showDiff && prevVal !== null && !prevColIdxByName.has(col);
                  const isSorted = sortState?.colIdx === cIdx;
                  return (
                    <th
                      key={`${col}_${cIdx}`}
                      onClick={() => cycleSort(cIdx)}
                      className="sticky top-0 px-2.5 py-1.5 text-left font-semibold text-primary border-r border-subtle last:border-r-0 cursor-pointer hover:bg-hover select-none"
                      style={
                        isNewCol
                          ? { backgroundColor: 'rgba(10, 132, 255, 0.14)' }
                          : undefined
                      }
                    >
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span>{col}</span>
                        <span className="px-1 rounded bg-panel border border-subtle font-mono text-[10px] font-normal text-muted">
                          {val.dtypes[cIdx] ?? ''}
                        </span>
                        {isSorted && (
                          <span className="font-mono text-[10px]" style={{ color: 'var(--accent-primary)' }}>
                            {sortState.dir === 'asc' ? '▲' : '▼'}
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
              {showStats && (
                <tr className="bg-panel border-b border-subtle text-[10px] font-mono text-muted">
                  <td className="px-2.5 py-1 font-sans font-medium border-r border-subtle">
                    {t(locale, 'viz.dfSummary')}
                  </td>
                  {colSummaries.map((sm, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-2.5 py-1 border-r border-subtle last:border-r-0 whitespace-nowrap"
                    >
                      {sm.hasNum
                        ? `${formatCellValue(sm.min)}..${formatCellValue(sm.max)} · μ ${formatCellValue(sm.mean)}${
                            typeof sm.std === 'number' ? ` · σ ${formatCellValue(sm.std)}` : ''
                          }`
                        : `${sm.uniqueCount} uniq`}
                      {sm.nulls > 0 ? ` · ${sm.nulls} null` : ''}
                    </td>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {displayedRowIndices.length === 0 ? (
                <tr>
                  <td
                    colSpan={val.columns.length + 1}
                    className="px-3 py-6 text-center text-xs text-muted"
                  >
                    {t(locale, 'viz.dfNoMatch')}
                  </td>
                </tr>
              ) : (
                displayedRowIndices.map((rIdx) => {
                  const row = val.rows[rIdx];
                  const idxLabel = val.indexLabels[rIdx] ?? String(rIdx);
                  const prevR = prevRowIdxByLabel.get(idxLabel);
                  const isNewRow = showDiff && prevVal !== null && prevR === undefined;
                  return (
                    <tr
                      key={`${idxLabel}_${rIdx}`}
                      className="border-b border-subtle last:border-b-0 hover:bg-hover/40"
                      style={
                        isNewRow
                          ? { backgroundColor: 'rgba(44, 187, 93, 0.08)' }
                          : undefined
                      }
                    >
                      <td className="px-2.5 py-1.5 font-mono text-[11px] font-medium text-secondary bg-elevated/40 border-r border-subtle whitespace-nowrap">
                        {idxLabel}
                      </td>
                      {val.columns.map((col, cIdx) => {
                        const cell = row[cIdx];
                        const prevC = prevColIdxByName.get(col);
                        const prevCell =
                          prevVal && prevR !== undefined && prevC !== undefined
                            ? prevVal.rows[prevR]?.[prevC]
                            : undefined;
                        const isMut =
                          showDiff &&
                          prevVal !== null &&
                          prevR !== undefined &&
                          prevC !== undefined &&
                          !areDataFrameCellsEqual(prevCell, cell);
                        const isNull = cell === null || cell === undefined;
                        return (
                          <td
                            key={cIdx}
                            title={
                              isMut
                                ? `${formatCellValue(prevCell)} → ${formatCellValue(cell)}`
                                : undefined
                            }
                            className="px-2.5 py-1.5 font-mono text-[11.5px] border-r border-subtle last:border-r-0 whitespace-nowrap"
                            style={
                              isMut
                                ? {
                                    backgroundColor: 'rgba(255, 161, 22, 0.14)',
                                    boxShadow: 'inset 0 0 0 1px var(--accent-warn)',
                                  }
                                : undefined
                            }
                          >
                            {isNull ? (
                              <span className="px-1.5 py-0.5 rounded bg-elevated text-[10px] text-muted">
                                null
                              </span>
                            ) : typeof cell === 'boolean' ? (
                              <span
                                className="font-semibold"
                                style={{
                                  color: cell ? 'var(--accent-run)' : 'var(--text-secondary)',
                                }}
                              >
                                {cell ? 'True' : 'False'}
                              </span>
                            ) : (
                              <span
                                style={{
                                  color: isMut ? 'var(--accent-warn)' : 'var(--text-primary)',
                                }}
                              >
                                {formatCellValue(cell)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </ZoomableSurface>
    </div>
  );
});

type DataLens = NdViewMode | 'schema';

function DataSchema({ value, name }: { value: DataFrameValue | NdArrayValue; name: string }) {
  const locale = useWorkbenchStore(s => s.locale);
  const shape = value.kind === 'dataframe' ? [value.totalRows, value.totalCols] : value.shape;
  const partial = value.kind === 'dataframe'
    ? value.truncatedRows || value.truncatedCols : value.truncated;
  const fields = value.kind === 'dataframe'
    ? value.columns.map((column, i) => ({
        column, dtype: value.dtypes[i],
        nulls: value.colStats?.[i]?.nullCount ?? value.rows.filter(row => row[i] === null).length,
      }))
    : [{
        column: name, dtype: value.dtype,
        nulls: value.nanCount ?? (value.slices ?? [value.values])
          .reduce((n, slice) => n + slice.filter(cell => cell === null).length, 0),
      }];
  return (
    <div className="flex-1 min-h-0 overflow-auto p-3 text-xs text-primary">
      <p className="mb-3 font-mono">{name} · shape ({shape.join(', ')}{shape.length === 1 ? ',' : ''})</p>
      {partial && <p className="mb-2 text-secondary">{t(locale, 'viz.sampleCounts')}</p>}
      <table className="w-full text-left tabular-nums" aria-label={t(locale, 'viz.schema')}>
        <thead className="bg-elevated text-secondary">
          <tr>
            <th className="p-2">{t(locale, 'viz.field')}</th>
            <th className="p-2">dtype</th>
            <th className="p-2 text-right">{t(locale, 'viz.nulls')}</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {fields.map(({ column, dtype, nulls }, i) => (
            <tr key={i} className="border-b border-subtle">
              <th scope="row" className="p-2 font-medium">{column}</th>
              <td className="p-2">{dtype}</td>
              <td className="p-2 text-right">{nulls}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface DataFrameVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function DataFrameVisualizer({
  viewId,
  varName,
  options,
  isMaximized = false,
}: DataFrameVisualizerProps) {
  const [selection, select] = useState<{ name: string; lens: DataLens }>();
  const shared = useWorkbenchSelection();
  const key = String(options?.structureId ?? viewId);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const prevResolved = useMemo(
    () => (stepIndex > 0 ? resolveStepState(trace, stepIndex - 1) : null),
    [trace, stepIndex]
  );

  const curVid = resolved?.activeVarVids[varName];
  const curVal = curVid !== undefined && trace ? trace.valuePool[curVid] : undefined;

  if (!trace || !resolved || !curVal) {
    return (
      <div
        className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
          isMaximized ? 'rounded-lg border border-subtle' : ''
        }`}
      >
        <PanelHeader
          title={`${t(locale, 'viz.dataframeTitle')} · ${varName}`}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div className="viz-dot-grid flex-1 flex items-center justify-center text-xs text-muted">
          {t(locale, 'viz.stagePlaceholder')}
        </div>
      </div>
    );
  }

  if (curVal.kind !== 'ndarray' && curVal.kind !== 'dataframe') return null;
  const lenses: DataLens[] = ['plain', 'schema'];
  if (curVal.kind === 'ndarray') {
    const numeric = typeof curVal.min === 'number' && typeof curVal.max === 'number';
    if (numeric || curVal.dtype === 'bool' || /^(u?int|float)/.test(curVal.dtype)) lenses.unshift('heat');
    if (numeric && curVal.sampleRows === 1 && curVal.sampleCols > 1) lenses.push('bars');
  }
  const external = lenses.find(lens => lens === options?.lens);
  const chosen = shared ? shared.prefs[key]?.primaryLens : selection?.name === varName ? selection.lens : undefined;
  const active = external ?? lenses.find(lens => lens === chosen) ?? lenses[0];
  const labels = { plain: 'viz.ndModePlain', heat: 'viz.ndModeHeat', bars: 'viz.ndModeBars', schema: 'viz.schema' };
  const prevVid = prevResolved?.activeVarVids[varName];
  const prevRaw = prevVid !== undefined ? trace.valuePool[prevVid] : undefined;
  return (
    <div className="h-full min-h-0 flex flex-col bg-panel" data-data-lens={active}>
      {!external && (
        <div role="group" aria-label={t(locale, 'viz.lenses')}
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-subtle p-1">
          {lenses.map(lens => (
            <button type="button" key={lens} aria-pressed={active === lens}
              onClick={() => shared
                ? shared.changePrefs(key, { primaryLens: lens, secondaryLens: 'schema', splitEnabled: false })
                : select({ name: varName, lens })}
              className="shrink-0 rounded px-2 py-1 text-[11px] font-medium text-secondary hover:text-primary aria-pressed:bg-control aria-pressed:text-primary">
              {t(locale, labels[lens])}
            </button>
          ))}
        </div>
      )}
      {active === 'schema' ? (
        <>
          <PanelHeader title={curVal.typeName} isMaximized={isMaximized}
            onToggleMaximize={() => toggleMaximize(viewId)} />
          <DataSchema value={curVal} name={varName} />
        </>
      ) : curVal.kind === 'ndarray' ? (
        <NdArrayCanvasView viewId={viewId} varName={varName} isMaximized={isMaximized} viewMode={active} />
      ) : (
        <DataFrameTableView viewId={viewId} varName={varName} val={curVal}
          prevVal={prevRaw?.kind === 'dataframe' ? prevRaw : null} isMaximized={isMaximized} />
      )}
    </div>
  );
});
