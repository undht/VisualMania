import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import { parseTraceNumber, readArrayElements, resolveStepState } from '../types/traceHelpers';

function getNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  if (vid === undefined) return null;
  return parseTraceNumber(pool[vid]);
}

function getNumArray(
  pool: readonly TraceValue[],
  vid: number | undefined
): number[] | null {
  if (vid === undefined) return null;
  const v = pool[vid];
  if (v?.kind !== 'array') return null;
  return readArrayElements(v).map((id) => getNum(pool, id) ?? 0);
}

interface SegNodeLayout {
  nodeIdx: number;
  l: number;
  r: number;
  x: number;
  y: number;
  parentIdx: number | null;
}

interface SegNodeSvgProps {
  layout: SegNodeLayout;
  value: number;
  lazyValue: number;
  isActive: boolean;
  isMutated: boolean;
  inQueryRange: boolean;
}

const SegNodeSvg = React.memo(function SegNodeSvg({
  layout,
  value,
  lazyValue,
  isActive,
  isMutated,
  inQueryRange,
}: SegNodeSvgProps) {
  let fill = 'var(--bg-panel)';
  let stroke = 'var(--border-subtle)';
  let strokeWidth = 1.5;

  if (isMutated) {
    fill = 'rgba(246, 112, 112, 0.14)';
    stroke = '#F67070';
    strokeWidth = 2;
  } else if (isActive) {
    fill = 'rgba(59, 130, 246, 0.14)';
    stroke = '#3B82F6';
    strokeWidth = 2;
  } else if (inQueryRange) {
    fill = 'rgba(34, 197, 94, 0.1)';
    stroke = '#22C55E';
    strokeWidth = 1.5;
  }

  return (
    <g transform={`translate(${layout.x}, ${layout.y})`}>
      <rect
        x={-30}
        y={-19}
        width={60}
        height={38}
        rx={4}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
      />
      <text
        y={-3}
        textAnchor="middle"
        fontSize="11.5"
        fontFamily="Inter, system-ui, sans-serif"
        fontWeight="700"
        fill="var(--text-primary)"
      >
        {value}
      </text>
      <text
        y={12}
        textAnchor="middle"
        fontSize="9"
        fontFamily="Inter, system-ui, sans-serif"
        fill="var(--text-secondary)"
      >
        [{layout.l},{layout.r}]
      </text>
      {lazyValue !== 0 && (
        <g transform="translate(22, -19)">
          <rect
            x={-16}
            y={-7}
            width={32}
            height={14}
            rx={3}
            fill="var(--bg-elevated)"
            stroke="#EAB308"
            strokeWidth="1"
          />
          <text
            textAnchor="middle"
            dy="2.5"
            fontSize="8.5"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fill="#EAB308"
          >
            +{lazyValue}
          </text>
        </g>
      )}
    </g>
  );
});

