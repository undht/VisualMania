import React, { useCallback, useMemo, useRef } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type {
  BitsetValue,
  StlAssociativeValue,
  StlHeapValue,
  StlLinearValue,
  TraceValue,
} from '../types/trace';
import { formatTraceValueShort, resolveStepState } from '../types/traceHelpers';
import { resolveStructureVid } from './structures/extractor';
import { ZoomControls, ZoomableSurface } from './ZoomControls';
import { buildVerticalTreeEdgePath } from './treeEdgePath';
import { useZoomPan } from './useZoomPan';

const MAX_HEAP_NODES = 63;
const MAX_LINEAR_ITEMS = 128;
const MAX_ASSOC_ITEMS = 128;
const MAX_BITSET_BITS = 256;

function extractHeapSubtitle(typeName: string, isMinHeap: boolean, customLabel: string): string {
  if (isMinHeap) return 'min-heap';
  const lt = typeName.indexOf('<');
  const gt = typeName.lastIndexOf('>');
  if (lt !== -1 && gt > lt) {
    const inner = typeName.slice(lt + 1, gt);
    const args: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '<') depth++;
      else if (ch === '>') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        args.push(inner.slice(start, i).trim());
        start = i + 1;
      }
    }
    args.push(inner.slice(start).trim());
    const cmp = args[2];
    if (cmp && !cmp.startsWith('less')) {
      return cmp.length <= 24 ? cmp : customLabel;
    }
  }
  return 'max-heap';
}

