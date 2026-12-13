import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import {
  formatTraceValueShort,
  parseTraceNumber,
  readArrayElements,
  resolveStepState,
} from '../types/traceHelpers';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import { resolveStructureVid } from './structures/extractor';
import { ZoomControls } from './ZoomControls';
import { createSvgViewBoxMapper, getSvgViewBoxScale, useZoomPan } from './useZoomPan';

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

const LENSES: readonly LensDefinition[] = [
  { id: 'graph', labelKey: 'viz.lensGraph', fallbackLabel: 'Graph' },
  { id: 'adj', labelKey: 'viz.lensAdjacency', fallbackLabel: 'Adjacency' },
];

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
  isHovered: boolean;
  markerPrefix: string;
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
  isHovered,
  markerPrefix,
}: GraphEdgeSvgProps) {
  let stroke = 'var(--border-active)';
  let strokeWidth = 1.5;
  let markerId = `url(#${markerPrefix}-neutral)`;

  if (isRelaxing) {
    stroke = '#f59e0b';
    strokeWidth = 2.4;
    markerId = `url(#${markerPrefix}-warn)`;
  } else if (isMst) {
    stroke = '#10b981';
    strokeWidth = 2.4;
    markerId = `url(#${markerPrefix}-success)`;
  } else if (isInspecting || isHovered) {
    stroke = '#38bdf8';
    strokeWidth = 2.2;
    markerId = `url(#${markerPrefix}-primary)`;
  }

  let pathD: string;
  let labelX: number;
  let labelY: number;

  if (edge.u === edge.v) {
    // Smooth self-loop arc above node
    const lx = from.x;
    const ly = from.y - 20;
    pathD = `M ${lx - 8} ${ly + 2} C ${lx - 26} ${ly - 34}, ${lx + 26} ${ly - 34}, ${lx + 8} ${ly + 2}`;
    labelX = lx;
    labelY = ly - 32;
  } else {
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

    pathD =
      curveOffset !== 0
        ? `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`
        : `M ${sx} ${sy} L ${ex} ${ey}`;
    labelX = curveOffset !== 0 ? (sx + 2 * cx + ex) / 4 : (sx + ex) / 2;
    labelY = curveOffset !== 0 ? (sy + 2 * cy + ey) / 4 : (sy + ey) / 2;
  }

  const wStr = edge.w !== null ? String(edge.w) : '';
  const pillW = Math.max(22, wStr.length * 6.8 + 8);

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
            x={-pillW / 2}
            y={-8}
            width={pillW}
            height={16}
            rx={3}
            fill="var(--bg-panel)"
            stroke={isRelaxing ? '#f59e0b' : isMst ? '#10b981' : 'var(--border-subtle)'}
            strokeWidth="1"
          />
          <text
            textAnchor="middle"
            dy="3.5"
            fontSize="10"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
            fontWeight="600"
            fill={isRelaxing ? '#fbbf24' : isMst ? '#34d399' : 'var(--text-secondary)'}
          >
            {wStr}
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
  isHovered: boolean;
  badgeText: string | null;
  onStartDrag: (nodeId: number, e: React.MouseEvent) => void;
  onHover: () => void;
  onLeave: () => void;
}

