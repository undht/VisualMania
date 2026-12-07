import React, { useMemo } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import { formatTraceValueShort, readArrayElements, resolveStepState } from '../types/traceHelpers';

const BitCell = React.memo(function BitCell({
  bitIdx,
  bit,
  isChanged,
}: {
  bitIdx: number;
  bit: '0' | '1';
  isChanged: boolean;
}) {
  const isOne = bit === '1';
  let bg = 'var(--bg-panel)';
  let border = 'var(--border-subtle)';
  let color = 'var(--text-secondary)';

  if (isChanged) {
    bg = 'rgba(246, 112, 112, 0.14)';
    border = '#F67070';
    color = '#F67070';
  } else if (isOne) {
    bg = 'rgba(59, 130, 246, 0.14)';
    border = '#3B82F6';
    color = '#3B82F6';
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] font-mono text-muted tabular-nums">{bitIdx}</span>
      <div
        className="w-9 h-9 rounded border font-mono text-sm font-bold tabular-nums flex items-center justify-center transition-colors duration-100"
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

function getIntValue(val: TraceValue | undefined): bigint | null {
  if (val?.kind === 'bitset') return BigInt('0b' + (val.bits || '0'));
  if (val?.kind !== 'primitive') return null;
  if (typeof val.value === 'number' && Number.isFinite(val.value)) return BigInt(Math.trunc(val.value));
  return /^-?\d+$/.test(String(val.value)) ? BigInt(val.value) : null;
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

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const prevResolved = useMemo(
    () => (stepIndex > 0 ? resolveStepState(trace, stepIndex - 1) : null),
    [trace, stepIndex]
  );

  const currVal =
    resolved && trace ? trace.valuePool[resolved.activeVarVids[varName]] : undefined;
  const prevVal =
    prevResolved && trace ? trace.valuePool[prevResolved.activeVarVids[varName]] : undefined;

  const currNum = getIntValue(currVal);
  const prevNum = getIntValue(prevVal);

  const explicitWidth = typeof options.width === 'number' ? options.width : 0;
  const width = useMemo(() => {
    const size = (n: bigint | null) => n === null ? 0 : n < 0n ? Math.max(32, (~n).toString(2).length + 1) : n.toString(2).length;
    const requested = currVal?.kind === 'bitset' ? currVal.width :
      explicitWidth > 0 ? explicitWidth : Math.max(4, size(currNum), size(prevNum));
    return Math.min(1024, Math.max(1, Math.trunc(requested)));
  }, [currVal, explicitWidth, currNum, prevNum]);

  const itemsArr = useMemo(() => {
    if (!trace || !resolved || typeof options.items !== 'string') return null;
    const iv = trace.valuePool[resolved.activeVarVids[options.items]];
    if (iv?.kind !== 'array') return null;
    return readArrayElements(iv).map((id) => formatTraceValueShort(trace.valuePool, id));
  }, [trace, resolved, options.items]);

  const opText = useMemo(() => {
    if (!trace || !resolved) return null;
    const lines = trace.sourceCode.split('\n');
    const lineText = lines[resolved.step.line - 1] ?? '';
    return extractBitwiseOp(lineText);
  }, [trace, resolved]);

  if (!trace || !resolved || currNum === null) {
    return null;
  }

  const changedMask = prevNum !== null ? currNum ^ prevNum : 0n;
  const bits = Array.from({ length: width }, (_, k) => {
    const bitIdx = width - 1 - k;
    const bit: '0' | '1' = ((currNum >> BigInt(bitIdx)) & 1n) === 1n ? '1' : '0';
    const isChanged = ((changedMask >> BigInt(bitIdx)) & 1n) === 1n;
    return { bitIdx, bit, isChanged };
  });

  const activeIndices: number[] = [];
  let popcount = 0;
  for (let b = 0; b < width; b++) {
    if (((currNum >> BigInt(b)) & 1n) === 1n) {
      popcount++;
      activeIndices.push(b);
    }
  }

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={`${t(locale, 'viz.bitmaskTitle')} · ${varName}`}
        meta={`dec=${currNum} hex=0x${BigInt.asUintN(width, currNum).toString(16).toUpperCase()} pop=${popcount}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
        rightSlot={
          opText ? (
            <span
              className="px-1.5 py-0.5 rounded border border-subtle bg-panel font-mono text-[10px] font-semibold"
              style={{ color: '#EAB308' }}
            >
              op: {opText}
            </span>
          ) : undefined
        }
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex flex-col items-center justify-center gap-3">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {bits.map((item) => (
            <BitCell
              key={item.bitIdx}
              bitIdx={item.bitIdx}
              bit={item.bit}
              isChanged={item.isChanged}
            />
          ))}
        </div>

        {/* Active Subset */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-mono">
          <span className="text-[11px] text-secondary">{t(locale, 'viz.subset')}:</span>
          {activeIndices.length === 0 ? (
            <span className="text-muted">∅</span>
          ) : (
            activeIndices.map((b) => (
              <span
                key={b}
                className="px-2 py-0.5 rounded border text-xs font-semibold tabular-nums"
                style={{
                  backgroundColor: 'rgba(34, 197, 94, 0.1)',
                  borderColor: '#22C55E',
                  color: '#22C55E',
                }}
              >
                {itemsArr && b < itemsArr.length ? itemsArr[b] : b}
              </span>
            ))
          )}
        </div>
      </div>
    </div>
  );
});
