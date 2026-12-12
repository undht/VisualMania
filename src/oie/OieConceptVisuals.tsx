import React, { useMemo } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { resolveStepState } from '../types/traceHelpers';
import { getTraceSourceLines } from '../utils/traceStepIndex';
import { analyzeConditionLine, analyzeForLoop } from './oieLogicEval';

const FOR_STEPS = [
  { id: 'init', label: '① Inicio' },
  { id: 'cond', label: '② ¿Condición?' },
  { id: 'body', label: '③ Cuerpo' },
  { id: 'inc', label: '④ Incremento' },
] as const;

export const OieConceptVisuals = React.memo(function OieConceptVisuals() {
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);

  const { cond, forInfo } = useMemo(() => {
    if (!trace) return { cond: null, forInfo: null };
    const resolved = resolveStepState(trace, stepIndex);
    if (!resolved) return { cond: null, forInfo: null };
    const lineText = getTraceSourceLines(trace)[resolved.step.line - 1] ?? '';
    const nk = resolved.step.narration.key;
    const isCondEvalStep =
      nk === 'narr.ifTrue' ||
      nk === 'narr.ifFalse' ||
      nk === 'narr.whileTrue' ||
      nk === 'narr.whileFalse' ||
      nk === 'narr.forCheckTrue' ||
      nk === 'narr.forCheckFalse';
    let condVars = resolved.activeVarVids;
    if (!isCondEvalStep && stepIndex > 0 && /^\s*(?:else\s+if|if)\s*\(/.test(lineText)) {
      const prevResolved = resolveStepState(trace, stepIndex - 1);
      const curTop = resolved.callStack[resolved.callStack.length - 1];
      const prevTop = prevResolved?.callStack[prevResolved.callStack.length - 1];
      if (
        prevResolved &&
        prevResolved.callStack.length === resolved.callStack.length &&
        prevTop?.frameId === curTop?.frameId
      ) {
        condVars = prevResolved.activeVarVids;
      }
    }
    return {
      cond: analyzeConditionLine(lineText, condVars, trace.valuePool),
      forInfo: analyzeForLoop(trace, stepIndex),
    };
  }, [trace, stepIndex]);

  if (!cond && !forInfo) return null;

  return (
    <div className="shrink-0 bg-elevated/60 border-b border-subtle px-3 py-2 flex flex-col gap-2 text-[11.5px]">
      {forInfo && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10.5px] font-semibold" style={{ color: 'var(--accent-primary)' }}>
            Bucle for · Vuelta #{forInfo.iteration}
          </span>
          {FOR_STEPS.map((st, i) => {
            const active = forInfo.phase === st.id;
            const detail = st.id === 'init' ? forInfo.init : st.id === 'cond' ? forInfo.cond : st.id === 'inc' ? forInfo.inc : '{ ... }';
            return (
              <React.Fragment key={st.id}>
                {i > 0 && <span className="text-muted">→</span>}
                <span
                  className="px-1.5 py-0.5 rounded border font-mono text-[10.5px]"
                  style={{
                    borderColor: active ? 'var(--accent-warn)' : 'var(--border-subtle)',
                    backgroundColor: active ? 'rgba(255,161,22,0.14)' : 'var(--bg-panel)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {st.label} <span className="opacity-80">({detail})</span>
                </span>
              </React.Fragment>
            );
          })}
        </div>
      )}

      {cond && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10.5px] font-semibold text-primary">
              {cond.kind}
            </span>
            {cond.clauses.map((c, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && cond.op && (
                  <span className="px-1.5 py-0.5 rounded bg-panel font-mono text-[10.5px] font-bold" style={{ color: 'var(--accent-primary)' }}>
                    {cond.op === '&&' ? 'Y (&&)' : 'O (||)'}
                  </span>
                )}
                <span
                  className="px-2 py-0.5 rounded border font-mono text-[11px] inline-flex items-center gap-1.5"
                  style={{
                    opacity: c.skipped ? 0.45 : 1,
                    borderColor: c.skipped ? 'var(--border-subtle)' : c.value ? 'var(--accent-run)' : 'var(--accent-danger)',
                    backgroundColor: c.skipped ? 'var(--bg-panel)' : c.value ? 'rgba(44,187,93,0.12)' : 'rgba(239,71,67,0.12)',
                  }}
                >
                  <span className="text-secondary">{c.raw}</span>
                  <span className="text-muted">⇒</span>
                  <strong className="text-primary">{c.substituted}</strong>
                  <span style={{ color: c.skipped ? 'var(--text-muted)' : c.value ? 'var(--accent-run)' : 'var(--accent-danger)' }}>
                    {c.skipped ? '⊘ saltada' : c.value ? '✓' : '✗'}
                  </span>
                </span>
              </React.Fragment>
            ))}
            <span
              className="ml-auto px-2 py-0.5 rounded font-semibold text-[11px]"
              style={{
                backgroundColor: cond.overall ? 'rgba(44,187,93,0.18)' : 'rgba(239,71,67,0.18)',
                color: cond.overall ? 'var(--accent-run)' : 'var(--accent-danger)',
              }}
            >
              {cond.overall ? '✓ ENTRA' : '✗ SALTA'}
            </span>
          </div>
          <div className="text-[11px] text-secondary">{cond.reason}</div>
        </div>
      )}
    </div>
  );
});
