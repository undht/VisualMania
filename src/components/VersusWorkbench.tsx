import Experiments from './Experiments';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildOpsProfile, getOpsAtStep } from '../analysis/opsProfiler';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { CallGraphNode, TracePayload } from '../types/trace';
import {
  formatTraceValueShort,
  getStdoutAtStep,
  parseTraceNumber,
  readArrayElements,
  resolveStepState,
} from '../types/traceHelpers';
import { type PyodideStatus, createTraceRunner } from '../workers/traceClient';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
  RotateCcwIcon,
  StopIcon,
  TerminalIcon,
} from './Icons';
import { PanelHeader } from './PanelHeader';

interface VersusPreset {
  id: string;
  titleKey: string;
  stdin: string;
  cppA: string;
  cppB: string;
  pyA: string;
  pyB: string;
}

const sortInput = `#include <bits/stdc++.h>
using namespace std;
int main() {
    int n;
    cin >> n;
    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];
`;
const sortOutput = `    for (int x : a) cout << x << " ";
    return 0;
}`;

export const VERSUS_PRESETS: VersusPreset[] = [
  {
    id: 'fib_naive_vs_memo',
    titleKey: 'versus.presetFib',
    stdin: '6',
    cppA: `#include <bits/stdc++.h>
using namespace std;

int fib(int n) {
    if (n <= 1) return n;
    return fib(n - 1) + fib(n - 2);
}

int main() {
    int n;
    cin >> n;
    cout << fib(n) << endl;
    return 0;
}`,
    cppB: `#include <bits/stdc++.h>
using namespace std;

vector<int> memo;
int fib(int n) {
    if (n <= 1) return n;
    if (memo[n] != -1) return memo[n];
    memo[n] = fib(n - 1) + fib(n - 2);
    return memo[n];
}

int main() {
    int n;
    cin >> n;
    memo.assign(n + 1, -1);
    cout << fib(n) << endl;
    return 0;
}`,
    pyA: `def fib(n):
    if n <= 1:
        return n
    return fib(n - 1) + fib(n - 2)

n = int(input())
print(fib(n))`,
    pyB: `def fib(n):
    if n <= 1:
        return n
    if memo[n] != -1:
        return memo[n]
    memo[n] = fib(n - 1) + fib(n - 2)
    return memo[n]

n = int(input())
memo = [-1] * (n + 1)
print(fib(n))`,
  },
  {
    id: 'subarray_n2_vs_sw',
    titleKey: 'versus.presetWindow',
    stdin: '6 9\n2 4 1 3 5 2',
    cppA: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n, K;
    cin >> n >> K;
    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];
    int best = 0;
    for (int l = 0; l < n; l++) {
        int s = 0;
        for (int r = l; r < n; r++) {
            s += a[r];
            if (s <= K && r - l + 1 > best) best = r - l + 1;
        }
    }
    cout << best << endl;
    return 0;
}`,
    cppB: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n, K;
    cin >> n >> K;
    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];
    int l = 0, s = 0, best = 0;
    for (int r = 0; r < n; r++) {
        s += a[r];
        while (s > K && l <= r) { s -= a[l]; l++; }
        if (r - l + 1 > best) best = r - l + 1;
    }
    cout << best << endl;
    return 0;
}`,
    pyA: `n, K = map(int, input().split())
a = list(map(int, input().split()))
best = 0
for l in range(n):
    s = 0
    for r in range(l, n):
        s += a[r]
        if s <= K and r - l + 1 > best:
            best = r - l + 1
print(best)`,
    pyB: `n, K = map(int, input().split())
a = list(map(int, input().split()))
l = 0
s = 0
best = 0
for r in range(n):
    s += a[r]
    while s > K and l <= r:
        s -= a[l]
        l += 1
    if r - l + 1 > best:
        best = r - l + 1
print(best)`,
  },
  {
    id: 'sorting',
    titleKey: 'versus.presetSort',
    stdin: '7\n6 3 2 7 1 4 2',
    cppA: sortInput + `    for (int i = 0; i < n; i++) {
        for (int j = 1; j < n-i; j++) {
            if (a[j-1] > a[j]) swap(a[j-1], a[j]);
        }
    }
` + sortOutput,
    cppB: sortInput + `    for (int i = 1; i < n; i++) {
        int j = i;
        while (j > 0 && a[j-1] > a[j]) {
            swap(a[j-1], a[j]);
            j--;
        }
    }
` + sortOutput,
    pyA: `n = int(input())
a = list(map(int, input().split()))
for i in range(n):
    for j in range(1, n-i):
        if a[j-1] > a[j]:
            a[j-1], a[j] = a[j], a[j-1]
print(*a)`,
    pyB: `n = int(input())
a = list(map(int, input().split()))
for i in range(1, n):
    j = i
    while j > 0 and a[j-1] > a[j]:
        a[j-1], a[j] = a[j], a[j-1]
        j -= 1
print(*a)`,
  },
];

