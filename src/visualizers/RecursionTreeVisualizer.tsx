import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { CallGraphNode } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';

interface LayoutNode extends CallGraphNode {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TreeEdgeProps {
  from: LayoutNode;
  to: LayoutNode;
  isActiveBranch: boolean;
  isReturned: boolean;
}

const TreeEdge = React.memo(function TreeEdge({
  from,
  to,
  isActiveBranch,
  isReturned,
}: TreeEdgeProps) {
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  const showRetBadge =
    isReturned && to.returnValueSummary && to.returnValueSummary !== 'void';

  return (
    <g>
      <path
        d={`M ${from.x} ${from.y + from.h / 2} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${
          to.y - to.h / 2
        }`}
        fill="none"
        stroke={
          isActiveBranch
            ? '#3B82F6'
            : isReturned
            ? 'var(--border-active)'
            : 'var(--border-subtle)'
        }
        strokeWidth={isActiveBranch ? 2 : 1.5}
        strokeDasharray={isActiveBranch ? '4 3' : undefined}
      />
      {showRetBadge && (
        <g transform={`translate(${midX}, ${midY})`}>
          <rect
            x={-22}
            y={-9}
            width={44}
            height={18}
            rx={3}
            fill="var(--bg-panel)"
            stroke="#EAB308"
            strokeWidth="1"
          />
          <text
            textAnchor="middle"
            dy="3.5"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
            fill="#EAB308"
          >
            ↑ {to.returnValueSummary}
          </text>
        </g>
      )}
    </g>
  );
});

interface TreeNodeProps {
  node: LayoutNode;
  isTop: boolean;
  isOnStack: boolean;
  isReturned: boolean;
  baseLabel: string;
  memoPrefix: string;
}

const TreeNode = React.memo(function TreeNode({
  node,
  isTop,
  isOnStack,
  isReturned,
  baseLabel,
  memoPrefix,
}: TreeNodeProps) {
  const isMemo = isReturned && node.outcome === 'memo_hit';
  const isBase = isReturned && node.outcome === 'base_case';

  let fill = 'var(--bg-panel)';
  let stroke = 'var(--border-subtle)';
  let strokeWidth = 1.5;

  if (isTop) {
    fill = 'rgba(59, 130, 246, 0.12)';
    stroke = '#3B82F6';
    strokeWidth = 2;
  } else if (isOnStack) {
    fill = 'var(--bg-elevated)';
    stroke = '#3B82F6';
    strokeWidth = 1.5;
  } else if (isMemo) {
    fill = 'rgba(234, 179, 8, 0.1)';
    stroke = '#EAB308';
    strokeWidth = 1.5;
  } else if (isBase) {
    fill = 'rgba(34, 197, 94, 0.1)';
    stroke = '#22C55E';
    strokeWidth = 1.5;
  }

  return (
    <g transform={`translate(${node.x}, ${node.y})`}>
      <rect
        x={-node.w / 2}
        y={-node.h / 2}
        width={node.w}
        height={node.h}
        rx={4}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
      />
      <text
        y={isReturned ? -4 : 4}
        textAnchor="middle"
        fontSize="11"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="600"
        fill="var(--text-primary)"
      >
        {`${node.functionName}(${node.argsSummary})`}
      </text>
      {isReturned && (
        <text
          y={13}
          textAnchor="middle"
          fontSize="9.5"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
          fill={isMemo ? '#EAB308' : isBase ? '#22C55E' : 'var(--text-secondary)'}
        >
          {isMemo
            ? `${memoPrefix} → ${node.returnValueSummary}`
            : node.returnValueSummary === 'void'
            ? isBase
              ? baseLabel
              : 'done'
            : `ret = ${node.returnValueSummary}`}
        </text>
      )}
    </g>
  );
});

export interface RecursionTreeVisualizerProps {
  viewId: string;
  fnName: string;
  isMaximized?: boolean;
}

export default React.memo(function RecursionTreeVisualizer({
  viewId,
  fnName,
  isMaximized = false,
}: RecursionTreeVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  // Direct DOM transform + rAF pan/zoom (zero React re-renders per drag pixel)
  const viewportRef = useRef<HTMLDivElement | null>(null);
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
        const { x, y } = panRef.current;
        const z = zoomRef.current;
        transformGroupRef.current.setAttribute(
          'transform',
          `translate(${x}, ${y}) scale(${z})`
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

  const activeFrameIds = useMemo(
    () => new Set((resolved?.callStack ?? []).map((f) => f.frameId)),
    [resolved]
  );
  const topFrameId = resolved?.callStack[resolved.callStack.length - 1]?.frameId ?? null;

  const { nodes, edges, width, height } = useMemo(() => {
    if (!trace) return { nodes: [], edges: [], width: 520, height: 220 };
    const relevant = Object.values(trace.callGraphNodes).filter(
      (n) => n.functionName === fnName && n.createdAtStep <= stepIndex
    );
    if (relevant.length === 0) return { nodes: [], edges: [], width: 520, height: 220 };

    const byId: Record<string, CallGraphNode> = {};
    const childrenMap: Record<string, CallGraphNode[]> = {};
    for (const n of relevant) {
      byId[n.frameId] = n;
      childrenMap[n.frameId] = [];
    }

    const roots: CallGraphNode[] = [];
    for (const n of relevant) {
      if (n.parentFrameId && byId[n.parentFrameId]) {
        childrenMap[n.parentFrameId].push(n);
      } else {
        roots.push(n);
      }
    }

    const sampleLabelLen = Math.max(
      12,
      ...relevant.map((n) => `${n.functionName}(${n.argsSummary})`.length)
    );
    const nodeW = Math.min(200, Math.max(106, sampleLabelLen * 7 + 22));
    const nodeH = 42;
    const xGap = nodeW + 20;
    const yGap = 80;

    const layoutNodes: LayoutNode[] = [];
    const layoutEdges: Array<{ from: string; to: string }> = [];
    let leafCursor = 0;

    const assignPos = (node: CallGraphNode, depth: number): number => {
      const kids = childrenMap[node.frameId] || [];
      let x: number;
      if (kids.length === 0) {
        x = leafCursor * xGap + nodeW / 2 + 24;
        leafCursor++;
      } else {
        const kidXs = kids.map((k) => assignPos(k, depth + 1));
        x = (kidXs[0] + kidXs[kidXs.length - 1]) / 2;
      }
      const y = depth * yGap + 38;
      layoutNodes.push({ ...node, x, y, w: nodeW, h: nodeH });
      for (const k of kids) {
        layoutEdges.push({ from: node.frameId, to: k.frameId });
      }
      return x;
    };

    roots.forEach((r) => assignPos(r, 0));

    const posById: Record<string, LayoutNode> = {};
    for (const n of layoutNodes) posById[n.frameId] = n;

    const resolvedEdges = layoutEdges
      .map((e) => ({ from: posById[e.from], to: posById[e.to] }))
      .filter((e): e is { from: LayoutNode; to: LayoutNode } => Boolean(e.from && e.to));

    const maxX = Math.max(...layoutNodes.map((n) => n.x + n.w / 2)) + 32;
    const maxY = Math.max(...layoutNodes.map((n) => n.y + n.h / 2)) + 36;
    return {
      nodes: layoutNodes,
      edges: resolvedEdges,
      width: Math.max(520, maxX),
      height: Math.max(200, maxY),
    };
  }, [trace, fnName, stepIndex]);

  const handleMouseDown = (e: React.MouseEvent) => {
    dragRef.current = {
      startX: e.clientX - panRef.current.x,
      startY: e.clientY - panRef.current.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current) return;
    panRef.current = {
      x: e.clientX - dragRef.current.startX,
      y: e.clientY - dragRef.current.startY,
    };
    scheduleApplyTransform();
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    zoomRef.current = Math.max(0.45, Math.min(2.2, +(zoomRef.current + delta).toFixed(2)));
    scheduleApplyTransform();
  };

  const adjustZoom = (delta: number) => {
    zoomRef.current = Math.max(0.45, Math.min(2.2, +(zoomRef.current + delta).toFixed(2)));
    scheduleApplyTransform();
  };

  const resetView = () => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    scheduleApplyTransform();
  };

  const baseLabel = t(locale, 'viz.baseCase');
  const memoPrefix = t(locale, 'viz.memoPrefix');

  return (
    <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
      <PanelHeader
        title={`${t(locale, 'viz.recursionTitle')} · ${fnName}()`}
        meta={t(locale, 'viz.callsCount', { count: nodes.length })}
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
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#22C55E' }} />
                {t(locale, 'viz.base')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#EAB308' }} />
                {t(locale, 'viz.memoHit')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => adjustZoom(-0.15)}
              title={t(locale, 'viz.zoomOut')}
              className="h-5 w-5 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary"
            >
              <ZoomOutIcon className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(0.15)}
              title={t(locale, 'viz.zoomIn')}
              className="h-5 w-5 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary"
            >
              <ZoomInIcon className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={resetView}
              title={t(locale, 'viz.resetView')}
              className="h-5 w-5 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary"
            >
              <RotateCcwIcon className="w-3 h-3" />
            </button>
          </div>
        }
      />

      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        className="viz-dot-grid flex-1 min-h-0 overflow-auto cursor-grab active:cursor-grabbing"
      >
        {nodes.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted p-4">
            {t(locale, 'viz.recursionEmpty', { fn: fnName })}
          </div>
        ) : (
          <svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="xMidYMin meet"
            className="block select-none min-w-[420px] min-h-[180px]"
          >
            <g
              ref={transformGroupRef}
              transform={`translate(${panRef.current.x}, ${panRef.current.y}) scale(${zoomRef.current})`}
            >
              {edges.map(({ from, to }) => (
                <TreeEdge
                  key={`${from.frameId}_${to.frameId}`}
                  from={from}
                  to={to}
                  isActiveBranch={
                    activeFrameIds.has(from.frameId) && activeFrameIds.has(to.frameId)
                  }
                  isReturned={to.returnedAtStep !== null && to.returnedAtStep <= stepIndex}
                />
              ))}

              {nodes.map((node) => (
                <TreeNode
                  key={node.frameId}
                  node={node}
                  isTop={node.frameId === topFrameId}
                  isOnStack={activeFrameIds.has(node.frameId)}
                  isReturned={node.returnedAtStep !== null && node.returnedAtStep <= stepIndex}
                  baseLabel={baseLabel}
                  memoPrefix={memoPrefix}
                />
              ))}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
});
