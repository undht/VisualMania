import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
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

const MAX_TREE_NODES = 127;

interface TreeNode {
  id: number;
  label: string;
  left: number | null;
  right: number | null;
}

interface ListNode {
  id: number;
  label: string;
  next: number | null;
}

export interface TreeListVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

function readNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  return vid !== undefined ? parseTraceNumber(pool[vid]) : null;
}

export default React.memo(function TreeListVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: TreeListVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const transformRef = useRef<SVGGElement | null>(null);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef<{ startX: number; startY: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const applyTransform = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (transformRef.current) {
        transformRef.current.setAttribute(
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

  const parsed = useMemo(() => {
    if (!trace || !resolved) {
      return { mode: 'tree' as const, treeNodes: [] as TreeNode[], listNodes: [] as ListNode[], rootId: 0 };
    }
    const pool = trace.valuePool;
    const vid = resolved.activeVarVids[varName];
    const target = vid !== undefined ? pool[vid] : undefined;
    if (!target || target.kind !== 'array') {
      return { mode: 'tree' as const, treeNodes: [] as TreeNode[], listNodes: [] as ListNode[], rootId: 0 };
    }

    const elems = readArrayElements(target).slice(0, MAX_TREE_NODES);
    const first = elems[0] !== undefined ? pool[elems[0]] : undefined;
    const explicitMode = String(options.mode || '');

    // Struct-based linked list: struct Node { val, next }
    const isList =
      explicitMode === 'list' ||
      (first?.kind === 'struct' && 'next' in first.fields && !('left' in first.fields));

    if (isList) {
      const nextArrVid = typeof options.next === 'string' ? resolved.activeVarVids[options.next] : undefined;
      const nextArr = nextArrVid !== undefined && pool[nextArrVid]?.kind === 'array'
        ? readArrayElements(pool[nextArrVid] as Extract<TraceValue, { kind: 'array' }>)
        : null;
      const listNodes: ListNode[] = elems.map((eVid, idx) => {
        const ev = pool[eVid];
        if (ev?.kind === 'struct') {
          const valVid = ev.fields.val ?? ev.fields.v ?? ev.fields.data ?? ev.fields.key;
          const n = readNum(pool, ev.fields.next);
          return {
            id: idx,
            label: valVid !== undefined ? formatTraceValueShort(pool, valVid) : String(idx),
            next: n !== null && n >= 0 && n < elems.length ? n : null,
          };
        }
        const n = nextArr ? readNum(pool, nextArr[idx]) : idx + 1 < elems.length ? idx + 1 : null;
        return {
          id: idx,
          label: formatTraceValueShort(pool, eVid),
          next: n !== null && n >= 0 && n < elems.length ? n : null,
        };
      });
      return { mode: 'list' as const, treeNodes: [] as TreeNode[], listNodes, rootId: 0 };
    }

    // Binary tree: struct { val, left, right } OR separate left/right arrays OR heap-indexed array
    const leftArrVid = typeof options.left === 'string' ? resolved.activeVarVids[options.left] : undefined;
    const rightArrVid = typeof options.right === 'string' ? resolved.activeVarVids[options.right] : undefined;
    const leftArr = leftArrVid !== undefined && pool[leftArrVid]?.kind === 'array'
      ? readArrayElements(pool[leftArrVid] as Extract<TraceValue, { kind: 'array' }>)
      : null;
    const rightArr = rightArrVid !== undefined && pool[rightArrVid]?.kind === 'array'
      ? readArrayElements(pool[rightArrVid] as Extract<TraceValue, { kind: 'array' }>)
      : null;

    const treeNodes: TreeNode[] = [];
    if (first?.kind === 'struct' && ('left' in first.fields || 'l' in first.fields)) {
      elems.forEach((eVid, idx) => {
        const ev = pool[eVid];
        if (ev?.kind !== 'struct') return;
        const valVid = ev.fields.val ?? ev.fields.v ?? ev.fields.key ?? ev.fields.data;
        const l = readNum(pool, ev.fields.left ?? ev.fields.l);
        const r = readNum(pool, ev.fields.right ?? ev.fields.r);
        treeNodes.push({
          id: idx,
          label: valVid !== undefined ? formatTraceValueShort(pool, valVid) : String(idx),
          left: l !== null && l >= 0 && l < elems.length ? l : null,
          right: r !== null && r >= 0 && r < elems.length ? r : null,
        });
      });
    } else if (leftArr && rightArr) {
      elems.forEach((eVid, idx) => {
        const l = readNum(pool, leftArr[idx]);
        const r = readNum(pool, rightArr[idx]);
        treeNodes.push({
          id: idx,
          label: formatTraceValueShort(pool, eVid),
          left: l !== null && l >= 0 && l < elems.length ? l : null,
          right: r !== null && r >= 0 && r < elems.length ? r : null,
        });
      });
    } else {
      // Level-order binary tree array (0-indexed: 2*i+1, 2*i+2; -1 / null = empty)
      elems.forEach((eVid, idx) => {
        const num = readNum(pool, eVid);
        const raw = pool[eVid];
        if (raw?.kind === 'primitive' && (raw.value === 'None' || num === -1)) return;
        const lIdx = 2 * idx + 1;
        const rIdx = 2 * idx + 2;
        const hasChild = (ci: number) => {
          if (ci >= elems.length) return false;
          const cv = pool[elems[ci]];
          const cn = readNum(pool, elems[ci]);
          return !(cv?.kind === 'primitive' && (cv.value === 'None' || cn === -1));
        };
        treeNodes.push({
          id: idx,
          label: formatTraceValueShort(pool, eVid),
          left: hasChild(lIdx) ? lIdx : null,
          right: hasChild(rIdx) ? rIdx : null,
        });
      });
    }

    const rootOpt = typeof options.root === 'number' ? options.root : treeNodes[0]?.id ?? 0;
    return { mode: 'tree' as const, treeNodes, listNodes: [] as ListNode[], rootId: rootOpt };
  }, [trace, resolved, varName, options.mode, options.left, options.right, options.next, options.root]);

  const activeNodeId = useMemo(() => {
    if (!trace || !resolved) return null;
    for (const key of ['u', 'cur', 'curr', 'node', 'idx', 'root']) {
      const n = readNum(trace.valuePool, resolved.activeVarVids[key]);
      if (n !== null && n >= 0) return Math.trunc(n);
    }
    return null;
  }, [trace, resolved]);

  const mutatedIds = useMemo(() => {
    const s = new Set<number>();
    for (const m of resolved?.step.mutations ?? []) {
      if (m.variableName === varName && m.indices.length > 0) s.add(m.indices[0]);
    }
    return s;
  }, [resolved, varName]);

  const treeLayout = useMemo(() => {
    if (parsed.mode !== 'tree' || parsed.treeNodes.length === 0) {
      return { coords: new Map<number, { x: number; y: number }>(), svgW: 480, svgH: 200 };
    }
    const byId = new Map(parsed.treeNodes.map((n) => [n.id, n]));
    const coords = new Map<number, { x: number; y: number }>();
    const visited = new Set<number>();
    let xCursor = 0;

    const place = (id: number, depth: number): number => {
      if (visited.has(id) || !byId.has(id)) return xCursor * 64 + 44;
      visited.add(id);
      const node = byId.get(id)!;
      const lx = node.left !== null && byId.has(node.left) ? place(node.left, depth + 1) : null;
      const myX = xCursor * 64 + 44;
      xCursor++;
      const rx = node.right !== null && byId.has(node.right) ? place(node.right, depth + 1) : null;
      const x = lx !== null && rx !== null ? (lx + rx) / 2 : myX;
      coords.set(id, { x, y: depth * 66 + 38 });
      return x;
    };

    if (byId.has(parsed.rootId)) place(parsed.rootId, 0);
    for (const n of parsed.treeNodes) {
      if (!visited.has(n.id)) place(n.id, 0);
    }

    let maxX = 480;
    let maxY = 200;
    for (const p of coords.values()) {
      maxX = Math.max(maxX, p.x + 48);
      maxY = Math.max(maxY, p.y + 44);
    }
    return { coords, svgW: maxX, svgH: maxY };
  }, [parsed]);

  const count = parsed.mode === 'list' ? parsed.listNodes.length : parsed.treeNodes.length;

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.treeListTitle')} · ${varName}`}
        meta={t(locale, 'viz.nodesCount', { count })}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                zoomRef.current = Math.max(0.45, +(zoomRef.current - 0.15).toFixed(2));
                applyTransform();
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
                applyTransform();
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
                applyTransform();
              }}
              title={t(locale, 'viz.resetView')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <RotateCcwIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      />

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
          applyTransform();
        }}
        onMouseUp={() => {
          dragRef.current = null;
        }}
        onMouseLeave={() => {
          dragRef.current = null;
        }}
        className="viz-dot-grid flex-1 min-h-0 overflow-hidden cursor-grab active:cursor-grabbing flex items-center justify-center"
      >
        {count === 0 ? (
          <div className="text-xs text-muted">{t(locale, 'viz.stagePlaceholder')}</div>
        ) : parsed.mode === 'list' ? (
          <svg
            viewBox={`0 0 ${Math.max(420, parsed.listNodes.length * 108 + 60)} 140`}
            className="w-full h-full select-none"
          >
            <defs>
              <marker id="tl-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-active)" />
              </marker>
            </defs>
            <g ref={transformRef}>
              {parsed.listNodes.map((nd, idx) => {
                const x = 32 + idx * 108;
                const y = 52;
                const isAct = activeNodeId === nd.id;
                const isMut = mutatedIds.has(nd.id);
                const stroke = isMut ? '#F67070' : isAct ? '#3B82F6' : 'var(--border-subtle)';
                const fill = isMut
                  ? 'rgba(246,112,112,0.14)'
                  : isAct
                  ? 'rgba(59,130,246,0.14)'
                  : 'var(--bg-panel)';
                return (
                  <g key={nd.id}>
                    <rect x={x} y={y} width={68} height={34} rx={5} fill={fill} stroke={stroke} strokeWidth={isAct || isMut ? 2 : 1.5} />
                    <text x={x + 34} y={y + 21} textAnchor="middle" fontSize="12" fontFamily="Inter, system-ui, sans-serif" fontWeight="600" fill="var(--text-primary)">
                      {nd.label}
                    </text>
                    <text x={x + 34} y={y - 8} textAnchor="middle" fontSize="9" fontFamily="Inter, system-ui, sans-serif" fill="var(--text-muted)">
                      [{nd.id}]
                    </text>
                    {nd.next !== null && (
                      <line
                        x1={x + 68}
                        y1={y + 17}
                        x2={32 + nd.next * 108 - 4}
                        y2={y + 17}
                        stroke="var(--border-active)"
                        strokeWidth={1.5}
                        markerEnd="url(#tl-arrow)"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        ) : (
          <svg viewBox={`0 0 ${treeLayout.svgW} ${treeLayout.svgH}`} className="w-full h-full select-none">
            <g ref={transformRef}>
              {parsed.treeNodes.map((nd) => {
                const p = treeLayout.coords.get(nd.id);
                if (!p) return null;
                const R = 19;
                const edges: React.ReactNode[] = [];
                const pushEdge = (key: string, child: { x: number; y: number }) => {
                  const dx = child.x - p.x;
                  const dy = child.y - p.y;
                  const d = Math.hypot(dx, dy) || 1;
                  if (d <= R * 2) return;
                  const ux = dx / d;
                  const uy = dy / d;
                  edges.push(
                    <line
                      key={key}
                      x1={p.x + ux * R}
                      y1={p.y + uy * R}
                      x2={child.x - ux * R}
                      y2={child.y - uy * R}
                      stroke="var(--border-active)"
                      strokeWidth="1.5"
                    />
                  );
                };
                if (nd.left !== null && treeLayout.coords.has(nd.left)) {
                  pushEdge(`l_${nd.id}`, treeLayout.coords.get(nd.left)!);
                }
                if (nd.right !== null && treeLayout.coords.has(nd.right)) {
                  pushEdge(`r_${nd.id}`, treeLayout.coords.get(nd.right)!);
                }
                return edges;
              })}
              {parsed.treeNodes.map((nd) => {
                const p = treeLayout.coords.get(nd.id);
                if (!p) return null;
                const isAct = activeNodeId === nd.id;
                const isMut = mutatedIds.has(nd.id);
                const stroke = isMut ? '#F67070' : isAct ? '#3B82F6' : 'var(--border-subtle)';
                const fill = isMut
                  ? 'rgba(246,112,112,0.16)'
                  : isAct
                  ? 'rgba(59,130,246,0.16)'
                  : 'var(--bg-panel)';
                return (
                  <g key={`n_${nd.id}`} transform={`translate(${p.x}, ${p.y})`}>
                    <circle r={19} fill="var(--bg-panel)" />
                    <circle r={19} fill={fill} stroke={stroke} strokeWidth={isAct || isMut ? 2 : 1.5} />
                    <text textAnchor="middle" dy="4" fontSize="11.5" fontFamily="Inter, system-ui, sans-serif" fontWeight="600" fill="var(--text-primary)">
                      {nd.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
});
