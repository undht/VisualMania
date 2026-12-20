import React, { useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { ZoomControls, ZoomableSurface } from './ZoomControls';
import { useZoomPan, type ZoomPanState } from './useZoomPan';
import { useHoverEntity, useStructureLens } from './lenses/HoverContext';
import { LensToolbar } from './lenses/LensToolbar';
import type { LensDefinition } from './lenses/types';
import {
  analyzeSparseTableState,
  formatBitmaskCell,
  type BitmaskDisplayFormat,
} from './structures/sparseTableAnalyzer';

interface SparseTableVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

const LENSES: readonly LensDefinition[] = [
  { id: 'matrix', labelKey: 'viz.lensMatrix', fallbackLabel: 'Matrix' },
  { id: 'intervals', labelKey: 'viz.lensIntervals', fallbackLabel: 'Intervals' },
];

export const SparseTableVisualizer = React.memo(function SparseTableVisualizer({
  viewId,
  varName,
  options,
}: SparseTableVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);

  const structureKey =
    typeof options?.structureId === 'string' ? options.structureId : viewId;

  const {
    primaryLens,
    secondaryLens,
    splitEnabled,
    canSplit,
    setPrimaryLens,
    toggleSplit,
    setSecondaryLens,
  } = useStructureLens(structureKey, ['matrix', 'intervals'], 'matrix', 'intervals');

  const { hoveredEntity, setHoveredEntity, clearHover, isHoveredMatch } = useHoverEntity();

  const analysis = useMemo(() => {
    if (!trace) return null;
    return analyzeSparseTableState(trace, stepIndex, varName, options);
  }, [trace, stepIndex, varName, options]);

  const [format, setFormat] = useState<BitmaskDisplayFormat>('dec');

  const activeFormat: BitmaskDisplayFormat = useMemo(() => {
    if (!analysis?.isBitmaskLike) return 'dec';
    if (format === 'alpha' && !analysis.supportsAlpha) return 'bits';
    return format;
  }, [analysis, format]);

  const contentRef = useRef<HTMLDivElement>(null);
  const zoomPan = useZoomPan({
    resetKey: viewId,
    onTransform: (s: ZoomPanState) => {
      if (contentRef.current) {
        contentRef.current.style.transform = `translate3d(${s.tx}px, ${s.ty}px, 0) scale(${s.scale})`;
      }
    },
  });

  const handleFit = () => {
    if (!analysis) {
      zoomPan.resetView();
      return;
    }
    const estW = Math.max(360, 88 + analysis.cols * 96);
    const estH = Math.max(240, 72 + analysis.rows * 34);
    zoomPan.fitToBounds(estW, estH, 20);
  };

  if (!analysis || analysis.rows === 0 || analysis.cols === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-panel overflow-hidden">
        <div className="px-3 py-1.5 border-b border-subtle flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs font-semibold text-primary truncate">
              {varName}
            </span>
            <span className="text-[11px] text-muted">{t(locale, 'viz.sparseTableTitle')}</span>
          </div>
          <ZoomControls
            locale={locale}
            zoomLabelRef={zoomPan.zoomLabelRef}
            onZoomOut={() => zoomPan.zoomBy(0.85)}
            onZoomIn={() => zoomPan.zoomBy(1.18)}
            onFit={handleFit}
            onReset={zoomPan.resetView}
          />
        </div>
        <div className="viz-dot-grid flex-1 flex items-center justify-center p-4 text-xs text-muted">
          {t(locale, 'viz.emptyVector')}
        </div>
      </div>
    );
  }

  const readSet = new Set(analysis.activeReads.map(([r, c]) => `${r},${c}`));
  const writeKey = analysis.activeWrite
    ? `${analysis.activeWrite[0]},${analysis.activeWrite[1]}`
    : null;
  const queryCellSet = new Set<string>(
    analysis.query
      ? [
          `${analysis.query.block1.row},${analysis.query.block1.col}`,
          `${analysis.query.block2.row},${analysis.query.block2.col}`,
        ]
      : []
  );

  const hoveredMatrixCell =
    hoveredEntity?.structureId === structureKey && hoveredEntity.indices?.length === 2
      ? (hoveredEntity.indices as [number, number])
      : null;

  const renderMatrixLens = () => (
    <div className="p-3 overflow-auto flex-1 min-h-0">
      <table className="border-collapse font-mono text-[11px] select-none">
        <thead>
          <tr>
            <th className="px-2 py-1 text-right text-muted font-medium border-b border-subtle whitespace-nowrap">
              i \ j
            </th>
            {analysis.sequenceLabels && (
              <th className="px-2 py-1 text-center text-muted font-medium border-b border-subtle">
                {analysis.sequenceVarPath ?? 'seq'}
              </th>
            )}
            {Array.from({ length: analysis.cols }, (_, j) => (
              <th
                key={j}
                className="px-2.5 py-1 text-center text-secondary font-medium border-b border-subtle whitespace-nowrap"
              >
                <span>j={j}</span>
                <span className="ml-1 text-[10px] text-muted">[{1 << j}]</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {analysis.rawMatrix.map((row, i) => (
            <tr key={i} className="hover:bg-elevated/40">
              <td className="px-2 py-1 text-right text-muted border-r border-subtle tabular-nums">
                {i}
              </td>
              {analysis.sequenceLabels && (
                <td className="px-2 py-1 text-center text-secondary border-r border-subtle font-semibold">
                  {analysis.sequenceLabels[i] ?? ''}
                </td>
              )}
              {row.map((rawVal, j) => {
                const key = `${i},${j}`;
                const inDomain = i + (1 << j) <= analysis.rows;
                const isComputed = analysis.computedMask[i]?.[j] ?? false;
                const isWrite = writeKey === key;
                const isQueryCell = queryCellSet.has(key);
                const isRead = readSet.has(key);
                const spanEnd = Math.min(analysis.rows - 1, i + (1 << j) - 1);
                const isHover =
                  isHoveredMatch(structureKey, [i, j]) ||
                  isHoveredMatch(structureKey, undefined, undefined, [i, spanEnd]);

                const formatted = inDomain
                  ? isComputed
                    ? formatBitmaskCell(
                        analysis.bigMatrix[i]?.[j] ?? null,
                        rawVal,
                        activeFormat,
                        analysis.alphaUpper
                      )
                    : '·'
                  : '—';

                let cellStyle = 'border-subtle/60 bg-base/40 text-primary';
                if (!inDomain) {
                  cellStyle = 'border-subtle/25 bg-base/10 text-muted/40';
                } else if (isWrite) {
                  cellStyle = 'border-amber-400 bg-amber-500/20 text-primary font-semibold';
                } else if (isQueryCell) {
                  cellStyle = 'border-emerald-400 bg-emerald-500/20 text-primary font-semibold';
                } else if (isRead) {
                  cellStyle = 'border-sky-400 bg-sky-500/20 text-primary font-semibold';
                } else if (!isComputed) {
                  cellStyle = 'border-dashed border-subtle/50 bg-base/20 text-muted/55';
                }

                return (
                  <td key={j} className="p-0.5">
                    <div
                      onMouseEnter={() => {
                        if (!inDomain) return;
                        setHoveredEntity({
                          structureId: structureKey,
                          indices: [i, j],
                          range: [i, spanEnd],
                        });
                      }}
                      onMouseLeave={clearHover}
                      title={`st[${i}][${j}] -> [${i}, ${spanEnd}] = ${rawVal}`}
                      className={`min-w-[64px] max-w-[190px] px-2 py-1 rounded border text-center truncate tabular-nums transition-colors duration-100 ${cellStyle} ${
                        isHover ? 'ring-1 ring-sky-400' : ''
                      }`}
                    >
                      {formatted}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {analysis.logArray && (
        <div className="mt-3 pt-2 border-t border-subtle/60 flex items-center gap-2 flex-wrap text-[11px] font-mono">
          <span className="text-muted">{analysis.logVarPath}:</span>
          {analysis.logArray.map((v, idx) => (
            <span
              key={idx}
              className="px-1.5 py-0.5 rounded border border-subtle/60 bg-base/50 text-secondary tabular-nums"
            >
              <span className="text-muted mr-1">{idx}:</span>
              {v}
            </span>
          ))}
        </div>
      )}
    </div>
  );

  const renderIntervalsLens = () => {
    const n = analysis.rows;
    const colW = Math.max(36, Math.min(54, Math.floor(420 / Math.max(1, n))));
    const padL = 84;
    const totalW = padL + n * colW + 24;

    interface TrackRow {
      id: string;
      label: string;
      start: number;
      end: number;
      color: 'amber' | 'sky' | 'emerald' | 'slate';
      valueText?: string;
      cellIndices?: [number, number];
    }

    const tracks: TrackRow[] = [];

    if (analysis.query) {
      const q = analysis.query;
      tracks.push({
        id: 'q_span',
        label: `q(${q.l}, ${q.r})`,
        start: q.l,
        end: q.r,
        color: 'slate',
        valueText: `len=${q.len}, k=${q.k}`,
      });
      tracks.push({
        id: 'q_b1',
        label: `st[${q.block1.row}][${q.block1.col}]`,
        start: q.block1.range[0],
        end: q.block1.range[1],
        color: 'sky',
        valueText: formatBitmaskCell(q.block1.bigValue, q.block1.valueStr, activeFormat, analysis.alphaUpper),
        cellIndices: [q.block1.row, q.block1.col],
      });
      tracks.push({
        id: 'q_b2',
        label: `st[${q.block2.row}][${q.block2.col}]`,
        start: q.block2.range[0],
        end: q.block2.range[1],
        color: 'emerald',
        valueText: formatBitmaskCell(q.block2.bigValue, q.block2.valueStr, activeFormat, analysis.alphaUpper),
        cellIndices: [q.block2.row, q.block2.col],
      });
    } else if (analysis.activeWrite) {
      const [wi, wj] = analysis.activeWrite;
      const wSpan = 1 << wj;
      tracks.push({
        id: 'w_target',
        label: `st[${wi}][${wj}]`,
        start: wi,
        end: Math.min(n - 1, wi + wSpan - 1),
        color: 'amber',
        valueText: formatBitmaskCell(
          analysis.bigMatrix[wi]?.[wj] ?? null,
          analysis.rawMatrix[wi]?.[wj] ?? '',
          activeFormat,
          analysis.alphaUpper
        ),
        cellIndices: [wi, wj],
      });
      analysis.activeReads.slice(0, 2).forEach(([ri, rj], idx) => {
        const span = 1 << rj;
        tracks.push({
          id: `r_src_${idx}`,
          label: `st[${ri}][${rj}]`,
          start: ri,
          end: Math.min(n - 1, ri + span - 1),
          color: 'sky',
          valueText: formatBitmaskCell(
            analysis.bigMatrix[ri]?.[rj] ?? null,
            analysis.rawMatrix[ri]?.[rj] ?? '',
            activeFormat,
            analysis.alphaUpper
          ),
          cellIndices: [ri, rj],
        });
      });
    } else if (hoveredMatrixCell) {
      const [hi, hj] = hoveredMatrixCell;
      const span = 1 << hj;
      tracks.push({
        id: 'hover_blk',
        label: `st[${hi}][${hj}]`,
        start: hi,
        end: Math.min(n - 1, hi + span - 1),
        color: 'sky',
        valueText: formatBitmaskCell(
          analysis.bigMatrix[hi]?.[hj] ?? null,
          analysis.rawMatrix[hi]?.[hj] ?? '',
          activeFormat,
          analysis.alphaUpper
        ),
        cellIndices: [hi, hj],
      });
    } else {
      // Show overview blocks for highest computed columns
      for (let j = analysis.cols - 1; j >= 0 && tracks.length < 6; j--) {
        const span = 1 << j;
        for (let i = 0; i + span <= n && tracks.length < 6; i++) {
          if (!analysis.computedMask[i]?.[j]) continue;
          tracks.push({
            id: `blk_${i}_${j}`,
            label: `[${i}][${j}]`,
            start: i,
            end: i + span - 1,
            color: j === 0 ? 'slate' : 'sky',
            valueText: formatBitmaskCell(
              analysis.bigMatrix[i]?.[j] ?? null,
              analysis.rawMatrix[i]?.[j] ?? '',
              activeFormat,
              analysis.alphaUpper
            ),
            cellIndices: [i, j],
          });
        }
      }
    }

    const svgH = 74 + Math.max(1, tracks.length) * 30 + (analysis.query ? 34 : 12);
    const toneStyles = {
      amber: { fill: 'rgba(245, 158, 11, 0.22)', stroke: '#f59e0b', text: 'var(--text-primary)' },
      sky: { fill: 'rgba(56, 189, 248, 0.22)', stroke: '#38bdf8', text: 'var(--text-primary)' },
      emerald: { fill: 'rgba(16, 185, 129, 0.22)', stroke: '#10b981', text: 'var(--text-primary)' },
      slate: { fill: 'rgba(148, 163, 184, 0.16)', stroke: '#64748b', text: 'var(--text-primary)' },
    };

    return (
      <div className="p-3 overflow-auto flex-1 min-h-0 flex flex-col gap-2">
        <svg
          width={totalW}
          height={svgH}
          viewBox={`0 0 ${totalW} ${svgH}`}
          className="block max-w-full h-auto font-mono select-none"
        >
          {/* Base index and sequence grid */}
          {Array.from({ length: n }, (_, i) => {
            const x = padL + i * colW;
            const inQuery =
              analysis.query !== null && i >= analysis.query.l && i <= analysis.query.r;
            const inOverlap =
              analysis.query?.overlapRange !== null &&
              analysis.query?.overlapRange !== undefined &&
              i >= analysis.query.overlapRange[0] &&
              i <= analysis.query.overlapRange[1];
            return (
              <g key={i}>
                {inQuery && (
                  <rect
                    x={x}
                    y={6}
                    width={colW}
                    height={46}
                    rx={3}
                    fill={inOverlap ? 'rgba(245, 158, 11, 0.16)' : 'rgba(56, 189, 248, 0.08)'}
                  />
                )}
                <text
                  x={x + colW / 2}
                  y={20}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--text-muted)"
                >
                  {i}
                </text>
                {analysis.sequenceLabels && (
                  <g>
                    <rect
                      x={x + 2}
                      y={26}
                      width={colW - 4}
                      height={22}
                      rx={3}
                      fill="var(--bg-elevated)"
                      stroke={inQuery ? '#38bdf8' : 'var(--border-subtle)'}
                      strokeWidth={1}
                    />
                    <text
                      x={x + colW / 2}
                      y={41}
                      textAnchor="middle"
                      fontSize={12}
                      fontWeight={600}
                      fill="var(--text-primary)"
                    >
                      {analysis.sequenceLabels[i] ?? ''}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {tracks.map((tr, idx) => {
            const y = 64 + idx * 30;
            const x1 = padL + tr.start * colW + 2;
            const w = Math.max(colW - 4, (tr.end - tr.start + 1) * colW - 4);
            const tone = toneStyles[tr.color];
            const hovered =
              (tr.cellIndices && isHoveredMatch(structureKey, tr.cellIndices)) ||
              isHoveredMatch(structureKey, undefined, undefined, [tr.start, tr.end]);

            return (
              <g
                key={tr.id}
                onMouseEnter={() =>
                  setHoveredEntity({
                    structureId: structureKey,
                    indices: tr.cellIndices,
                    range: [tr.start, tr.end],
                  })
                }
                onMouseLeave={clearHover}
                style={{ cursor: 'pointer' }}
              >
                <text
                  x={padL - 8}
                  y={y + 15}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--text-muted)"
                >
                  {tr.label}
                </text>
                <rect
                  x={x1}
                  y={y}
                  width={w}
                  height={22}
                  rx={4}
                  fill={tone.fill}
                  stroke={hovered ? '#38bdf8' : tone.stroke}
                  strokeWidth={hovered ? 2 : 1.2}
                />
                <text
                  x={x1 + w / 2}
                  y={y + 14}
                  textAnchor="middle"
                  fontSize={10}
                  fill={tone.text}
                >
                  [{tr.start}, {tr.end}]{tr.valueText ? ` · ${tr.valueText}` : ''}
                </text>
              </g>
            );
          })}

          {analysis.query && (
            <text
              x={padL}
              y={svgH - 10}
              fontSize={11}
              fontWeight={600}
              fill="#34d399"
            >
              {analysis.query.alphaLetters
                ? `{${analysis.query.alphaLetters.join(', ')}} → ${analysis.query.popcountResult}`
                : `${analysis.query.combineOp.toUpperCase()} → ${analysis.query.combinedDisplay}`}
            </text>
          )}
        </svg>
      </div>
    );
  };

  const renderLensBody = (lensId: string) =>
    lensId === 'intervals' ? renderIntervalsLens() : renderMatrixLens();

  const formatButtons: Array<{ id: BitmaskDisplayFormat; label: string }> = [
    { id: 'dec', label: 'Dec' },
    { id: 'bin', label: 'Bin' },
    { id: 'bits', label: 'Bits' },
    ...(analysis.supportsAlpha ? [{ id: 'alpha' as const, label: 'a–z' }] : []),
  ];

  const extraFormatControls = analysis.isBitmaskLike ? (
    <div className="inline-flex items-center rounded border border-subtle bg-base/70 p-0.5 gap-0.5">
      {formatButtons.map((btn) => (
        <button
          key={btn.id}
          type="button"
          onClick={() => setFormat(btn.id)}
          className={`px-1.5 py-0.5 rounded font-mono text-[10px] transition-colors ${
            activeFormat === btn.id
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'text-secondary hover:text-primary border border-transparent'
          }`}
        >
          {btn.label}
        </button>
      ))}
    </div>
  ) : undefined;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-panel overflow-hidden">
      <div className="px-3 py-1.5 border-b border-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-xs font-semibold text-primary truncate">
            {varName}
          </span>
          <span className="font-mono text-[11px] text-muted shrink-0">
            {analysis.rows}×{analysis.cols}
          </span>
          {analysis.query && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-[10px]">
              q({analysis.query.l}, {analysis.query.r}) · k={analysis.query.k}
              {analysis.query.alphaLetters
                ? ` · {${analysis.query.alphaLetters.join(', ')}} → ${analysis.query.popcountResult}`
                : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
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
            extraActionsSlot={extraFormatControls}
          />
          <ZoomControls
            locale={locale}
            zoomLabelRef={zoomPan.zoomLabelRef}
            onZoomOut={() => zoomPan.zoomBy(0.85)}
            onZoomIn={() => zoomPan.zoomBy(1.18)}
            onFit={handleFit}
            onReset={zoomPan.resetView}
          />
        </div>
      </div>

      {splitEnabled ? (
        <div className="flex-1 min-h-0 grid grid-cols-2 divide-x divide-subtle overflow-hidden">
          <div className="min-w-0 min-h-0 flex flex-col overflow-hidden viz-dot-grid">
            {renderLensBody(primaryLens)}
          </div>
          <div className="min-w-0 min-h-0 flex flex-col overflow-hidden viz-dot-grid">
            {renderLensBody(secondaryLens)}
          </div>
        </div>
      ) : (
        <ZoomableSurface viewportRef={zoomPan.viewportRef} contentRef={contentRef}>
          {renderLensBody(primaryLens)}
        </ZoomableSurface>
      )}
    </div>
  );
});

export default SparseTableVisualizer;
