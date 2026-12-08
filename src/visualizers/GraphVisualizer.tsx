import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import { parseTraceNumber, readArrayElements, resolveStepState } from '../types/traceHelpers';

interface ParsedEdge {
  id: string;
  u: number;
  v: number;
  w: number | null;
  edgeIndex: number;
}

interface NodePos {
  x: number;
  y: number;
}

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

interface GraphEdgeSvgProps {
  edge: ParsedEdge;
  from: NodePos;
  to: NodePos;
  directed: boolean;
  hasReverse: boolean;
  isRelaxing: boolean;
  isMst: boolean;
  isInspecting: boolean;
}

const GraphEdgeSvg = React.memo(function GraphEdgeSvg({
  edge,
  from,
  to,
  directed,
  hasReverse,
  isRelaxing,
  isMst,
  isInspecting,
}: GraphEdgeSvgProps) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;

  const nodeRadius = 21;
  const sx = from.x + ux * nodeRadius;
  const sy = from.y + uy * nodeRadius;
  const ex = to.x - ux * (directed ? nodeRadius + 5 : nodeRadius);
  const ey = to.y - uy * (directed ? nodeRadius + 5 : nodeRadius);

  const curveOffset = directed && hasReverse ? 18 : 0;
  const nx = -uy * curveOffset;
  const ny = ux * curveOffset;
  const cx = (sx + ex) / 2 + nx;
  const cy = (sy + ey) / 2 + ny;

  const pathD =
    curveOffset !== 0
      ? `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`
      : `M ${sx} ${sy} L ${ex} ${ey}`;

  const labelX = curveOffset !== 0 ? (sx + 2 * cx + ex) / 4 : (sx + ex) / 2;
  const labelY = curveOffset !== 0 ? (sy + 2 * cy + ey) / 4 : (sy + ey) / 2;

  let stroke = 'var(--border-active)';
  let strokeWidth = 1.5;
  let markerId = 'url(#vm-arrow-neutral)';

  if (isRelaxing) {
    stroke = '#F67070';
    strokeWidth = 2.4;
    markerId = 'url(#vm-arrow-danger)';
  } else if (isMst) {
    stroke = '#22C55E';
    strokeWidth = 2.4;
    markerId = 'url(#vm-arrow-success)';
  } else if (isInspecting) {
    stroke = '#3B82F6';
    strokeWidth = 2.2;
    markerId = 'url(#vm-arrow-primary)';
  }

  return (
    <g>
      <path
        d={pathD}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        markerEnd={directed ? markerId : undefined}
      />
      {edge.w !== null && (
        <g transform={`translate(${labelX}, ${labelY})`}>
          <rect
            x={-11}
            y={-8}
            width={22}
            height={16}
            rx={3}
            fill="var(--bg-panel)"
            stroke={isRelaxing ? '#F67070' : isMst ? '#22C55E' : 'var(--border-subtle)'}
            strokeWidth="1"
          />
          <text
            textAnchor="middle"
            dy="3.5"
            fontSize="10"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="600"
            fill={isRelaxing ? '#F67070' : isMst ? '#22C55E' : 'var(--text-secondary)'}
          >
            {edge.w}
          </text>
        </g>
      )}
    </g>
  );
});

interface GraphNodeSvgProps {
  nodeId: number;
  pos: NodePos;
  isActive: boolean;
  isVisited: boolean;
  isRelaxedTarget: boolean;
  badgeText: string | null;
  onStartDrag: (nodeId: number, e: React.MouseEvent) => void;
}

