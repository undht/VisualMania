import { useEffect, useMemo, useRef, useState } from 'react';
import { canShrink, defaults, hasValues, isArrayShape, reduceFailure, stressInputs, validConfig, type Shape } from '../analysis/stress';
import { buildOpsProfile } from '../analysis/opsProfiler';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStdoutAtStep } from '../types/traceHelpers';
import type { TracePayload } from '../types/trace';
import { createTraceRunner } from '../workers/traceClient';

export function firstDifference(a: TracePayload, b: TracePayload) {
  let index = 0;
  while (index < a.fullStdout.length && a.fullStdout[index] === b.fullStdout[index]) index++;
  if (index === a.fullStdout.length && index === b.fullStdout.length) return null;
  function locate(trace: TracePayload) {
    let lo = 0;
    let hi = Math.max(0, trace.steps.length - 1);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (getStdoutAtStep(trace, mid).length > index) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  return { index, a: locate(a), b: locate(b) };
}

type Measurement = { n: number; left: number; right: number };

function exponent(rows: Measurement[], side: 'left' | 'right') {
  const first = rows[0];
  const last = rows.at(-1);
  if (!last || rows.length < 3 || !first[side] || !last[side]) return '—';
  return (Math.log(last[side] / first[side]) / Math.log(last.n / first.n)).toFixed(2);
}

interface Props {
  codeA: string;
  codeB: string;
  a: TracePayload | null;
  b: TracePayload | null;
  preset: string;
  running: boolean;
  jump: (step: number) => void;
  replay: (stdin: string) => void;
}

export default function Experiments({codeA, codeB, a, b, preset, running, jump, replay}: Props) {
  const language = useWorkbenchStore(s => s.language);
  const es = useWorkbenchStore(s => s.locale === 'es');
  const [shape,setShape] = useState<Shape>(preset === 'fib_naive_vs_memo' ? 'number' :
    preset === 'sorting' ? 'signed' : 'window');
  const [config, configure] = useState(() => defaults(shape));
  const [found,setFound] = useState('');
  const [rows,setRows] = useState<Measurement[]>([]);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const runnerRef = useRef<ReturnType<typeof createTraceRunner> | null>(null);
  const runSeqRef = useRef(0);
  const busyRef = useRef(false);
  const difference = useMemo(() => a && b ? firstDifference(a,b) : null,[a,b]);
  const cancel = () => {
    runSeqRef.current += 1;
    busyRef.current = false;
    runnerRef.current?.dispose();
    runnerRef.current = null;
  };
  useEffect(() => () => {
    cancel();
  }, []);
  useEffect(() => {
    setRows([]);
    setMessage('');
    if (busyRef.current) {
      cancel();
      setBusy(false);
    }
  }, [codeA, codeB, language, shape, running, config]);
  useEffect(() => setFound(''), [codeA, codeB, language, shape, config]);

  async function measure(stress: boolean) {
    setFound('');
    const seq = ++runSeqRef.current;
    if (!runnerRef.current) runnerRef.current = createTraceRunner();
    const runner = runnerRef.current;
    busyRef.current = true;
    setBusy(true);
    setRows([]);
    const { limits, strictIntOverflow } = useWorkbenchStore.getState();
    async function run(code: string, input: string) {
      const result = await runner.run(language,code,input,limits,undefined,{strictIntOverflow, outputOnly: stress});
      const ops = stress ? 0 : buildOpsProfile(result).totalOps.at(-1) ?? 0;
      result.zram?.dispose();
      return { status: result.status, output: result.fullStdout, ops };
    }
    const compare = async (input: string) => {
      const left = await run(codeA,input);
      if (runSeqRef.current !== seq) throw new Error('Cancelled');
      const right = await run(codeB,input);
      if (runSeqRef.current !== seq) throw new Error('Cancelled');
      const complete = left.status === 'ok' && right.status === 'ok';
      return { complete, unequal: complete && left.output !== right.output, left, right };
    };
    try {
      const sizes = shape === 'number' ? [2,4,8,12] : [2,4,8,16,32];
      const inputs = stress ? stressInputs(shape,config) : sizes.map(n =>
        stressInputs(shape,{...defaults(shape), minN:n, maxN:n, trials:1, extremes:false}).next().value as string);
      let count = 0;
      for (const input of inputs) {
        count++;
        setMessage(count+' / '+(stress ? config.trials : sizes.length));
        const { complete, unequal, left, right } = await compare(input);
        if (runSeqRef.current !== seq) return;
        if (!complete || unequal) {
          let failing = input;
          if (stress && unequal && config.minimize && canShrink(shape)) {
            setMessage(es ? 'Reduciendo el caso…' : 'Reducing case…');
            failing = await reduceFailure(shape,config,input,async candidate => (await compare(candidate)).unequal);
            if (runSeqRef.current !== seq) return;
          }
          if (stress) setFound((es ? 'Semilla ' : 'Seed ')+config.seed+' · '+(es ? 'Prueba ' : 'Test ')+count+
            (failing === input ? '' : es ? ' · Caso reducido' : ' · Reduced case'));
          busyRef.current = false;
          setBusy(false);
          setMessage('');
          replay(failing);
          return;
        }
        if (!stress) {
          // Capture this trial before React processes the queued update.
          const measurement = { n:sizes[count-1], left:left.ops, right:right.ops };
          setRows(prev => [...prev,measurement]);
        }
      }
      setMessage(stress ? (es ? count+' pruebas distintas sin diferencias' : count+' distinct matching tests') :
        (es ? 'Operaciones observadas' : 'Observed operations'));
    } catch {
      if (runSeqRef.current === seq) setMessage(es ? 'Prueba interrumpida' : 'Test interrupted');
    } finally {
      if (runSeqRef.current === seq) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  const numeric = (key: 'minN'|'maxN'|'low'|'high'|'trials'|'seed', label: string, min:number, max:number) =>
    <label>{label} <input className="bg-panel rounded border border-subtle px-1 w-20" type="number" disabled={busy}
      min={min} max={max} value={Number.isNaN(config[key]) ? '' : config[key]}
      onChange={e => configure({...config,[key]:e.target.valueAsNumber})}/></label>;
  const toggle = (key:'extremes'|'repeats'|'sorted'|'minimize', label:string) =>
    <label><input type="checkbox" checked={config[key]} disabled={busy}
      onChange={e => configure({...config,[key]:e.target.checked})}/> {label}</label>;
  return <section className="lab shrink-0 border-b border-subtle bg-panel px-3 py-1.5 max-h-[35vh] overflow-auto">
    <div className="flex items-center flex-wrap gap-2">
      <select aria-label={es ? 'Formato de entrada' : 'Input format'} value={shape} disabled={busy} onChange={e => {
        const next = e.target.value as Shape;
        setShape(next);
        configure(defaults(next));
      }}>
        <option value="number">n</option>
        <option value="array">n · aᵢ &gt; 0</option>
        <option value="signed">n · {es ? 'Enteros con signo' : 'Signed integers'}</option>
        <option value="window">n K · aᵢ &gt; 0</option>
        <option value="permutation">{es ? 'Permutación' : 'Permutation'} · 1…n</option>
        <option value="string">{es ? 'Cadena' : 'String'} · a…z</option>
        <option value="matrix">{es ? 'Matriz' : 'Matrix'} · n n</option>
        <option value="graph">{es ? 'Grafo' : 'Graph'} · n m</option>
        <option value="directed">{es ? 'Grafo dirigido' : 'Directed graph'} · n m</option>
        <option value="tree">{es ? 'Árbol' : 'Tree'} · n</option>
        <option value="queries">{es ? 'Consultas' : 'Queries'} · n q, a, [l,r]</option>
        <option value="batch">{es ? 'Tres arrays' : 'Three arrays'} · t, n, a</option>
      </select>
      <details>
        <summary className="cursor-pointer">{es ? 'Configurar búsqueda' : 'Search settings'}</summary>
        <div className="flex flex-wrap items-center gap-2 py-2">
          {numeric('minN',es?'n mín':'n min',1,shape==='matrix'?64:1000)}
          {numeric('maxN',es?'n máx':'n max',1,shape==='matrix'?64:1000)}
          {hasValues(shape) && <>
            {numeric('low',es?'Valor mín':'Min value',shape==='signed'?-1e9:1,1e9)}
            {numeric('high',es?'Valor máx':'Max value',shape==='signed'?-1e9:1,1e9)}
          </>}
          {numeric('trials',es?'Hasta (pruebas)':'Test limit',1,1000)}
          {numeric('seed',es?'Semilla':'Seed',0,4294967295)}
          {toggle('extremes',es?'Casos extremos':'Edge cases')}
          {isArrayShape(shape) && <>
            {toggle('repeats',es?'Repetidos':'Duplicates')}
            {toggle('sorted',es?'Ordenar':'Sort')}
          </>}
          {canShrink(shape) && toggle('minimize',es?'Reducir el fallo':'Reduce failure')}
        </div>
      </details>
      {!validConfig(shape,config) && <span role="alert">{es ? 'Revisa los límites y los valores disponibles.' : 'Check bounds and available values.'}</span>}
      {busy ? <button onClick={() => { cancel(); setBusy(false); setMessage(''); }}>{es ? 'Cancelar' : 'Cancel'}</button> : <>
        <button disabled={running || !validConfig(shape,config)} onClick={() => void measure(true)}>{es ? 'Buscar diferencias' : 'Stress test'}</button>
        <button disabled={running} onClick={() => void measure(false)}>{es ? 'Medir crecimiento' : 'Measure growth'}</button>
      </>}
      <span role="status">{message || found}</span>
      {a && b && !running && (a.status !== 'ok' || b.status !== 'ok' ?
        <span>A · {a.status} / B · {b.status}</span> : difference ?
        <>
          <span>{es ? 'Primera diferencia de salida' : 'First output difference'} · {difference.index+1}</span>
          {(['a','b'] as const).map(side => <button key={side} onClick={() => jump(difference[side])}>
            {side.toUpperCase()} · {difference[side]+1} · {JSON.stringify((side === 'a' ? a : b).fullStdout[difference.index] ?? '∅')}
          </button>)}
        </> : <span>{es ? 'Salidas iguales' : 'Matching output'}</span>)}
    </div>
    {rows.length > 0 && <table className="w-full tabular-nums">
      {rows.length >= 3 && <caption className="text-secondary text-left py-1">
        {es ? 'Exponente observado entre el primer y último tamaño' : 'Observed exponent from first to last size'}
        {' · A ≈ ' + exponent(rows,'left') + ' · B ≈ ' + exponent(rows,'right')}
      </caption>}
      <thead><tr><th>n</th><th>A · ops</th><th>B · ops</th><th>A ×</th><th>B ×</th></tr></thead>
      <tbody>{rows.map((r,i) => <tr key={r.n}><td>{r.n}</td><td>{r.left}</td><td>{r.right}</td>
        <td>{rows[i-1]?.left ? (r.left/rows[i-1].left).toFixed(2) : '—'}</td>
        <td>{rows[i-1]?.right ? (r.right/rows[i-1].right).toFixed(2) : '—'}</td>
      </tr>)}</tbody>
    </table>}
  </section>;
}
