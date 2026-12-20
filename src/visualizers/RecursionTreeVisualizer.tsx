import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import {
  analyzeRecursionState,
  type RecursionNodeVisualState,
} from './structures/recursionAnalyzer';
import { ZoomControls } from './ZoomControls';
import { buildVerticalTreeEdgePath } from './treeEdgePath';
import { createSvgViewBoxMapper, useZoomPan } from './useZoomPan';

export interface RecursionTreeVisualizerProps {
  viewId: string;
  fnName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

const NODE_PALETTE: Record<
  RecursionNodeVisualState,
  { fill: string; stroke: string; text: string; sub: string; dash?: string }
> = {
  active: {
    fill: 'rgba(56, 189, 248, 0.22)',
    stroke: '#38bdf8',
    text: 'var(--text-primary)',
    sub: '#0284c7',
  },
  waiting: {
    fill: 'rgba(56, 189, 248, 0.10)',
    stroke: '#38bdf8',
    text: 'var(--text-primary)',
    sub: '#0284c7',
    dash: '4 2',
  },
  memo_hit: {
    fill: 'rgba(245, 158, 11, 0.18)',
    stroke: '#f59e0b',
    text: 'var(--text-primary)',
    sub: '#b45309',
  },
  base_case: {
    fill: 'rgba(16, 185, 129, 0.18)',
    stroke: '#10b981',
    text: 'var(--text-primary)',
    sub: '#047857',
  },
  returned: {
    fill: 'rgba(16, 185, 129, 0.12)',
    stroke: '#10b981',
    text: 'var(--text-primary)',
    sub: '#047857',
  },
};

export default React.memo(function RecursionTreeVisualizer({
  viewId,
  fnName,
  options,
  isMaximized = false,
}: RecursionTreeVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const structureKey =
    typeof options?.structureId === 'string' ? options.structureId : viewId;

  const analysis = useMemo(() => {
    if (!trace) return null;
    return analyzeRecursionState(trace, stepIndex, fnName);
  }, [trace, stepIndex, fnName]);

  const availableLenses = useMemo<LensDefinition[]>(() => {
    const base: LensDefinition[] = [
      { id: 'tree', labelKey: 'viz.lensCallTree', fallbackLabel: 'Call Tree' },
      { id: 'stack', labelKey: 'viz.lensCallStack', fallbackLabel: 'Call Stack' },
      { id: 'flamegraph', labelKey: 'viz.lensFlamegraph', fallbackLabel: 'Timeline' },
    ];
    if (analysis && (analysis.memoSourceName || analysis.memoEntries.length > 0)) {
      base.push({ id: 'memo', labelKey: 'viz.lensMemo', fallbackLabel: 'Memo' });
    }
    return base;
  }, [analysis]);

  const lensIds = useMemo(() => availableLenses.map((l) => l.id), [availableLenses]);

  const {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  } = useStructureLens(structureKey, lensIds, 'tree', 'stack');

  const [dagMode, setDagMode] = useState(false);
  const { hoveredEntity, setHoveredEntity, clearHover } = useHoverEntity();

  const useDag = Boolean(dagMode && analysis?.canGroupDag);

  const activeNodes = analysis ? (useDag ? analysis.dagNodes : analysis.treeNodes) : [];
  const activeEdges = analysis ? (useDag ? analysis.dagEdges : analysis.treeEdges) : [];
  const svgW = analysis ? (useDag ? analysis.dagSvgW : analysis.treeSvgW) : 520;
  const svgH = analysis ? (useDag ? analysis.dagSvgH : analysis.treeSvgH) : 220;

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const viewBoxRef = useRef({ width: 520, height: 220 });
  viewBoxRef.current = { width: svgW, height: svgH };

  const { viewportRef, zoomLabelRef, getState, zoomBy, fitToBounds, resetView } = useZoomPan({
    minScale: 0.2,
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

  const hoveredFrameId =
    hoveredEntity?.structureId === structureKey ? hoveredEntity.frameId ?? hoveredEntity.nodeId : undefined;

  const renderTreeLens = () => {
    const cam = getState();
    const posById = new Map(activeNodes.map((n) => [n.frameId, n]));
    const cardH = 38;

    return (
      <div
        ref={viewportRef}
        className="viz-dot-grid relative flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        {activeNodes.length === 0 ? (
          <div className="h-full flex items-center justify-center p-4 text-xs text-muted text-center">
            {t(locale, 'viz.recursionEmpty', { fn: fnName })}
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
              transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}
            >
              {activeEdges.map((edge, idx) => {
                const from = posById.get(edge.fromId);
                const to = posById.get(edge.toId);
                if (!from || !to) return null;
                const y1 = from.y + cardH / 2;
                const y2 = to.y - cardH / 2;
                const edgePath = buildVerticalTreeEdgePath(from.x, y1, to.x, y2);
                return (
                  <g key={`${edge.fromId}->${edge.toId}-${idx}`}>
                    <path
                      d={edgePath}
                      fill="none"
                      stroke={edge.isActivePath ? '#38bdf8' : 'var(--border-active)'}
                      strokeWidth={edge.isActivePath ? 2 : 1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={edge.isActivePath ? 1 : 0.78}
                    />
                    {edge.count > 1 && (
                      <text
                        x={to.x + 6}
                        y={y2 - 5}
                        fontSize={9}
                        fill="var(--text-muted)"
                        className="font-mono"
                      >
                        ×{edge.count}
                      </text>
                    )}
                  </g>
                );
              })}

              {activeNodes.map((node) => {
                const palette = NODE_PALETTE[node.state];
                const isHover = hoveredFrameId !== undefined && hoveredFrameId === node.frameId;
                const shortFn = node.functionName.split('::').pop() ?? node.functionName;
                const callTitle = `${shortFn}(${node.compactArgs})`;
                const clipId = `rec-clip-${uid}-${node.frameId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

                return (
                  <g
                    key={node.frameId}
                    onMouseEnter={() =>
                      setHoveredEntity({
                        structureId: structureKey,
                        frameId: node.frameId,
                        nodeId: node.frameId,
                      })
                    }
                    onMouseLeave={clearHover}
                    style={{ cursor: 'pointer' }}
                  >
                    <title>
                      {`${node.functionName}(${node.fullArgs})${
                        node.returnValue !== null ? ` => ${node.returnValue}` : ''
                      }`}
                    </title>
                    <defs>
                      <clipPath id={clipId}>
                        <rect
                          x={node.x - node.width / 2 + 4}
                          y={node.y - cardH / 2 + 2}
                          width={Math.max(10, node.width - 8)}
                          height={cardH - 4}
                        />
                      </clipPath>
                    </defs>
                    <rect
                      x={node.x - node.width / 2}
                      y={node.y - cardH / 2}
                      width={node.width}
                      height={cardH}
                      rx={5}
                      fill={palette.fill}
                      stroke={isHover ? '#38bdf8' : palette.stroke}
                      strokeWidth={isHover || node.state === 'active' ? 2 : 1.2}
                      strokeDasharray={palette.dash}
                    />
                    <g clipPath={`url(#${clipId})`}>
                      <text
                        x={node.x}
                        y={node.y + (node.returnValue !== null ? -3 : 4)}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        fill={palette.text}
                        className="font-mono"
                      >
                        {callTitle}
                      </text>
                      {node.returnValue !== null && (
                        <text
                          x={node.x}
                          y={node.y + 12}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight={600}
                          fill={palette.sub}
                          className="font-mono"
                        >
                          → {node.returnValue}
                        </text>
                      )}
                    </g>
                    {node.callCount > 1 && (
                      <g>
                        <rect
                          x={node.x + node.width / 2 - 20}
                          y={node.y - cardH / 2 - 7}
                          width={22}
                          height={12}
                          rx={4}
                          fill="#1e293b"
                          stroke="#64748b"
                          strokeWidth={0.8}
                        />
                        <text
                          x={node.x + node.width / 2 - 9}
                          y={node.y - cardH / 2 + 2}
                          textAnchor="middle"
                          fontSize={8.5}
                          fill="#cbd5e1"
                          className="font-mono"
                        >
                          ×{node.callCount}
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
  };

  const renderCallStackLens = () => {
    const frames = analysis?.callStackFrames ?? [];
    return (
      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-y-auto flex flex-col gap-2 font-mono text-xs">
        <div className="flex items-center justify-between text-[11px] text-secondary border-b border-subtle pb-1.5">
          <span>
            {locale === 'es' ? 'Profundidad actual' : 'Current depth'}:{' '}
            <strong className="text-primary">{analysis?.currentDepth ?? 0}</strong>
          </span>
          <span>
            {locale === 'es' ? 'Máxima vista' : 'Max depth seen'}:{' '}
            <strong className="text-primary">{analysis?.maxDepthSoFar ?? 0}</strong>
          </span>
        </div>

        {frames.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-muted text-xs">
            {t(locale, 'viz.recursionEmpty', { fn: fnName })}
          </div>
        ) : (
          frames.map((frame) => {
            const isHover = hoveredFrameId === frame.frameId;
            return (
              <div
                key={frame.frameId}
                onMouseEnter={() =>
                  setHoveredEntity({
                    structureId: structureKey,
                    frameId: frame.frameId,
                    nodeId: frame.frameId,
                  })
                }
                onMouseLeave={clearHover}
                className={`rounded border p-2 transition-colors ${
                  frame.isTop
                    ? 'border-sky-400 bg-sky-500/15'
                    : isHover
                    ? 'border-sky-500/70 bg-elevated'
                    : 'border-subtle bg-elevated/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-primary truncate">
                    #{frame.depth} {frame.functionName}(
                    {frame.args.map((a) => `${a.name}=${a.value}`).join(', ')})
                  </span>
                  {frame.isTop && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] shrink-0">
                      {t(locale, 'viz.active')}
                    </span>
                  )}
                </div>
                {frame.locals.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1 text-[11px] text-secondary">
                    {frame.locals.map((loc) => (
                      <span
                        key={loc.name}
                        className="px-1.5 py-0.5 rounded bg-base/60 border border-subtle/60"
                      >
                        {loc.name} = <span className="text-primary">{loc.value}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  };

  const renderFlamegraphLens = () => {
    const bars = analysis?.flameBars ?? [];
    const maxStep = Math.max(1, analysis?.flameMaxStep ?? stepIndex);
    const totalSpan = Math.max(1, maxStep + 1);
    const laneH = 26;
    const padL = 16;
    const padR = 16;
    const chartW = 540;
    const innerW = chartW - padL - padR;
    const depthCount = (analysis?.flameMaxDepth ?? 0) + 1;
    const chartH = Math.max(180, 32 + depthCount * laneH + 16);
    const cursorX = padL + (stepIndex / totalSpan) * innerW;

    return (
      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex flex-col">
        {bars.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-muted text-xs">
            {t(locale, 'viz.recursionEmpty', { fn: fnName })}
          </div>
        ) : (
          <svg
            width="100%"
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="block max-w-full h-auto font-mono select-none"
          >
            {bars.map((bar) => {
              const x = padL + (bar.startStep / totalSpan) * innerW;
              const w = Math.max(6, ((bar.endStep - bar.startStep + 1) / totalSpan) * innerW);
              const y = 22 + bar.depth * laneH;
              const pal = NODE_PALETTE[bar.state];
              const isHover = hoveredFrameId === bar.frameId;
              const shortFn = bar.functionName.split('::').pop() ?? bar.functionName;

              return (
                <g
                  key={bar.frameId}
                  onMouseEnter={() =>
                    setHoveredEntity({
                      structureId: structureKey,
                      frameId: bar.frameId,
                      nodeId: bar.frameId,
                    })
                  }
                  onMouseLeave={clearHover}
                  style={{ cursor: 'pointer' }}
                >
                  <title>
                    {`${shortFn}(${bar.compactArgs}) · steps ${bar.startStep}..${bar.endStep} (${bar.durationSteps})${
                      bar.returnValue !== null ? ` => ${bar.returnValue}` : ''
                    }`}
                  </title>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={laneH - 5}
                    rx={3}
                    fill={pal.fill}
                    stroke={isHover ? '#38bdf8' : pal.stroke}
                    strokeWidth={isHover ? 1.8 : 1}
                  />
                  {w > 34 && (
                    <text
                      x={x + 4}
                      y={y + 13}
                      fontSize={9.5}
                      fill={pal.text}
                    >
                      {`${shortFn}(${bar.compactArgs})`}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Causal timeline cursor */}
            <line
              x1={cursorX}
              y1={8}
              x2={cursorX}
              y2={chartH - 6}
              stroke="#f59e0b"
              strokeWidth={1.4}
              strokeDasharray="3 2"
            />
            <text x={Math.min(chartW - 44, cursorX + 3)} y={14} fontSize={9} fill="#f59e0b">
              t={stepIndex}
            </text>
          </svg>
        )}
      </div>
    );
  };

  const renderMemoLens = () => {
    const entries = analysis?.memoEntries ?? [];
    return (
      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-y-auto font-mono text-xs flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] text-secondary border-b border-subtle pb-1.5">
          <span>
            {analysis?.memoSourceName ?? 'cache'} · {entries.filter((e) => e.isComputed).length}/
            {entries.length}
          </span>
        </div>
        {entries.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-muted text-xs">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-1.5">
            {entries.map((e, idx) => (
              <div
                key={`${e.keyLabel}-${idx}`}
                className={`px-2 py-1 rounded border text-center tabular-nums ${
                  e.isComputed
                    ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-200'
                    : 'border-subtle/50 bg-base/40 text-muted/60'
                }`}
              >
                <div className="text-[9.5px] opacity-75">{e.keyLabel}</div>
                <div className="text-xs font-semibold">{e.valueLabel}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderLensBody = (lensId: string) => {
    if (lensId === 'stack') return renderCallStackLens();
    if (lensId === 'flamegraph') return renderFlamegraphLens();
    if (lensId === 'memo') return renderMemoLens();
    return renderTreeLens();
  };

  const dagButton =
    primaryLens === 'tree' && analysis && analysis.totalCallsSoFar >= 2 ? (
      <button
        type="button"
        disabled={!analysis.canGroupDag}
        onClick={() => setDagMode((v) => !v)}
        title={
          analysis.canGroupDag
            ? t(locale, 'viz.dagGroup')
            : locale === 'es'
            ? `DAG desactivado: estado externo mutable (${analysis.dagDisabledReason ?? 'side effect'})`
            : `DAG disabled: external state dependency (${analysis.dagDisabledReason ?? 'side effect'})`
        }
        className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors ${
          useDag
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
            : analysis.canGroupDag
            ? 'border-subtle text-secondary hover:text-primary hover:bg-hover'
            : 'border-subtle/40 text-muted/50 cursor-not-allowed'
        }`}
      >
        DAG
      </button>
    ) : undefined;

  return (
    <div
      data-viz-type="recursion_tree"
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.recursionTitle')} · ${fnName}()`}
        meta={t(locale, 'viz.callsCount', { count: analysis?.totalCallsSoFar ?? 0 })}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-1 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <LensToolbar
          locale={locale}
          lenses={availableLenses}
          activeLensId={primaryLens}
          onSelectLens={setPrimaryLens}
          canSplit={canSplit}
          splitEnabled={splitEnabled}
          secondaryLensId={secondaryLens}
          onToggleSplit={toggleSplit}
          onSelectSecondaryLens={setSecondaryLens}
          extraActionsSlot={dagButton}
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
