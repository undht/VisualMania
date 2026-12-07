import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from '../components/Icons';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  formatTraceValueShort,
  parseTraceNumber,
  readArrayElements,
  resolveStepState,
} from '../types/traceHelpers';

const MAX_TRIE_NODES = 128;

interface TrieNodeLayout {
  id: number;
  parentId: number | null;
  edgeChar: string;
  isEnd: boolean;
  x: number;
  y: number;
}

export interface TrieVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function TrieVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: TrieVisualizerProps) {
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

  const { nodes, svgW, svgH } = useMemo(() => {
    if (!trace || !resolved) {
      return { nodes: [] as TrieNodeLayout[], svgW: 480, svgH: 200 };
    }
    const pool = trace.valuePool;
    const vid = resolved.activeVarVids[varName];
    const target = vid !== undefined ? pool[vid] : undefined;
    if (!target) return { nodes: [] as TrieNodeLayout[], svgW: 480, svgH: 200 };

    const endVarName =
      typeof options.end === 'string'
        ? options.end
        : typeof options.is_end === 'string'
        ? options.is_end
        : 'is_end';
    const endVal = pool[resolved.activeVarVids[endVarName]];
    const endArr =
      endVal?.kind === 'array'
        ? readArrayElements(endVal).map((e) => (parseTraceNumber(pool[e], true) ?? 0) !== 0)
        : null;

    const childrenMap = new Map<number, Array<{ childId: number; ch: string }>>();
    const endSet = new Set<number>();

    if (target.kind === 'array') {
      // C++ / Python array-of-nodes trie: either vector<vector<int>> (26 cols) or list-of-dicts
      const rows = readArrayElements(target).slice(0, MAX_TRIE_NODES);
      rows.forEach((rVid, nodeId) => {
        if (endArr?.[nodeId]) endSet.add(nodeId);
        const row = pool[rVid];
        if (!row) return;
        const kids: Array<{ childId: number; ch: string }> = [];
        if (row.kind === 'array') {
          const cols = readArrayElements(row);
          cols.forEach((cVid, colIdx) => {
            const nxt = parseTraceNumber(pool[cVid]);
            if (nxt !== null && nxt > 0 && nxt < rows.length) {
              kids.push({ childId: Math.trunc(nxt), ch: String.fromCharCode(97 + colIdx) });
            }
          });
        } else if (row.kind === 'stl_associative') {
          for (const e of row.entries) {
            const k = formatTraceValueShort(pool, e.keyVid).replace(/^"|"$/g, '');
            if (k === '#' || k === '$' || k === 'end') {
              endSet.add(nodeId);
              continue;
            }
            const nxt = e.valueVid !== undefined ? parseTraceNumber(pool[e.valueVid]) : null;
            if (nxt !== null && nxt > 0 && nxt < rows.length) {
              kids.push({ childId: Math.trunc(nxt), ch: k.slice(0, 2) });
            }
          }
        }
        childrenMap.set(nodeId, kids);
      });
    } else if (target.kind === 'stl_associative') {
      // Nested Python dict trie: { 'a': { 'p': { '#': True } } }
      let nextId = 0;
      const walkDict = (nodeVid: number): number => {
        const myId = nextId++;
        if (nextId > MAX_TRIE_NODES) return myId;
        const tv = pool[nodeVid];
        const kids: Array<{ childId: number; ch: string }> = [];
        if (tv?.kind === 'stl_associative') {
          for (const entry of tv.entries) {
            const k = formatTraceValueShort(pool, entry.keyVid).replace(/^"|"$/g, '');
            if (k === '#' || k === '$' || k === 'end') {
              endSet.add(myId);
            } else if (entry.valueVid !== undefined && nextId < MAX_TRIE_NODES) {
              const cid = walkDict(entry.valueVid);
              kids.push({ childId: cid, ch: k.slice(0, 2) });
            }
          }
        }
        childrenMap.set(myId, kids);
        return myId;
      };
      walkDict(vid);
    }

    if (childrenMap.size === 0) {
      return { nodes: [] as TrieNodeLayout[], svgW: 480, svgH: 200 };
    }

    const layout: TrieNodeLayout[] = [];
    const visited = new Set<number>();
    let leafCursor = 0;

    const place = (id: number, parentId: number | null, edgeChar: string, depth: number): number => {
      if (visited.has(id) || layout.length >= MAX_TRIE_NODES) return leafCursor * 60 + 40;
      visited.add(id);
      const kids = (childrenMap.get(id) ?? []).filter((k) => !visited.has(k.childId));
      let x: number;
      if (kids.length === 0) {
        x = leafCursor * 60 + 40;
        leafCursor++;
      } else {
        const xs = kids.map((k) => place(k.childId, id, k.ch, depth + 1));
        x = (xs[0] + xs[xs.length - 1]) / 2;
      }
      layout.push({
        id,
        parentId,
        edgeChar,
        isEnd: endSet.has(id),
        x,
        y: depth * 64 + 34,
      });
      return x;
    };

    place(0, null, '', 0);
    const maxX = Math.max(460, ...layout.map((n) => n.x + 48));
    const maxY = Math.max(180, ...layout.map((n) => n.y + 40));
    return { nodes: layout, svgW: maxX, svgH: maxY };
  }, [trace, resolved, varName, options.end, options.is_end]);

