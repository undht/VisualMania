import React, { useMemo } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { ArrayValue, TraceValue } from '../types/trace';
import { formatTraceValueShort, resolveStepState } from '../types/traceHelpers';

const POINTER_COLOR_MAP: Record<string, string> = {
  l: '#3B82F6',
  lo: '#3B82F6',
  left: '#3B82F6',
  r: '#22C55E',
  hi: '#22C55E',
  right: '#22C55E',
  mid: '#EAB308',
  i: '#3B82F6',
  j: '#22C55E',
};

interface ArrayCellProps {
  idx: number;
  text: string;
  pointers: string[];
  isChanged: boolean;
  inRange: boolean;
  isEliminated: boolean;
}

const ArrayCell = React.memo(function ArrayCell({
  idx,
  text,
  pointers,
  isChanged,
  inRange,
  isEliminated,
}: ArrayCellProps) {
  let bg = 'var(--bg-panel)';
  let border = 'var(--border-subtle)';
  let color = 'var(--text-primary)';

  if (isChanged) {
    bg = 'rgba(246, 112, 112, 0.14)';
    border = '#F67070';
    color = '#F67070';
  } else if (inRange) {
    bg = 'rgba(59, 130, 246, 0.12)';
    border = '#3B82F6';
  }

  return (
    <div
      className="flex flex-col items-center gap-1 transition-opacity duration-100"
      style={{ opacity: isEliminated ? 0.35 : 1 }}
    >
      <span className="text-[10px] font-mono text-muted tabular-nums">[{idx}]</span>
      <div
        className="w-11 h-9 rounded border flex items-center justify-center font-mono text-xs font-semibold tabular-nums transition-colors duration-100"
        style={{ backgroundColor: bg, borderColor: border, color }}
      >
        {text}
      </div>
      <div className="flex flex-wrap justify-center gap-0.5 min-h-[16px]">
        {pointers.map((p) => (
          <span
            key={p}
            className="text-[9px] font-mono font-semibold px-1 py-0.5 rounded-sm text-white leading-none"
            style={{ backgroundColor: POINTER_COLOR_MAP[p] ?? '#525766' }}
          >
            {p}
          </span>
        ))}
      </div>
    </div>
  );
});

interface ArrayBarProps {
  idx: number;
  text: string;
  barHeight: number;
  pointers: string[];
  isChanged: boolean;
}

const ArrayBar = React.memo(function ArrayBar({
  idx,
  text,
  barHeight,
  pointers,
  isChanged,
}: ArrayBarProps) {
  const hasPointer = pointers.length > 0;
  const fill = isChanged
    ? '#F67070'
    : hasPointer
    ? '#3B82F6'
    : 'var(--border-active)';

  return (
    <div className="flex flex-col items-center gap-1 w-11">
      <span className="text-[11px] font-mono font-semibold tabular-nums text-primary">
        {text}
      </span>
      <div
        className="w-8 rounded-t-sm border transition-[height,background-color] duration-100"
        style={{
          height: `${barHeight}px`,
          backgroundColor: fill,
          borderColor: fill,
        }}
      />
      <span className="text-[10px] font-mono text-muted tabular-nums">[{idx}]</span>
      <div className="flex flex-wrap justify-center gap-0.5 min-h-[16px]">
        {pointers.map((p) => (
          <span
            key={p}
            className="text-[9px] font-mono font-semibold px-1 py-0.5 rounded-sm text-white leading-none"
            style={{ backgroundColor: POINTER_COLOR_MAP[p] ?? '#525766' }}
          >
            {p}
          </span>
        ))}
      </div>
    </div>
  );
});

