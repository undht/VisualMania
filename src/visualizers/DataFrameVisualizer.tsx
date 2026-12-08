import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { DataFrameValue, NdArrayValue, TracePayload } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';
import { ZoomControls, ZoomableSurface } from './ZoomControls';
import { useZoomPan } from './useZoomPan';

const CELL_W = 54;
const CELL_H = 34;
const GAP = 3;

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
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || '#222226',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
    textMuted: styles.getPropertyValue('--text-muted').trim() || '#71717A',
  };
}

function heatFillForRatio(ratio: number, isDark: boolean): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const alpha = isDark ? 0.1 + clamped * 0.42 : 0.08 + clamped * 0.34;
  return `rgba(59, 130, 246, ${alpha.toFixed(3)})`;
}

interface NdFrame {
  val: NdArrayValue;
  prevVal: NdArrayValue | null;
  mutatedCells: Set<number>;
}

function computeNdFrame(
  trace: TracePayload | null,
  stepIndex: number,
  varName: string
): NdFrame | null {
  if (!trace) return null;
  const resolved = resolveStepState(trace, stepIndex);
  if (!resolved) return null;
  const curVid = resolved.activeVarVids[varName];
  const cur = curVid !== undefined ? trace.valuePool[curVid] : undefined;
  if (!cur || cur.kind !== 'ndarray') return null;

  let prevVal: NdArrayValue | null = null;
  if (stepIndex > 0) {
    const prevResolved = resolveStepState(trace, stepIndex - 1);
    const prevVid = prevResolved?.activeVarVids[varName];
    const pv = prevVid !== undefined ? trace.valuePool[prevVid] : undefined;
    if (pv?.kind === 'ndarray') prevVal = pv;
  }

  const mutatedCells = new Set<number>();
  if (
    prevVal &&
    prevVal.sampleRows === cur.sampleRows &&
    prevVal.sampleCols === cur.sampleCols
  ) {
    const len = Math.min(cur.values.length, prevVal.values.length);
    for (let i = 0; i < len; i++) {
      if (cur.values[i] !== prevVal.values[i]) mutatedCells.add(i);
    }
  }
  return { val: cur, prevVal, mutatedCells };
}

