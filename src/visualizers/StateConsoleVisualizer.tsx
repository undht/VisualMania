import React, { useMemo } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { MutationRecord, PrimitiveValue } from '../types/trace';
import {
  formatTraceValueShort,
  getStdoutAtStep,
  resolveStepState,
} from '../types/traceHelpers';

const INTERNAL_HELPER_TYPES = new Set([
  'random_device',
  'mt19937',
  'mt19937_64',
  'uniform_int_distribution',
  'uniform_real_distribution',
  'stringstream',
  'istringstream',
  'ostringstream',
]);

const RANGE_TRIPLETS: ReadonlyArray<readonly [string, string, string]> = [
  ['bajo', 'media', 'alto'],
  ['lo', 'mid', 'hi'],
  ['low', 'mid', 'high'],
  ['l', 'mid', 'r'],
];

export interface StateConsoleVisualizerProps {
  isMaximized?: boolean;
}

export default React.memo(function StateConsoleVisualizer({
  isMaximized = false,
}: StateConsoleVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const stdoutText = useMemo(() => getStdoutAtStep(trace, stepIndex), [trace, stepIndex]);

  const { scalars, mutationMap, searchRange } = useMemo(() => {
    if (!trace || !resolved) {
      return {
        scalars: [] as Array<{ name: string; vid: number; val: PrimitiveValue }>,
        mutationMap: {} as Record<string, MutationRecord>,
        searchRange: null as {
          lowName: string;
          midName: string;
          highName: string;
          low: number;
          mid: number;
          high: number;
          scaleMax: number;
        } | null,
      };
    }

    const mutMap: Record<string, MutationRecord> = {};
    for (const m of resolved.step.mutations) {
      mutMap[m.variableName] = m;
    }

    const activeScalars: Array<{ name: string; vid: number; val: PrimitiveValue }> = [];
    for (const [name, vid] of Object.entries(resolved.activeVarVids)) {
      const val = trace.valuePool[vid];
      if (!val || val.kind !== 'primitive') continue;
      if (INTERNAL_HELPER_TYPES.has(val.typeName)) continue;
      activeScalars.push({ name, vid, val });
    }

    const numLookup = (varName: string): number | null => {
      const vid = resolved.activeVarVids[varName];
      if (vid === undefined) return null;
      const v = trace.valuePool[vid];
      return v?.kind === 'primitive' && typeof v.value === 'number' ? v.value : null;
    };

    let detectedRange = null;
    for (const [lowName, midName, highName] of RANGE_TRIPLETS) {
      const low = numLookup(lowName);
      const mid = numLookup(midName);
      const high = numLookup(highName);
      if (low !== null && mid !== null && high !== null && high > low && low >= 0) {
        detectedRange = {
          lowName,
          midName,
          highName,
          low,
          mid,
          high,
          scaleMax: Math.max(100, high),
        };
        break;
      }
    }

    return { scalars: activeScalars, mutationMap: mutMap, searchRange: detectedRange };
  }, [trace, resolved]);

  if (!trace || !resolved) return null;

  const lineCount = stdoutText ? stdoutText.split('\n').length : 0;
  const metaText = `${scalars.length} vars${stdoutText ? ` · ${lineCount} ln` : ''}`;

  return (
    <div
      className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${
        isMaximized ? 'rounded-lg border border-subtle' : ''
      }`}
    >
      <PanelHeader
        title={t(locale, 'viz.stateConsoleTitle')}
        meta={metaText}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize('state_console')}
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex flex-col gap-3">
        {searchRange && (
          <div className="rounded-md border border-subtle bg-panel p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-secondary font-medium">{t(locale, 'viz.rangeLabel')}</span>
              <span className="tabular-nums text-primary">
                {searchRange.lowName}={searchRange.low} ·{' '}
                <span style={{ color: '#EAB308' }}>
                  {searchRange.midName}={searchRange.mid}
                </span>{' '}
                · {searchRange.highName}={searchRange.high}
              </span>
            </div>
            <div className="relative h-5 rounded bg-stage border border-subtle overflow-hidden">
              <div
                className="absolute top-0 bottom-0 transition-all duration-150"
                style={{
                  left: `${Math.max(0, Math.min(100, (searchRange.low / searchRange.scaleMax) * 100))}%`,
                  width: `${Math.max(
                    2,
                    Math.min(
                      100,
                      ((searchRange.high - searchRange.low) / searchRange.scaleMax) * 100
                    )
                  )}%`,
                  backgroundColor: 'rgba(59, 130, 246, 0.22)',
                  borderLeft: '2px solid #3B82F6',
                  borderRight: '2px solid #22C55E',
                }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 transition-all duration-150"
                style={{
                  left: `${Math.max(0, Math.min(100, (searchRange.mid / searchRange.scaleMax) * 100))}%`,
                  backgroundColor: '#EAB308',
                }}
              />
            </div>
          </div>
        )}

        {scalars.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
              {t(locale, 'viz.stateVars')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {scalars.map(({ name, vid, val }) => {
                const mut = mutationMap[name];
                const isMut = Boolean(mut);
                const displayVal = formatTraceValueShort(trace.valuePool, vid);
                return (
                  <div
                    key={name}
                    title={`${name}: ${displayVal}`}
                    className="px-2.5 py-1.5 rounded border flex flex-col gap-0.5 min-w-[84px] max-w-[220px] transition-colors duration-100"
                    style={{
                      backgroundColor: isMut ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-panel)',
                      borderColor: isMut ? '#F59E0B' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span
                        className="font-semibold truncate"
                        style={{ color: isMut ? '#F59E0B' : '#3B82F6' }}
                      >
                        {name}
                      </span>
                      <span className="text-muted shrink-0">{val.typeName}</span>
                    </div>
                    <div className="flex items-baseline gap-1 font-mono text-xs font-semibold tabular-nums overflow-hidden">
                      {mut?.oldSummary && (
                        <>
                          <span className="text-[10px] text-muted line-through truncate max-w-[70px]">
                            {mut.oldSummary}
                          </span>
                          <span className="text-[10px] text-muted shrink-0">→</span>
                        </>
                      )}
                      <span
                        className="truncate"
                        style={{ color: isMut ? '#F59E0B' : 'var(--text-primary)' }}
                      >
                        {displayVal}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {stdoutText && (
          <div className="flex-1 min-h-[72px] flex flex-col gap-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
              {t(locale, 'viz.liveOutput')}
            </span>
            <pre
              className="flex-1 min-h-0 m-0 p-2.5 rounded border border-subtle bg-stage font-mono text-xs overflow-auto whitespace-pre"
              style={{ color: 'var(--accent-success)' }}
            >
              {stdoutText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
});