const FenwickRow = React.memo(function FenwickRow({
  idx,
  n,
  val,
  lowbit,
  isActive,
  isMutated,
  isNextJump,
}: {
  idx: number;
  n: number;
  val: number;
  lowbit: number;
  isActive: boolean;
  isMutated: boolean;
  isNextJump: boolean;
}) {
  const start = idx - lowbit + 1;
  const leftPct = ((start - 1) / n) * 100;
  const widthPct = (lowbit / n) * 100;

  let barColor = 'var(--border-active)';
  if (isMutated) barColor = '#F67070';
  else if (isActive) barColor = '#3B82F6';
  else if (isNextJump) barColor = '#EAB308';

  return (
    <div className="flex items-center gap-2 h-7 text-xs font-mono tabular-nums">
      <span
        className="w-8 text-right shrink-0 font-semibold"
        style={{ color: isActive ? '#3B82F6' : isNextJump ? '#EAB308' : 'var(--text-secondary)' }}
      >
        [{idx}]
      </span>
      <span className="w-14 text-muted text-[10px] shrink-0">
        lb={lowbit}
      </span>
      <div className="flex-1 h-5 bg-canvas border border-subtle relative rounded-sm overflow-hidden">
        <div
          className="h-full flex items-center justify-center text-[11px] font-semibold text-primary transition-colors duration-100"
          style={{
            marginLeft: `${leftPct}%`,
            width: `${widthPct}%`,
            backgroundColor: isMutated
              ? 'rgba(246, 112, 112, 0.22)'
              : isActive
              ? 'rgba(59, 130, 246, 0.22)'
              : isNextJump
              ? 'rgba(234, 179, 8, 0.16)'
              : 'var(--bg-elevated)',
            borderLeft: `2px solid ${barColor}`,
            borderRight: `2px solid ${barColor}`,
          }}
        >
          {val}
        </div>
      </div>
      <span className="w-16 text-[10px] text-muted shrink-0">
        [{start}..{idx}]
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

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef<{ startX: number; startY: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const scheduleApplyTransform = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (transformGroupRef.current) {
        transformGroupRef.current.setAttribute(
          'transform',
          `translate(${panRef.current.x}, ${panRef.current.y}) scale(${zoomRef.current})`
        );
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const isFenwick = options.mode === 'fenwick';

  const arr =
    resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[varName]) : null;
  const lazyVar = typeof options.lazy === 'string' ? options.lazy : 'lazy';
  const lazyArr =
    resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[lazyVar]) : null;

  const nOpt =
    typeof options.n === 'number'
      ? options.n
      : typeof options.n === 'string' && resolved && trace
      ? getNum(trace.valuePool, resolved.activeVarVids[options.n]) ?? 0
      : 0;

  const n = useMemo(() => {
    if (!arr) return 0;
    if (nOpt > 0) return nOpt;
    if (isFenwick) return Math.max(0, arr.length - 1);
    return Math.max(1, Math.floor(arr.length / 4));
  }, [arr, nOpt, isFenwick]);

  const MAX_SEG_N = 64;
  const MAX_FENWICK_N = 128;
  const isOversized = isFenwick ? n > MAX_FENWICK_N : n > MAX_SEG_N;

  // Segment tree layout memoized strictly by (n, arrLen)
  const arrLen = arr?.length ?? 0;
  const { segNodes, svgW, svgH } = useMemo(() => {
    if (isFenwick || n <= 0 || arrLen === 0 || n > MAX_SEG_N) {
      return { segNodes: [] as SegNodeLayout[], svgW: 520, svgH: 220 };
    }
    const maxDepth = Math.ceil(Math.log2(Math.max(2, n))) + 1;
    const width = Math.max(520, Math.pow(2, maxDepth - 1) * 74);
    const height = maxDepth * 66 + 24;
    const list: SegNodeLayout[] = [];

    const build = (
      nodeIdx: number,
      l: number,
      r: number,
      depth: number,
      xMin: number,
      xMax: number,
      parentIdx: number | null
    ) => {
      if (nodeIdx >= arrLen || l > r) return;
      const x = (xMin + xMax) / 2;
      const y = depth * 64 + 30;
      list.push({ nodeIdx, l, r, x, y, parentIdx });
      if (l === r) return;
      const mid = Math.floor((l + r) / 2);
      build(nodeIdx * 2, l, mid, depth + 1, xMin, x, nodeIdx);
      build(nodeIdx * 2 + 1, mid + 1, r, depth + 1, x, xMax, nodeIdx);
    };

    build(1, 0, n - 1, 0, 12, width - 12, null);
    return { segNodes: list, svgW: width, svgH: height };
  }, [isFenwick, n, arrLen]);

  const segPosById = useMemo(() => {
    const map: Record<number, SegNodeLayout> = {};
    for (const nd of segNodes) map[nd.nodeIdx] = nd;
    return map;
  }, [segNodes]);

  const activeNodeIdx =
    resolved && trace
      ? getNum(trace.valuePool, resolved.activeVarVids['node']) ??
        getNum(trace.valuePool, resolved.activeVarVids['idx']) ??
        getNum(trace.valuePool, resolved.activeVarVids['i'])
      : null;

  const ql =
    resolved && trace
      ? getNum(trace.valuePool, resolved.activeVarVids['ql']) ??
        getNum(trace.valuePool, resolved.activeVarVids['l'])
      : null;
  const qr =
    resolved && trace
      ? getNum(trace.valuePool, resolved.activeVarVids['qr']) ??
        getNum(trace.valuePool, resolved.activeVarVids['r'])
      : null;

  const mutatedIndices = useMemo(() => {
    const set = new Set<number>();
    if (!resolved) return set;
    for (const m of resolved.step.mutations) {
      if (m.variableName === varName && m.indices.length > 0) {
        set.add(m.indices[0]);
      }
    }
    return set;
  }, [resolved, varName]);

  if (isFenwick) {
    const bitIndices = Array.from({ length: n }, (_, k) => k + 1);
    const nextJumpIdx =
      activeNodeIdx !== null && activeNodeIdx > 0
        ? activeNodeIdx + (activeNodeIdx & -activeNodeIdx)
        : null;

    return (
      <div
        className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
          isMaximized ? 'rounded-lg border border-subtle' : ''
        }`}
      >
        <PanelHeader
          title={`${t(locale, 'viz.fenwickTitle')} · ${varName}`}
          meta={`n=${n}`}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-y-auto flex flex-col gap-1.5">
          {!arr || n === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted">
              {t(locale, 'viz.stagePlaceholder')}
            </div>
          ) : isOversized ? (
            <div role="status" className="h-full flex items-center justify-center p-4 text-xs text-secondary text-center">
              {t(locale, 'viz.oversizedSegtree', { max: MAX_FENWICK_N })}
            </div>
          ) : (
            bitIndices.map((idx) => (
              <FenwickRow
                key={idx}
                idx={idx}
                n={n}
                val={arr[idx] ?? 0}
                lowbit={idx & -idx}
                isActive={activeNodeIdx === idx}
                isMutated={mutatedIndices.has(idx)}
                isNextJump={nextJumpIdx === idx}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.segtreeTitle')} · ${varName}`}
        meta={`n=${n}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            {lazyArr && (
              <span className="text-[10px] font-mono mr-1 hidden sm:inline" style={{ color: '#EAB308' }}>
                {t(locale, 'viz.lazyTag')}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                zoomRef.current = Math.max(0.45, +(zoomRef.current - 0.15).toFixed(2));
                scheduleApplyTransform();
              }}
              title={t(locale, 'viz.zoomOut')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ZoomOutIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                zoomRef.current = Math.min(2.2, +(zoomRef.current + 0.15).toFixed(2));
                scheduleApplyTransform();
              }}
              title={t(locale, 'viz.zoomIn')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ZoomInIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                zoomRef.current = 1;
                panRef.current = { x: 0, y: 0 };
                scheduleApplyTransform();
              }}
              title={t(locale, 'viz.resetView')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <RotateCcwIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      />

      {isOversized ? (
        <div role="status" className="flex-1 flex items-center justify-center p-4 text-xs text-secondary text-center">
          {t(locale, 'viz.oversizedSegtree', { max: MAX_SEG_N })}
        </div>
      ) : (
      <div
        onMouseDown={(e) => {
          dragRef.current = {
            startX: e.clientX - panRef.current.x,
            startY: e.clientY - panRef.current.y,
          };
        }}
        onMouseMove={(e) => {
          if (!dragRef.current) return;
          panRef.current = {
            x: e.clientX - dragRef.current.startX,
            y: e.clientY - dragRef.current.startY,
          };
          scheduleApplyTransform();
        }}
        onMouseUp={() => {
          dragRef.current = null;
        }}
        onMouseLeave={() => {
          dragRef.current = null;
        }}
        className="viz-dot-grid flex-1 min-h-0 overflow-hidden cursor-grab active:cursor-grabbing"
      >
        {segNodes.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted p-4">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        ) : (
          <svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${svgW} ${svgH}`}
            preserveAspectRatio="xMidYMin meet"
            className="block select-none"
          >
            <g
              ref={transformGroupRef}
              transform={`translate(${panRef.current.x}, ${panRef.current.y}) scale(${zoomRef.current})`}
            >
              {segNodes.map((nd) => {
                if (nd.parentIdx === null) return null;
                const parent = segPosById[nd.parentIdx];
                if (!parent) return null;
                return (
                  <line
                    key={`e_${nd.nodeIdx}`}
                    x1={parent.x}
                    y1={parent.y + 19}
                    x2={nd.x}
                    y2={nd.y - 19}
                    stroke={activeNodeIdx === nd.nodeIdx ? '#3B82F6' : 'var(--border-active)'}
                    strokeWidth={activeNodeIdx === nd.nodeIdx ? 2 : 1.5}
                  />
                );
              })}

              {segNodes.map((nd) => {
                const inQueryRange =
                  ql !== null && qr !== null && nd.l >= ql && nd.r <= qr;
                return (
                  <SegNodeSvg
                    key={nd.nodeIdx}
                    layout={nd}
                    value={arr?.[nd.nodeIdx] ?? 0}
                    lazyValue={lazyArr?.[nd.nodeIdx] ?? 0}
                    isActive={activeNodeIdx === nd.nodeIdx}
                    isMutated={mutatedIndices.has(nd.nodeIdx)}
                    inQueryRange={inQueryRange}
                  />
                );
              })}
            </g>
          </svg>
        )}
      </div>
      )}
    </div>
  );
});
