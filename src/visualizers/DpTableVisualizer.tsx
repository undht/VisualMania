import React, { useId, useMemo, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import { analyzeDpTableState, type DpCellCoord } from './structures/algorithmAnalyzers';
import { ZoomControls } from './ZoomControls';
import { createSvgViewBoxMapper, useZoomPan } from './useZoomPan';

const CELL_W = 54;
const CELL_H = 34;
const GAP = 5;
const ROW_LABEL_W = 62;
const COL_LABEL_H = 22;

function cellRect(r: number, c: number) {
  const x = ROW_LABEL_W + GAP + c * (CELL_W + GAP);
  const y = COL_LABEL_H + GAP + r * (CELL_H + GAP);
  return { x, y, cx: x + CELL_W / 2, cy: y + CELL_H / 2 };
}

/** Clips line from p1 to p2 so it stops at the border of target cell [rect] without crossing its center text. */
function clipArrowToCellBorder(
  from: DpCellCoord,
  to: DpCellCoord
): { x1: number; y1: number; x2: number; y2: number } {
  const p1 = cellRect(from.r, from.c);
  const p2 = cellRect(to.r, to.c);
  const dx = p2.cx - p1.cx;
  const dy = p2.cy - p1.cy;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    return { x1: p1.cx, y1: p1.cy, x2: p2.cx, y2: p2.cy };
  }
  const padX = CELL_W / 2 + 2;
  const padY = CELL_H / 2 + 2;
  const tEdge1 = Math.min(
    Math.abs(dx) > 1e-6 ? padX / Math.abs(dx) : Infinity,
    Math.abs(dy) > 1e-6 ? padY / Math.abs(dy) : Infinity
  );
  const tEdge2 = Math.min(
    Math.abs(dx) > 1e-6 ? padX / Math.abs(dx) : Infinity,
    Math.abs(dy) > 1e-6 ? padY / Math.abs(dy) : Infinity
  );
  const s1 = Math.min(0.42, tEdge1);
  const s2 = Math.min(0.42, tEdge2);
  return {
    x1: p1.cx + dx * s1,
    y1: p1.cy + dy * s1,
    x2: p2.cx - dx * s2,
    y2: p2.cy - dy * s2,
  };
}

