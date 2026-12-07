import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { CallGraphNode, TracePayload } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';
import { escapeXml, registerCanvasSvgExporter } from '../utils/exportVisualizer';

interface LayoutNode extends CallGraphNode {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TreeFrameData {
  nodes: LayoutNode[];
  edges: Array<{ from: LayoutNode; to: LayoutNode }>;
  activeFrameIds: Set<string>;
  topFrameId: string | null;
  stepIndex: number;
  width: number;
  height: number;
}

function computeTreeFrame(
  trace: TracePayload | null,
  stepIndex: number,
  fnName: string
): TreeFrameData {
  const empty: TreeFrameData = {
    nodes: [],
    edges: [],
    activeFrameIds: new Set(),
    topFrameId: null,
    stepIndex,
    width: 520,
    height: 220,
  };
  if (!trace) return empty;

  const resolved = resolveStepState(trace, stepIndex);
  const activeFrameIds = new Set((resolved?.callStack ?? []).map((f) => f.frameId));
  const topFrameId = resolved?.callStack[resolved.callStack.length - 1]?.frameId ?? null;

  const relevant = Object.values(trace.callGraphNodes).filter(
    (n) => n.functionName === fnName && n.createdAtStep <= stepIndex
  );
  if (relevant.length === 0) {
    return { ...empty, activeFrameIds, topFrameId };
  }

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

  const edges = layoutEdges
    .map((e) => ({ from: posById[e.from], to: posById[e.to] }))
    .filter((e): e is { from: LayoutNode; to: LayoutNode } => Boolean(e.from && e.to));

  const maxX = Math.max(...layoutNodes.map((n) => n.x + n.w / 2)) + 32;
  const maxY = Math.max(...layoutNodes.map((n) => n.y + n.h / 2)) + 36;

  return {
    nodes: layoutNodes,
    edges,
    activeFrameIds,
    topFrameId,
    stepIndex,
    width: Math.max(520, maxX),
    height: Math.max(200, maxY),
  };
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bgStage: styles.getPropertyValue('--bg-stage').trim() || '#141416',
    bgPanel: styles.getPropertyValue('--bg-panel').trim() || '#1A1A1C',
    bgElevated: styles.getPropertyValue('--bg-elevated').trim() || '#222226',
    borderSubtle: styles.getPropertyValue('--border-subtle').trim() || '#27272A',
    borderActive: styles.getPropertyValue('--border-active').trim() || '#3A3A40',
    textPrimary: styles.getPropertyValue('--text-primary').trim() || '#F4F4F5',
    textSecondary: styles.getPropertyValue('--text-secondary').trim() || '#A1A1AA',
  };
}