function buildNdArraySvg(frame: NdFrame | null, isDark: boolean): string {
  const pal = readPalette();
  if (!frame || frame.val.sampleRows === 0 || frame.val.sampleCols === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160"><rect width="100%" height="100%" fill="${pal.bgStage}"/></svg>`;
  }
  const { sampleRows, sampleCols, values, min, max } = frame.val;
  const padX = 28;
  const padY = 22;
  const w = padX + sampleCols * (CELL_W + GAP) + 12;
  const h = padY + sampleRows * (CELL_H + GAP) + 12;
  const span =
    typeof min === 'number' && typeof max === 'number' && max > min ? max - min : 1;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];

  for (let c = 0; c < sampleCols; c++) {
    parts.push(
      `<text x="${padX + c * (CELL_W + GAP) + CELL_W / 2}" y="14" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="9.5" fill="${pal.textMuted}">${c}</text>`
    );
  }
  for (let r = 0; r < sampleRows; r++) {
    parts.push(
      `<text x="14" y="${padY + r * (CELL_H + GAP) + CELL_H / 2 + 3}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="9.5" fill="${pal.textMuted}">${r}</text>`
    );
    for (let c = 0; c < sampleCols; c++) {
      const idx = r * sampleCols + c;
      const cell = values[idx];
      const x = padX + c * (CELL_W + GAP);
      const y = padY + r * (CELL_H + GAP);
      const isMut = frame.mutatedCells.has(idx);
      const fill =
        cell === null
          ? pal.bgElevated
          : typeof cell === 'number' && typeof min === 'number'
          ? heatFillForRatio((cell - min) / span, isDark)
          : pal.bgPanel;
      const stroke = isMut ? '#F67070' : pal.borderSubtle;
      const textFill = cell === null ? pal.textMuted : isMut ? '#F67070' : pal.textPrimary;
      parts.push(
        `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="${isMut ? 2 : 1}"/>`,
        `<text x="${x + CELL_W / 2}" y="${y + CELL_H / 2 + 4}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="${textFill}">${escapeXml(formatCellValue(cell))}</text>`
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
}: {
  viewId: string;
  varName: string;
  isMaximized: boolean;
}) {
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [metaText, setMetaText] = useState('');
  const [statsBar, setStatsBar] = useState<string>('');
  const [sliceNote, setSliceNote] = useState<string | null>(null);
  const metaRef = useRef('');
  const statsRef = useRef('');
  const sliceRef = useRef<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<NdFrame | null>(null);
  const drawRef = useRef<() => void>(() => {});
  const scheduleDrawRef = useRef<() => void>(() => {});
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, resetView } = useZoomPan({
    minScale: 0.25,
    maxScale: 6,
    onTransform: useCallback(() => scheduleDrawRef.current(), []),
    resetKey: varName,
  });

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const container = viewportElRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeNdFrame(st.trace, st.stepIndex, varName);
    lastFrameRef.current = frame;

    const nextMeta = frame
      ? `${frame.val.shape.join('×')} · ${frame.val.dtype}`
      : '';
    if (nextMeta !== metaRef.current) {
      metaRef.current = nextMeta;
      setMetaText(nextMeta);
    }

    const nextStats =
      frame && typeof frame.val.min === 'number' && typeof frame.val.max === 'number'
        ? `min=${formatCellValue(frame.val.min)}  max=${formatCellValue(frame.val.max)}${
            typeof frame.val.mean === 'number' ? `  mean=${formatCellValue(frame.val.mean)}` : ''
          }${frame.val.nanCount ? `  NaN=${frame.val.nanCount}` : ''}`
        : '';
    if (nextStats !== statsRef.current) {
      statsRef.current = nextStats;
      setStatsBar(nextStats);
    }

    const nextSlice =
      frame && frame.val.shape.length >= 3
        ? t(localeRef.current, 'viz.tensorSlice', {
            slice: `[${Array(frame.val.shape.length - 2).fill('0').join(', ')}, :, :]`,
          })
        : frame?.val.truncated
        ? t(localeRef.current, 'viz.partialView')
        : null;
    if (nextSlice !== sliceRef.current) {
      sliceRef.current = nextSlice;
      setSliceNote(nextSlice);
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

    if (!frame || frame.val.sampleRows === 0 || frame.val.sampleCols === 0) return;

    const { sampleRows, sampleCols, values, min, max } = frame.val;
    const padX = 28;
    const padY = 22;
    const logicalW = padX + sampleCols * (CELL_W + GAP) + 10;
    const logicalH = padY + sampleRows * (CELL_H + GAP) + 10;
    const fitScale = Math.min(1.15, (cssW - 16) / logicalW, (cssH - 16) / logicalH);
    const baseOffX = Math.max(8, (cssW - logicalW * fitScale) / 2);
    const baseOffY = Math.max(8, (cssH - logicalH * fitScale) / 2);

    const cam = getState();
    const effectiveCellW = CELL_W * fitScale * cam.scale;
    const span =
      typeof min === 'number' && typeof max === 'number' && max > min ? max - min : 1;
    const isDark = themeRef.current === 'dark';

    ctx.save();
    ctx.translate(cam.tx, cam.ty);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(baseOffX, baseOffY);
    ctx.scale(fitScale, fitScale);

    ctx.font = '500 9.5px "Inter", system-ui, sans-serif';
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
        if (cell === null) {
          ctx.fillStyle = pal.bgElevated;
        } else if (typeof cell === 'number' && typeof min === 'number') {
          ctx.fillStyle = heatFillForRatio((cell - min) / span, isDark);
        } else {
          ctx.fillStyle = pal.bgPanel;
        }
        ctx.fill();
        ctx.strokeStyle = isMut ? '#F67070' : pal.borderSubtle;
        ctx.lineWidth = isMut ? 2 : 1;
        ctx.stroke();

        if (effectiveCellW >= 24) {
          ctx.font = '600 11px "Inter", system-ui, sans-serif';
          ctx.fillStyle = cell === null ? pal.textMuted : isMut ? '#F67070' : pal.textPrimary;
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
        () => buildNdArraySvg(lastFrameRef.current, themeRef.current === 'dark'),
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
  }, [varName, theme, locale, viewportElRef]);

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
            {sliceNote && (
              <span className="px-1.5 py-0.5 rounded bg-control text-[10.5px] font-medium text-secondary">
                {sliceNote}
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

      {statsBar && (
        <div className="h-7 shrink-0 px-3 bg-elevated/50 border-b border-subtle flex items-center text-[11px] font-medium text-secondary tabular-nums whitespace-pre">
          {statsBar}
        </div>
      )}

      <div
        ref={viewportRef}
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
    return val.columns.map((_, cIdx) => {
      let min = Infinity;
      let sum = 0;
      let numCount = 0;
      let nulls = 0;
      for (let r = 0; r < val.rows.length; r++) {
        const cell = val.rows[r]?.[cIdx];
        if (cell === null || cell === undefined) {
          nulls++;
        } else if (typeof cell === 'number' && Number.isFinite(cell)) {
          if (cell < min) min = cell;
          sum += cell;
          numCount++;
        }
      }
      return {
        hasNum: numCount > 0,
        min: numCount > 0 ? min : null,
        mean: numCount > 0 ? sum / numCount : null,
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
          <ZoomControls
            locale={locale}
            zoomLabelRef={zoomLabelRef}
            onZoomOut={() => zoomBy(1 / 1.25)}
            onZoomIn={() => zoomBy(1.25)}
            onReset={resetView}
          />
        }
      />

      {(val.truncatedRows || val.truncatedCols) && (
        <div className="h-7 shrink-0 px-3 bg-elevated/60 border-b border-subtle flex items-center text-[11px] font-medium text-secondary">
          {t(locale, 'viz.dfTruncated', {
            shownRows: val.rows.length,
            totalRows: val.totalRows,
            shownCols: val.columns.length,
            totalCols: val.totalCols,
          })}
        </div>
      )}

      <ZoomableSurface viewportRef={viewportRef} contentRef={contentRef} className="p-3">
        <div className="inline-block min-w-full align-top rounded-md border border-subtle bg-panel overflow-hidden">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-elevated border-b border-subtle">
                <th className="sticky top-0 left-0 z-10 px-2.5 py-1.5 text-left font-semibold text-muted bg-elevated border-r border-subtle">
                  idx
                </th>
                {val.columns.map((col, cIdx) => {
                  const isNewCol = prevVal !== null && !prevColIdxByName.has(col);
                  return (
                    <th
                      key={`${col}_${cIdx}`}
                      className="sticky top-0 px-2.5 py-1.5 text-left font-semibold text-primary border-r border-subtle last:border-r-0"
                      style={
                        isNewCol
                          ? { backgroundColor: 'rgba(59, 130, 246, 0.14)' }
                          : undefined
                      }
                    >
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span>{col}</span>
                        <span className="px-1 py-0.2 rounded bg-stage text-[10px] font-medium text-muted">
                          {val.dtypes[cIdx] ?? ''}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
              <tr className="bg-stage/70 border-b border-subtle text-[10px] text-muted">
                <td className="px-2.5 py-1 font-medium border-r border-subtle">
                  {t(locale, 'viz.dfSummary')}
                </td>
                {colSummaries.map((sm, cIdx) => (
                  <td key={cIdx} className="px-2.5 py-1 border-r border-subtle last:border-r-0 whitespace-nowrap">
                    {sm.hasNum
                      ? `min ${formatCellValue(sm.min)} · μ ${formatCellValue(sm.mean)}`
                      : '—'}
                    {sm.nulls > 0 ? ` · ${sm.nulls} null` : ''}
                  </td>
                ))}
              </tr>
            </thead>
            <tbody>
              {val.rows.map((row, rIdx) => {
                const idxLabel = val.indexLabels[rIdx] ?? String(rIdx);
                const prevR = prevRowIdxByLabel.get(idxLabel);
                const isNewRow = prevVal !== null && prevR === undefined;
                return (
                  <tr
                    key={`${idxLabel}_${rIdx}`}
                    className="border-b border-subtle last:border-b-0"
                    style={
                      isNewRow
                        ? { backgroundColor: 'rgba(59, 130, 246, 0.08)' }
                        : undefined
                    }
                  >
                    <td className="px-2.5 py-1.5 font-semibold text-secondary bg-elevated/40 border-r border-subtle whitespace-nowrap">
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
                        prevVal !== null &&
                        prevR !== undefined &&
                        prevC !== undefined &&
                        prevCell !== cell;
                      const isNull = cell === null || cell === undefined;
                      return (
                        <td
                          key={cIdx}
                          className="px-2.5 py-1.5 border-r border-subtle last:border-r-0 whitespace-nowrap"
                          style={
                            isMut
                              ? {
                                  backgroundColor: 'rgba(234, 179, 8, 0.14)',
                                  boxShadow: 'inset 0 0 0 1px #EAB308',
                                }
                              : undefined
                          }
                        >
                          {isNull ? (
                            <span className="px-1.5 py-0.5 rounded bg-elevated text-[10.5px] font-medium text-muted">
                              null
                            </span>
                          ) : (
                            <span
                              className="font-medium"
                              style={{ color: isMut ? '#EAB308' : 'var(--text-primary)' }}
                            >
                              {formatCellValue(cell)}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ZoomableSurface>
    </div>
  );
});

export interface DataFrameVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function DataFrameVisualizer({
  viewId,
  varName,
  isMaximized = false,
}: DataFrameVisualizerProps) {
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

  if (curVal.kind === 'ndarray') {
    return (
      <NdArrayCanvasView viewId={viewId} varName={varName} isMaximized={isMaximized} />
    );
  }

  if (curVal.kind === 'dataframe') {
    const prevVid = prevResolved?.activeVarVids[varName];
    const prevRaw = prevVid !== undefined ? trace.valuePool[prevVid] : undefined;
    const prevVal = prevRaw?.kind === 'dataframe' ? prevRaw : null;
    return (
      <DataFrameTableView
        viewId={viewId}
        varName={varName}
        val={curVal}
        prevVal={prevVal}
        isMaximized={isMaximized}
      />
    );
  }

  return null;
});