function heatFill(val: number, minVal: number, maxVal: number): string {
  if (val >= 1e8 || val <= -1e8) return 'rgba(100, 116, 139, 0.14)';
  const span = maxVal - minVal;
  const ratio = span > 0 ? Math.max(0, Math.min(1, (val - minVal) / span)) : 0.5;
  const alpha = (0.12 + ratio * 0.52).toFixed(2);
  return `rgba(56, 189, 248, ${alpha})`;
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
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const [showOptimal, setShowOptimal] = useState(false);

  const analysis = useMemo(() => {
    if (!trace) return null;
    return analyzeDpTableState(trace, stepIndex, varName, options, showOptimal);
  }, [trace, stepIndex, varName, options, showOptimal]);

  const structureKey =
    typeof options.structureId === 'string' ? options.structureId : viewId;

  const lenses = useMemo<LensDefinition[]>(() => {
    const base: LensDefinition[] = [
      { id: 'table', labelKey: 'viz.lensTable', fallbackLabel: 'Table' },
      { id: 'heatmap', labelKey: 'viz.lensHeatmap', fallbackLabel: 'Heatmap' },
    ];
    if (analysis?.isIntervalDp) {
      base.push({ id: 'intervals', labelKey: 'viz.lensIntervals', fallbackLabel: 'Intervals' });
    }
    return base;
  }, [analysis?.isIntervalDp]);

  const lensIds = useMemo(() => lenses.map((l) => l.id), [lenses]);
  const defaultPrimary = options.mode === 'heatmap' ? 'heatmap' : 'table';

  const {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  } = useStructureLens(structureKey, lensIds, defaultPrimary, 'heatmap');

  const { hoveredEntity, setHoveredEntity, clearHover, isHoveredMatch } = useHoverEntity();

  const svgW = analysis
    ? Math.max(260, ROW_LABEL_W + GAP + analysis.maxCols * (CELL_W + GAP) + 16)
    : 320;
  const svgH = analysis
    ? Math.max(150, COL_LABEL_H + GAP + analysis.numRows * (CELL_H + GAP) + 16)
    : 180;

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const viewBoxRef = useRef({ width: svgW, height: svgH });
  viewBoxRef.current = { width: svgW, height: svgH };

  const { viewportRef, zoomLabelRef, getState, zoomBy, fitToBounds, resetView } = useZoomPan({
    minScale: 0.25,
    maxScale: 5,
    mapPoint: useMemo(() => createSvgViewBoxMapper(() => viewBoxRef.current, 'min'), []),
    onTransform: (s) => {
      transformGroupRef.current?.setAttribute(
        'transform',
        `translate(${s.tx}, ${s.ty}) scale(${s.scale})`
      );
    },
    resetKey: varName,
  });

  const renderGridSvg = (heatmap: boolean) => {
    if (!analysis) return null;
    const cam = getState();
    const readArrowId = `dp-read-${uid}-${heatmap ? 'h' : 't'}`;
    const optArrowId = `dp-opt-${uid}-${heatmap ? 'h' : 't'}`;
    const srcSet = new Set(analysis.sourceReads.map((s) => `${s.r},${s.c}`));
    const hoveredCoord =
      hoveredEntity?.structureId === structureKey && hoveredEntity.indices?.length === 2
        ? (hoveredEntity.indices as [number, number])
        : null;

    return (
      <div
        ref={heatmap ? undefined : viewportRef}
        className="viz-dot-grid flex-1 min-h-0 overflow-auto touch-none cursor-grab active:cursor-grabbing"
      >
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMin meet"
          className="block select-none font-mono"
        >
          <defs>
            <marker
              id={readArrowId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
            </marker>
            <marker
              id={optArrowId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
            </marker>
          </defs>

          <g
            ref={heatmap ? undefined : transformGroupRef}
            transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}
          >
            {/* Column labels */}
            {analysis.colLabels.map((lbl, c) => {
              const rc = cellRect(0, c);
              const hl =
                analysis.activeWrite?.c === c ||
                hoveredCoord?.[1] === c;
              return (
                <text
                  key={`c-${c}`}
                  x={rc.cx}
                  y={15}
                  textAnchor="middle"
                  fontSize={10}
                  fill={hl ? '#38bdf8' : 'var(--text-muted)'}
                >
                  [{lbl}]
                </text>
              );
            })}

            {/* Row labels and cells */}
            {analysis.matrix.map((row, r) => {
              const firstRc = cellRect(r, 0);
              const rowHl =
                analysis.activeWrite?.r === r ||
                hoveredCoord?.[0] === r;
              return (
                <g key={`r-${r}`}>
                  <text
                    x={ROW_LABEL_W - 6}
                    y={firstRc.cy + 4}
                    textAnchor="end"
                    fontSize={10}
                    fill={rowHl ? '#38bdf8' : 'var(--text-muted)'}
                  >
                    {analysis.rowLabels[r]}
                  </text>
                  {row.map((numVal, c) => {
                    const key = `${r},${c}`;
                    const rc = cellRect(r, c);
                    const isWrite =
                      analysis.activeWrite?.r === r && analysis.activeWrite?.c === c;
                    const isRead = srcSet.has(key);
                    const isOpt = analysis.optimalSet.has(key);
                    const isHov = isHoveredMatch(structureKey, [r, c]);

                    let fill = heatmap
                      ? heatFill(numVal, analysis.minVal, analysis.maxVal)
                      : 'var(--bg-elevated)';
                    let stroke = 'var(--border-subtle)';
                    let textFill = 'var(--text-primary)';
                    let strokeW = 1;

                    if (isWrite) {
                      fill = 'rgba(245, 158, 11, 0.22)';
                      stroke = '#f59e0b';
                      textFill = '#fde68a';
                      strokeW = 1.8;
                    } else if (isRead) {
                      fill = 'rgba(56, 189, 248, 0.20)';
                      stroke = '#38bdf8';
                      textFill = '#bae6fd';
                      strokeW = 1.6;
                    } else if (isOpt) {
                      fill = 'rgba(16, 185, 129, 0.16)';
                      stroke = '#10b981';
                      textFill = '#a7f3d0';
                      strokeW = 1.6;
                    }

                    const displayText = analysis.rawMatrix[r]?.[c] ?? String(numVal);
                    const clipped =
                      displayText.length > 7 ? `${displayText.slice(0, 6)}…` : displayText;

                    return (
                      <g
                        key={key}
                        data-dp-cell={key}
                        data-linked-hover={isHov || undefined}
                        onMouseEnter={() =>
                          setHoveredEntity({
                            structureId: structureKey,
                            indices: [r, c],
                            range: analysis.isIntervalDp && r <= c ? [r, c] : undefined,
                          })
                        }
                        onMouseLeave={clearHover}
                        style={{ cursor: 'pointer' }}
                      >
                        <title>{`dp[${r}][${c}] = ${displayText}`}</title>
                        <rect
                          x={rc.x}
                          y={rc.y}
                          width={CELL_W}
                          height={CELL_H}
                          rx={4}
                          fill={fill}
                          stroke={isHov ? '#38bdf8' : stroke}
                          strokeWidth={isHov ? 2 : strokeW}
                        />
                        <text
                          x={rc.cx}
                          y={rc.cy + 4}
                          textAnchor="middle"
                          fontSize={11}
                          fontWeight={isWrite || isRead ? 700 : 500}
                          fill={textFill}
                        >
                          {clipped}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* Border-anchored dependency arrows: source reads -> active write */}
            {!heatmap &&
              analysis.activeWrite &&
              analysis.sourceReads.map((src, idx) => {
                if (src.r === analysis.activeWrite!.r && src.c === analysis.activeWrite!.c) {
                  return null;
                }
                const { x1, y1, x2, y2 } = clipArrowToCellBorder(src, analysis.activeWrite!);
                return (
                  <line
                    key={`dep-${idx}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#38bdf8"
                    strokeWidth={1.6}
                    markerEnd={`url(#${readArrowId})`}
                    pointerEvents="none"
                  />
                );
              })}

            {/* Optimal backtracking arrows */}
            {analysis.optimalEdges.map((ed, idx) => {
              const { x1, y1, x2, y2 } = clipArrowToCellBorder(ed.from, ed.to);
              return (
                <line
                  key={`opt-${idx}`}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#10b981"
                  strokeWidth={1.7}
                  markerEnd={`url(#${optArrowId})`}
                  pointerEvents="none"
                />
              );
            })}
          </g>
        </svg>
      </div>
    );
  };

  const renderIntervalsLens = () => {
    if (!analysis) return null;
    const n = analysis.numRows;
    const colW = Math.max(28, Math.min(46, Math.floor(440 / Math.max(1, n))));
    const padL = 44;
    const items: Array<{ l: number; r: number; val: string; role: 'write' | 'read' | 'idle' }> = [];
    const readSet = new Set(analysis.sourceReads.map((s) => `${s.r},${s.c}`));
    for (let len = n; len >= 1 && items.length < 18; len--) {
      for (let l = 0; l + len - 1 < n && items.length < 18; l++) {
        const r = l + len - 1;
        const isW = analysis.activeWrite?.r === l && analysis.activeWrite?.c === r;
        const isR = readSet.has(`${l},${r}`);
        if (isW || isR || (analysis.matrix[l]?.[r] ?? 0) !== 0) {
          items.push({
            l,
            r,
            val: analysis.rawMatrix[l]?.[r] ?? '0',
            role: isW ? 'write' : isR ? 'read' : 'idle',
          });
        }
      }
    }
    const barSvgW = padL + n * colW + 16;
    const barSvgH = Math.max(160, 40 + items.length * 24 + 12);

    return (
      <div className="viz-dot-grid p-3 overflow-auto flex-1 min-h-0">
        <svg
          width={barSvgW}
          height={barSvgH}
          viewBox={`0 0 ${barSvgW} ${barSvgH}`}
          className="block max-w-full h-auto font-mono select-none"
        >
          {Array.from({ length: n }, (_, i) => (
            <text
              key={i}
              x={padL + i * colW + colW / 2}
              y={16}
              textAnchor="middle"
              fontSize={10}
              fill="var(--text-muted)"
            >
              {i}
            </text>
          ))}
          {items.map((it, idx) => {
            const y = 26 + idx * 24;
            const x = padL + it.l * colW + 2;
            const w = Math.max(colW - 4, (it.r - it.l + 1) * colW - 4);
            const hovered = isHoveredMatch(structureKey, [it.l, it.r]);
            const stroke =
              it.role === 'write' ? '#f59e0b' : it.role === 'read' ? '#38bdf8' : '#64748b';
            const fill =
              it.role === 'write'
                ? 'rgba(245,158,11,0.22)'
                : it.role === 'read'
                ? 'rgba(56,189,248,0.2)'
                : 'var(--bg-elevated)';
            return (
              <g
                key={`${it.l}-${it.r}`}
                onMouseEnter={() =>
                  setHoveredEntity({
                    structureId: structureKey,
                    indices: [it.l, it.r],
                    range: [it.l, it.r],
                  })
                }
                onMouseLeave={clearHover}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={18}
                  rx={3}
                  fill={fill}
                  stroke={hovered ? '#38bdf8' : stroke}
                  strokeWidth={hovered || it.role !== 'idle' ? 1.6 : 1}
                />
                <text
                  x={x + w / 2}
                  y={y + 12}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="var(--text-primary)"
                >
                  [{it.l},{it.r}]={it.val}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const renderLensBody = (id: string) => {
    if (id === 'heatmap') return renderGridSvg(true);
    if (id === 'intervals') return renderIntervalsLens();
    return renderGridSvg(false);
  };

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.dpTitle')} · ${varName}`}
        meta={analysis ? `${analysis.numRows}×${analysis.maxCols}` : '0×0'}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-1 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <LensToolbar
          locale={locale}
          lenses={lenses}
          activeLensId={primaryLens}
          onSelectLens={setPrimaryLens}
          canSplit={canSplit}
          splitEnabled={splitEnabled}
          secondaryLensId={secondaryLens}
          onToggleSplit={toggleSplit}
          onSelectSecondaryLens={setSecondaryLens}
          extraActionsSlot={
            <button
              type="button"
              onClick={() => setShowOptimal((s) => !s)}
              className={`h-6 px-2 rounded border text-[11px] font-medium transition-colors duration-100 ${
                showOptimal
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'border-subtle text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              {t(locale, 'viz.optimalPath')}
            </button>
          }
        />
        <ZoomControls
          locale={locale}
          zoomLabelRef={zoomLabelRef}
          onZoomOut={() => zoomBy(1 / 1.25)}
          onZoomIn={() => zoomBy(1.25)}
          onFit={() => fitToBounds(svgW, svgH)}
          onReset={resetView}
        />
      </div>

      {!analysis ? (
        <div className="viz-dot-grid flex-1 flex items-center justify-center p-3 text-xs text-muted">
          {t(locale, 'viz.stagePlaceholder')}
        </div>
      ) : splitEnabled ? (
        <div className="flex-1 min-h-0 grid grid-cols-2 divide-x divide-subtle overflow-hidden">
          <div className="min-w-0 min-h-0 flex flex-col overflow-hidden">
            {renderLensBody(primaryLens)}
          </div>
          <div className="min-w-0 min-h-0 flex flex-col overflow-hidden">
            {renderLensBody(secondaryLens)}
          </div>
        </div>
      ) : (
        renderLensBody(primaryLens)
      )}
    </div>
  );
});
