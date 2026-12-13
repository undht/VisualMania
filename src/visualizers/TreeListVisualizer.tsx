import React, { useCallback, useId, useMemo, useRef } from 'react';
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
import { ZoomControls } from './ZoomControls';
import { resolveStructureVid } from './structures/extractor';
import { createSvgViewBoxMapper, useZoomPan } from './useZoomPan';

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
  const viewBoxRef = useRef({ width: 480, height: 200 });
  const arrowMarkerId = useId();
  const ownerFrameId = options.ownerFrameId as string | number | undefined;

  const { viewportRef, zoomLabelRef, getState, zoomBy, resetView } = useZoomPan({
    minScale: 0.25,
    maxScale: 5,
    mapPoint: useMemo(() => createSvgViewBoxMapper(() => viewBoxRef.current), []),
    onTransform: useCallback((s) => {
      transformRef.current?.setAttribute(
        'transform',
        `translate(${s.tx}, ${s.ty}) scale(${s.scale})`
      );
    }, []),
    resetKey: viewId,
  });

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);

  const parsed = useMemo(() => {
    if (!trace || !resolved) {
      return { mode: 'tree' as const, treeNodes: [] as TreeNode[], listNodes: [] as ListNode[], rootId: 0 };
    }
    const pool = trace.valuePool;
    const vid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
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
      const nextArrVid =
        typeof options.next === 'string'
          ? resolveStructureVid(trace, resolved, options.next, ownerFrameId)
          : undefined;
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
    const leftArrVid =
      typeof options.left === 'string'
        ? resolveStructureVid(trace, resolved, options.left, ownerFrameId)
        : undefined;
    const rightArrVid =
      typeof options.right === 'string'
        ? resolveStructureVid(trace, resolved, options.right, ownerFrameId)
        : undefined;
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
  }, [trace, resolved, varName, ownerFrameId, options.mode, options.left, options.right, options.next, options.root]);

  const activeNodeId = useMemo(() => {
    if (!trace || !resolved) return null;
    for (const key of ['u', 'cur', 'curr', 'node', 'idx', 'root']) {
      const vid = resolveStructureVid(trace, resolved, key, ownerFrameId);
      const n = readNum(trace.valuePool, vid);
      if (n !== null && n >= 0) return Math.trunc(n);
    }
    return null;
  }, [trace, resolved, ownerFrameId]);

  const { mutatedIds, readIds } = useMemo(() => {
    const writes = new Set<number>();
    const reads = new Set<number>();
    const matchesTarget = (name: string) =>
      name === varName || name.endsWith(`.${varName}`) || varName.endsWith(`.${name}`);
    for (const m of resolved?.step.mutations ?? []) {
      if (matchesTarget(m.variableName) && m.indices.length > 0) writes.add(m.indices[0]);
    }
    for (const acc of resolved?.step.accesses ?? []) {
      if (!matchesTarget(acc.target) || !acc.indices?.length) continue;
      if (acc.op === 'write') writes.add(acc.indices[0]);
      else if (acc.op === 'read') reads.add(acc.indices[0]);
    }
    return { mutatedIds: writes, readIds: reads };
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
  const listW = Math.max(420, parsed.listNodes.length * 108 + 60);
  viewBoxRef.current =
    parsed.mode === 'list'
      ? { width: listW, height: 180 }
      : { width: treeLayout.svgW, height: treeLayout.svgH };
  const cam = getState();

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
      />
      <div className="px-2.5 py-0.5 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-end gap-1.5 shrink-0">
        <ZoomControls
          locale={locale}
          zoomLabelRef={zoomLabelRef}
          onZoomOut={() => zoomBy(1 / 1.25)}
          onZoomIn={() => zoomBy(1.25)}
          onReset={resetView}
        />
      </div>

      <div
        ref={viewportRef}
        className="viz-dot-grid flex-1 min-h-0 overflow-hidden touch-none cursor-grab active:cursor-grabbing flex items-center justify-center"
      >
        {count === 0 ? (
          <div className="text-xs text-muted">{t(locale, 'viz.stagePlaceholder')}</div>
        ) : parsed.mode === 'list' ? (
          <svg
            viewBox={`0 0 ${listW} 180`}
            className="w-full h-full select-none"
          >
            <defs>
              <marker id={arrowMarkerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-active)" />
              </marker>
            </defs>
            <g ref={transformRef} transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}>
              {parsed.listNodes.map((nd, idx) => {
                const x = 32 + idx * 108;
                const y = 70;
                const isAct = activeNodeId === nd.id || readIds.has(nd.id);
                const isMut = mutatedIds.has(nd.id);
                const stroke = isMut ? '#F59E0B' : isAct ? '#3B82F6' : 'var(--border-subtle)';
                const fill = isMut
                  ? 'rgba(245,158,11,0.14)'
                  : isAct
                  ? 'rgba(59,130,246,0.14)'
                  : 'var(--bg-panel)';
                const shortLabel = nd.label.length > 8 ? `${nd.label.slice(0, 7)}…` : nd.label;
                return (
                  <g key={nd.id}>
                    <title>{nd.label}</title>
                    <rect x={x} y={y} width={68} height={34} rx={5} fill={fill} stroke={stroke} strokeWidth={isAct || isMut ? 2 : 1.5} />
                    <text x={x + 34} y={y + 21} textAnchor="middle" fontSize="12" fontFamily="Inter, system-ui, sans-serif" fontWeight="600" fill="var(--text-primary)">
                      {shortLabel}
                    </text>
                    <text x={x + 34} y={y - 8} textAnchor="middle" fontSize="9" fontFamily="Inter, system-ui, sans-serif" fill="var(--text-muted)">
                      [{nd.id}]
                    </text>
                  </g>
                );
              })}
              {parsed.listNodes.map((nd, idx) => {
                if (nd.next === null) return null;
                const x = 32 + idx * 108;
                const y = 70;
                const targetX = 32 + nd.next * 108;
                if (nd.next === idx + 1) {
                  return (
                    <line
                      key={`edge_${nd.id}`}
                      x1={x + 68}
                      y1={y + 17}
                      x2={targetX - 4}
                      y2={y + 17}
                      stroke="var(--border-active)"
                      strokeWidth={1.5}
                      markerEnd={`url(#${arrowMarkerId})`}
                    />
                  );
                }
                if (nd.next === idx) {
                  const cx = x + 34;
                  return (
                    <path
                      key={`edge_${nd.id}`}
                      d={`M ${cx + 14} ${y} C ${cx + 22} ${y - 28}, ${cx - 22} ${y - 28}, ${cx - 14} ${y - 3}`}
                      fill="none"
                      stroke="var(--border-active)"
                      strokeWidth={1.5}
                      markerEnd={`url(#${arrowMarkerId})`}
                    />
                  );
                }
                const forward = nd.next > idx;
                const sx = x + 34;
                const ex = targetX + 34;
                const span = Math.abs(nd.next - idx);
                const arch = Math.min(54, 24 + span * 10);
                const ctrlY = forward ? y - arch : y + 34 + arch;
                const sy = forward ? y : y + 34;
                const ey = forward ? y - 3 : y + 37;
                return (
                  <path
                    key={`edge_${nd.id}`}
                    d={`M ${sx} ${sy} Q ${(sx + ex) / 2} ${ctrlY} ${ex} ${ey}`}
                    fill="none"
                    stroke="var(--border-active)"
                    strokeWidth={1.5}
                    markerEnd={`url(#${arrowMarkerId})`}
                  />
                );
              })}
            </g>
          </svg>
        ) : (
          <svg viewBox={`0 0 ${treeLayout.svgW} ${treeLayout.svgH}`} className="w-full h-full select-none">
            <g ref={transformRef} transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}>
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
                const isAct = activeNodeId === nd.id || readIds.has(nd.id);
                const isMut = mutatedIds.has(nd.id);
                const stroke = isMut ? '#F59E0B' : isAct ? '#3B82F6' : 'var(--border-subtle)';
                const fill = isMut
                  ? 'rgba(245,158,11,0.16)'
                  : isAct
                  ? 'rgba(59,130,246,0.16)'
                  : 'var(--bg-panel)';
                const shortLabel = nd.label.length > 5 ? `${nd.label.slice(0, 4)}…` : nd.label;
                return (
                  <g key={`n_${nd.id}`} transform={`translate(${p.x}, ${p.y})`}>
                    <title>{nd.label}</title>
                    <circle r={19} fill="var(--bg-panel)" />
                    <circle r={19} fill={fill} stroke={stroke} strokeWidth={isAct || isMut ? 2 : 1.5} />
                    <text textAnchor="middle" dy="4" fontSize="11" fontFamily="Inter, system-ui, sans-serif" fontWeight="600" fill="var(--text-primary)">
                      {shortLabel}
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