const MiniTraceVisual = React.memo(function MiniTraceVisual({
  trace,
  stepIndex,
}: {
  trace: TracePayload | null;
  stepIndex: number;
}) {
  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);

  const recNodes = useMemo(() => {
    if (!trace) return null;
    const all = Object.values(trace.callGraphNodes).filter((n) => n.functionName !== 'main');
    const hasRec = all.some(
      (n) => n.parentFrameId && trace.callGraphNodes[n.parentFrameId]?.functionName === n.functionName
    );
    if (!hasRec) return null;
    const visible = all.filter((n) => n.createdAtStep <= stepIndex).slice(0, 64);
    const byId = new Map<string, CallGraphNode>(visible.map((n) => [n.frameId, n]));
    const children = new Map<string, string[]>();
    const roots: string[] = [];
    for (const n of visible) {
      if (n.parentFrameId && byId.has(n.parentFrameId)) {
        const list = children.get(n.parentFrameId) ?? [];
        list.push(n.frameId);
        children.set(n.parentFrameId, list);
      } else {
        roots.push(n.frameId);
      }
    }
    const coords = new Map<string, { x: number; y: number }>();
    let leaf = 0;
    const place = (id: string, depth: number): number => {
      const kids = children.get(id) ?? [];
      let x: number;
      if (kids.length === 0) {
        x = leaf * 72 + 44;
        leaf++;
      } else {
        const xs = kids.map((k) => place(k, depth + 1));
        x = (xs[0] + xs[xs.length - 1]) / 2;
      }
      coords.set(id, { x, y: depth * 54 + 28 });
      return x;
    };
    roots.forEach((r) => place(r, 0));
    let w = 360;
    let h = 160;
    for (const p of coords.values()) {
      w = Math.max(w, p.x + 50);
      h = Math.max(h, p.y + 34);
    }
    return { visible, coords, w, h, totalNodes: all.length };
  }, [trace, stepIndex]);

  if (!trace || !resolved) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-muted bg-stage">
        —
      </div>
    );
  }

  if (recNodes && recNodes.visible.length > 0) {
    const activeFrameId = resolved.callStack[resolved.callStack.length - 1]?.frameId;
    return (
      <div className="flex-1 min-h-0 bg-stage overflow-auto flex items-center justify-center p-2">
        <svg viewBox={`0 0 ${recNodes.w} ${recNodes.h}`} className="w-full h-full max-h-full select-none">
          {recNodes.visible.map((nd) => {
            if (!nd.parentFrameId) return null;
            const from = recNodes.coords.get(nd.parentFrameId);
            const to = recNodes.coords.get(nd.frameId);
            if (!from || !to) return null;
            return (
              <line
                key={`e_${nd.frameId}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke="var(--border-active)"
                strokeWidth="1.2"
              />
            );
          })}
          {recNodes.visible.map((nd) => {
            const p = recNodes.coords.get(nd.frameId);
            if (!p) return null;
            const isAct = nd.frameId === activeFrameId;
            const isRet = nd.returnedAtStep !== null && nd.returnedAtStep <= stepIndex;
            const stroke = isAct
              ? '#3B82F6'
              : isRet && nd.outcome === 'memo_hit'
              ? '#EAB308'
              : isRet && nd.outcome === 'base_case'
              ? '#22C55E'
              : 'var(--border-subtle)';
            const fill = isAct
              ? 'rgba(59,130,246,0.16)'
              : isRet && nd.outcome === 'memo_hit'
              ? 'rgba(234,179,8,0.14)'
              : isRet && nd.outcome === 'base_case'
              ? 'rgba(34,197,94,0.12)'
              : 'var(--bg-panel)';
            return (
              <g key={nd.frameId} transform={`translate(${p.x}, ${p.y})`}>
                <rect x={-30} y={-14} width={60} height={28} rx={4} fill={fill} stroke={stroke} strokeWidth={isAct ? 1.8 : 1.2} />
                <text textAnchor="middle" dy="3.5" fontSize="9.5" fontFamily="Inter, system-ui, sans-serif" fontWeight="600" fill="var(--text-primary)">
                  {nd.functionName}({nd.argsSummary.replace(/^[a-zA-Z_]\w*=/, '')})
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  // Fallback mini visualizer: primary array + pointer indices (l, r, i, mid) + scalar summary
  const arrEntry = Object.entries(resolved.activeVarVids).find(
    ([, vid]) => trace.valuePool[vid]?.kind === 'array'
  );
  const lPtr = parseTraceNumber(trace.valuePool[resolved.activeVarVids['l']]);
  const rPtr = parseTraceNumber(trace.valuePool[resolved.activeVarVids['r']]);
  const scalars = Object.entries(resolved.activeVarVids)
    .filter(([, vid]) => trace.valuePool[vid]?.kind === 'primitive')
    .slice(0, 8);

  return (
    <div className="flex-1 min-h-0 bg-stage p-3 overflow-auto flex flex-col justify-center gap-3">
      {arrEntry && (() => {
        const [name, vid] = arrEntry;
        const arrVal = trace.valuePool[vid];
        if (!arrVal || arrVal.kind !== 'array') return null;
        const elems = readArrayElements(arrVal).slice(0, 64);
        const numbers = elems.map(id => parseTraceNumber(trace.valuePool[id]));
        const current = parseTraceNumber(trace.valuePool[resolved.activeVarVids.j]);
        const magnitude = Math.max(1, ...numbers.map(v => Math.abs(v ?? 0)));
        return (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-mono text-secondary">{name}</span>
            {numbers.length > 0 && numbers.every(v => v !== null) && (
              <div className="relative flex h-24 gap-0.5 border-b border-subtle">
                {numbers.map((value,i) => {
                  const changed = resolved.step.mutations.some(m => m.indices[0] === i);
                  const comparing = current !== null && (i === current || i === current-1);
                  return <div key={i} className="flex-1 relative" title={name + '[' + i + '] = ' + value}>
                    <div className="absolute w-full rounded-sm" style={{
                      bottom: value! >= 0 ? '50%' : undefined,
                      top: value! < 0 ? '50%' : undefined,
                      height: Math.max(1, Math.abs(value!) / magnitude * 48) + '%',
                      background: changed ? 'var(--accent-warn)' : comparing ? 'var(--accent-primary)' : 'var(--text-muted)',
                    }} />
                  </div>;
                })}
                <div className="absolute top-1/2 w-full border-t border-subtle" />
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {elems.map((eVid, idx) => {
                const moving = resolved.step.mutations.some(m => m.indices[0] === idx);
                const inWin = moving || lPtr !== null && rPtr !== null && idx >= lPtr && idx <= rPtr;
                const isL = lPtr === idx;
                const isR = rPtr === idx;
                return (
                  <div key={idx} className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] font-mono text-muted">[{idx}]</span>
                    <div
                      className="min-w-8 h-8 px-1.5 rounded border font-mono text-xs font-semibold flex items-center justify-center"
                      style={{
                        backgroundColor: inWin ? 'rgba(59,130,246,0.14)' : 'var(--bg-panel)',
                        borderColor: isL || isR ? '#3B82F6' : 'var(--border-subtle)',
                      }}
                    >
                      {formatTraceValueShort(trace.valuePool, eVid)}
                    </div>
                    <span className="text-[9px] font-mono h-3" style={{ color: '#3B82F6' }}>
                      {isL && isR ? 'L,R' : isL ? 'L' : isR ? 'R' : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
      <div className="flex flex-wrap gap-1.5">
        {scalars.map(([k, vid]) => (
          <span
            key={k}
            className="px-2 py-0.5 rounded bg-panel border border-subtle font-mono text-[11px] text-primary"
          >
            <span className="text-secondary">{k}=</span>
            {formatTraceValueShort(trace.valuePool, vid)}
          </span>
        ))}
      </div>
    </div>
  );
});

const MiniSidePane = React.memo(function MiniSidePane({
  label,
  code,
  onChangeCode,
  trace,
  stepIndex,
  maxOpsTotal,
  viewTab,
  locale,
}: {
  label: string;
  code: string;
  onChangeCode: (c: string) => void;
  trace: TracePayload | null;
  stepIndex: number;
  maxOpsTotal: number;
  viewTab: 'code' | 'visual';
  locale: 'es' | 'en';
}) {
  const maxStep = Math.max(0, (trace?.steps.length ?? 1) - 1);
  const clampedStep = Math.min(stepIndex, maxStep);
  const resolved = useMemo(
    () => resolveStepState(trace, clampedStep),
    [trace, clampedStep]
  );
  const opsProfile = useMemo(() => buildOpsProfile(trace), [trace]);
  const opsNow = getOpsAtStep(opsProfile, clampedStep);
  const opsPct = maxOpsTotal > 0 ? Math.min(100, Math.round((opsNow.totalOps / maxOpsTotal) * 100)) : 0;

  const stdoutText = getStdoutAtStep(trace, clampedStep);
  const step = resolved?.step ?? null;
  const callCount = trace ? Object.keys(trace.callGraphNodes).length : 0;

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-panel overflow-hidden">
      <PanelHeader
        title={label}
        meta={
          trace
            ? `${trace.steps.length} ${t(locale, 'versus.stepsWord')} · ${callCount} ${t(
                locale,
                'versus.callsWord'
              )} · ${opsNow.totalOps} ${t(locale, 'versus.opsWord')}`
            : undefined
        }
      />
      {trace && trace.status !== 'ok' && (
        <p role="alert" className="px-2.5 py-1 text-xs m-0" style={{ color: '#EAB308' }}>
          {trace.status === 'memory_limit_exceeded' || trace.status === 'timeout'
            ? t(locale, 'limits.' + trace.status)
            : trace.status === 'step_limit_exceeded'
            ? t(locale, 'diagnostics.truncated', { max: trace.steps.length })
            : trace.runtimeError?.message ?? trace.compileErrors?.[0]?.message ?? trace.status}
        </p>
      )}
      <div className="h-7 shrink-0 bg-elevated border-b border-subtle px-2.5 flex items-center justify-between gap-2 text-xs">
        <span className="font-mono text-[11px] text-accent-primary tabular-nums">
          {step ? `L${step.line}` : '—'}
        </span>
        <span className="truncate text-primary flex-1">
          {step ? t(locale, step.narration.key, step.narration.params) : ''}
        </span>
        <span className="font-mono text-[11px] text-secondary tabular-nums">
          {trace ? `${clampedStep + 1}/${trace.steps.length}` : '0/0'}
        </span>
      </div>

      {/* Live cumulative ops bar */}
      <div className="h-1.5 shrink-0 bg-stage w-full overflow-hidden">
        <div
          className="h-full transition-all duration-100"
          style={{
            width: `${opsPct}%`,
            backgroundColor: opsPct > 70 ? '#F67070' : '#3B82F6',
          }}
        />
      </div>

      {viewTab === 'visual' ? (
        <MiniTraceVisual trace={trace} stepIndex={clampedStep} />
      ) : (
        <textarea
          value={code}
          onChange={(e) => onChangeCode(e.target.value)}
          spellCheck={false}
          className="flex-1 min-h-0 w-full p-2.5 bg-panel text-primary font-code code-no-ligatures text-xs leading-5 outline-none resize-none"
        />
      )}

      <div className="h-14 shrink-0 border-t border-subtle bg-elevated px-2.5 py-1 overflow-y-auto">
        <div className="text-[11px] font-medium text-secondary">
          {t(locale, 'panel.stdout')}
        </div>
        <pre
          className="font-mono text-xs m-0 whitespace-pre-wrap"
          style={{ color: 'var(--accent-success)' }}
        >
          {stdoutText || '—'}
        </pre>
      </div>
    </div>
  );
});

export default React.memo(function VersusWorkbench() {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const toggleVersusMode = useWorkbenchStore((s) => s.toggleVersusMode);

  const [presetId, setPresetId] = useState(VERSUS_PRESETS[0].id);
  const [sharedStdin, setSharedStdin] = useState(VERSUS_PRESETS[0].stdin);
  const [stdinOpen, setStdinOpen] = useState(false);
  const [viewTab, setViewTab] = useState<'code' | 'visual'>('visual');
  const [codeA, setCodeA] = useState(
    language === 'python' ? VERSUS_PRESETS[0].pyA : VERSUS_PRESETS[0].cppA
  );
  const [codeB, setCodeB] = useState(
    language === 'python' ? VERSUS_PRESETS[0].pyB : VERSUS_PRESETS[0].cppB
  );

  const [traceA, setTraceA] = useState<TracePayload | null>(null);
  const [traceB, setTraceB] = useState<TracePayload | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [, setZramHydrateTick] = useState(0);
  const [running, setRunning] = useState(false);
  const [pyStatus, setPyStatus] = useState<PyodideStatus>('idle');
  const [pyError, setPyError] = useState<string | null>(null);

  const runnerA = useMemo(createTraceRunner, []);
  const runnerB = useMemo(createTraceRunner, []);
  const generation = useRef(0);
  const stdinWrapRef = useRef<HTMLDivElement | null>(null);
  const tracesRef = useRef<{ a: TracePayload | null; b: TracePayload | null }>({
    a: null,
    b: null,
  });

  useEffect(() => {
    tracesRef.current = { a: traceA, b: traceB };
  }, [traceA, traceB]);

  useEffect(() => {
    const checks: Promise<void>[] = [];
    if (traceA?.zram && traceA.steps.length > 0) {
      const idxA = Math.min(stepIndex, traceA.steps.length - 1);
      if (!traceA.zram.isStepHot(idxA)) checks.push(traceA.zram.ensureStepHot(idxA));
      else traceA.zram.prefetchAround(idxA);
    }
    if (traceB?.zram && traceB.steps.length > 0) {
      const idxB = Math.min(stepIndex, traceB.steps.length - 1);
      if (!traceB.zram.isStepHot(idxB)) checks.push(traceB.zram.ensureStepHot(idxB));
      else traceB.zram.prefetchAround(idxB);
    }
    if (checks.length === 0) return;
    let active = true;
    void Promise.all(checks).then(() => {
      if (active) setZramHydrateTick((n) => n + 1);
    });
    return () => {
      active = false;
    };
  }, [traceA, traceB, stepIndex]);

  useEffect(() => {
    if (!stdinOpen) return;
    const onDown = (e: MouseEvent) => {
      if (stdinWrapRef.current && !stdinWrapRef.current.contains(e.target as Node)) {
        setStdinOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setStdinOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [stdinOpen]);

  useEffect(() => {
    return () => {
      tracesRef.current.a?.zram?.dispose();
      tracesRef.current.b?.zram?.dispose();
      runnerA.dispose();
      runnerB.dispose();
    };
  }, [runnerA, runnerB]);

  const invalidateResults = () => {
    generation.current++;
    runnerA.cancel();
    runnerB.cancel();
    tracesRef.current.a?.zram?.dispose();
    tracesRef.current.b?.zram?.dispose();
    setRunning(false);
    setTraceA(null);
    setTraceB(null);
    setStepIndex(0);
  };

  const runBoth = async (cA = codeA, cB = codeB, inp = sharedStdin) => {
    const id = ++generation.current;
    const { limits, strictIntOverflow } = useWorkbenchStore.getState();
    setRunning(true);
    setPyError(null);
    const onStatus = (st: PyodideStatus, msg?: string) => {
      if (id !== generation.current) return;
      setPyStatus(st);
      if (st === 'error') setPyError(msg ?? 'Python error');
    };

    let resA: TracePayload;
    let resB: TracePayload;
    if (language === 'cpp') {
      [resA, resB] = await Promise.all([
        runnerA.run('cpp', cA, inp, limits, undefined, { strictIntOverflow }),
        runnerB.run('cpp', cB, inp, limits, undefined, { strictIntOverflow }),
      ]);
    } else {
      // Reuse the single warm sandboxed Python worker so Pyodide only loads once
      resA = await runnerA.run('python', cA, inp, limits, onStatus);
      if (id !== generation.current) return;
      resB = await runnerA.run('python', cB, inp, limits, onStatus);
    }
    if (id !== generation.current) {
      resA.zram?.dispose();
      resB.zram?.dispose();
      return;
    }
    tracesRef.current.a?.zram?.dispose();
    tracesRef.current.b?.zram?.dispose();
    setTraceA(resA);
    setTraceB(resB);
    setStepIndex(0);
    setRunning(false);
  };

  useEffect(() => {
    const p = VERSUS_PRESETS.find((x) => x.id === presetId) ?? VERSUS_PRESETS[0];
    const nextA = language === 'python' ? p.pyA : p.cppA;
    const nextB = language === 'python' ? p.pyB : p.cppB;
    setCodeA(nextA);
    setCodeB(nextB);
    setSharedStdin(p.stdin);
    void runBoth(nextA, nextB, p.stdin);
    return () => {
      generation.current++;
      runnerA.cancel();
      runnerB.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetId, language]);

  const maxSteps = Math.max(traceA?.steps.length ?? 0, traceB?.steps.length ?? 0);
  const stepsA = traceA?.steps.length ?? 0;
  const stepsB = traceB?.steps.length ?? 0;
  const ratio = stepsA > 0 && stepsB > 0 ? (stepsA / stepsB).toFixed(1) : null;

  const maxOpsTotal = useMemo(() => {
    const pA = buildOpsProfile(traceA);
    const pB = buildOpsProfile(traceB);
    const aMax = pA.totalOps.length > 0 ? pA.totalOps[pA.totalOps.length - 1] : 0;
    const bMax = pB.totalOps.length > 0 ? pB.totalOps[pB.totalOps.length - 1] : 0;
    return Math.max(1, aMax, bMax);
  }, [traceA, traceB]);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-canvas overflow-hidden">
      {/* Versus Toolbar */}
      <div className="h-10 shrink-0 bg-elevated border-b border-subtle px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13px] font-semibold text-primary whitespace-nowrap">
            {t(locale, 'versus.title')}
          </span>
          <select
            value={presetId}
            onChange={(e) => setPresetId(e.target.value)}
            className="h-6 px-2 text-xs bg-panel border border-subtle rounded text-primary outline-none"
          >
            {VERSUS_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {t(locale, p.titleKey)}
              </option>
            ))}
          </select>

          <div className="flex items-center bg-stage rounded-md p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewTab('visual')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                viewTab === 'visual' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'
              }`}
            >
              {t(locale, 'versus.compareViz')}
            </button>
            <button
              type="button"
              onClick={() => setViewTab('code')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                viewTab === 'code' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'
              }`}
            >
              {t(locale, 'versus.compareCode')}
            </button>
          </div>

          <div ref={stdinWrapRef} className="relative">
            <button
              type="button"
              onClick={() => setStdinOpen((o) => !o)}
              className={`h-6 px-2 rounded text-[11px] font-mono inline-flex items-center gap-1 ${
                stdinOpen
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              <TerminalIcon className="w-3 h-3" />
              <span>stdin ({sharedStdin.length})</span>
            </button>
            {stdinOpen && (
              <div className="absolute left-0 top-8 z-40 w-64 bg-elevated border border-active rounded-md p-2 flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-secondary">
                  {t(locale, 'panel.stdin')}
                </span>
                <textarea
                  rows={4}
                  value={sharedStdin}
                  onChange={(e) => {
                    invalidateResults();
                    setSharedStdin(e.target.value);
                  }}
                  spellCheck={false}
                  className="w-full bg-panel border border-subtle focus:border-active rounded p-1.5 font-mono text-xs text-primary outline-none resize-none"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {ratio && (
            <span
              className="px-2 py-0.5 rounded border border-subtle bg-panel font-mono text-[11px] tabular-nums"
              style={{ color: '#22C55E' }}
            >
              A: {stepsA} vs B: {stepsB} ({ratio}×)
            </span>
          )}

          {running ? (
            <button
              type="button"
              onClick={() => {
                generation.current++;
                runnerA.cancel();
                runnerB.cancel();
                setRunning(false);
              }}
              className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-xs font-semibold text-white hover:opacity-90"
              style={{ backgroundColor: '#DC2626' }}
            >
              <StopIcon className="w-3 h-3 fill-current" />
              <span>{t(locale, 'topbar.stop')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void runBoth()}
              className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-xs font-semibold text-white bg-accent-run hover:opacity-90"
            >
              <PlayIcon className="w-3 h-3 fill-current" />
              <span>{t(locale, 'versus.runBoth')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleVersusMode}
            className="h-7 px-2 rounded-md text-xs font-medium text-secondary hover:text-primary hover:bg-hover"
          >
            {t(locale, 'versus.exit')}
          </button>
        </div>
      </div>

      {language === 'python' && running && (pyStatus === 'loading' || pyStatus === 'loading_ds') && (
        <div className="h-7 shrink-0 px-3 bg-elevated border-b border-subtle flex items-center gap-2 text-xs text-primary">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#3B82F6' }} />
          <span>{t(locale, pyStatus === 'loading_ds' ? 'diagnostics.dsLoading' : 'diagnostics.pyodideLoading')}</span>
        </div>
      )}
      {language === 'python' && pyStatus === 'error' && pyError && (
        <div
          role="alert"
          className="h-7 shrink-0 px-3 bg-panel border-b border-accent-danger flex items-center gap-2 text-xs font-mono"
          style={{ color: '#F67070' }}
        >
          {t(locale, 'diagnostics.pyodideError', { message: pyError })}
        </div>
      )}

      <Experiments key={presetId} preset={presetId} codeA={codeA} codeB={codeB}
        a={traceA} b={traceB} running={running} jump={setStepIndex}
        replay={input => {
          setSharedStdin(input);
          setStdinOpen(true);
          void runBoth(codeA, codeB, input);
        }} />
      {/* Side-by-side Solutions */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-subtle overflow-hidden">
        <MiniSidePane
          label={t(locale, 'versus.solutionA')}
          code={codeA}
          onChangeCode={(value) => {
            invalidateResults();
            setCodeA(value);
          }}
          trace={traceA}
          stepIndex={stepIndex}
          maxOpsTotal={maxOpsTotal}
          viewTab={viewTab}
          locale={locale}
        />
        <MiniSidePane
          label={t(locale, 'versus.solutionB')}
          code={codeB}
          onChangeCode={(value) => {
            invalidateResults();
            setCodeB(value);
          }}
          trace={traceB}
          stepIndex={stepIndex}
          maxOpsTotal={maxOpsTotal}
          viewTab={viewTab}
          locale={locale}
        />
      </div>

      {/* Synchronized Timeline Scrubber */}
      <div className="h-10 shrink-0 bg-elevated border-t border-subtle px-3 flex items-center gap-3">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setStepIndex(0)}
            className="h-7 w-7 flex items-center justify-center rounded-md text-secondary hover:text-primary hover:bg-hover"
          >
            <RotateCcwIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            className="h-7 w-7 flex items-center justify-center rounded-md text-secondary hover:text-primary hover:bg-hover"
          >
            <ChevronLeftIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setStepIndex((i) => Math.min(Math.max(0, maxSteps - 1), i + 1))}
            className="h-7 w-7 flex items-center justify-center rounded-md text-secondary hover:text-primary hover:bg-hover"
          >
            <ChevronRightIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(0, maxSteps - 1)}
          value={stepIndex}
          onChange={(e) => setStepIndex(Number(e.target.value))}
          className="flex-1 accent-primary cursor-pointer h-1"
        />

        <span className="font-mono text-[11px] text-secondary tabular-nums shrink-0">
          {maxSteps > 0 ? `${stepIndex + 1} / ${maxSteps}` : '0 / 0'}
        </span>
      </div>
    </div>
  );
});