const HeapTreeView = React.memo(function HeapTreeView({
  val,
  valuePool,
  emptyLabel,
}: {
  val: StlHeapValue;
  valuePool: readonly TraceValue[];
  emptyLabel: string;
}) {
  const allNodes = val.heapNodeVids;
  if (allNodes.length === 0) {
    return <div className="text-xs text-muted py-4 text-center">{emptyLabel}</div>;
  }
  const nodes = allNodes.slice(0, MAX_HEAP_NODES);
  const hiddenCount = allNodes.length - nodes.length;
  const labels = nodes.map((vid) => formatTraceValueShort(valuePool, vid));
  const maxLabelLen = Math.max(2, ...labels.map((s) => s.length));
  const minSlotW = maxLabelLen > 5 ? 90 : 70;

  const depth = Math.floor(Math.log2(nodes.length)) + 1;
  const svgW = Math.max(280, Math.pow(2, depth - 1) * minSlotW);
  const svgH = depth * 58 + 20;

  const coords = nodes.map((_, idx) => {
    const level = Math.floor(Math.log2(idx + 1));
    const posInLevel = idx - (Math.pow(2, level) - 1);
    const slots = Math.pow(2, level);
    return {
      x: ((posInLevel + 0.5) / slots) * svgW,
      y: level * 56 + 26,
    };
  });

  return (
    <div>
      {hiddenCount > 0 && (
        <div className="text-[11px] font-mono text-muted text-center pb-1">
          {nodes.length}/{allNodes.length} (+{hiddenCount})
        </div>
      )}
      <svg width={svgW} height={svgH} className="mx-auto block select-none">
      {nodes.map((_, idx) => {
        if (idx === 0) return null;
        const p = Math.floor((idx - 1) / 2);
        return (
          <path
            key={`e_${idx}`}
            d={buildVerticalTreeEdgePath(
              coords[p].x,
              coords[p].y + 15,
              coords[idx].x,
              coords[idx].y - 15,
              22
            )}
            fill="none"
            stroke="var(--border-active)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
      {nodes.map((_, idx) => {
        const full = labels[idx];
        const text = full.length > 11 ? `${full.slice(0, 10)}…` : full;
        const pillW = Math.max(36, Math.min(88, text.length * 7 + 14));
        return (
          <g key={`n_${idx}`} transform={`translate(${coords[idx].x}, ${coords[idx].y})`}>
            <title>{full}</title>
            <rect
              x={-pillW / 2}
              y={-15}
              width={pillW}
              height={30}
              rx={14}
              fill="var(--bg-panel)"
            />
            <rect
              x={-pillW / 2}
              y={-15}
              width={pillW}
              height={30}
              rx={14}
              fill={idx === 0 ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-panel)'}
              stroke={idx === 0 ? '#3B82F6' : 'var(--border-subtle)'}
              strokeWidth={idx === 0 ? 2 : 1.5}
            />
            <text
              textAnchor="middle"
              dy="4"
              fontSize="11"
              fontFamily="Inter, system-ui, sans-serif"
              fontWeight="600"
              fill="var(--text-primary)"
            >
              {text}
            </text>
          </g>
        );
      })}
      </svg>
    </div>
  );
});

const LinearContainerView = React.memo(function LinearContainerView({
  val,
  valuePool,
  emptyLabel,
}: {
  val: StlLinearValue;
  valuePool: readonly TraceValue[];
  emptyLabel: string;
}) {
  const allElems = val.elementVids;
  if (allElems.length === 0) {
    return <div className="text-xs text-muted py-4 text-center">{emptyLabel}</div>;
  }
  const hiddenCount = Math.max(0, allElems.length - MAX_LINEAR_ITEMS);
  const elems =
    val.container === 'stack'
      ? allElems.slice(-MAX_LINEAR_ITEMS)
      : allElems.slice(0, MAX_LINEAR_ITEMS);

  if (val.container === 'stack') {
    return (
      <div className="flex flex-col-reverse items-center gap-1 py-1">
        {elems.map((vid, idx) => {
          const isTop = idx === elems.length - 1;
          const label = formatTraceValueShort(valuePool, vid);
          return (
            <div
              key={idx}
              title={label}
              className="min-w-[7rem] max-w-[14rem] h-7 px-2.5 rounded border font-mono text-xs font-semibold tabular-nums flex items-center justify-between gap-2 overflow-hidden"
              style={{
                backgroundColor: isTop ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-panel)',
                borderColor: isTop ? '#3B82F6' : 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <span className="truncate">{label}</span>
              {isTop && (
                <span className="text-[9px] uppercase shrink-0" style={{ color: '#3B82F6' }}>
                  TOP
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 py-1 min-w-max">
      <span className="text-[10px] font-mono shrink-0" style={{ color: '#22C55E' }}>
        FRONT →
      </span>
      {elems.map((vid, idx) => (
        <div
          key={idx}
          className="px-2.5 h-8 rounded border font-mono text-xs font-semibold tabular-nums flex items-center shrink-0"
          style={{
            backgroundColor: idx === 0 ? 'rgba(34, 197, 94, 0.1)' : 'var(--bg-panel)',
            borderColor: idx === 0 ? '#22C55E' : 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {formatTraceValueShort(valuePool, vid)}
        </div>
      ))}
      {hiddenCount > 0 && (
        <span className="text-[10px] font-mono text-muted shrink-0">+{hiddenCount}</span>
      )}
      <span className="text-[10px] font-mono text-muted shrink-0">← BACK</span>
    </div>
  );
});

const AssociativeContainerView = React.memo(function AssociativeContainerView({
  val,
  valuePool,
  emptyLabel,
}: {
  val: StlAssociativeValue;
  valuePool: readonly TraceValue[];
  emptyLabel: string;
}) {
  if (val.entries.length === 0) {
    return <div className="text-xs text-muted py-4 text-center">{emptyLabel}</div>;
  }
  const visibleEntries = val.entries.slice(0, MAX_ASSOC_ITEMS);
  const hiddenCount = val.entries.length - visibleEntries.length;

  return (
    <div className="flex flex-wrap gap-1.5 py-1">
      {visibleEntries.map((entry, idx) => (
        <div
          key={idx}
          className="rounded border border-subtle bg-panel overflow-hidden flex items-center font-mono text-xs tabular-nums"
        >
          <span className="px-2 py-1 font-semibold" style={{ color: '#3B82F6' }}>
            {formatTraceValueShort(valuePool, entry.keyVid)}
          </span>
          {entry.valueVid !== undefined && (
            <>
              <span className="text-muted px-0.5">→</span>
              <span className="px-2 py-1 font-semibold text-primary">
                {formatTraceValueShort(valuePool, entry.valueVid)}
              </span>
            </>
          )}
        </div>
      ))}
      {hiddenCount > 0 && (
        <span className="px-2 py-1 text-[11px] font-mono text-muted">+{hiddenCount}</span>
      )}
    </div>
  );
});

const BitsetView = React.memo(function BitsetView({ val }: { val: BitsetValue }) {
  const truncatedBits = val.bits.slice(-MAX_BITSET_BITS);
  const chars = truncatedBits.split('');
  const hiddenBits = val.bits.length - truncatedBits.length;
  return (
    <div className="flex flex-wrap gap-1 py-1">
      {hiddenBits > 0 && (
        <span className="w-full text-[10px] font-mono text-muted">
          LSB {truncatedBits.length}/{val.width} bits
        </span>
      )}
      {chars.map((bit, idx) => {
        const bitIdx = chars.length - 1 - idx;
        const isOne = bit === '1';
        return (
          <div key={bitIdx} className="flex flex-col items-center gap-0.5">
            <span className="text-[9px] font-mono text-muted tabular-nums">{bitIdx}</span>
            <div
              className="w-6 h-7 rounded border font-mono text-xs font-bold tabular-nums flex items-center justify-center"
              style={{
                backgroundColor: isOne ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-panel)',
                borderColor: isOne ? '#3B82F6' : 'var(--border-subtle)',
                color: isOne ? '#3B82F6' : 'var(--text-secondary)',
              }}
            >
              {bit}
            </div>
          </div>
        );
      })}
    </div>
  );
});

export interface StlContainerVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function StlContainerVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: StlContainerVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const contentRef = useRef<HTMLDivElement | null>(null);
  const { viewportRef, zoomLabelRef, zoomBy, resetView } = useZoomPan({
    minScale: 0.3,
    maxScale: 4,
    onTransform: useCallback((s) => {
      if (contentRef.current) {
        contentRef.current.style.transform = `translate3d(${s.tx}px, ${s.ty}px, 0) scale(${s.scale})`;
      }
    }, []),
    resetKey: viewId,
  });

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const ownerFrameId = options.ownerFrameId as string | number | undefined;
  const vid = resolveStructureVid(trace, resolved, varName, ownerFrameId);
  const val = vid !== undefined && trace ? trace.valuePool[vid] : undefined;

  const matchesAccessTarget = (target: string): boolean =>
    target === varName || target.endsWith(`.${varName}`) || varName.endsWith(`.${target}`);
  const isWrite = Boolean(
    resolved?.step.mutations.some((m) => matchesAccessTarget(m.variableName)) ||
      resolved?.step.accesses?.some((a) => matchesAccessTarget(a.target) && a.op === 'write')
  );
  const isRead = Boolean(
    resolved?.step.accesses?.some((a) => matchesAccessTarget(a.target) && a.op === 'read')
  );

  const containerName = val ? ('container' in val ? val.container : val.typeName) : 'container';
  const emptyLabel = t(locale, 'viz.emptyContainer', { container: containerName });
  const headerTitle =
    trace?.language === 'python'
      ? `${t(locale, 'viz.pyContainerTitle', { container: containerName })} · ${varName}`
      : `${t(locale, 'viz.stlTitle', { container: containerName })} · ${varName}`;
  const heapMeta =
    val?.kind === 'stl_heap'
      ? extractHeapSubtitle(val.typeName, val.isMinHeap, t(locale, 'viz.customHeap'))
      : undefined;

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
      style={
        isWrite
          ? { boxShadow: 'inset 0 0 0 1px #F59E0B' }
          : isRead
          ? { boxShadow: 'inset 0 0 0 1px #3B82F6' }
          : undefined
      }
    >
      <PanelHeader
        title={headerTitle}
        meta={heapMeta}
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

      <ZoomableSurface viewportRef={viewportRef} contentRef={contentRef} className="p-2.5">
        {!trace || !resolved || !val ? (
          <div className="h-full flex items-center justify-center text-xs font-mono text-muted py-6">
            {t(locale, 'viz.stagePlaceholder')}
          </div>
        ) : (
          <>
            {val.kind === 'stl_heap' && (
              <HeapTreeView val={val} valuePool={trace.valuePool} emptyLabel={emptyLabel} />
            )}
            {val.kind === 'stl_linear' && (
              <LinearContainerView val={val} valuePool={trace.valuePool} emptyLabel={emptyLabel} />
            )}
            {val.kind === 'stl_associative' && (
              <AssociativeContainerView
                val={val}
                valuePool={trace.valuePool}
                emptyLabel={emptyLabel}
              />
            )}
            {val.kind === 'bitset' && <BitsetView val={val} />}
          </>
        )}
      </ZoomableSurface>
    </div>
  );
});