const GraphNodeSvg = React.memo(function GraphNodeSvg({
  nodeId,
  pos,
  isActive,
  isVisited,
  isRelaxedTarget,
  badgeText,
  onStartDrag,
}: GraphNodeSvgProps) {
  let fill = 'var(--bg-panel)';
  let stroke = 'var(--border-subtle)';
  let strokeWidth = 1.5;

  if (isActive) {
    fill = 'rgba(59, 130, 246, 0.14)';
    stroke = '#3B82F6';
    strokeWidth = 2;
  } else if (isRelaxedTarget) {
    fill = 'rgba(246, 112, 112, 0.14)';
    stroke = '#F67070';
    strokeWidth = 2;
  } else if (isVisited) {
    fill = 'rgba(34, 197, 94, 0.1)';
    stroke = '#22C55E';
    strokeWidth = 1.5;
  }

  return (
    <g
      transform={`translate(${pos.x}, ${pos.y})`}
      onMouseDown={(e) => onStartDrag(nodeId, e)}
      className="cursor-grab active:cursor-grabbing"
    >
      <circle r={20} fill="var(--bg-panel)" />
      <circle r={20} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
      <text
        textAnchor="middle"
        dy="4"
        fontSize="12"
        fontFamily="Inter, system-ui, sans-serif"
        fontWeight="700"
        fill="var(--text-primary)"
      >
        {nodeId}
      </text>
      {badgeText !== null && (
        <g transform="translate(0, -28)">
          <rect
            x={-22}
            y={-9}
            width={44}
            height={16}
            rx={3}
            fill="var(--bg-elevated)"
            stroke={isRelaxedTarget ? '#F67070' : isActive ? '#3B82F6' : 'var(--border-subtle)'}
            strokeWidth="1"
          />
          <text
            textAnchor="middle"
            dy="2.5"
            fontSize="9.5"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="600"
            fill={isRelaxedTarget ? '#F67070' : 'var(--text-primary)'}
          >
            {badgeText}
          </text>
        </g>
      )}
    </g>
  );
});

