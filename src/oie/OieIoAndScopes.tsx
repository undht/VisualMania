import React from 'react';
import type { CompactCallFrame, StepEventType, TraceValue } from '../types/trace';
import { formatTraceValueShort } from '../types/traceHelpers';

interface Props {
  stdin: string;
  consumed: number;
  stdout: string;
  stdoutDelta: string;
  eventType: StepEventType;
  callStack: CompactCallFrame[];
  pool: readonly TraceValue[];
}

export const OieIoAndScopes = React.memo(function OieIoAndScopes({
  stdin, consumed, stdout, stdoutDelta, eventType, callStack, pool,
}: Props) {
  const safeConsumed = Math.max(0, Math.min(consumed, stdin.length));
  const prevOutLen = Math.max(0, stdout.length - stdoutDelta.length);

  return (
    <div className="flex flex-col gap-2.5">
      {callStack.length > 1 && (
        <section className="rounded-md border border-subtle bg-elevated/40 p-2.5 flex flex-col gap-1.5">
          <div className="text-[11px] font-semibold text-secondary">
            Pila de llamadas (ámbitos separados)
          </div>
          <div className="flex flex-col gap-1">
            {callStack.map((frame, i) => {
              const isTop = i === callStack.length - 1;
              const entries = [
                ...Object.entries(frame.args),
                ...Object.entries(frame.locals),
              ];
              return (
                <div
                  key={frame.frameId}
                  className="px-2 py-1.5 rounded border text-[11.5px] font-mono flex flex-wrap items-center gap-2"
                  style={{
                    borderColor: isTop ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    backgroundColor: isTop ? 'rgba(59,130,246,0.08)' : 'var(--bg-panel)',
                  }}
                >
                  <span className="font-semibold text-primary">
                    {frame.functionName}()
                  </span>
                  {entries.length === 0 ? (
                    <span className="text-muted text-[11px]">sin locales</span>
                  ) : (
                    entries.map(([k, vid]) => (
                      <span
                        key={k}
                        className="px-1.5 py-0.5 rounded bg-elevated border border-subtle text-[11px] text-primary"
                      >
                        {k} = {formatTraceValueShort(pool, vid)}
                      </span>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {stdin.trim().length > 0 && (
        <section className="rounded-md border border-subtle bg-elevated/40 p-2.5 flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-secondary">Entrada (cin)</span>
            {eventType === 'io_read' && (
              <span className="font-mono font-semibold" style={{ color: 'var(--accent-primary)' }}>
                leyendo dato
              </span>
            )}
          </div>
          <pre className="m-0 font-mono text-[12px] whitespace-pre-wrap break-all leading-relaxed">
            <span className="text-muted line-through opacity-60">
              {stdin.slice(0, safeConsumed)}
            </span>
            <span className="text-primary font-semibold">
              {stdin.slice(safeConsumed)}
            </span>
          </pre>
        </section>
      )}

      <section className="rounded-md border border-subtle bg-elevated/40 p-2.5 flex flex-col gap-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-secondary">Pantalla (cout)</span>
          {stdoutDelta && (
            <span className="font-mono font-semibold" style={{ color: 'var(--accent-run)' }}>
              + salida nueva
            </span>
          )}
        </div>
        <pre className="m-0 font-mono text-[12px] whitespace-pre-wrap break-all min-h-[24px] leading-relaxed">
          {stdout ? (
            <>
              <span className="text-secondary">{stdout.slice(0, prevOutLen)}</span>
              {stdoutDelta && (
                <span className="font-semibold" style={{ color: 'var(--accent-run)' }}>
                  {stdoutDelta}
                </span>
              )}
            </>
          ) : (
            <span className="text-muted italic">Sin salida todavía…</span>
          )}
        </pre>
      </section>
    </div>
  );
});
