import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TracePayload } from '../types/trace';
import { getStdoutAtStep, resolveStepState } from '../types/traceHelpers';
import { createTraceRunner } from '../workers/traceClient';
import { ChevronLeftIcon, ChevronRightIcon, PlayIcon, RotateCcwIcon } from './Icons';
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

const VERSUS_PRESETS: VersusPreset[] = [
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

vector<int> memo(12, -1);
int fib(int n) {
    if (n <= 1) return n;
    if (memo[n] != -1) return memo[n];
    memo[n] = fib(n - 1) + fib(n - 2);
    return memo[n];
}

int main() {
    int n;
    cin >> n;
    cout << fib(n) << endl;
    return 0;
}`,
    pyA: `def fib(n):
    if n <= 1:
        return n
    return fib(n - 1) + fib(n - 2)

n = int(input())
print(fib(n))`,
    pyB: `memo = [-1] * 12
def fib(n):
    if n <= 1:
        return n
    if memo[n] != -1:
        return memo[n]
    memo[n] = fib(n - 1) + fib(n - 2)
    return memo[n]

n = int(input())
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
];

const MiniSidePane = React.memo(function MiniSidePane({
  label,
  code,
  onChangeCode,
  trace,
  stepIndex,
  locale,
}: {
  label: string;
  code: string;
  onChangeCode: (c: string) => void;
  trace: TracePayload | null;
  stepIndex: number;
  locale: 'es' | 'en';
}) {
  const maxStep = Math.max(0, (trace?.steps.length ?? 1) - 1);
  const clampedStep = Math.min(stepIndex, maxStep);
  const resolved = useMemo(
    () => resolveStepState(trace, clampedStep),
    [trace, clampedStep]
  );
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
              )}`
            : undefined
        }
      />
      {trace && trace.status !== 'ok' && <p role="alert" className="px-2 text-xs text-amber-500">
        {trace.status === 'memory_limit_exceeded' || trace.status === 'timeout' ? t(locale, 'limits.' + trace.status)
          : trace.status === 'step_limit_exceeded' ? t(locale, 'diagnostics.truncated', { max: trace.steps.length })
          : trace.runtimeError?.message ?? trace.compileErrors?.[0]?.message ?? trace.status}
      </p>}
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

      <textarea
        value={code}
        onChange={(e) => onChangeCode(e.target.value)}
        spellCheck={false}
        className="flex-1 min-h-0 w-full p-2.5 bg-panel text-primary font-mono text-xs leading-5 outline-none resize-none"
      />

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
  const [codeA, setCodeA] = useState(
    language === 'python' ? VERSUS_PRESETS[0].pyA : VERSUS_PRESETS[0].cppA
  );
  const [codeB, setCodeB] = useState(
    language === 'python' ? VERSUS_PRESETS[0].pyB : VERSUS_PRESETS[0].cppB
  );

  const [traceA, setTraceA] = useState<TracePayload | null>(null);
  const [traceB, setTraceB] = useState<TracePayload | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [running, setRunning] = useState(false);

  const runner = useMemo(createTraceRunner, []);
  const generation = React.useRef(0);
  const invalidateResults = () => {
    generation.current++;
    runner.cancel();
    setRunning(false);
    setTraceA(null);
    setTraceB(null);
    setStepIndex(0);
  };
  const runBoth = async (cA = codeA, cB = codeB, inp = sharedStdin) => {
    const id = ++generation.current;
    const { limits } = useWorkbenchStore.getState();
    setRunning(true);
    const resA = await runner.run(language, cA, inp, limits);
    if (id !== generation.current) return;
    const resB = await runner.run(language, cB, inp, limits);
    if (id !== generation.current) return;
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
    return () => { generation.current++; runner.cancel(); };
  }, [presetId, language, runner]);

  const maxSteps = Math.max(traceA?.steps.length ?? 0, traceB?.steps.length ?? 0);
  const stepsA = traceA?.steps.length ?? 0;
  const stepsB = traceB?.steps.length ?? 0;
  const ratio =
    stepsA > 0 && stepsB > 0 ? (stepsA / stepsB).toFixed(1) : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-canvas overflow-hidden">
      {/* Versus Toolbar */}
      <div className="h-10 shrink-0 bg-elevated border-b border-subtle px-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13px] font-semibold text-primary">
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

          <label className="hidden md:flex items-center gap-1.5 text-[11px] font-mono text-secondary">
            <span>stdin:</span>
            <input
              type="text"
              value={sharedStdin.replace(/\n/g, ' | ')}
              onChange={(e) => { invalidateResults(); setSharedStdin(e.target.value.replace(/\s*\|\s*/g, '\n')); }}
              className="h-6 w-44 px-1.5 bg-panel border border-subtle rounded font-mono text-[11px] text-primary outline-none"
            />
          </label>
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

          <button
            type="button"
            onClick={() => { if (running) { generation.current++; runner.cancel(); setRunning(false); } else void runBoth(); }}
            className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-xs font-semibold text-white bg-accent-run disabled:opacity-40 hover:opacity-90"
          >
            <PlayIcon className="w-3 h-3 fill-current" />
            <span>{t(locale, running ? 'topbar.stop' : 'versus.runBoth')}</span>
          </button>

          <button
            type="button"
            onClick={toggleVersusMode}
            className="h-7 px-2 rounded-md text-xs font-medium text-secondary hover:text-primary hover:bg-hover"
          >
            {t(locale, 'versus.exit')}
          </button>
        </div>
      </div>

      {/* Side-by-side Solutions */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-subtle overflow-hidden">
        <MiniSidePane
          label={t(locale, 'versus.solutionA')}
          code={codeA}
          onChangeCode={value => { invalidateResults(); setCodeA(value); }}
          trace={traceA}
          stepIndex={stepIndex}
          locale={locale}
        />
        <MiniSidePane
          label={t(locale, 'versus.solutionB')}
          code={codeB}
          onChangeCode={value => { invalidateResults(); setCodeB(value); }}
          trace={traceB}
          stepIndex={stepIndex}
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