export interface ArrayPointersVisualizerProps {
  viewId: string;
  varName: string;
  mode: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function ArrayPointersVisualizer({
  viewId,
  varName,
  mode,
  options = {},
  isMaximized = false,
}: ArrayPointersVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const viewOverrides = useWorkbenchStore((s) => s.viewOverrides);
  const setViewOverride = useWorkbenchStore((s) => s.setViewOverride);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const arrayVid = resolved?.activeVarVids[varName];
  const arrayVal =
    arrayVid !== undefined && trace
      ? (trace.valuePool[arrayVid] as ArrayValue | undefined)
      : undefined;

  const effectiveMode = viewOverrides[varName] || mode;
  const isBars =
    effectiveMode === 'monotonic_bars' ||
    (!viewOverrides[varName] && options.style === 'bars');
  const isBSearch = effectiveMode === 'binary_search';

  const getNumericVar = (name: string): number | null => {
    if (!resolved || !trace) return null;
    const vid = resolved.activeVarVids[name];
    if (vid === undefined) return null;
    const v = trace.valuePool[vid];
    if (v?.kind === 'primitive' && typeof v.value === 'number') return v.value;
    return null;
  };

  const pointerNames = useMemo(() => {
    if (Array.isArray(options.pointers) && options.pointers.length > 0) {
      return options.pointers;
    }
    if (isBSearch) {
      return [
        String(options.low || 'lo'),
        String(options.mid || 'mid'),
        String(options.high || 'hi'),
      ];
    }
    const candidates = ['l', 'r', 'lo', 'hi', 'mid', 'i', 'j', 'left', 'right'];
    return candidates.filter((c) => getNumericVar(c) !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, isBSearch, resolved]);

  if (!trace || !resolved || !arrayVal || arrayVal.kind !== 'array') {
    return null;
  }

  const elementVids = arrayVal.elementVids;
  const pointersByIndex: Record<number, string[]> = {};
  for (const pName of pointerNames) {
    const num = getNumericVar(pName);
    if (num !== null) {
      const idx = Math.trunc(num);
      if (idx >= 0 && idx < elementVids.length) {
        if (!pointersByIndex[idx]) pointersByIndex[idx] = [];
        pointersByIndex[idx].push(pName);
      }
    }
  }

  let rangeStart: number | null = null;
  let rangeEnd: number | null = null;
  if (Array.isArray(options.window) && options.window.length === 2) {
    rangeStart = getNumericVar(options.window[0]);
    rangeEnd = getNumericVar(options.window[1]);
  } else if (isBSearch) {
    rangeStart = getNumericVar(String(options.low || 'lo'));
    rangeEnd = getNumericVar(String(options.high || 'hi'));
  }

  const mutatedIndices = new Set(
    resolved.step.mutations
      .filter((m) => m.variableName === varName)
      .flatMap((m) => m.indices)
  );

  const numericValues = elementVids.map((vid) => {
    const val: TraceValue | undefined = trace.valuePool[vid];
    return val?.kind === 'primitive' ? Number(val.value) || 0 : 0;
  });
  const maxAbsVal = Math.max(1, ...numericValues.map((v) => Math.abs(v)));

  const headerTitle = isBSearch
    ? `${t(locale, 'viz.bsearchTitle')} · ${varName}`
    : isBars
    ? `${t(locale, 'viz.barsTitle')} · ${varName}`
    : `${t(locale, 'viz.arrayTitle')} · ${varName}`;

  // Compact 2D matrix preview if vector<vector<...>> is present
  const firstChild = elementVids.length > 0 ? trace.valuePool[elementVids[0]] : undefined;
  const isMatrix = arrayVal.is2D || firstChild?.kind === 'array';

  return (
    <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
      <PanelHeader
        title={headerTitle}
        meta={`size=${elementVids.length} cap=${arrayVal.capacity}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          <div className="flex items-center gap-1.5">
            {rangeStart !== null && rangeEnd !== null && rangeStart <= rangeEnd && (
              <span
                className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded border border-subtle bg-panel"
                style={{ color: '#3B82F6' }}
              >
                [{rangeStart}..{rangeEnd}] len={rangeEnd - rangeStart + 1}
              </span>
            )}
            {!isMatrix && (
              <button
                type="button"
                onClick={() =>
                  setViewOverride(varName, isBars ? 'array_pointers' : 'monotonic_bars')
                }
                className="h-5 px-2 rounded border border-subtle hover:border-active bg-panel text-[10px] font-medium text-secondary hover:text-primary"
              >
                {isBars ? t(locale, 'viz.cells') : t(locale, 'viz.bars')}
              </button>
            )}
          </div>
        }
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex items-center">
        {elementVids.length === 0 ? (
          <div className="w-full text-center text-xs text-muted">{t(locale, 'viz.emptyVector')}</div>
        ) : isMatrix ? (
          <div className="mx-auto flex flex-col gap-1">
            {elementVids.map((rowVid, rIdx) => {
              const rowVal = trace.valuePool[rowVid];
              if (rowVal?.kind !== 'array') return null;
              return (
                <div key={rIdx} className="flex items-center gap-1">
                  <span className="w-7 text-right pr-1 text-[10px] font-mono text-muted tabular-nums">
                    [{rIdx}]
                  </span>
                  {rowVal.elementVids.map((cellVid, cIdx) => {
                    const isMut = resolved.step.mutations.some(
                      (m) =>
                        m.variableName === varName &&
                        m.indices[0] === rIdx &&
                        m.indices[1] === cIdx
                    );
                    return (
                      <div
                        key={cIdx}
                        className="w-9 h-7 rounded border flex items-center justify-center font-mono text-[11px] tabular-nums"
                        style={{
                          backgroundColor: isMut
                            ? 'rgba(246, 112, 112, 0.14)'
                            : 'var(--bg-panel)',
                          borderColor: isMut ? '#F67070' : 'var(--border-subtle)',
                          color: isMut ? '#F67070' : 'var(--text-primary)',
                        }}
                      >
                        {formatTraceValueShort(trace.valuePool, cellVid)}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ) : isBars ? (
          <div className="flex items-end gap-2 pt-3 pb-1 min-w-max mx-auto">
            {elementVids.map((vid, idx) => {
              const barH = Math.max(
                16,
                Math.round((Math.abs(numericValues[idx]) / maxAbsVal) * (isMaximized ? 160 : 88))
              );
              return (
                <ArrayBar
                  key={idx}
                  idx={idx}
                  text={formatTraceValueShort(trace.valuePool, vid)}
                  barHeight={barH}
                  pointers={pointersByIndex[idx] || []}
                  isChanged={mutatedIndices.has(idx)}
                />
              );
            })}
          </div>
        ) : (
          <div className="flex items-start gap-1.5 min-w-max mx-auto">
            {elementVids.map((vid, idx) => {
              const inRange =
                rangeStart !== null &&
                rangeEnd !== null &&
                idx >= rangeStart &&
                idx <= rangeEnd;
              const isEliminated =
                isBSearch &&
                rangeStart !== null &&
                rangeEnd !== null &&
                (idx < rangeStart || idx > rangeEnd);

              return (
                <ArrayCell
                  key={idx}
                  idx={idx}
                  text={formatTraceValueShort(trace.valuePool, vid)}
                  pointers={pointersByIndex[idx] || []}
                  isChanged={mutatedIndices.has(idx)}
                  inRange={inRange}
                  isEliminated={isEliminated}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
