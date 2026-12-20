import React, { useMemo } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import { formatTraceValueShort, readArrayElements, resolveStepState } from '../types/traceHelpers';
import { getTraceSourceLines } from '../utils/traceStepIndex';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import { resolveStructureVid } from './structures/extractor';

const LENSES: readonly LensDefinition[] = [
  { id: 'bits', labelKey: 'viz.lensBits', fallbackLabel: 'Bits' },
  { id: 'subset', labelKey: 'viz.lensSubset', fallbackLabel: 'Subset' },
];

const BitCell = React.memo(function BitCell({
  bitIdx,
  bit,
  isChanged,
  isHovered,
  onHover,
  onLeave,
}: {
  bitIdx: number;
  bit: '0' | '1';
  isChanged: boolean;
  isHovered: boolean;
  onHover: () => void;
  onLeave: () => void;
}) {
  const isOne = bit === '1';
  let bg = 'var(--bg-panel)';
  let border = 'var(--border-subtle)';
  let color = 'var(--text-secondary)';

  if (isChanged) {
    bg = 'rgba(245, 158, 11, 0.18)';
    border = '#f59e0b';
    color = 'var(--text-primary)';
  } else if (isOne) {
    bg = 'rgba(56, 189, 248, 0.16)';
    border = '#38bdf8';
    color = 'var(--text-primary)';
  }

  return (
    <div
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      className="flex flex-col items-center gap-1 cursor-pointer"
    >
      <span className="text-[10px] font-mono text-muted tabular-nums">{bitIdx}</span>
      <div
        className={`w-9 h-9 rounded border font-mono text-sm font-bold tabular-nums flex items-center justify-center transition-colors duration-100 ${
          isHovered ? 'ring-1 ring-sky-400' : ''
        }`}
        style={{ backgroundColor: bg, borderColor: border, color }}
      >
        {bit}
      </div>
    </div>
  );
});

function extractBitwiseOp(lineText: string): string | null {
  const m = lineText.match(/(<<=|>>=|&=|\|=|\^=|<<|>>|[&|^~])/);
  return m ? m[1] : null;
}

export function getBitmaskBigInt(val: TraceValue | undefined): bigint | null {
  if (val?.kind === 'bitset') return BigInt('0b' + (val.bits || '0'));
  if (val?.kind !== 'primitive') return null;
  if (typeof val.value === 'number' && Number.isFinite(val.value)) return BigInt(Math.trunc(val.value));
  return /^-?\d+$/.test(String(val.value).trim()) ? BigInt(String(val.value).trim()) : null;
}