const GraphNodeSvg = React.memo(function GraphNodeSvg({
  nodeId,
  pos,
  isActive,
  isVisited,
  isRelaxedTarget,
  isHovered,
  badgeText,
  onStartDrag,
  onHover,
  onLeave,
}: GraphNodeSvgProps) {
  let fill = 'var(--bg-panel)';
  let stroke = 'var(--border-subtle)';
  let strokeWidth = 1.5;

  if (isActive) {
    fill = 'rgba(56, 189, 248, 0.20)';
    stroke = '#38bdf8';
    strokeWidth = 2.1;
  } else if (isRelaxedTarget) {
    fill = 'rgba(245, 158, 11, 0.20)';
    stroke = '#f59e0b';
    strokeWidth = 2;
  } else if (isVisited) {
    fill = 'rgba(16, 185, 129, 0.14)';
    stroke = '#10b981';
    strokeWidth = 1.6;
  }

  const badgeW = badgeText !== null ? Math.max(40, badgeText.length * 6.5 + 10) : 0;

  return (
    <g
      data-no-pan="true"
      transform={`translate(${pos.x}, ${pos.y})`}
      onMouseDown={(e) => onStartDrag(nodeId, e)}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      className="cursor-grab active:cursor-grabbing"
    >
      <circle r={20} fill="var(--bg-panel)" />
      <circle
        r={20}
        fill={fill}
        stroke={isHovered ? '#93c5fd' : stroke}
        strokeWidth={isHovered ? 2.4 : strokeWidth}
      />
      <text
        textAnchor="middle"
        dy="4"
        fontSize="12"
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        fontWeight="700"
        fill="var(--text-primary)"
      >
        {nodeId}
      </text>
      {badgeText !== null && (
        <g transform="translate(0, -28)">
          <rect
            x={-badgeW / 2}
            y={-9}
            width={badgeW}
            height={16}
            rx={3}
            fill="var(--bg-elevated)"
            stroke={isRelaxedTarget ? '#f59e0b' : isActive ? '#38bdf8' : 'var(--border-subtle)'}
            strokeWidth="1"
          />
          <text
            textAnchor="middle"
            dy="2.5"
            fontSize="9.5"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
            fontWeight="600"
            fill={isRelaxedTarget ? '#fbbf24' : 'var(--text-primary)'}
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
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const markerPrefix = `gm-${uid}`;

  const structureKey =
    typeof options.structureId === 'string' ? options.structureId : viewId;
  const ownerFrameId =
    typeof options.ownerFrameId === 'string' ? options.ownerFrameId : undefined;

  const {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  } = useStructureLens(
    structureKey,
    ['graph', 'adj'],
    options.mode === 'adj_list' ? 'adj' : 'graph',
    'adj'
  );

  const { hoveredEntity, setHoveredEntity, clearHover } = useHoverEntity();

  const transformGroupRef = useRef<SVGGElement | null>(null);
  const nodeDragRafRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const [customPositions, setCustomPositions] = useState<Record<number, NodePos>>({});

  const { viewportRef, viewportElRef, zoomLabelRef, getState, zoomBy, fitToBounds, resetView } =
    useZoomPan({
      minScale: 0.25,
      maxScale: 5,
      mapPoint: useMemo(() => createSvgViewBoxMapper(() => ({ width: 560, height: 320 })), []),
      onTransform: useCallback((s) => {
        transformGroupRef.current?.setAttribute(
          'transform',
          `translate(${s.tx}, ${s.ty}) scale(${s.scale})`
        );
      }, []),
      onReset: useCallback(() => setCustomPositions({}), []),
      resetKey: varName,
    });

  useEffect(() => {
    return () => {
      if (nodeDragRafRef.current !== null) cancelAnimationFrame(nodeDragRafRef.current);
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);

  const { nodeIds, edges, directed, reverseSet, oversized } = useMemo(() => {
    if (!trace || !resolved) {
      return {
        nodeIds: [] as number[],
        edges: [] as ParsedEdge[],
        directed: true,
        reverseSet: new Set<string>(),
        oversized: false,
      };
    }
    const pool = trace.valuePool;
    const vid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
    const target = vid !== undefined ? pool[vid] : undefined;
    if (!target || target.kind !== 'array') {
      return { nodeIds: [], edges: [], directed: true, reverseSet: new Set<string>(), oversized: false };
    }

    const format = String(
      options.mode === 'adj_matrix' ? 'matrix' : options.format || ''
    );
    const explicitDirected =
      options.directed !== undefined ? Boolean(options.directed) : format !== 'edges';

    const rawEdges: ParsedEdge[] = [];
    const nodesSet = new Set<number>();

    const explicitN =
      typeof options.n === 'number'
        ? options.n
        : typeof options.n === 'string'
        ? getNum(pool, resolveStructureVid(trace, resolved, options.n, ownerFrameId)) ?? 0
        : 0;
    const tooLarge = {
      nodeIds: [] as number[],
      edges: [] as ParsedEdge[],
      directed: explicitDirected,
      reverseSet: new Set<string>(),
      oversized: true,
    };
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
          rawEdges.push({ id: `e_${idx}_${u}_${v}`, u, v, w, edgeIndex: idx });
        }
      });
    } else if (format === 'matrix') {
      const n = targetElems.length;
      for (let u = 0; u < n; u++) nodesSet.add(u);
      targetElems.forEach((rowVid, u) => {
        const row = pool[rowVid];
        if (row?.kind !== 'array') return;
        readArrayElements(row).forEach((cellVid, v) => {
          if (rawEdges.length > 5000) return;
          const w = getNum(pool, cellVid);
          const absent = options.absent === 'none' ? null : Number(options.absent ?? 0);
          if (w !== null && Number.isFinite(w) && w !== absent) {
            rawEdges.push({ id: `m_${u}_${v}`, u, v, w, edgeIndex: rawEdges.length });
          }
        });
      });
    } else {
      const n = targetElems.length;
      for (let u = 0; u < n; u++) nodesSet.add(u);
      targetElems.forEach((rowVid, u) => {
        const row = pool[rowVid];
        if (row?.kind !== 'array') return;
        readArrayElements(row).forEach((itemVid, j) => {
          if (rawEdges.length > 5000) return;
          const item = pool[itemVid];
          if (!item) return;
          const numItem = getNum(pool, itemVid);
          if (numItem !== null) {
            nodesSet.add(numItem);
            rawEdges.push({ id: `a_${u}_${j}`, u, v: numItem, w: null, edgeIndex: rawEdges.length });
          } else if (item.kind === 'pair') {
            const v = getNum(pool, item.firstVid);
            const w = getNum(pool, item.secondVid);
            if (v !== null) {
              nodesSet.add(v);
              rawEdges.push({ id: `a_${u}_${j}`, u, v, w, edgeIndex: rawEdges.length });
            }
          } else if (item.kind === 'array') {
            const itemElems = readArrayElements(item);
            if (itemElems.length >= 1) {
              const v = getNum(pool, itemElems[0]);
              const w = itemElems.length >= 2 ? getNum(pool, itemElems[1]) : null;
              if (v !== null) {
                nodesSet.add(v);
                rawEdges.push({ id: `a_${u}_${j}`, u, v, w, edgeIndex: rawEdges.length });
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
              rawEdges.push({ id: `a_${u}_${j}`, u, v, w, edgeIndex: rawEdges.length });
            }
          }
        });
      });
    }

    if (rawEdges.length > 5000 || nodesSet.size > 2000) return tooLarge;

    // Deduplicate undirected reciprocal edges while keeping self-loops & directed arcs
    let finalEdges = rawEdges;
    if (!explicitDirected) {
      const seenUndirected = new Set<string>();
      finalEdges = rawEdges.filter((e) => {
        const lo = Math.min(e.u, e.v);
        const hi = Math.max(e.u, e.v);
        const key = `${lo}-${hi}-${e.w ?? ''}`;
        if (seenUndirected.has(key)) return false;
        seenUndirected.add(key);
        return true;
      });
    }

    const dirEdgeSet = new Set(finalEdges.map((e) => `${e.u}->${e.v}`));
    const revSet = new Set<string>();
    for (const e of finalEdges) {
      if (e.u !== e.v && dirEdgeSet.has(`${e.v}->${e.u}`)) {
        revSet.add(`${e.u}->${e.v}`);
      }
    }

    const sortedNodes = Array.from(nodesSet).sort((a, b) => a - b);
    return {
      nodeIds: sortedNodes,
      edges: finalEdges,
      directed: explicitDirected,
      reverseSet: revSet,
      oversized: false,
    };
  }, [trace, resolved, varName, ownerFrameId, options.format, options.mode, options.directed, options.n, options.absent, options.base]);

  // Deterministic concentric/circular layout keyed by nodeIds topology so pan/node-positions stay stable
  const nodeSig = nodeIds.join(',');
  const basePositions = useMemo(() => {
    const posMap: Record<number, NodePos> = {};
    const count = nodeIds.length;
    if (count === 0) return posMap;
    const cx = 280;
    const cy = 160;
    if (count > 18) {
      const innerCount = Math.ceil(count * 0.4);
      const outerCount = count - innerCount;
      nodeIds.forEach((id, idx) => {
        if (idx < innerCount) {
          const a = (2 * Math.PI * idx) / innerCount - Math.PI / 2;
          posMap[id] = {
            x: Math.round(cx + 125 * Math.cos(a)),
            y: Math.round(cy + 70 * Math.sin(a)),
          };
        } else {
          const j = idx - innerCount;
          const a = (2 * Math.PI * j) / Math.max(1, outerCount) - Math.PI / 2;
          posMap[id] = {
            x: Math.round(cx + 225 * Math.cos(a)),
            y: Math.round(cy + 122 * Math.sin(a)),
          };
        }
      });
    } else {
      const rx = Math.min(205, Math.max(92, count * 28));
      const ry = Math.min(112, Math.max(68, count * 18));
      nodeIds.forEach((id, idx) => {
        const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
        posMap[id] = {
          x: Math.round(cx + rx * Math.cos(angle)),
          y: Math.round(cy + ry * Math.sin(angle)),
        };
      });
    }
    return posMap;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeSig]);

  useEffect(() => {
    setCustomPositions({});
  }, [nodeSig]);

  const positions = useMemo(() => {
    const out: Record<number, NodePos> = {};
    for (const id of nodeIds) {
      out[id] = customPositions[id] ?? basePositions[id] ?? { x: 280, y: 160 };
    }
    return out;
  }, [nodeIds, customPositions, basePositions]);

  const handleStartNodeDrag = useCallback(
    (nodeId: number, startEvent: React.MouseEvent) => {
      startEvent.stopPropagation();
      startEvent.preventDefault();
      dragCleanupRef.current?.();
      const startPos = positions[nodeId] ?? { x: 280, y: 160 };
      const startClientX = startEvent.clientX;
      const startClientY = startEvent.clientY;
      let latestClientX = startClientX;
      let latestClientY = startClientY;

      const flush = () => {
        nodeDragRafRef.current = null;
        const camScale = getState().scale || 1;
        const rect = viewportElRef.current?.getBoundingClientRect();
        const svgScale = rect ? getSvgViewBoxScale(rect, { width: 560, height: 320 }) : 1;
        const z = camScale * svgScale || 1;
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

      const cleanup = () => {
        if (nodeDragRafRef.current !== null) {
          cancelAnimationFrame(nodeDragRafRef.current);
          nodeDragRafRef.current = null;
          flush();
        }
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', cleanup);
        dragCleanupRef.current = null;
      };

      dragCleanupRef.current = cleanup;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', cleanup);
    },
    [positions, getState, viewportElRef]
  );

  const distVar = typeof options.dist === 'string' ? options.dist : 'dist';
  const visitedVar = typeof options.visited === 'string' ? options.visited : 'vis';
  const indegVar = typeof options.indeg === 'string' ? options.indeg : 'indeg';
  const mstVar = typeof options.mst === 'string' ? options.mst : 'mst';

  const distArr =
    resolved && trace
      ? getNumArray(trace.valuePool, resolveStructureVid(trace, resolved, distVar, ownerFrameId))
      : null;
  const visArr =
    resolved && trace
      ? getNumArray(trace.valuePool, resolveStructureVid(trace, resolved, visitedVar, ownerFrameId))
      : null;
  const indegArr =
    resolved && trace
      ? getNumArray(trace.valuePool, resolveStructureVid(trace, resolved, indegVar, ownerFrameId))
      : null;
  const mstArr =
    resolved && trace
      ? getNumArray(trace.valuePool, resolveStructureVid(trace, resolved, mstVar, ownerFrameId))
      : null;
  const mstEdgeIndexSet = useMemo(() => new Set(mstArr ?? []), [mstArr]);

  const activeNodeU =
    resolved && trace
      ? getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'u', ownerFrameId)) ??
        getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'cur', ownerFrameId)) ??
        getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'node', ownerFrameId))
      : null;

  const activeKruskalIdx =
    resolved && trace && options.format === 'edges'
      ? getNum(trace.valuePool, resolveStructureVid(trace, resolved, 'i', ownerFrameId))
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

  // Extract live frontier container (BFS queue / Dijkstra pq / stack) for Adjacency & Frontier lens
  const frontierItems = useMemo(() => {
    if (!trace || !resolved) return [] as Array<{ name: string; items: string[] }>;
    const out: Array<{ name: string; items: string[] }> = [];
    const seen = new Set<string>();
    const scanMap = (m: Record<string, number>) => {
      for (const [k, vId] of Object.entries(m)) {
        if (seen.has(k)) continue;
        const val = trace.valuePool[vId];
        if (!val) continue;
        if (val.kind === 'stl_linear' && (val.container === 'queue' || val.container === 'deque' || val.container === 'stack')) {
          seen.add(k);
          out.push({
            name: `${val.container} ${k}`,
            items: val.elementVids.slice(0, 24).map((id) => formatTraceValueShort(trace.valuePool, id)),
          });
        } else if (val.kind === 'stl_heap') {
          seen.add(k);
          out.push({
            name: `pq ${k}`,
            items: val.heapNodeVids.slice(0, 24).map((id) => formatTraceValueShort(trace.valuePool, id)),
          });
        }
      }
    };
    scanMap(resolved.globals);
    for (const f of resolved.callStack) scanMap(f.locals);
    return out;
  }, [trace, resolved]);

  const hoveredNodeId =
    hoveredEntity?.structureId === structureKey && typeof hoveredEntity.nodeId === 'number'
      ? hoveredEntity.nodeId
      : null;

  const adjByNode = useMemo(() => {
    const map = new Map<number, ParsedEdge[]>();
    for (const id of nodeIds) map.set(id, []);
    for (const e of edges) {
      map.get(e.u)?.push(e);
      if (!directed && e.u !== e.v) {
        map.get(e.v)?.push({ ...e, u: e.v, v: e.u });
      }
    }
    return map;
  }, [nodeIds, edges, directed]);

  const renderGraphLens = () => {
    const cam = getState();
    return (
      <div
        ref={viewportRef}
        className="viz-dot-grid flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing"
      >
        {nodeIds.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted p-4">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        ) : (
          <svg
            width="100%"
            height="100%"
            viewBox="0 0 560 320"
            preserveAspectRatio="xMidYMid meet"
            className="block select-none"
          >
            <defs>
              {[
                { id: `${markerPrefix}-neutral`, color: 'var(--border-active)' },
                { id: `${markerPrefix}-primary`, color: '#38bdf8' },
                { id: `${markerPrefix}-warn`, color: '#f59e0b' },
                { id: `${markerPrefix}-success`, color: '#10b981' },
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
              transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}
            >
              {edges.map((edge) => {
                const from = positions[edge.u];
                const to = positions[edge.v];
                if (!from || !to) return null;
                const isRelaxing =
                  activeNodeU === edge.u && relaxedTargets.has(edge.v);
                const isMst = mstEdgeIndexSet.has(edge.edgeIndex);
                const isInspecting = activeKruskalIdx === edge.edgeIndex;
                const isHovered =
                  hoveredNodeId !== null && (edge.u === hoveredNodeId || edge.v === hoveredNodeId);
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
                    isHovered={isHovered}
                    markerPrefix={markerPrefix}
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
                    isHovered={hoveredNodeId === id}
                    badgeText={badgeText}
                    onStartDrag={handleStartNodeDrag}
                    onHover={() =>
                      setHoveredEntity({ structureId: structureKey, nodeId: id, indices: [id] })
                    }
                    onLeave={clearHover}
                  />
                );
              })}
            </g>
          </svg>
        )}
      </div>
    );
  };

  const renderAdjacencyLens = () => (
    <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto font-mono text-[11px] flex flex-col gap-3">
      {frontierItems.length > 0 && (
        <div className="flex flex-col gap-1.5 border-b border-subtle pb-2">
          {frontierItems.map((fr) => (
            <div key={fr.name} className="flex items-center gap-2 flex-wrap">
              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-300 font-semibold shrink-0">
                {fr.name}
              </span>
              {fr.items.length === 0 ? (
                <span className="text-muted">[]</span>
              ) : (
                fr.items.map((it, idx) => (
                  <span
                    key={idx}
                    className="px-1.5 py-0.5 rounded border border-subtle bg-elevated text-primary"
                  >
                    {it}
                  </span>
                ))
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-1">
        {nodeIds.map((id) => {
          const list = adjByNode.get(id) ?? [];
          const isActive = activeNodeU === id;
          const isHover = hoveredNodeId === id;
          const isVisited = Boolean(
            (visArr && visArr[id]) ||
              (distArr && distArr[id] !== undefined && distArr[id] < 1e8 && !isActive)
          );
          const distText =
            distArr && id < distArr.length
              ? distArr[id] >= 1e8
                ? '∞'
                : String(distArr[id])
              : null;

          return (
            <div
              key={id}
              onMouseEnter={() =>
                setHoveredEntity({ structureId: structureKey, nodeId: id, indices: [id] })
              }
              onMouseLeave={clearHover}
              className={`flex items-center gap-2 px-2 py-1 rounded border transition-colors cursor-pointer ${
                isActive
                  ? 'border-sky-400 bg-sky-500/15'
                  : isHover
                  ? 'border-sky-500/60 bg-elevated'
                  : isVisited
                  ? 'border-emerald-500/35 bg-emerald-500/10'
                  : 'border-subtle/50 bg-panel'
              }`}
            >
              <span className="w-8 font-bold text-primary shrink-0">[{id}]</span>
              {distText !== null && (
                <span className="w-12 text-muted text-[10px] shrink-0">d={distText}</span>
              )}
              <div className="flex flex-wrap gap-1 flex-1 min-w-0">
                {list.length === 0 ? (
                  <span className="text-muted/60">∅</span>
                ) : (
                  list.map((ed, idx) => (
                    <span
                      key={idx}
                      className="px-1.5 py-0.5 rounded border border-subtle/60 bg-base/50 text-secondary"
                    >
                      {ed.v}
                      {ed.w !== null ? ` (w=${ed.w})` : ''}
                    </span>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderLensBody = (id: string) =>
    id === 'adj' ? renderAdjacencyLens() : renderGraphLens();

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
          <div className="flex items-center gap-2 flex-wrap">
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
              onFit={() => fitToBounds(560, 320)}
              onReset={resetView}
              resetTitle={t(locale, 'viz.resetLayout')}
            />
          </div>
        }
      />

      {oversized ? (
        <div
          role="status"
          className="flex-1 flex items-center justify-center p-4 text-xs text-secondary text-center"
        >
          {t(locale, 'viz.oversizedGraph')}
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
