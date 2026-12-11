import { useEffect, useMemo, useState } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { formatTraceValueShort, parseTraceNumber, resolveStepState } from '../types/traceHelpers';
import type { TracePayload } from '../types/trace';
import { readRuns, saveRun } from '../utils/runHistory';

type Point = { step: number; value: number | null };

function Curve({ trace, name, es }: { trace: TracePayload; name: string; es: boolean }) {
  const [points, setPoints] = useState<Point[]>([]);
  const jump = useWorkbenchStore(s => s.setStepIndex);
  useEffect(() => {
    let cancelled = false;
    setPoints([]);
    async function sample() {
      const samples: Point[] = [];
      const last = trace.steps.length - 1;
      const count = Math.min(256, last);
      for (let i = 0; i <= count; i++) {
        if (cancelled) return;
        const step = Math.round(last * i / Math.max(1, count));
        if (trace.zram && !trace.zram.isStepHot(step)) await trace.zram.ensureStepHot(step);
        if (cancelled) return;
        const id = resolveStepState(trace, step)?.activeVarVids[name];
        samples.push({ step, value: id === undefined ? null : parseTraceNumber(trace.valuePool[id], true) });
        if (i % 16 === 0) trace.zram?.evictColdPages(useWorkbenchStore.getState().stepIndex);
        if (i % 16 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      if (!cancelled) setPoints(samples);
    }
    void sample().catch(() => { if (!cancelled) setPoints([]); });
    return () => { cancelled = true; };
  }, [trace, name]);
  const values = points.flatMap(p => p.value === null ? [] : [p.value]);
  if (!values.length) return <p>{es ? 'Sin muestras numéricas' : 'No numeric samples'}</p>;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const x = (p: Point) => 15 + 470*p.step / Math.max(1,trace.steps.length-1);
  const y = (v: number) => high === low ? 65 : 115 - 100*(v-low)/(high-low);
  return <div>
    <div>{name} · {low} … {high} · {values.length} {es ? 'muestras' : 'step samples'}</div>
    <svg viewBox="0 0 500 135" className="w-full bg-stage rounded" aria-label={name}>
      {points.map((p,i) => {
        if (p.value === null) return null;
        const prev = points[i-1];
        return <g key={p.step}>
          {prev && prev.value !== null && <line x1={x(prev)} y1={y(prev.value)} x2={x(p)} y2={y(p.value)} stroke="var(--accent-primary)" strokeWidth="2" />}
          <circle cx={x(p)} cy={y(p.value)} r="3" fill="var(--accent-primary)" className="cursor-pointer" onClick={() => jump(p.step)}>
            <title>{p.step+1} · {name} = {p.value}</title>
          </circle>
        </g>;
      })}
    </svg>
    <div className="flex justify-between"><span>{es ? 'Paso' : 'Step'} 1</span><span>{trace.steps.length}</span></div>
  </div>;
}

function PointerDemo({ es }: { es: boolean }) {
  const [cells,setCells] = useState([3,8]);
  const [target,setTarget] = useState(0);
  return <details>
    <summary className="cursor-pointer">{es ? 'Simular referencias y punteros en C++' : 'Simulate C++ references and pointers'}</summary>
    <div className="flex flex-wrap gap-3 my-2">
      {cells.map((value,i) => <div key={i} className="p-3 rounded bg-stage border border-subtle">
        {i === 0 ? 'x' : 'y'} = {value} {i === 0 && '← r'} {target === i && '← *p'}
      </div>)}
    </div>
    <p>int &amp;r = x · int *p = &amp;{target ? 'y' : 'x'}</p>
    <div className="flex gap-2">
      <button onClick={() => setTarget(1-target)}>p = &amp;{target ? 'x' : 'y'}</button>
      <button onClick={() => setCells([cells[0]+1,cells[1]])}>++r</button>
      <button onClick={() => setCells(cells.map((v,i) => v + Number(i === target)))}>++(*p)</button>
    </div>
  </details>;
}

export default function TraceLab() {
  const trace = useWorkbenchStore(s => s.trace);
  const step = useWorkbenchStore(s => s.stepIndex);
  const language = useWorkbenchStore(s => s.language);
  const es = useWorkbenchStore(s => s.locale === 'es');
  const shared = useWorkbenchStore(s => !!s.sharedBackup);
  const [selected,setSelected] = useState('');
  const state = resolveStepState(trace, step);
  const scopes = state ? [
    { title: es ? 'Globales' : 'Globals', vars: state.globals },
    ...state.callStack.map((f,i) => ({ title: f.functionName + ' · ' + (i+1), vars: { ...f.args, ...f.locals } })),
  ] : [];
  const knownNames = useMemo(() => {
    if (!trace) return [];
    const names = new Set<string>();
    const frames = Object.values(trace.keyframes);
    for (const snapshot of frames.slice(0, 64)) {
      if (!snapshot) continue;
      for (const vars of [snapshot.globals, ...snapshot.callStack.flatMap(f => [f.args,f.locals])]) {
        for (const [key,id] of Object.entries(vars)) {
          if (parseTraceNumber(trace.valuePool[id], true) !== null) names.add(key);
        }
      }
      if (names.size >= 100) break;
    }
    for (const step of trace.steps.slice(0, 32)) {
      if (!step) continue;
      for (const updates of [step.diff.globalUpdates, step.diff.topFrameLocalUpdates, step.diff.topFrameArgUpdates]) {
        for (const [key,id] of Object.entries(updates ?? {})) {
          if (parseTraceNumber(trace.valuePool[id], true) !== null) names.add(key);
        }
      }
    }
    return [...names];
  }, [trace]);
  const numeric = [...knownNames];
  if (state && trace) {
    for (const [key,id] of Object.entries(state.activeVarVids)) {
      if (!numeric.includes(key) && parseTraceNumber(trace.valuePool[id], true) !== null) numeric.push(key);
    }
  }
  const name = numeric.includes(selected) ? selected : numeric[0];
  const runs = useMemo(() => readRuns(language), [language, trace]);
  return <div className="lab flex flex-col gap-4 p-4 overflow-auto">
    <strong>{es ? 'Memoria por ámbito' : 'Memory by scope'} · {es ? 'Paso' : 'Step'} {step+1}</strong>
    {trace && scopes.map(({title,vars},i) => <section key={i}>
      <div className="text-secondary mb-1">{title}</div>
      <div className="flex gap-2 flex-wrap">
        {Object.entries(vars).map(([key,id]) => <div className="rounded border border-subtle bg-stage px-3 py-2 break-all" key={key}>
          <div className="text-muted">{trace.valuePool[id]?.typeName}</div>
          <b>{key}</b> = {formatTraceValueShort(trace.valuePool,id).slice(0,120)}
        </div>)}
      </div>
    </section>)}
    {language === 'cpp' && <PointerDemo es={es} />}
    {trace && name && <>
      <label>{es ? 'Evolución de ' : 'Track '}
        <select value={name} onChange={event => setSelected(event.target.value)}>
          {numeric.map(n => <option key={n}>{n}</option>)}
        </select>
      </label>
      <Curve key={name} name={name} trace={trace} es={es} />
    </>}
    {!shared && <section>
      <strong>{es ? 'Historial local' : 'Local history'} · {language === 'cpp' ? 'C++' : 'Python'}</strong>
      {runs.map(run => <details className="my-2" key={run.time}>
        <summary className="cursor-pointer">{new Date(run.time).toLocaleString(es ? 'es' : 'en')} · {run.code.length} {es ? 'caracteres' : 'characters'}</summary>
        <pre className="whitespace-pre-wrap max-h-40 overflow-auto">{run.code}{'\n'}{run.stdin}</pre>
        <button onClick={() => {
          const s = useWorkbenchStore.getState();
          saveRun(language,s.code,s.stdin);
          s.stopTrace();
          s.setCode(run.code);
          s.setStdin(run.stdin);
          if (s.interactiveStdinMode) useWorkbenchStore.setState({ interactiveStdinMode: false });
        }}>{es ? 'Recuperar código y entrada' : 'Restore code and input'}</button>
      </details>)}
    </section>}
  </div>;
}
