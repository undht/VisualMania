import React, { useCallback, useId, useMemo, useRef } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import {
  analyzeSegTreeState,
  type SegNodeInfo,
  type SegNodeState,
} from './structures/segTreeAnalyzer';
import { ZoomControls } from './ZoomControls';
import { buildVerticalTreeEdgePath } from './treeEdgePath';
import { createSvgViewBoxMapper, useZoomPan } from './useZoomPan';

const MAX_SEG_N = 64;
const MAX_FENWICK_N = 128;

const SEG_LENSES: readonly LensDefinition[] = [
  { id: 'tree', labelKey: 'viz.lensTree', fallbackLabel: 'Tree' },
  { id: 'array', labelKey: 'viz.lensArray', fallbackLabel: 'Array' },
  { id: 'intervals', labelKey: 'viz.lensIntervals', fallbackLabel: 'Intervals' },
];

const STATE_PALETTE: Record<
  SegNodeState,
  { fill: string; stroke: string; text: string; badgeBg: string }
> = {
  // Use theme tokens for text so state labels stay readable in both dark and light themes.
  updated: {
    fill: 'rgba(245, 158, 11, 0.20)',
    stroke: '#f59e0b',
    text: 'var(--text-primary)',
    badgeBg: 'rgba(245, 158, 11, 0.25)',
  },
  returned: {
    fill: 'rgba(16, 185, 129, 0.20)',
    stroke: '#10b981',
    text: 'var(--text-primary)',
    badgeBg: 'rgba(16, 185, 129, 0.25)',
  },
  total_overlap: {
    fill: 'rgba(16, 185, 129, 0.18)',
    stroke: '#10b981',
    text: 'var(--text-primary)',
    badgeBg: 'rgba(16, 185, 129, 0.25)',
  },
  visiting: {
    fill: 'rgba(56, 189, 248, 0.22)',
    stroke: '#38bdf8',
    text: 'var(--text-primary)',
    badgeBg: 'rgba(56, 189, 248, 0.28)',
  },
  partial_overlap: {
    fill: 'rgba(56, 189, 248, 0.14)',
    stroke: '#38bdf8',
    text: 'var(--text-primary)',
    badgeBg: 'rgba(56, 189, 248, 0.22)',
  },
  out_of_range: {
    fill: 'rgba(239, 68, 68, 0.12)',
    stroke: '#ef4444',
    text: 'var(--text-primary)',
    badgeBg: 'rgba(239, 68, 68, 0.18)',
  },
  idle: {
    fill: 'var(--bg-elevated)',
    stroke: 'var(--border-subtle)',
    text: 'var(--text-primary)',
    badgeBg: 'var(--bg-canvas)',
  },
};

function formatRangeBadge(node: SegNodeInfo): string {
  if (node.isContiguous) {
    return node.l === node.r ? `[${node.l}]` : `[${node.l},${node.r}]`;
  }
  const preview = node.coveredLeaves.slice(0, 4).join(',');
  return `{${preview}${node.coveredLeaves.length > 4 ? ',…' : ''}}`;
}

function truncateText(text: string, maxLen = 10): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

const FenwickRow = React.memo(function FenwickRow({
  idx,
  n,
  val,
  lowbit,
  isActive,
  isMutated,
  isNextJump,
  direction,
}: {
  idx: number;
  n: number;
  val: string;
  lowbit: number;
  isActive: boolean;
  isMutated: boolean;
  isNextJump: boolean;
  direction: 'up' | 'down' | null;
}) {
  const start = idx - lowbit + 1;
  const leftPct = n > 0 ? ((start - 1) / n) * 100 : 0;
  const widthPct = n > 0 ? (lowbit / n) * 100 : 100;

  let barColor = 'var(--border-active)';
  let bg = 'var(--bg-elevated)';
  if (isMutated) {
    barColor = '#f59e0b';
    bg = 'rgba(245, 158, 11, 0.22)';
  } else if (isActive) {
    barColor = '#38bdf8';
    bg = 'rgba(56, 189, 248, 0.22)';
  } else if (isNextJump) {
    barColor = '#10b981';
    bg = 'rgba(16, 185, 129, 0.18)';
  }

  return (
    <div className="flex items-center gap-2 h-7 text-xs font-mono tabular-nums">
      <span
        className="w-9 text-right shrink-0 font-semibold"
        style={{
          color: isMutated
            ? '#f59e0b'
            : isActive
            ? '#38bdf8'
            : isNextJump
            ? '#10b981'
            : 'var(--text-secondary)',
        }}
      >
        [{idx}]
      </span>
      <span className="w-14 text-muted text-[10px] shrink-0">
        lb={lowbit}
      </span>
      <div className="flex-1 h-5 bg-canvas border border-subtle relative rounded-sm overflow-hidden">
        <div
          className="h-full flex items-center justify-center text-[11px] font-semibold text-primary transition-colors duration-100 truncate px-1"
          style={{
            marginLeft: `${leftPct}%`,
            width: `${widthPct}%`,
            backgroundColor: bg,
            borderLeft: `2px solid ${barColor}`,
            borderRight: `2px solid ${barColor}`,
          }}
        >
          {val}
        </div>
      </div>
      <span className="w-20 text-[10px] text-muted shrink-0">
        [{start}..{idx}]
        {isActive && direction ? (direction === 'down' ? ' -lb' : ' +lb') : ''}
      </span>
    </div>
  );
});

