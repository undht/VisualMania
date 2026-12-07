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

interface UfdsNodeLayout {
  id: number;
  parentId: number;
  isRoot: boolean;
  x: number;
  y: number;
}

const UfdsNodeSvg = React.memo(function UfdsNodeSvg({
  node,
  badge,
  isInFindPath,
  isCompressed,
  isUnionMutated,
}: {
  node: UfdsNodeLayout;
  badge: string | null;
  isInFindPath: boolean;
  isCompressed: boolean;
  isUnionMutated: boolean;
}) {
  let fill = 'var(--bg-panel)';
  let stroke = node.isRoot ? 'var(--border-active)' : 'var(--border-subtle)';
  let strokeWidth = node.isRoot ? 2 : 1.5;

  if (isUnionMutated) {
    fill = 'rgba(246, 112, 112, 0.14)';
    stroke = '#F67070';
    strokeWidth = 2;
  } else if (isCompressed) {
    fill = 'rgba(34, 197, 94, 0.12)';
    stroke = '#22C55E';
    strokeWidth = 2;
  } else if (isInFindPath) {
    fill = 'rgba(234, 179, 8, 0.12)';
    stroke = '#EAB308';
    strokeWidth = 2;
  } else if (node.isRoot) {
    fill = 'rgba(59, 130, 246, 0.1)';
    stroke = '#3B82F6';
  }

  return (
    <g transform={`translate(${node.x}, ${node.y})`}>
      <circle r={18} fill="var(--bg-panel)" />
      <circle r={18} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
      <text
        textAnchor="middle"
        dy="4"
        fontSize="11.5"
        fontFamily="Inter, system-ui, sans-serif"
        fontWeight="700"
        fill="var(--text-primary)"
      >
        {node.id}
      </text>
      {node.isRoot && badge && (
        <text
          y={-23}
          textAnchor="middle"
          fontSize="9"
          fontFamily="Inter, system-ui, sans-serif"
          fontWeight="600"
          fill="#3B82F6"
        >
          {badge}
        </text>
      )}
    </g>
  );
});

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
  const parentArr =
    resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[varName]) : null;
  const rankVar = typeof options.rank === 'string' ? options.rank : 'rk';
  const sizeVar = typeof options.size === 'string' ? options.size : 'sz';
  const rankArr =
    resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[rankVar]) : null;
  const sizeArr =
    resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[sizeVar]) : null;

  const MAX_UFDS_NODES = 256;
  const isOversized = (parentArr?.length ?? 0) > MAX_UFDS_NODES;
  const parentSig = parentArr && !isOversized ? parentArr.join(',') : '';

  const { nodes, rootCount, svgW, svgH } = useMemo(() => {
    if (!parentArr || parentArr.length === 0 || isOversized) {
      return { nodes: [] as UfdsNodeLayout[], rootCount: 0, svgW: 480, svgH: 180 };
    }
    const n = parentArr.length;
    const children: number[][] = Array.from({ length: n }, () => []);
    const roots: number[] = [];

    for (let i = 0; i < n; i++) {
      const p = parentArr[i];
      if (p === i || p < 0 || p >= n) {
        roots.push(i);
      } else {
        children[p].push(i);
      }
    }

    const layout: UfdsNodeLayout[] = [];
    const xGap = 54;
    const yGap = 62;
    let leafCursor = 0;

    const place = (id: number, depth: number, visited: Set<number>): number => {
      if (visited.has(id)) return leafCursor * xGap + 36;
      visited.add(id);
      const kids = children[id];
      let x: number;
      if (kids.length === 0) {
        x = leafCursor * xGap + 36;
        leafCursor++;
      } else {
        const xs = kids.map((k) => place(k, depth + 1, visited));
        x = (xs[0] + xs[xs.length - 1]) / 2;
      }
      const y = depth * yGap + 38;
      layout.push({
        id,
        parentId: parentArr[id],
        isRoot: parentArr[id] === id || parentArr[id] < 0 || parentArr[id] >= n,
        x,
        y,
      });
      return x;
    };

    const visited = new Set<number>();
    roots.forEach((r) => {
      place(r, 0, visited);
      leafCursor += 0.35;
    });

    const maxX = Math.max(460, ...layout.map((nd) => nd.x + 36));
    const maxY = Math.max(160, ...layout.map((nd) => nd.y + 32));
    return { nodes: layout, rootCount: roots.length, svgW: maxX, svgH: maxY };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentSig]);

  const posById = useMemo(() => {
    const map: Record<number, UfdsNodeLayout> = {};
    for (const nd of nodes) map[nd.id] = nd;
    return map;
  }, [nodes]);

  const inFindCall = Boolean(
    resolved?.callStack.some((f) => /find/i.test(f.functionName))
  );

  const findPathNodes = useMemo(() => {
    const s = new Set<number>();
    if (!resolved || !trace) return s;
    for (const f of resolved.callStack) {
      if (/find/i.test(f.functionName)) {
        const firstArgVid = Object.values(f.args)[0];
        const v = getNum(trace.valuePool, firstArgVid);
        if (v !== null) s.add(v);
      }
    }
    return s;
  }, [resolved, trace]);

  const mutatedSet = useMemo(() => {
    const s = new Set<number>();
    if (!resolved) return s;
    for (const m of resolved.step.mutations) {
      if (m.variableName === varName && m.indices.length > 0) {
        s.add(m.indices[0]);
      }
    }
    return s;
  }, [resolved, varName]);

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.ufdsTitle')} · ${varName}`}
        meta={t(locale, 'viz.roots', { count: rootCount })}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                zoomRef.current = Math.max(0.5, +(zoomRef.current - 0.15).toFixed(2));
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
          {t(locale, 'viz.oversizedUfds', { max: MAX_UFDS_NODES })}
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
        {nodes.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted p-4">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        ) : (
          <svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${svgW} ${svgH}`}
            preserveAspectRatio="xMidYMid meet"
            className="block select-none"
          >
            <g
              ref={transformGroupRef}
              transform={`translate(${panRef.current.x}, ${panRef.current.y}) scale(${zoomRef.current})`}
            >
              {nodes.map((nd) => {
                if (nd.isRoot) return null;
                const parent = posById[nd.parentId];
                if (!parent) return null;
                const isComp = inFindCall && mutatedSet.has(nd.id);
                const isUnion = !inFindCall && mutatedSet.has(nd.id);
                const isFindEdge = findPathNodes.has(nd.id);
                return (
                  <line
                    key={`e_${nd.id}`}
                    x1={nd.x}
                    y1={nd.y - 18}
                    x2={parent.x}
                    y2={parent.y + 18}
                    stroke={
                      isUnion
                        ? '#F67070'
                        : isComp
                        ? '#22C55E'
                        : isFindEdge
                        ? '#EAB308'
                        : 'var(--border-active)'
                    }
                    strokeWidth={isUnion || isComp || isFindEdge ? 2.2 : 1.5}
                  />
                );
              })}

              {nodes.map((nd) => {
                const badge =
                  rankArr && nd.id < rankArr.length
                    ? `rk=${rankArr[nd.id]}`
                    : sizeArr && nd.id < sizeArr.length
                    ? `sz=${sizeArr[nd.id]}`
                    : null;
                const isComp = inFindCall && mutatedSet.has(nd.id);
                const isUnion = !inFindCall && mutatedSet.has(nd.id);
                return (
                  <UfdsNodeSvg
                    key={nd.id}
                    node={nd}
                    badge={badge}
                    isInFindPath={findPathNodes.has(nd.id)}
                    isCompressed={isComp}
                    isUnionMutated={isUnion}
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