export interface BitmaskVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function BitmaskVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: BitmaskVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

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
  } = useStructureLens(structureKey, ['bits', 'subset'], 'bits', 'subset');

  const { setHoveredEntity, clearHover, isHoveredMatch } = useHoverEntity();

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const prevResolved = useMemo(
    () => (stepIndex > 0 ? resolveStepState(trace, stepIndex - 1) : null),
    [trace, stepIndex]
  );

  const currVid = resolved && trace ? resolveStructureVid(trace, resolved, varName, ownerFrameId) : undefined;
  const prevVid = prevResolved && trace ? resolveStructureVid(trace, prevResolved, varName, ownerFrameId) : undefined;
  const currVal = currVid !== undefined && trace ? trace.valuePool[currVid] : undefined;
  const prevVal = prevVid !== undefined && trace ? trace.valuePool[prevVid] : undefined;

  const currNum = getBitmaskBigInt(currVal);
  const prevNum = getBitmaskBigInt(prevVal);

  const explicitWidth = typeof options.width === 'number' ? options.width : 0;
  const width = useMemo(() => {
    const bitLen = (n: bigint | null) =>
      n === null ? 0 : n < 0n ? Math.max(32, (~n).toString(2).length + 1) : n.toString(2).length;
    const is64BitType =
      currVal?.kind === 'primitive' && /long long|uint64|int64/i.test(currVal.typeName);
    const minDefault = is64BitType && currNum !== null && currNum > 0xffffffffn ? 64 : 8;
    const requested =
      currVal?.kind === 'bitset'
        ? currVal.width
        : explicitWidth > 0
        ? explicitWidth
        : Math.max(minDefault, bitLen(currNum), bitLen(prevNum));
    return Math.min(64, Math.max(1, Math.trunc(requested)));
  }, [currVal, explicitWidth, currNum, prevNum]);

  const itemsArr = useMemo(() => {
    if (!trace || !resolved || typeof options.items !== 'string') return null;
    const ivId = resolveStructureVid(trace, resolved, options.items, ownerFrameId);
    const iv = ivId !== undefined ? trace.valuePool[ivId] : undefined;
    if (iv?.kind !== 'array') return null;
    return readArrayElements(iv).map((id) => formatTraceValueShort(trace.valuePool, id));
  }, [trace, resolved, options.items, ownerFrameId]);

  const opText = useMemo(() => {
    if (!trace || !resolved) return null;
    const lines = getTraceSourceLines(trace);
    const lineText = lines[resolved.step.line - 1] ?? '';
    return extractBitwiseOp(lineText);
  }, [trace, resolved]);

  if (!trace || !resolved || currNum === null) {
    return (
      <div
        className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
          isMaximized ? 'rounded-lg border border-subtle' : ''
        }`}
      >
        <PanelHeader
          title={`${t(locale, 'viz.bitmaskTitle')} · ${varName}`}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div className="viz-dot-grid flex-1 flex items-center justify-center p-4 text-xs text-muted">
          {t(locale, 'viz.stagePlaceholder')}
        </div>
      </div>
    );
  }

  const changedMask = prevNum !== null ? currNum ^ prevNum : 0n;
  const bits = Array.from({ length: width }, (_, k) => {
    const bitIdx = width - 1 - k;
    const bit: '0' | '1' = ((currNum >> BigInt(bitIdx)) & 1n) === 1n ? '1' : '0';
    const isChanged = ((changedMask >> BigInt(bitIdx)) & 1n) === 1n;
    return { bitIdx, bit, isChanged };
  });

  const activeIndices: number[] = [];
  for (let b = 0; b < width; b++) {
    if (((currNum >> BigInt(b)) & 1n) === 1n) activeIndices.push(b);
  }

  const renderBitsLens = () => (
    <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex flex-col items-center justify-center gap-3">
      <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-full">
        {bits.map((item) => (
          <BitCell
            key={item.bitIdx}
            bitIdx={item.bitIdx}
            bit={item.bit}
            isChanged={item.isChanged}
            isHovered={isHoveredMatch(structureKey, [item.bitIdx])}
            onHover={() => setHoveredEntity({ structureId: structureKey, indices: [item.bitIdx] })}
            onLeave={clearHover}
          />
        ))}
      </div>
    </div>
  );

  const renderSubsetLens = () => (
    <div className="viz-dot-grid flex-1 min-h-0 p-4 overflow-auto flex flex-col items-center justify-center gap-3 font-mono text-xs">
      <div className="text-[11px] text-secondary">
        {t(locale, 'viz.subset')} ({`{${activeIndices.join(', ')}}`})
      </div>
      {activeIndices.length === 0 ? (
        <span className="text-muted text-sm">{`{}`}</span>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {activeIndices.map((b) => {
            const isHovered = isHoveredMatch(structureKey, [b]);
            const isChanged = ((changedMask >> BigInt(b)) & 1n) === 1n;
            return (
              <div
                key={b}
                onMouseEnter={() => setHoveredEntity({ structureId: structureKey, indices: [b] })}
                onMouseLeave={clearHover}
                className={`px-2.5 py-1.5 rounded border flex flex-col items-center cursor-pointer transition-colors ${
                  isChanged
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                } ${isHovered ? 'ring-1 ring-sky-400' : ''}`}
              >
                <span className="text-[10px] opacity-75">bit {b}</span>
                <span className="font-semibold">
                  {itemsArr && b < itemsArr.length ? itemsArr[b] : b}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderLensBody = (id: string) =>
    id === 'subset' ? renderSubsetLens() : renderBitsLens();

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.bitmaskTitle')} · ${varName}`}
        meta={`dec=${currNum} hex=0x${BigInt.asUintN(width, currNum).toString(16).toUpperCase()} pop=${activeIndices.length}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />
      <div className="px-2.5 py-1 border-b border-subtle bg-elevated/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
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
          extraActionsSlot={
            opText ? (
              <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 font-mono text-[10px] font-semibold text-amber-300">
                op: {opText}
              </span>
            ) : undefined
          }
        />
      </div>

      {splitEnabled ? (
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