export interface SegmentTreeVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function SegmentTreeVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: SegmentTreeVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const structureKey =
    typeof options?.structureId === 'string' ? options.structureId : viewId;

  const {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  } = useStructureLens(structureKey, ['tree', 'array', 'intervals'], 'tree', 'array');

  const { hoveredEntity, setHoveredEntity, clearHover, isHoveredMatch } = useHoverEntity();

  const analysis = useMemo(() => {
    if (!trace) return null;
    return analyzeSegTreeState(trace, stepIndex, varName, options);
  }, [trace, stepIndex, varName, options]);

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const viewBoxRef = useRef({ width: 560, height: 240 });

  const { viewportRef, zoomLabelRef, getState, zoomBy, fitToBounds, resetView } = useZoomPan({
    minScale: 0.25,
    maxScale: 5,
    mapPoint: useMemo(() => createSvgViewBoxMapper(() => viewBoxRef.current, 'min'), []),
    onTransform: useCallback((s) => {
      transformGroupRef.current?.setAttribute(
        'transform',
        `translate(${s.tx}, ${s.ty}) scale(${s.scale})`
      );
    }, []),
    resetKey: viewId,
  });

  // Compact collision-free node coordinates (bounded width <= 1160px even for n=64)
  const { nodePos, svgW, svgH } = useMemo(() => {
    if (!analysis || analysis.nodes.length === 0) {
      return {
        nodePos: new Map<number, { x: number; y: number }>(),
        svgW: 560,
        svgH: 240,
      };
    }

    const pos = new Map<number, { x: number; y: number }>();
    const maxDepth = analysis.nodes.reduce((mx, nd) => Math.max(mx, nd.depth), 0);
    const levelNodes = new Map<number, SegNodeInfo[]>();
    for (const nd of analysis.nodes) {
      const list = levelNodes.get(nd.depth) ?? [];
      list.push(nd);
      levelNodes.set(nd.depth, list);
    }

    const leafCount = Math.max(1, levelNodes.get(maxDepth)?.length ?? analysis.n);
    const width = Math.max(540, Math.min(1160, leafCount * 62 + 48));
    const levelGap = 72;
    const height = Math.max(210, (maxDepth + 1) * levelGap + 28);

    if (analysis.variant === 'iterative') {
      // Bottom-up leaf placement then average children centers for iterative trees
      const byDepthDesc = Array.from(levelNodes.keys()).sort((a, b) => b - a);
      const bottomMost = byDepthDesc[0] ?? 0;
      const leavesInOrder = (levelNodes.get(bottomMost) ?? []).slice().sort((a, b) => a.nodeIdx - b.nodeIdx);
      const spanW = width - 48;
      leavesInOrder.forEach((nd, i) => {
        const x = 24 + ((i + 0.5) / Math.max(1, leavesInOrder.length)) * spanW;
        pos.set(nd.nodeIdx, { x, y: nd.depth * levelGap + 30 });
      });
      for (const d of byDepthDesc.slice(1)) {
        const row = (levelNodes.get(d) ?? []).slice().sort((a, b) => a.nodeIdx - b.nodeIdx);
        row.forEach((nd, i) => {
          const childXs = nd.childrenIndices
            .map((c) => pos.get(c)?.x)
            .filter((x): x is number => x !== undefined);
          const x =
            childXs.length > 0
              ? childXs.reduce((a, b) => a + b, 0) / childXs.length
              : 24 + ((i + 0.5) / Math.max(1, row.length)) * spanW;
          pos.set(nd.nodeIdx, { x, y: nd.depth * levelGap + 30 });
        });
      }
    } else {
      const byId = new Map(analysis.nodes.map((nd) => [nd.nodeIdx, nd]));
      const rootIdx = analysis.variant === 'recursive_0idx' ? 0 : 1;
      const place = (idx: number, xMin: number, xMax: number) => {
        const nd = byId.get(idx);
        if (!nd) return;
        const x = (xMin + xMax) / 2;
        pos.set(idx, { x, y: nd.depth * levelGap + 30 });
        if (nd.childrenIndices.length === 1) {
          place(nd.childrenIndices[0], xMin, x);
        } else if (nd.childrenIndices.length >= 2) {
          place(nd.childrenIndices[0], xMin, x);
          place(nd.childrenIndices[1], x, xMax);
        }
      };
      place(rootIdx, 18, width - 18);
    }

    return { nodePos: pos, svgW: width, svgH: height };
  }, [analysis]);

  const byNodeIdx = useMemo(() => {
    const map = new Map<number, SegNodeInfo>();
    if (!analysis) return map;
    for (const nd of analysis.nodes) map.set(nd.nodeIdx, nd);
    return map;
  }, [analysis]);

  const hoveredNodeIdx =
    hoveredEntity?.structureId === structureKey && typeof hoveredEntity.nodeId === 'number'
      ? hoveredEntity.nodeId
      : null;
  const hoveredNode = hoveredNodeIdx !== null ? byNodeIdx.get(hoveredNodeIdx) ?? null : null;

  const isOversized = analysis
    ? analysis.variant === 'fenwick'
      ? analysis.n > MAX_FENWICK_N
      : analysis.n > MAX_SEG_N
    : false;

  const cam = getState();
  viewBoxRef.current = { width: svgW, height: svgH };

  if (!analysis || analysis.arrLen === 0 || analysis.n === 0) {
    return (
      <div
        className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
          isMaximized ? 'rounded-lg border border-subtle' : ''
        }`}
      >
        <PanelHeader
          title={`${t(locale, 'viz.segtreeTitle')} · ${varName}`}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
          rightSlot={
            <ZoomControls
              locale={locale}
              zoomLabelRef={zoomLabelRef}
              onZoomOut={() => zoomBy(0.85)}
              onZoomIn={() => zoomBy(1.18)}
              onFit={() => fitToBounds(svgW, svgH)}
              onReset={resetView}
            />
          }
        />
        <div className="viz-dot-grid flex-1 flex items-center justify-center p-4 text-xs text-muted text-center">
          {t(locale, 'viz.stagePlaceholder')}
        </div>
      </div>
    );
  }

  if (analysis.variant === 'fenwick') {
    const bitIndices = Array.from({ length: Math.min(analysis.n, MAX_FENWICK_N) }, (_, k) => k + 1);
    return (
      <div
        className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
          isMaximized ? 'rounded-lg border border-subtle' : ''
        }`}
      >
        <PanelHeader
          title={`${t(locale, 'viz.fenwickTitle')} · ${varName}`}
          meta={[
            `n=${analysis.n}`,
            analysis.activeNodeIdx !== null ? `#${analysis.activeNodeIdx}` : '',
            analysis.fenwickNextJump !== null ? `-> #${analysis.fenwickNextJump}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-y-auto flex flex-col gap-1.5">
          {isOversized ? (
            <div role="status" className="h-full flex items-center justify-center p-4 text-xs text-secondary text-center">
              {t(locale, 'viz.oversizedSegtree', { max: MAX_FENWICK_N })}
            </div>
          ) : (
            bitIndices.map((idx) => (
              <FenwickRow
                key={idx}
                idx={idx}
                n={analysis.n}
                val={analysis.values[idx] ?? '0'}
                lowbit={idx & -idx}
                isActive={analysis.activeNodeIdx === idx}
                isMutated={analysis.updatedIndices.has(idx)}
                isNextJump={analysis.fenwickNextJump === idx}
                direction={analysis.fenwickDirection}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  const pushArrowId = `st-push-${uid}`;
  const cardW = analysis.n > 20 ? 44 : 52;
  const cardH = 26;

  const pushFromNode = analysis.activePushFromIdx !== null ? byNodeIdx.get(analysis.activePushFromIdx) ?? null : null;
  const pushChildSet = new Set<number>(
    pushFromNode ? pushFromNode.childrenIndices : []
  );

  const renderTreeLens = () => (
    <div
      ref={viewportRef}
      className="viz-dot-grid flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing relative"
    >
      {pushFromNode && (
        <div
          role="status"
          data-lazy-push="true"
          className="absolute top-2 left-2 z-10 flex items-center gap-1.5 px-2 py-1 rounded border border-amber-500/50 bg-amber-500/15 text-[11px] font-mono text-primary pointer-events-none"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          {t(locale, 'viz.lazyPush', {
            node: pushFromNode.nodeIdx,
            value: pushFromNode.lazyValue ?? '0',
          })}
        </div>
      )}
      {isOversized ? (
        <div role="status" className="h-full flex items-center justify-center p-4 text-xs text-secondary text-center">
          {t(locale, 'viz.oversizedSegtree', { max: MAX_SEG_N })}
        </div>
      ) : (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMin meet"
          className="block select-none"
        >
          <defs>
            <marker
              id={pushArrowId}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
          </defs>
          <g
            ref={transformGroupRef}
            transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}
          >
            {/* Tree edges */}
            {analysis.nodes.map((nd) => {
              if (nd.parentIdx === null) return null;
              const pPos = nodePos.get(nd.parentIdx);
              const cPos = nodePos.get(nd.nodeIdx);
              if (!pPos || !cPos) return null;

              const isPushEdge = analysis.activePushFromIdx === nd.parentIdx;
              const isHoverEdge =
                hoveredNodeIdx !== null &&
                (hoveredNodeIdx === nd.parentIdx || hoveredNodeIdx === nd.nodeIdx);
              const activeEdge = nd.onActivePath && byNodeIdx.get(nd.parentIdx)?.onActivePath;

              return (
                <path
                  key={`e-${nd.parentIdx}-${nd.nodeIdx}`}
                  d={buildVerticalTreeEdgePath(
                    pPos.x,
                    pPos.y + cardH / 2,
                    cPos.x,
                    cPos.y - cardH / 2
                  )}
                  fill="none"
                  stroke={
                    isPushEdge
                      ? '#f59e0b'
                      : isHoverEdge || activeEdge
                      ? '#38bdf8'
                      : 'var(--border-active)'
                  }
                  strokeWidth={isPushEdge || isHoverEdge || activeEdge ? 2 : 1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={isPushEdge ? '4 2' : undefined}
                  markerEnd={isPushEdge ? `url(#${pushArrowId})` : undefined}
                  opacity={nd.state === 'out_of_range' ? 0.35 : 0.9}
                />
              );
            })}

            {/* Tree node boxes */}
            {analysis.nodes.map((nd) => {
              const p = nodePos.get(nd.nodeIdx);
              if (!p) return null;
              const palette = STATE_PALETTE[nd.state];
              const isHovered =
                isHoveredMatch(structureKey, [nd.nodeIdx], nd.nodeIdx) ||
                (hoveredNode &&
                  (hoveredNode.parentIdx === nd.nodeIdx ||
                    hoveredNode.childrenIndices.includes(nd.nodeIdx)));
              const isDirectHover = hoveredNodeIdx === nd.nodeIdx;

              return (
                <g
                  key={nd.nodeIdx}
                  onMouseEnter={() =>
                    setHoveredEntity({
                      structureId: structureKey,
                      nodeId: nd.nodeIdx,
                      indices: [nd.nodeIdx],
                      range: nd.isContiguous ? [nd.l, nd.r] : undefined,
                    })
                  }
                  onMouseLeave={clearHover}
                  style={{ cursor: 'pointer' }}
                >
                  {pushChildSet.has(nd.nodeIdx) && (
                    <rect
                      x={p.x - cardW / 2 - 2.5}
                      y={p.y - cardH / 2 - 2.5}
                      width={cardW + 5}
                      height={cardH + 5}
                      rx={6}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.4}
                      strokeDasharray="4 2"
                      opacity={0.9}
                    />
                  )}
                  <rect
                    x={p.x - cardW / 2}
                    y={p.y - cardH / 2}
                    width={cardW}
                    height={cardH}
                    rx={4}
                    fill={palette.fill}
                    stroke={isDirectHover ? '#38bdf8' : isHovered ? '#93c5fd' : palette.stroke}
                    strokeWidth={isDirectHover || nd.state !== 'idle' ? 1.8 : 1}
                    opacity={nd.state === 'out_of_range' ? 0.45 : 1}
                  />
                  <text
                    x={p.x}
                    y={p.y + 4}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill={palette.text}
                    className="font-mono tabular-nums"
                  >
                    {truncateText(nd.value, 7)}
                  </text>
                  <text
                    x={p.x - cardW / 2 + 2}
                    y={p.y - cardH / 2 - 3}
                    fontSize={8}
                    fill="var(--text-muted)"
                    className="font-mono tabular-nums"
                  >
                    #{nd.nodeIdx}
                  </text>
                  <text
                    x={p.x}
                    y={p.y + cardH / 2 + 10}
                    textAnchor="middle"
                    fontSize={8.5}
                    fill={nd.isContiguous ? 'var(--text-muted)' : '#fbbf24'}
                    className="font-mono tabular-nums"
                  >
                    {formatRangeBadge(nd)}
                  </text>
                  {nd.lazyValue !== null && (nd.hasPendingLazy || nd.lazyValue !== '0') && (
                    <g>
                      <rect
                        x={p.x + cardW / 2 - 20}
                        y={p.y - cardH / 2 - 9}
                        width={22}
                        height={12}
                        rx={3}
                        fill="#78350f"
                        stroke="#f59e0b"
                        strokeWidth={0.8}
                      />
                      <text
                        x={p.x + cardW / 2 - 9}
                        y={p.y - cardH / 2}
                        textAnchor="middle"
                        fontSize={8}
                        fontWeight={600}
                        fill="#fde68a"
                        className="font-mono"
                      >
                        {truncateText(nd.lazyValue, 4)}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      )}
    </div>
  );

  const renderArrayLens = () => (
    <div className="p-3 overflow-auto flex-1 min-h-0 flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
        {analysis.values.map((val, idx) => {
          const nd = byNodeIdx.get(idx);
          const state = nd?.state ?? (analysis.updatedIndices.has(idx) ? 'updated' : 'idle');
          const palette = STATE_PALETTE[state];
          const isParent = hoveredNode?.parentIdx === idx;
          const isChild = hoveredNode?.childrenIndices.includes(idx) ?? false;
          const isHover = hoveredNodeIdx === idx;

          return (
            <div
              key={idx}
              onMouseEnter={() =>
                setHoveredEntity({
                  structureId: structureKey,
                  nodeId: idx,
                  indices: [idx],
                  range: nd?.isContiguous ? [nd.l, nd.r] : undefined,
                })
              }
              onMouseLeave={clearHover}
              style={{
                borderColor: isHover
                  ? '#38bdf8'
                  : isParent || isChild
                  ? '#a855f7'
                  : palette.stroke,
                backgroundColor: palette.fill,
              }}
              className="min-w-[54px] px-2 py-1 rounded border flex flex-col items-center gap-0.5 cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-1 text-[9px] text-muted tabular-nums">
                <span>[{idx}]</span>
                {isParent && <span className="text-purple-300 font-semibold">P</span>}
                {isChild && <span className="text-sky-300 font-semibold">C</span>}
              </div>
              <span className="font-semibold text-primary tabular-nums">
                {truncateText(val, 8)}
              </span>
              {nd && (
                <span className="text-[9px] text-muted tabular-nums">
                  {formatRangeBadge(nd)}
                </span>
              )}
              {analysis.lazyValues && analysis.lazyValues[idx] !== undefined && (
                <span
                  className={`text-[9px] tabular-nums ${
                    analysis.lazyValues[idx] !== '0'
                      ? 'text-amber-300 font-semibold'
                      : 'text-muted/60'
                  }`}
                >
                  L:{analysis.lazyValues[idx]}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderIntervalsLens = () => {
    const cappedN = Math.min(analysis.n, MAX_SEG_N);
    const colW = Math.max(26, Math.min(48, Math.floor(460 / Math.max(1, cappedN))));
    const padL = 56;
    const totalW = padL + cappedN * colW + 20;
    const sortedNodes = analysis.nodes
      .slice()
      .sort((a, b) => a.depth - b.depth || a.nodeIdx - b.nodeIdx)
      .slice(0, 64);
    const svgH = 44 + sortedNodes.length * 24 + 12;

    return (
      <div className="p-3 overflow-auto flex-1 min-h-0">
        <svg
          width={totalW}
          height={svgH}
          viewBox={`0 0 ${totalW} ${svgH}`}
          className="block max-w-full h-auto font-mono select-none"
        >
          {Array.from({ length: cappedN }, (_, i) => {
            const x = padL + i * colW;
            const inQuery =
              analysis.activeQueryRange !== null &&
              i >= analysis.activeQueryRange[0] &&
              i <= analysis.activeQueryRange[1];
            return (
              <g key={i}>
                {inQuery && (
                  <rect
                    x={x}
                    y={4}
                    width={colW}
                    height={svgH - 8}
                    fill="rgba(56, 189, 248, 0.08)"
                  />
                )}
                <text
                  x={x + colW / 2}
                  y={18}
                  textAnchor="middle"
                  fontSize={10}
                  fill={inQuery ? '#38bdf8' : 'var(--text-muted)'}
                >
                  {i}
                </text>
              </g>
            );
          })}

          {sortedNodes.map((nd, rowIdx) => {
            const y = 30 + rowIdx * 24;
            const palette = STATE_PALETTE[nd.state];
            const hovered = hoveredNodeIdx === nd.nodeIdx;

            return (
              <g
                key={nd.nodeIdx}
                onMouseEnter={() =>
                  setHoveredEntity({
                    structureId: structureKey,
                    nodeId: nd.nodeIdx,
                    indices: [nd.nodeIdx],
                    range: nd.isContiguous ? [nd.l, nd.r] : undefined,
                  })
                }
                onMouseLeave={clearHover}
                style={{ cursor: 'pointer' }}
                opacity={nd.state === 'out_of_range' ? 0.35 : 1}
              >
                <text
                  x={padL - 6}
                  y={y + 13}
                  textAnchor="end"
                  fontSize={9}
                  fill="var(--text-muted)"
                >
                  #{nd.nodeIdx}
                </text>
                {nd.segments.map(([sStart, sEnd], sIdx) => {
                  const x = padL + sStart * colW + 2;
                  const w = Math.max(colW - 4, (sEnd - sStart + 1) * colW - 4);
                  return (
                    <g key={sIdx}>
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={18}
                        rx={3}
                        fill={palette.fill}
                        stroke={hovered ? '#38bdf8' : palette.stroke}
                        strokeWidth={hovered || nd.state !== 'idle' ? 1.5 : 1}
                        strokeDasharray={!nd.isContiguous ? '3 2' : undefined}
                      />
                      <text
                        x={x + w / 2}
                        y={y + 12}
                        textAnchor="middle"
                        fontSize={9.5}
                        fill={palette.text}
                      >
                        {truncateText(nd.value, 6)}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const renderLensBody = (lensId: string) => {
    if (lensId === 'array') return renderArrayLens();
    if (lensId === 'intervals') return renderIntervalsLens();
    return renderTreeLens();
  };

  const headerMetaParts = [`n=${analysis.n}`, analysis.variant.replace('_', ' ')];
  if (analysis.activeQueryRange) {
    headerMetaParts.push(`[${analysis.activeQueryRange[0]},${analysis.activeQueryRange[1]}]`);
  }

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.segtreeTitle')} · ${varName}`}
        meta={headerMetaParts.join(' · ')}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-1 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <LensToolbar
          locale={locale}
          lenses={SEG_LENSES}
          activeLensId={primaryLens}
          onSelectLens={setPrimaryLens}
          canSplit={canSplit}
          splitEnabled={splitEnabled}
          secondaryLensId={secondaryLens}
          onToggleSplit={toggleSplit}
          onSelectSecondaryLens={setSecondaryLens}
        />
        <ZoomControls
          locale={locale}
          zoomLabelRef={zoomLabelRef}
          onZoomOut={() => zoomBy(0.85)}
          onZoomIn={() => zoomBy(1.18)}
          onFit={() => fitToBounds(svgW, svgH)}
          onReset={resetView}
        />
      </div>

      {splitEnabled ? (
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