export interface GraphVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function GraphVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: GraphVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panDragRef = useRef<{ startX: number; startY: number } | null>(null);
  const panRafRef = useRef<number | null>(null);
  const nodeDragRafRef = useRef<number | null>(null);

  const [customPositions, setCustomPositions] = useState<Record<number, NodePos>>({});

  const scheduleApplyTransform = useCallback(() => {
    if (panRafRef.current !== null) return;
    panRafRef.current = requestAnimationFrame(() => {
      panRafRef.current = null;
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
      if (panRafRef.current !== null) cancelAnimationFrame(panRafRef.current);
      if (nodeDragRafRef.current !== null) cancelAnimationFrame(nodeDragRafRef.current);
    };
  }, []);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);

  const { nodeIds, edges, directed, reverseSet, oversized } = useMemo(() => {
    if (!trace || !resolved) {
      return { nodeIds: [] as number[], edges: [] as ParsedEdge[], directed: true, reverseSet: new Set<string>(), oversized: false };
    }
    const pool = trace.valuePool;
    const vid = resolved.activeVarVids[varName];
    const target = vid !== undefined ? pool[vid] : undefined;
    if (!target || target.kind !== 'array') {
      return { nodeIds: [], edges: [], directed: true, reverseSet: new Set<string>(), oversized: false };
    }

    const format = String(options.format || '');
    const explicitDirected =
      options.directed !== undefined ? Boolean(options.directed) : format !== 'edges';

    const parsedEdges: ParsedEdge[] = [];
    const nodesSet = new Set<number>();

    const explicitN =
      typeof options.n === 'number'
        ? options.n
        : typeof options.n === 'string'
        ? getNum(pool, resolved.activeVarVids[options.n]) ?? 0
        : 0;
    const tooLarge = { nodeIds: [] as number[], edges: [] as ParsedEdge[], directed: explicitDirected, reverseSet: new Set<string>(), oversized: true };
    if (explicitN > 2000) return tooLarge;
    const first = options.base === 1 ? 1 : 0;
    for (let i = 0; i < Math.min(explicitN, 2000); i++) nodesSet.add(i + first);

    const targetElems = readArrayElements(target);
    if (targetElems.length > (format === 'edges' ? 5000 : 2000)) return tooLarge;
    if (format === 'edges') {
      targetElems.forEach((eVid, idx) => {
        const ev = pool[eVid];
        if (!ev) return;
        let u: number | null = null;
        let v: number | null = null;
        let w: number | null = null;
          if (ev.kind === 'pair') {
            u = getNum(pool, ev.firstVid);
            v = getNum(pool, ev.secondVid);
          } else if (ev.kind === 'struct') {
          u = getNum(pool, ev.fields.u ?? ev.fields.a ?? ev.fields.from);
          v = getNum(pool, ev.fields.v ?? ev.fields.b ?? ev.fields.to);
          w = getNum(pool, ev.fields.w ?? ev.fields.weight ?? ev.fields.cost);
        } else if (ev.kind === 'array') {
          const evElems = readArrayElements(ev);
          if (evElems.length >= 3) {
            u = getNum(pool, evElems[0]);
            v = getNum(pool, evElems[1]);
            w = getNum(pool, evElems[2]);
          } else if (evElems.length >= 2) {
            u = getNum(pool, evElems[0]);
            v = getNum(pool, evElems[1]);
          }
        }
        if (u !== null && v !== null) {
          nodesSet.add(u);
          nodesSet.add(v);
          parsedEdges.push({ id: `e_${idx}_${u}_${v}`, u, v, w, edgeIndex: idx });
        }
      });
    } else if (format === 'matrix') {
      const n = targetElems.length;
      for (let u = 0; u < n; u++) nodesSet.add(u);
      targetElems.forEach((rowVid, u) => {
        const row = pool[rowVid];
        if (row?.kind !== 'array') return;
        readArrayElements(row).forEach((cellVid, v) => {
          if (parsedEdges.length > 5000) return;
          const w = getNum(pool, cellVid);
          const absent = options.absent === 'none' ? null : Number(options.absent ?? 0);
          if (w !== null && Number.isFinite(w) && w !== absent) {
            parsedEdges.push({ id: `m_${u}_${v}`, u, v, w, edgeIndex: parsedEdges.length });
          }
        });
      });
    } else {
      // Adjacency list: adj[u] contains v or pair(v, w) or [v, w]
      const n = targetElems.length;
      for (let u = 0; u < n; u++) nodesSet.add(u);
      targetElems.forEach((rowVid, u) => {
        const row = pool[rowVid];
        if (row?.kind !== 'array') return;
        readArrayElements(row).forEach((itemVid, j) => {
          if (parsedEdges.length > 5000) return;
          const item = pool[itemVid];
          if (!item) return;
          const numItem = getNum(pool, itemVid);
          if (numItem !== null) {
            nodesSet.add(numItem);
            parsedEdges.push({ id: `a_${u}_${j}`, u, v: numItem, w: null, edgeIndex: parsedEdges.length });
          } else if (item.kind === 'pair') {
            const v = getNum(pool, item.firstVid);
            const w = getNum(pool, item.secondVid);
            if (v !== null) {
              nodesSet.add(v);
              parsedEdges.push({ id: `a_${u}_${j}`, u, v, w, edgeIndex: parsedEdges.length });
            }
          } else if (item.kind === 'array') {
            const itemElems = readArrayElements(item);
            if (itemElems.length >= 1) {
              const v = getNum(pool, itemElems[0]);
              const w = itemElems.length >= 2 ? getNum(pool, itemElems[1]) : null;
              if (v !== null) {
                nodesSet.add(v);
                parsedEdges.push({ id: `a_${u}_${j}`, u, v, w, edgeIndex: parsedEdges.length });
              }
            }
          } else if (item.kind === 'struct') {
            const v = getNum(
              pool,
              item.fields.v ??
                item.fields.to ??
                item.fields.node ??
                item.fields.dest ??
                item.fields.vertex ??
                item.fields.first
            );
            const w = getNum(
              pool,
              item.fields.w ??
                item.fields.weight ??
                item.fields.cost ??
                item.fields.dist ??
                item.fields.d ??
                item.fields.second
            );
            if (v !== null) {
              nodesSet.add(v);
              parsedEdges.push({ id: `a_${u}_${j}`, u, v, w, edgeIndex: parsedEdges.length });
            }
          }
        });
      });
    }

    if (parsedEdges.length > 5000 || nodesSet.size > 2000) return tooLarge;
    const dirEdgeSet = new Set(parsedEdges.map((e) => `${e.u}->${e.v}`));
    const revSet = new Set<string>();
    for (const e of parsedEdges) {
      if (dirEdgeSet.has(`${e.v}->${e.u}`)) {
        revSet.add(`${e.u}->${e.v}`);
      }
    }

    const sortedNodes = Array.from(nodesSet).sort((a, b) => a - b);
    return { nodeIds: sortedNodes, edges: parsedEdges, directed: explicitDirected, reverseSet: revSet, oversized: false };
  }, [trace, resolved, varName, options.format, options.directed, options.n, options.absent, options.base]);

  // Deterministic circular base layout memoized solely by nodeIds signature
  const nodeSig = nodeIds.join(',');
  const basePositions = useMemo(() => {
    const posMap: Record<number, NodePos> = {};
    const count = nodeIds.length;
    if (count === 0) return posMap;
    const cx = 280;
    const cy = 148;
    const rx = Math.min(200, Math.max(90, count * 28));
    const ry = Math.min(106, Math.max(68, count * 18));
    nodeIds.forEach((id, idx) => {
      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      posMap[id] = {
        x: Math.round(cx + rx * Math.cos(angle)),
        y: Math.round(cy + ry * Math.sin(angle)),
      };
    });
    return posMap;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeSig]);

  // Reset custom positions when node count changes
  useEffect(() => {
    setCustomPositions({});
  }, [nodeSig]);

  const positions = useMemo(() => {
    const out: Record<number, NodePos> = {};
    for (const id of nodeIds) {
      out[id] = customPositions[id] ?? basePositions[id] ?? { x: 280, y: 148 };
    }
    return out;
  }, [nodeIds, customPositions, basePositions]);

  const handleStartNodeDrag = useCallback(
    (nodeId: number, startEvent: React.MouseEvent) => {
      startEvent.stopPropagation();
      startEvent.preventDefault();
      const startPos = positions[nodeId] ?? { x: 280, y: 148 };
      const startClientX = startEvent.clientX;
      const startClientY = startEvent.clientY;
      let latestClientX = startClientX;
      let latestClientY = startClientY;

      const flush = () => {
        nodeDragRafRef.current = null;
        const z = zoomRef.current || 1;
        const nextX = startPos.x + (latestClientX - startClientX) / z;
        const nextY = startPos.y + (latestClientY - startClientY) / z;
        setCustomPositions((prev) => ({
          ...prev,
          [nodeId]: { x: nextX, y: nextY },
        }));
      };

      const onMove = (me: MouseEvent) => {
        latestClientX = me.clientX;
        latestClientY = me.clientY;
        if (nodeDragRafRef.current === null) {
          nodeDragRafRef.current = requestAnimationFrame(flush);
        }
      };

      const onUp = () => {
        if (nodeDragRafRef.current !== null) {
          cancelAnimationFrame(nodeDragRafRef.current);
          nodeDragRafRef.current = null;
          flush();
        }
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [positions]
  );

  // Extract live algorithm state overlays (dist, visited, indeg, mst, active node/edge)
  const distVar = typeof options.dist === 'string' ? options.dist : 'dist';
  const visitedVar = typeof options.visited === 'string' ? options.visited : 'vis';
  const indegVar = typeof options.indeg === 'string' ? options.indeg : 'indeg';
  const mstVar = typeof options.mst === 'string' ? options.mst : 'mst';

  const distArr = resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[distVar]) : null;
  const visArr = resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[visitedVar]) : null;
  const indegArr = resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[indegVar]) : null;
  const mstArr = resolved && trace ? getNumArray(trace.valuePool, resolved.activeVarVids[mstVar]) : null;
  const mstEdgeIndexSet = useMemo(() => new Set(mstArr ?? []), [mstArr]);

  const activeNodeU =
    resolved && trace
      ? getNum(trace.valuePool, resolved.activeVarVids['u']) ??
        getNum(trace.valuePool, resolved.activeVarVids['cur']) ??
        getNum(trace.valuePool, resolved.activeVarVids['node'])
      : null;

  const activeKruskalIdx =
    resolved && trace && options.format === 'edges'
      ? getNum(trace.valuePool, resolved.activeVarVids['i'])
      : null;

  const relaxedTargets = useMemo(() => {
    const s = new Set<number>();
    if (!resolved) return s;
    for (const m of resolved.step.mutations) {
      if (m.variableName === distVar && m.indices.length > 0) {
        s.add(m.indices[0]);
      }
    }
    return s;
  }, [resolved, distVar]);

  if (oversized) {
    return (
      <div
        className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
          isMaximized ? 'rounded-lg border border-subtle' : ''
        }`}
      >
        <PanelHeader
          title={`${t(locale, 'viz.graphTitle')} · ${varName}`}
          meta={directed ? t(locale, 'viz.directed') : t(locale, 'viz.undirected')}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div role="status" className="flex-1 flex items-center justify-center p-4 text-xs text-secondary text-center">
          {t(locale, 'viz.oversizedGraph')}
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
        title={`${t(locale, 'viz.graphTitle')} · ${varName}`}
        meta={directed ? t(locale, 'viz.directed') : t(locale, 'viz.undirected')}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            <div className="hidden md:flex items-center gap-2 text-[10px] font-mono text-secondary mr-1">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#3B82F6' }} />
                {t(locale, 'viz.active')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#F67070' }} />
                {t(locale, 'viz.relaxing')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#22C55E' }} />
                {mstArr ? t(locale, 'viz.mstEdge') : t(locale, 'viz.visited')}
              </span>
            </div>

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
                setCustomPositions({});
                scheduleApplyTransform();
              }}
              title={t(locale, 'viz.resetLayout')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <RotateCcwIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      />

      <div
        onMouseDown={(e) => {
          panDragRef.current = {
            startX: e.clientX - panRef.current.x,
            startY: e.clientY - panRef.current.y,
          };
        }}
        onMouseMove={(e) => {
          if (!panDragRef.current) return;
          panRef.current = {
            x: e.clientX - panDragRef.current.startX,
            y: e.clientY - panDragRef.current.startY,
          };
          scheduleApplyTransform();
        }}
        onMouseUp={() => {
          panDragRef.current = null;
        }}
        onMouseLeave={() => {
          panDragRef.current = null;
        }}
        className="viz-dot-grid flex-1 min-h-0 overflow-hidden cursor-grab active:cursor-grabbing"
      >
        {nodeIds.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted p-4">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        ) : (
          <svg
            width="100%"
            height="100%"
            viewBox="0 0 560 300"
            preserveAspectRatio="xMidYMid meet"
            className="block select-none"
          >
            <defs>
              {[
                { id: 'vm-arrow-neutral', color: 'var(--border-active)' },
                { id: 'vm-arrow-primary', color: '#3B82F6' },
                { id: 'vm-arrow-danger', color: '#F67070' },
                { id: 'vm-arrow-success', color: '#22C55E' },
              ].map((m) => (
                <marker
                  key={m.id}
                  id={m.id}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={m.color} />
                </marker>
              ))}
            </defs>

            <g
              ref={transformGroupRef}
              transform={`translate(${panRef.current.x}, ${panRef.current.y}) scale(${zoomRef.current})`}
            >
              {edges.map((edge) => {
                const from = positions[edge.u];
                const to = positions[edge.v];
                if (!from || !to) return null;
                const isRelaxing =
                  activeNodeU === edge.u && relaxedTargets.has(edge.v);
                const isMst = mstEdgeIndexSet.has(edge.edgeIndex);
                const isInspecting = activeKruskalIdx === edge.edgeIndex;
                return (
                  <GraphEdgeSvg
                    key={edge.id}
                    edge={edge}
                    from={from}
                    to={to}
                    directed={directed}
                    hasReverse={reverseSet.has(`${edge.u}->${edge.v}`)}
                    isRelaxing={isRelaxing}
                    isMst={isMst}
                    isInspecting={isInspecting}
                  />
                );
              })}

              {nodeIds.map((id) => {
                const pos = positions[id];
                let badgeText: string | null = null;
                if (distArr && id < distArr.length) {
                  const d = distArr[id];
                  badgeText = d >= 1e8 ? 'd=∞' : `d=${d}`;
                } else if (indegArr && id < indegArr.length) {
                  badgeText = `in=${indegArr[id]}`;
                }
                const isVisited = Boolean(
                  (visArr && visArr[id]) ||
                    (distArr && distArr[id] !== undefined && distArr[id] < 1e8 && activeNodeU !== id)
                );

                return (
                  <GraphNodeSvg
                    key={id}
                    nodeId={id}
                    pos={pos}
                    isActive={activeNodeU === id}
                    isVisited={isVisited}
                    isRelaxedTarget={relaxedTargets.has(id)}
                    badgeText={badgeText}
                    onStartDrag={handleStartNodeDrag}
                  />
                );
              })}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
});
