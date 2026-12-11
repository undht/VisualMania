import React, { useMemo } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { OieIoAndScopes } from '../oie/OieIoAndScopes';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { MutationRecord, PrimitiveValue } from '../types/trace';
import { formatTraceValueShort, getStdoutAtStep, resolveStepState } from '../types/traceHelpers';

const SKIP_TYPES = new Set([
  'random_device', 'mt19937', 'mt19937_64', 'uniform_int_distribution',
  'uniform_real_distribution', 'stringstream', 'istringstream', 'ostringstream',
]);

export interface StateConsoleVisualizerProps {
  isMaximized?: boolean;
}

export default React.memo(function StateConsoleVisualizer({
  isMaximized = false,
}: StateConsoleVisualizerProps) {
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const stdoutText = useMemo(() => getStdoutAtStep(trace, stepIndex), [trace, stepIndex]);

  const { scalars, mutMap } = useMemo(() => {
    if (!trace || !resolved) {
      return {
        scalars: [] as Array<{ name: string; vid: number; val: PrimitiveValue }>,
        mutMap: {} as Record<string, MutationRecord>,
      };
    }
    const mm: Record<string, MutationRecord> = {};
    for (const m of resolved.step.mutations) mm[m.variableName] = m;

    const list: Array<{ name: string; vid: number; val: PrimitiveValue }> = [];
    for (const [name, vid] of Object.entries(resolved.activeVarVids)) {
      const val = trace.valuePool[vid];
      if (val?.kind === 'primitive' && !SKIP_TYPES.has(val.typeName)) {
        list.push({ name, vid, val });
      }
    }
    return { scalars: list, mutMap: mm };
  }, [trace, resolved]);

  if (!trace || !resolved) return null;

  return (
    <div className={`h-full min-h-0 flex flex-col bg-panel overflow-hidden ${isMaximized ? 'rounded-lg border border-subtle' : ''}`}>
      <PanelHeader
        title="Cajitas de memoria y consola"
        meta={`${scalars.length} variables · línea ${resolved.step.line}`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize('state_console')}
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex flex-col gap-3">
        {scalars.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {scalars.map(({ name, vid, val }) => {
              const mut = mutMap[name];
              const isInit = mut?.action === 'init';
              const isUpd = Boolean(mut && !isInit);
              const strChars =
                val.typeName === 'string' && typeof val.value === 'string' && val.value.length > 0 && val.value.length <= 14
                  ? Array.from(val.value)
                  : null;
              return (
                <div
                  key={name}
                  className="lc-card rounded-md border bg-elevated p-2.5 flex flex-col gap-1.5"
                  style={{
                    borderColor: isInit
                      ? 'var(--accent-run)'
                      : isUpd
                      ? 'var(--accent-warn)'
                      : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[12px] font-semibold text-primary truncate">{name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10px] text-secondary">
                      {val.typeName}
                    </span>
                  </div>

                  {strChars ? (
                    <div className="flex flex-wrap gap-1 py-0.5">
                      {strChars.map((ch, idx) => (
                        <div key={idx} className="flex flex-col items-center">
                          <span className="w-5 h-6 rounded border border-subtle bg-panel flex items-center justify-center font-mono text-[12px] text-primary">
                            {ch === ' ' ? '␣' : ch}
                          </span>
                          <span className="font-mono text-[9px] text-muted">{idx}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="font-mono text-[18px] font-bold text-primary py-0.5 break-all">
                      {formatTraceValueShort(trace.valuePool, vid)}
                    </div>
                  )}

                  {mut && (
                    <div
                      className="text-[10.5px] font-mono truncate"
                      style={{ color: isInit ? 'var(--accent-run)' : 'var(--accent-warn)' }}
                    >
                      {isInit
                        ? 'NUEVA'
                        : mut.oldSummary
                        ? `${mut.oldSummary} → ${mut.newSummary}`
                        : 'ACTUALIZADA'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <OieIoAndScopes
          stdin={trace.stdin}
          consumed={resolved.step.io.stdinCharsConsumed}
          stdout={stdoutText}
          stdoutDelta={resolved.step.io.stdoutDelta}
          eventType={resolved.step.eventType}
          callStack={resolved.callStack}
          pool={trace.valuePool}
        />
      </div>
    </div>
  );
});