  const posById = useMemo(() => {
    const m = new Map<number, TrieNodeLayout>();
    for (const nd of nodes) m.set(nd.id, nd);
    return m;
  }, [nodes]);

  const activeNodeId = useMemo(() => {
    if (!trace || !resolved) return null;
    for (const key of ['cur', 'u', 'node', 'curr']) {
      const n = parseTraceNumber(trace.valuePool[resolved.activeVarVids[key]]);
      if (n !== null && n >= 0) return Math.trunc(n);
    }
    return null;
  }, [trace, resolved]);

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.trieTitle')} · ${varName}`}
        meta={t(locale, 'viz.nodesCount', { count: nodes.length })}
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
        {nodes.length === 0 ? (
          <div className="text-xs text-muted">{t(locale, 'viz.stagePlaceholder')}</div>
        ) : (
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-full select-none">
            <g ref={transformRef}>
              {nodes.map((nd) => {
                if (nd.parentId === null) return null;
                const p = posById.get(nd.parentId);
                if (!p) return null;
                const R = 16;
                const dx = nd.x - p.x;
                const dy = nd.y - p.y;
                const dist = Math.hypot(dx, dy) || 1;
                const ux = dx / dist;
                const uy = dy / dist;
                const x1 = p.x + ux * R;
                const y1 = p.y + uy * R;
                const x2 = nd.x - ux * R;
                const y2 = nd.y - uy * R;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                const isAct = activeNodeId === nd.id;
                return (
                  <g key={`e_${nd.id}`}>
                    {dist > R * 2 && (
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={isAct ? '#3B82F6' : 'var(--border-active)'}
                        strokeWidth={isAct ? 2 : 1.5}
                      />
                    )}
                    <rect
                      x={mx - 9}
                      y={my - 8}
                      width={18}
                      height={16}
                      rx={3}
                      fill="var(--bg-elevated)"
                      stroke="var(--border-subtle)"
                      strokeWidth="1"
                    />
                    <text
                      x={mx}
                      y={my + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontFamily="Inter, system-ui, sans-serif"
                      fontWeight="600"
                      fill={isAct ? '#3B82F6' : '#EAB308'}
                    >
                      {nd.edgeChar}
                    </text>
                  </g>
                );
              })}

              {nodes.map((nd) => {
                const isAct = activeNodeId === nd.id;
                const stroke = isAct ? '#3B82F6' : nd.isEnd ? '#22C55E' : 'var(--border-subtle)';
                const fill = isAct
                  ? 'rgba(59,130,246,0.16)'
                  : nd.isEnd
                  ? 'rgba(34,197,94,0.14)'
                  : 'var(--bg-panel)';
                return (
                  <g key={`n_${nd.id}`} transform={`translate(${nd.x}, ${nd.y})`}>
                    <circle r={16} fill="var(--bg-panel)" />
                    <circle r={16} fill={fill} stroke={stroke} strokeWidth={isAct || nd.isEnd ? 2 : 1.5} />
                    {nd.isEnd && (
                      <circle r={12} fill="none" stroke="#22C55E" strokeWidth="1" strokeDasharray="2 2" />
                    )}
                    <text
                      textAnchor="middle"
                      dy="3.5"
                      fontSize="10.5"
                      fontFamily="Inter, system-ui, sans-serif"
                      fontWeight="600"
                      fill="var(--text-primary)"
                    >
                      {nd.id === 0 ? '●' : nd.id}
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
