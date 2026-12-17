import React, { useCallback, useMemo, useRef } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import { analyzeUfdsState } from './structures/algorithmAnalyzers';
import { ZoomControls } from './ZoomControls';
import { buildVerticalTreeEdgePath } from './treeEdgePath';
import { createSvgViewBoxMapper, useZoomPan } from './useZoomPan';

const LENSES: readonly LensDefinition[] = [
  { id: 'forest', labelKey: 'viz.lensForest', fallbackLabel: 'Forest' },
  { id: 'arrays', labelKey: 'viz.lensInternalArrays', fallbackLabel: 'Arrays' },
];

const MAX_UFDS_NODES = 256;

export interface UfdsVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function UfdsVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: UfdsVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const structureKey =
    typeof options.structureId === 'string' ? options.structureId : viewId;

  const {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  } = useStructureLens(structureKey, ['forest', 'arrays'], 'forest', 'arrays');

  const { setHoveredEntity, clearHover, isHoveredMatch } = useHoverEntity();

  const analysis = useMemo(() => {
    if (!trace) return null;
    return analyzeUfdsState(trace, stepIndex, varName, options);
  }, [trace, stepIndex, varName, options]);

  const svgW = analysis?.svgW ?? 480;
  const svgH = analysis?.svgH ?? 180;

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const viewBoxRef = useRef({ width: svgW, height: svgH });
  viewBoxRef.current = { width: svgW, height: svgH };

  const { viewportRef, zoomLabelRef, getState, zoomBy, fitToBounds, resetView } = useZoomPan({
    minScale: 0.25,
    maxScale: 5,
    mapPoint: useMemo(() => createSvgViewBoxMapper(() => viewBoxRef.current), []),
    onTransform: useCallback((s) => {
      transformGroupRef.current?.setAttribute(
        'transform',
        `translate(${s.tx}, ${s.ty}) scale(${s.scale})`
      );
    }, []),
    resetKey: varName,
  });

  const isOversized = (analysis?.parentArr.length ?? 0) > MAX_UFDS_NODES;

  const renderForestLens = () => {
    if (!analysis || analysis.nodes.length === 0) {
      return (
        <div className="viz-dot-grid flex-1 flex items-center justify-center text-xs text-muted p-4">
          {t(locale, 'viz.stagePlaceholder')}
        </div>
      );
    }
    const cam = getState();
    const posById = new Map(analysis.nodes.map((nd) => [nd.id, nd]));

    return (
      <div
        ref={viewportRef}
        className="viz-dot-grid flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMid meet"
          className="block select-none font-mono"
        >
          <g
            ref={transformGroupRef}
            transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}
          >
            {analysis.nodes.map((nd) => {
              if (nd.isRoot) return null;
              const parent = posById.get(nd.parentId);
              if (!parent) return null;
              const isMut = analysis.mutatedIndices.has(nd.id);
              const isComp = analysis.inFindCall && isMut;
              const isUnion = !analysis.inFindCall && isMut;
              const isFindEdge = analysis.findActiveNodes.has(nd.id);
              return (
                <path
                  key={`e_${nd.id}`}
                  d={buildVerticalTreeEdgePath(parent.x, parent.y + 18, nd.x, nd.y - 18)}
                  fill="none"
                  stroke={
                    isUnion
                      ? '#f59e0b'
                      : isComp
                      ? '#10b981'
                      : isFindEdge
                      ? '#38bdf8'
                      : 'var(--border-active)'
                  }
                  strokeWidth={isUnion || isComp || isFindEdge ? 2.1 : 1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {analysis.nodes.map((nd) => {
              const isMut = analysis.mutatedIndices.has(nd.id);
              const isComp = analysis.inFindCall && isMut;
              const isUnion = !analysis.inFindCall && isMut;
              const isFind = analysis.findActiveNodes.has(nd.id);
              const isHover = isHoveredMatch(structureKey, [nd.id], nd.id);

              let fill = 'var(--bg-elevated)';
              let stroke = nd.isRoot ? '#38bdf8' : 'var(--border-subtle)';
              let strokeW = nd.isRoot ? 1.8 : 1.3;
              if (isUnion) {
                fill = 'rgba(245, 158, 11, 0.20)';
                stroke = '#f59e0b';
                strokeW = 2;
              } else if (isComp) {
                fill = 'rgba(16, 185, 129, 0.20)';
                stroke = '#10b981';
                strokeW = 2;
              } else if (isFind) {
                fill = 'rgba(56, 189, 248, 0.22)';
                stroke = '#38bdf8';
                strokeW = 2;
              } else if (nd.isRoot) {
                fill = 'rgba(56, 189, 248, 0.12)';
              }

              return (
                <g
                  key={nd.id}
                  transform={`translate(${nd.x}, ${nd.y})`}
                  onMouseEnter={() =>
                    setHoveredEntity({ structureId: structureKey, nodeId: nd.id, indices: [nd.id] })
                  }
                  onMouseLeave={clearHover}
                  style={{ cursor: 'pointer' }}
                >
                  <circle
                    r={18}
                    fill={fill}
                    stroke={isHover ? '#93c5fd' : stroke}
                    strokeWidth={isHover ? 2.2 : strokeW}
                  />
                  <text
                    textAnchor="middle"
                    dy="4"
                    fontSize="11.5"
                    fontWeight="700"
                    fill="var(--text-primary)"
                  >
                    {nd.id}
                  </text>
                  {nd.isRoot && nd.badge && (
                    <text
                      y={-23}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="600"
                      fill="#38bdf8"
                    >
                      {nd.badge}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    );
  };

  const renderArraysLens = () => {
    if (!analysis) return null;
    return (
      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto font-mono text-[11px]">
        <table className="border-collapse w-full max-w-xl">
          <thead>
            <tr className="text-muted border-b border-subtle text-left">
              <th className="py-1 px-2">i</th>
              <th className="py-1 px-2">{varName}[i]</th>
              {analysis.rankArr && <th className="py-1 px-2">rank[i]</th>}
              {analysis.sizeArr && <th className="py-1 px-2">size[i]</th>}
            </tr>
          </thead>
          <tbody>
            {analysis.parentArr.slice(0, MAX_UFDS_NODES).map((pVal, i) => {
              const isMut = analysis.mutatedIndices.has(i);
              const isFind = analysis.findActiveNodes.has(i);
              const isRoot = pVal === i || pVal < 0 || pVal >= analysis.parentArr.length;
              const isHover = isHoveredMatch(structureKey, [i], i);

              return (
                <tr
                  key={i}
                  onMouseEnter={() =>
                    setHoveredEntity({ structureId: structureKey, nodeId: i, indices: [i] })
                  }
                  onMouseLeave={clearHover}
                  className={`border-b border-subtle/40 cursor-pointer transition-colors ${
                    isMut
                      ? 'bg-amber-500/15 text-amber-200'
                      : isFind
                      ? 'bg-sky-500/15 text-sky-200'
                      : isHover
                      ? 'bg-elevated'
                      : 'text-primary'
                  }`}
                >
                  <td className="py-1 px-2 font-semibold tabular-nums">
                    {i}
                    {isRoot && (
                      <span className="ml-1.5 text-[9px] text-sky-300">root</span>
                    )}
                  </td>
                  <td className="py-1 px-2 tabular-nums">{pVal}</td>
                  {analysis.rankArr && (
                    <td className="py-1 px-2 tabular-nums">{analysis.rankArr[i] ?? '—'}</td>
                  )}
                  {analysis.sizeArr && (
                    <td className="py-1 px-2 tabular-nums">{analysis.sizeArr[i] ?? '—'}</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const renderLensBody = (id: string) =>
    id === 'arrays' ? renderArraysLens() : renderForestLens();

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.ufdsTitle')} · ${varName}`}
        meta={t(locale, 'viz.roots', { count: analysis?.rootCount ?? 0 })}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-1 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <LensToolbar
          locale={locale}
          lenses={LENSES}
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
          onZoomOut={() => zoomBy(1 / 1.25)}
          onZoomIn={() => zoomBy(1.25)}
          onFit={() => fitToBounds(svgW, svgH)}
          onReset={resetView}
        />
      </div>

      {isOversized ? (
        <div role="status" className="flex-1 flex items-center justify-center p-4 text-xs text-secondary text-center">
          {t(locale, 'viz.oversizedUfds', { max: MAX_UFDS_NODES })}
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
