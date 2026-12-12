import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersIcon } from '../components/Icons';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { formatTraceValueShort, getStepLine, resolveStepState } from '../types/traceHelpers';
import { extractConceptSlice } from './oieCodeZoomHelper';

const INDENT_COLORS = ['#3B82F6', '#A855F7', '#F59E0B', '#10B981'];

export const OieCodeZoom = React.memo(function OieCodeZoom({
  onEditFull,
}: {
  onEditFull: () => void;
}) {
  const code = useWorkbenchStore((s) => s.code);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const en = locale === 'en';
  const [zoomScope, setZoomScope] = useState<'block' | 'body'>('block');
  const activeRef = useRef<HTMLDivElement | null>(null);

  const activeLine = trace ? getStepLine(trace, stepIndex) : 1;
  const nextLine = trace?.steps[stepIndex]?.nextLine ?? null;

  const slice = useMemo(
    () => extractConceptSlice(code, zoomScope, activeLine),
    [code, zoomScope, activeLine]
  );

  const codeLines = useMemo(() => code.split('\n'), [code]);

  const activeChips = useMemo(() => {
    if (!trace) return [] as Array<{ name: string; val: string }>;
    const resolved = resolveStepState(trace, stepIndex);
    if (!resolved) return [];
    const lineText = codeLines[activeLine - 1] ?? '';
    const tokens = lineText.match(/\b[a-zA-Z_]\w*\b/g) ?? [];
    const seen = new Set<string>();
    const out: Array<{ name: string; val: string }> = [];
    for (const tok of tokens) {
      if (seen.has(tok) || !(tok in resolved.activeVarVids)) continue;
      seen.add(tok);
      out.push({ name: tok, val: formatTraceValueShort(trace.valuePool, resolved.activeVarVids[tok]) });
      if (out.length >= 5) break;
    }
    return out;
  }, [trace, stepIndex, codeLines, activeLine]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeLine, zoomScope]);

  const activeOutside = !slice.lines.some((l) => l.lineNum === activeLine);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-panel overflow-hidden">
      <div className="shrink-0 px-3 py-1.5 bg-elevated/60 border-b border-subtle flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold" style={{ color: 'var(--accent-primary)' }}>
            {slice.label}
          </span>
          {activeOutside && trace && (
            <span className="px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10px] text-secondary">
              {en ? `Running L${activeLine}` : `Ejecutando L${activeLine}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setZoomScope('block')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium ${zoomScope === 'block' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'}`}>
            {en ? 'Key block' : 'Bloque clave'}
          </button>
          <button type="button" onClick={() => setZoomScope('body')}
            className={`px-2 py-0.5 rounded text-[11px] font-medium ${zoomScope === 'body' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'}`}>
            {en ? 'No boilerplate' : 'Sin relleno'}
          </button>
          <button type="button" onClick={onEditFull}
            className="ml-1 px-2 py-0.5 rounded border border-subtle bg-elevated hover:border-active text-[11px] font-medium text-primary">
            {en ? 'Edit all' : 'Editar todo'}
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-3 flex flex-col gap-1 font-code">
        {slice.hiddenTop > 0 && (
          <button type="button" onClick={onEditFull}
            className="self-start mb-1 px-2 py-0.5 rounded bg-elevated border border-subtle text-[11px] font-sans text-muted hover:text-primary">
            <span className="inline-flex items-center gap-1.5"><SlidersIcon className="w-3 h-3 shrink-0" /><span>{en ? `${slice.hiddenTop} boilerplate lines hidden (click to show)` : `${slice.hiddenTop} líneas de preparación C++ ocultas (clic para ver)`}</span></span>
          </button>
        )}

        {slice.lines.map((ln) => {
          const isCur = trace !== null && ln.lineNum === activeLine;
          const isNext = trace !== null && ln.lineNum === nextLine && !isCur;
          const railColor = ln.indent > 0 ? INDENT_COLORS[(ln.indent - 1) % INDENT_COLORS.length] : 'transparent';
          return (
            <div
              key={ln.lineNum}
              ref={isCur ? activeRef : undefined}
              className="rounded px-2.5 py-1.5 flex flex-col gap-1 border"
              style={{
                borderColor: isCur ? 'var(--accent-primary)' : isNext ? 'rgba(255,161,22,0.4)' : 'transparent',
                backgroundColor: isCur ? 'rgba(59,130,246,0.13)' : isNext ? 'rgba(255,161,22,0.06)' : 'transparent',
                borderLeftWidth: ln.indent > 0 ? '3px' : '1px',
                borderLeftColor: isCur ? 'var(--accent-primary)' : railColor,
              }}
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 shrink-0 text-right text-[11px] text-muted tabular-nums select-none">
                  <span style={{ color: isCur ? 'var(--accent-primary)' : isNext ? 'var(--accent-warn)' : 'transparent' }}>
                    {isCur ? '▶ ' : isNext ? '→ ' : ''}
                  </span>
                  {ln.lineNum}
                </span>
                <pre className="m-0 text-[14px] leading-snug text-primary whitespace-pre flex-1 overflow-x-auto">
                  {ln.text || ' '}
                </pre>
                {ln.badge && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-elevated border border-subtle font-sans text-[10px] font-semibold"
                    style={{ color: ln.badge.color }}>
                    {ln.badge.text}
                  </span>
                )}
              </div>

              {isCur && activeChips.length > 0 && (
                <div className="pl-10 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  {activeChips.map((ch) => (
                    <span key={ch.name} className="px-1.5 py-0.5 rounded bg-elevated border border-subtle text-primary">
                      <span className="text-secondary">{ch.name} = </span>
                      <strong>{ch.val}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {slice.hiddenBottom > 0 && (
          <button type="button" onClick={onEditFull}
            className="self-start mt-1 px-2 py-0.5 rounded bg-elevated border border-subtle text-[11px] font-sans text-muted hover:text-primary">
            <span className="inline-flex items-center gap-1.5"><SlidersIcon className="w-3 h-3 shrink-0" /><span>{en ? `${slice.hiddenBottom} trailing lines hidden` : `${slice.hiddenBottom} líneas finales ocultas`}</span></span>
          </button>
        )}
      </div>
    </div>
  );
});
