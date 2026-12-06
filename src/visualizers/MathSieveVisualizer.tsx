import React, { useMemo } from 'react';
import { PanelHeader } from '../components/PanelHeader';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceValue } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';

function getNum(pool: readonly TraceValue[], vid: number | undefined): number | null {
  if (vid === undefined) return null;
  const v = pool[vid];
  if (v?.kind === 'primitive') {
    if (typeof v.value === 'number') return v.value;
    if (typeof v.value === 'boolean') return v.value ? 1 : 0;
  }
  return null;
}

const SieveCell = React.memo(function SieveCell({
  num,
  isPrime,
  isActiveP,
  isMarkedNow,
}: {
  num: number;
  isPrime: boolean;
  isActiveP: boolean;
  isMarkedNow: boolean;
}) {
  let bg = 'var(--bg-panel)';
  let border = 'var(--border-subtle)';
  let color = 'var(--text-muted)';

  if (isMarkedNow) {
    bg = 'rgba(246, 112, 112, 0.14)';
    border = '#F67070';
    color = '#F67070';
  } else if (isActiveP) {
    bg = 'rgba(59, 130, 246, 0.14)';
    border = '#3B82F6';
    color = '#3B82F6';
  } else if (isPrime) {
    bg = 'rgba(34, 197, 94, 0.1)';
    border = '#22C55E';
    color = '#22C55E';
  }

  return (
    <div
      className="w-9 h-8 rounded border font-mono text-xs font-semibold tabular-nums flex items-center justify-center transition-colors duration-100"
      style={{
        backgroundColor: bg,
        borderColor: border,
        color,
        opacity: !isPrime && !isMarkedNow && !isActiveP ? 0.45 : 1,
      }}
    >
      {num}
    </div>
  );
});

export interface MathSieveVisualizerProps {
  viewId: string;
  varName: string;
  options?: Record<string, string | number | boolean | string[]>;
  isMaximized?: boolean;
}

export default React.memo(function MathSieveVisualizer({
  viewId,
  varName,
  options = {},
  isMaximized = false,
}: MathSieveVisualizerProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  const mode = String(options.mode || 'sieve');
  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);

  const targetVal =
    resolved && trace ? trace.valuePool[resolved.activeVarVids[varName]] : undefined;

  const mutatedIndices = useMemo(() => {
    const s = new Set<number>();
    if (!resolved) return s;
    for (const m of resolved.step.mutations) {
      if (m.variableName === varName && m.indices.length > 0) {
        s.add(m.indices[0]);
      }
    }
    return s;
  }, [resolved, varName]);

  if (!trace || !resolved || !targetVal) return null;

  if (mode === 'math') {
    const mod = Number(options.mod ?? 12);
    const rawNum = getNum(trace.valuePool, resolved.activeVarVids[varName]) ?? 0;
    const rem = ((rawNum % mod) + mod) % mod;
    const cx = 140;
    const cy = 110;
    const radius = 82;

    return (
      <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
        <PanelHeader
          title={`${t(locale, 'viz.mathClockTitle')} · ${varName} mod ${mod}`}
          meta={`${rawNum} ≡ ${rem} (mod ${mod})`}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div className="viz-dot-grid flex-1 min-h-0 p-2 flex items-center justify-center">
          <svg width="280" height="220" viewBox="0 0 280 220" className="select-none">
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="var(--bg-panel)"
              stroke="var(--border-subtle)"
              strokeWidth="1.5"
            />
            {Array.from({ length: mod }, (_, k) => {
              const angle = (2 * Math.PI * k) / mod - Math.PI / 2;
              const x = cx + (radius - 16) * Math.cos(angle);
              const y = cy + (radius - 16) * Math.sin(angle);
              const isSel = k === rem;
              return (
                <g key={k} transform={`translate(${x}, ${y})`}>
                  <circle
                    r={11}
                    fill={isSel ? 'rgba(59, 130, 246, 0.16)' : 'transparent'}
                    stroke={isSel ? '#3B82F6' : 'transparent'}
                    strokeWidth="1.5"
                  />
                  <text
                    textAnchor="middle"
                    dy="3.5"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight={isSel ? '700' : '500'}
                    fill={isSel ? '#3B82F6' : 'var(--text-secondary)'}
                  >
                    {k}
                  </text>
                </g>
              );
            })}
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              fontSize="15"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fill="#3B82F6"
            >
              {rem}
            </text>
          </svg>
        </div>
      </div>
    );
  }

  if (targetVal.kind !== 'array') return null;
  const elements = targetVal.elementVids.map((id) => getNum(trace.valuePool, id) ?? 0);

  if (mode === 'constructive') {
    const activeIdx =
      getNum(trace.valuePool, resolved.activeVarVids['i']) ??
      getNum(trace.valuePool, resolved.activeVarVids['idx']);
    const sum = elements.reduce((a, b) => a + b, 0);

    return (
      <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
        <PanelHeader
          title={`${t(locale, 'viz.constructiveTitle')} · ${varName}`}
          meta={`len=${elements.length} sum=${sum}`}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize(viewId)}
        />
        <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex items-center justify-center">
          <div className="flex flex-wrap gap-1.5">
            {elements.map((val, idx) => {
              const isMut = mutatedIndices.has(idx);
              const isCur = activeIdx === idx;
              return (
                <div key={idx} className="flex flex-col items-center gap-0.5">
                  <span className="text-[10px] font-mono text-muted tabular-nums">[{idx}]</span>
                  <div
                    className="w-10 h-9 rounded border font-mono text-xs font-semibold tabular-nums flex items-center justify-center"
                    style={{
                      backgroundColor: isMut
                        ? 'rgba(246, 112, 112, 0.14)'
                        : isCur
                        ? 'rgba(59, 130, 246, 0.14)'
                        : 'var(--bg-panel)',
                      borderColor: isMut
                        ? '#F67070'
                        : isCur
                        ? '#3B82F6'
                        : 'var(--border-subtle)',
                      color: isMut ? '#F67070' : isCur ? '#3B82F6' : 'var(--text-primary)',
                    }}
                  >
                    {val}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Default mode: Sieve of Eratosthenes
  const activeP =
    getNum(trace.valuePool, resolved.activeVarVids['p']) ??
    getNum(trace.valuePool, resolved.activeVarVids['i']);
  const primeCount = elements.slice(2).filter((v) => v !== 0).length;

  return (
    <div className="h-full min-h-0 flex flex-col bg-panel overflow-hidden">
      <PanelHeader
        title={`${t(locale, 'viz.sieveTitle')} · ${varName}`}
        meta={`${primeCount} primes`}
        isMaximized={isMaximized}
        onToggleMaximize={() => toggleMaximize(viewId)}
      />

      <div className="viz-dot-grid flex-1 min-h-0 p-3 overflow-auto flex items-center justify-center">
        <div className="flex flex-wrap gap-1.5 max-w-[540px] justify-center">
          {elements.map((val, num) => {
            if (num < 2) return null;
            return (
              <SieveCell
                key={num}
                num={num}
                isPrime={val !== 0}
                isActiveP={activeP === num}
                isMarkedNow={mutatedIndices.has(num)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
});
