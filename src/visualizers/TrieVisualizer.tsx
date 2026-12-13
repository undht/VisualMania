import React, { useCallback, useMemo, useRef } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  formatTraceValueShort,
  parseTraceNumber,
  readArrayElements,
  resolveStepState,
} from '../types/traceHelpers';
import { ZoomControls } from './ZoomControls';
import { resolveStructureVid } from './structures/extractor';
import { createSvgViewBoxMapper, useZoomPan } from './useZoomPan';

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
  const viewBoxRef = useRef({ width: 480, height: 200 });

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
  const ownerFrameId = options.ownerFrameId as string | number | undefined;

  const { nodes, svgW, svgH } = useMemo(() => {
    if (!trace || !resolved) {
      return { nodes: [] as TrieNodeLayout[], svgW: 480, svgH: 200 };
    }
    const pool = trace.valuePool;
    const vid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
    const target = vid !== undefined ? pool[vid] : undefined;
    if (!target) return { nodes: [] as TrieNodeLayout[], svgW: 480, svgH: 200 };

    const endVarName =
      typeof options.end === 'string'
        ? options.end
        : typeof options.is_end === 'string'
        ? options.is_end
        : 'is_end';
    const endVid = resolveStructureVid(trace, resolved, endVarName, ownerFrameId);
    const endVal = endVid !== undefined ? pool[endVid] : undefined;
    const endArr =
      endVal?.kind === 'array'
        ? readArrayElements(endVal).map((e) => (parseTraceNumber(pool[e], true) ?? 0) !== 0)
        : null;

    const childrenMap = new Map<number, Array<{ childId: number; ch: string }>>();
    const endSet = new Set<number>();

    if (target.kind === 'array') {
      // C++ / Python array-of-nodes trie: 26 cols array, dict-per-node, or struct TrieNode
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
            const k = formatTraceValueShort(pool, e.keyVid).replace(/^['"]|['"]$/g, '');
            if (k === '#' || k === '$' || k === 'end' || k === 'is_end' || k === 'isEnd') {
              if (e.valueVid === undefined) endSet.add(nodeId);
              else {
                const flag = pool[e.valueVid];
                const n = parseTraceNumber(flag, true);
                if (flag?.kind === 'primitive' && flag.value === true) endSet.add(nodeId);
                else if (n !== null && n !== 0) endSet.add(nodeId);
              }
              continue;
            }
            const nxt = e.valueVid !== undefined ? parseTraceNumber(pool[e.valueVid]) : null;
            if (nxt !== null && nxt > 0 && nxt < rows.length) {
              kids.push({ childId: Math.trunc(nxt), ch: k.slice(0, 2) });
            }
          }
        } else if (row.kind === 'struct') {
          const endFieldVid =
            row.fields.is_end ?? row.fields.isEnd ?? row.fields.end ?? row.fields.terminal;
          if (endFieldVid !== undefined) {
            const fv = pool[endFieldVid];
            const n = parseTraceNumber(fv, true);
            if ((fv?.kind === 'primitive' && fv.value === true) || (n !== null && n !== 0)) {
              endSet.add(nodeId);
            }
          }
          const cntVid = row.fields.cnt ?? row.fields.count ?? row.fields.words;
          if (cntVid !== undefined && (parseTraceNumber(pool[cntVid], true) ?? 0) > 0) {
            endSet.add(nodeId);
          }
          const childFieldVid = row.fields.next ?? row.fields.nxt ?? row.fields.children ?? row.fields.ch;
          const cfv = childFieldVid !== undefined ? pool[childFieldVid] : undefined;
          if (cfv?.kind === 'array') {
            readArrayElements(cfv).forEach((cVid, colIdx) => {
              const nxt = parseTraceNumber(pool[cVid]);
              if (nxt !== null && nxt > 0 && nxt < rows.length) {
                kids.push({ childId: Math.trunc(nxt), ch: String.fromCharCode(97 + colIdx) });
              }
            });
          } else if (cfv?.kind === 'stl_associative') {
            for (const e of cfv.entries) {
              const k = formatTraceValueShort(pool, e.keyVid).replace(/^['"]|['"]$/g, '');
              const nxt = e.valueVid !== undefined ? parseTraceNumber(pool[e.valueVid]) : null;
              if (nxt !== null && nxt > 0 && nxt < rows.length) {
                kids.push({ childId: Math.trunc(nxt), ch: k.slice(0, 2) });
              }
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
            const k = formatTraceValueShort(pool, entry.keyVid).replace(/^['"]|['"]$/g, '');
            if (k === '#' || k === '$' || k === 'end' || k === 'is_end' || k === 'isEnd') {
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
      walkDict(vid!);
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
  }, [trace, resolved, varName, ownerFrameId, options.end, options.is_end]);

  const posById = useMemo(() => {
    const m = new Map<number, TrieNodeLayout>();
    for (const nd of nodes) m.set(nd.id, nd);
    return m;
  }, [nodes]);

  const activeNodeId = useMemo(() => {
    if (!trace || !resolved) return null;
    for (const key of ['cur', 'u', 'node', 'curr']) {
      const kVid = resolveStructureVid(trace, resolved, key, ownerFrameId);
      const n = kVid !== undefined ? parseTraceNumber(trace.valuePool[kVid]) : null;
      if (n !== null && n >= 0) return Math.trunc(n);
    }
    return null;
  }, [trace, resolved, ownerFrameId]);

  const { writeNodeIds, readNodeIds } = useMemo(() => {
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
    return { writeNodeIds: writes, readNodeIds: reads };
  }, [resolved, varName]);

  viewBoxRef.current = { width: svgW, height: svgH };
  const cam = getState();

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
        {nodes.length === 0 ? (
          <div className="text-xs text-muted">{t(locale, 'viz.stagePlaceholder')}</div>
        ) : (
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-full select-none">
            <g ref={transformRef} transform={`translate(${cam.tx}, ${cam.ty}) scale(${cam.scale})`}>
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
                const isWrite = writeNodeIds.has(nd.id);
                const isAct = activeNodeId === nd.id || readNodeIds.has(nd.id);
                const stroke = isWrite
                  ? '#F59E0B'
                  : isAct
                  ? '#3B82F6'
                  : nd.isEnd
                  ? '#22C55E'
                  : 'var(--border-subtle)';
                const fill = isWrite
                  ? 'rgba(245,158,11,0.16)'
                  : isAct
                  ? 'rgba(59,130,246,0.16)'
                  : nd.isEnd
                  ? 'rgba(34,197,94,0.14)'
                  : 'var(--bg-panel)';
                return (
                  <g key={`n_${nd.id}`} transform={`translate(${nd.x}, ${nd.y})`}>
                    <circle r={16} fill="var(--bg-panel)" />
                    <circle r={16} fill={fill} stroke={stroke} strokeWidth={isWrite || isAct || nd.isEnd ? 2 : 1.5} />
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