function buildTreeSvg(frame: TreeFrameData, baseLabel: string, memoPrefix: string): string {
  const pal = readPalette();
  const w = Math.max(320, frame.width);
  const h = Math.max(180, frame.height);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="100%" height="100%" fill="${pal.bgStage}"/>`,
  ];

  for (const { from, to } of frame.edges) {
    const isActiveBranch =
      frame.activeFrameIds.has(from.frameId) && frame.activeFrameIds.has(to.frameId);
    const isRet = to.returnedAtStep !== null && to.returnedAtStep <= frame.stepIndex;
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const stroke = isActiveBranch ? '#3B82F6' : isRet ? pal.borderActive : pal.borderSubtle;
    parts.push(
      `<path d="M ${from.x} ${from.y + from.h / 2} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${to.y - to.h / 2}" fill="none" stroke="${stroke}" stroke-width="${isActiveBranch ? 2 : 1.5}" ${isActiveBranch ? 'stroke-dasharray="4 3"' : ''}/>`
    );
    if (isRet && to.returnValueSummary && to.returnValueSummary !== 'void') {
      parts.push(
        `<rect x="${midX - 22}" y="${midY - 9}" width="44" height="18" rx="3" fill="${pal.bgPanel}" stroke="#EAB308" stroke-width="1"/>`,
        `<text x="${midX}" y="${midY + 3.5}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="10" font-weight="600" fill="#EAB308">↑ ${escapeXml(to.returnValueSummary)}</text>`
      );
    }
  }

  for (const node of frame.nodes) {
    const isTop = node.frameId === frame.topFrameId;
    const isOnStack = frame.activeFrameIds.has(node.frameId);
    const isRet = node.returnedAtStep !== null && node.returnedAtStep <= frame.stepIndex;
    const isMemo = isRet && node.outcome === 'memo_hit';
    const isBase = isRet && node.outcome === 'base_case';
    let fill = pal.bgPanel;
    let stroke = pal.borderSubtle;
    let sw = 1.5;
    if (isTop) {
      fill = 'rgba(59, 130, 246, 0.12)';
      stroke = '#3B82F6';
      sw = 2;
    } else if (isOnStack) {
      fill = pal.bgElevated;
      stroke = '#3B82F6';
    } else if (isMemo) {
      fill = 'rgba(234, 179, 8, 0.1)';
      stroke = '#EAB308';
    } else if (isBase) {
      fill = 'rgba(34, 197, 94, 0.1)';
      stroke = '#22C55E';
    }
    const retLabel = isMemo
      ? `${memoPrefix} → ${node.returnValueSummary}`
      : node.returnValueSummary === 'void'
      ? isBase
        ? baseLabel
        : 'done'
      : `ret = ${node.returnValueSummary}`;
    parts.push(
      `<rect x="${node.x - node.w / 2}" y="${node.y - node.h / 2}" width="${node.w}" height="${node.h}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`,
      `<text x="${node.x}" y="${node.y + (isRet ? -4 : 4)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="${pal.textPrimary}">${escapeXml(node.functionName)}(${escapeXml(node.argsSummary)})</text>`,
      isRet
        ? `<text x="${node.x}" y="${node.y + 13}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="9.5" font-weight="600" fill="${isMemo ? '#EAB308' : isBase ? '#22C55E' : pal.textSecondary}">${escapeXml(retLabel)}</text>`
        : ''
    );
  }

  parts.push('</svg>');
  return parts.join('');
}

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
  const theme = useWorkbenchStore((s) => s.theme);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const [nodeCount, setNodeCount] = useState(0);
  const nodeCountRef = useRef(0);
  nodeCountRef.current = nodeCount;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<TreeFrameData | null>(null);

  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef<{ startX: number; startY: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const localeRef = useRef(locale);
  localeRef.current = locale;

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const st = useWorkbenchStore.getState();
    const frame = computeTreeFrame(st.trace, st.stepIndex, fnName);
    lastFrameRef.current = frame;

    if (frame.nodes.length !== nodeCountRef.current) {
      setNodeCount(frame.nodes.length);
    }

    const rect = container.getBoundingClientRect();
    const cssW = Math.max(200, Math.floor(rect.width));
    const cssH = Math.max(140, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = readPalette();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.bgStage;
    ctx.fillRect(0, 0, cssW, cssH);

    if (frame.nodes.length === 0) return;

    const fitScale = Math.min(1, cssW / frame.width, cssH / frame.height);
    const totalScale = fitScale * zoomRef.current;
    const baseOffsetX = Math.max(0, (cssW - frame.width * totalScale) / 2);

    ctx.save();
    ctx.translate(baseOffsetX + panRef.current.x, panRef.current.y);
    ctx.scale(totalScale, totalScale);

    const baseLabel = t(localeRef.current, 'viz.baseCase');
    const memoPrefix = t(localeRef.current, 'viz.memoPrefix');

    // Draw edges
    for (const { from, to } of frame.edges) {
      const isActiveBranch =
        frame.activeFrameIds.has(from.frameId) && frame.activeFrameIds.has(to.frameId);
      const isReturned = to.returnedAtStep !== null && to.returnedAtStep <= frame.stepIndex;
      const midX = (from.x + to.x) / 2;
      const midY = (from.y + to.y) / 2;

      ctx.save();
      ctx.strokeStyle = isActiveBranch
        ? '#3B82F6'
        : isReturned
        ? pal.borderActive
        : pal.borderSubtle;
      ctx.lineWidth = isActiveBranch ? 2 : 1.5;
      if (isActiveBranch) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y + from.h / 2);
      ctx.bezierCurveTo(from.x, midY, to.x, midY, to.x, to.y - to.h / 2);
      ctx.stroke();
      ctx.restore();

      if (isReturned && to.returnValueSummary && to.returnValueSummary !== 'void') {
        const badgeText = `↑ ${to.returnValueSummary}`;
        ctx.font = '600 10px "Inter", system-ui, sans-serif';
        const tw = Math.max(40, ctx.measureText(badgeText).width + 12);
        ctx.beginPath();
        ctx.roundRect(midX - tw / 2, midY - 9, tw, 18, 3);
        ctx.fillStyle = pal.bgPanel;
        ctx.fill();
        ctx.strokeStyle = '#EAB308';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#EAB308';
        ctx.fillText(badgeText, midX, midY + 0.5);
      }
    }

    // Draw nodes
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const node of frame.nodes) {
      const isTop = node.frameId === frame.topFrameId;
      const isOnStack = frame.activeFrameIds.has(node.frameId);
      const isReturned = node.returnedAtStep !== null && node.returnedAtStep <= frame.stepIndex;
      const isMemo = isReturned && node.outcome === 'memo_hit';
      const isBase = isReturned && node.outcome === 'base_case';

      let fill = pal.bgPanel;
      let stroke = pal.borderSubtle;
      let sw = 1.5;

      if (isTop) {
        fill = 'rgba(59, 130, 246, 0.12)';
        stroke = '#3B82F6';
        sw = 2;
      } else if (isOnStack) {
        fill = pal.bgElevated;
        stroke = '#3B82F6';
      } else if (isMemo) {
        fill = 'rgba(234, 179, 8, 0.1)';
        stroke = '#EAB308';
      } else if (isBase) {
        fill = 'rgba(34, 197, 94, 0.1)';
        stroke = '#22C55E';
      }

      ctx.beginPath();
      ctx.roundRect(node.x - node.w / 2, node.y - node.h / 2, node.w, node.h, 5);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = sw;
      ctx.strokeStyle = stroke;
      ctx.stroke();

      ctx.font = '600 11px "Inter", system-ui, sans-serif';
      ctx.fillStyle = pal.textPrimary;
      ctx.fillText(
        `${node.functionName}(${node.argsSummary})`,
        node.x,
        node.y + (isReturned ? -7 : 0)
      );

      if (isReturned) {
        ctx.font = '600 9.5px "Inter", system-ui, sans-serif';
        ctx.fillStyle = isMemo ? '#EAB308' : isBase ? '#22C55E' : pal.textSecondary;
        const retText = isMemo
          ? `${memoPrefix} → ${node.returnValueSummary}`
          : node.returnValueSummary === 'void'
          ? isBase
            ? baseLabel
            : 'done'
          : `ret = ${node.returnValueSummary}`;
        ctx.fillText(retText, node.x, node.y + 9);
      }
    }

    ctx.restore();
  }, [fnName]);

  const scheduleRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      drawCanvas();
    });
  }, [drawCanvas]);

  useEffect(() => {
    if (canvasRef.current) {
      registerCanvasSvgExporter(canvasRef.current, () =>
        lastFrameRef.current
          ? buildTreeSvg(
              lastFrameRef.current,
              t(localeRef.current, 'viz.baseCase'),
              t(localeRef.current, 'viz.memoPrefix')
            )
          : '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"></svg>'
      );
    }

    scheduleRedraw();

    let prevTrace = useWorkbenchStore.getState().trace;
    let prevStep = useWorkbenchStore.getState().stepIndex;
    const unsub = useWorkbenchStore.subscribe((s) => {
      if (s.trace === prevTrace && s.stepIndex === prevStep) return;
      prevTrace = s.trace;
      prevStep = s.stepIndex;
      scheduleRedraw();
    });

    const ro = new ResizeObserver(scheduleRedraw);
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      unsub();
      ro.disconnect();
    };
  }, [scheduleRedraw]);

  useEffect(() => {
    scheduleRedraw();
  }, [theme, locale, scheduleRedraw]);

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
    scheduleRedraw();
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    zoomRef.current = Math.max(0.45, Math.min(2.2, +(zoomRef.current + delta).toFixed(2)));
    scheduleRedraw();
  };

  const adjustZoom = (delta: number) => {
    zoomRef.current = Math.max(0.45, Math.min(2.2, +(zoomRef.current + delta).toFixed(2)));
    scheduleRedraw();
  };

  const resetView = () => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    scheduleRedraw();
  };

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.recursionTitle')} · ${fnName}()`}
        meta={t(locale, 'viz.callsCount', { count: nodeCount })}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1">
            <div className="hidden md:flex items-center gap-2.5 text-[11px] font-mono text-secondary mr-1.5">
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
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ZoomOutIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(0.15)}
              title={t(locale, 'viz.zoomIn')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ZoomInIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              title={t(locale, 'viz.resetView')}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <RotateCcwIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      />

      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        className="viz-dot-grid relative flex-1 min-h-0 overflow-hidden cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
        {nodeCount === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted p-4 pointer-events-none">
            {t(locale, 'viz.recursionEmpty', { fn: fnName })}
          </div>
        )}
      </div>
    </div>
  );
});
