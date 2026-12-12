import { useEffect, useMemo, useRef, useState } from 'react';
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

type Shape = 'number' | 'array' | 'window' | 'signed';
function generate(shape: Shape, n: number, trial: number) {
  if (shape === 'number') return String(n);
  const values = Array.from({ length: n }, (_, i) => {
    const value = (trial*13 + i*7 + i*i*trial) % 17;
    return shape === 'signed' ? value-8 : value+1;
  });
  return String(n) + (shape === 'window' ? ' ' + (trial*3%23+1) : '') + '\n' + values.join(' ');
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
  }, [codeA, codeB, language, shape, running]);

  async function measure(stress: boolean) {
    const seq = ++runSeqRef.current;
    if (!runnerRef.current) runnerRef.current = createTraceRunner();
    const runner = runnerRef.current;
    busyRef.current = true;
    setBusy(true);
    setRows([]);
    const { limits, strictIntOverflow } = useWorkbenchStore.getState();
    async function run(code: string, input: string) {
      const result = await runner.run(language,code,input,limits,undefined,{strictIntOverflow});
      const ops = buildOpsProfile(result).totalOps.at(-1) ?? 0;
      result.zram?.dispose();
      return { status: result.status, output: result.fullStdout, ops };
    }
    const sizes = stress ? Array.from({length: shape === 'number' ? 12 : 24}, (_,i) => 1+i%16) :
      shape === 'number' ? [2,4,8,12] : [2,4,8,16,32];
    try {
      for (const [i,n] of sizes.entries()) {
        setMessage(`${i+1} / ${sizes.length}`);
        const input = generate(shape,n,stress ? i : 1);
        const left = await run(codeA,input);
        if (runSeqRef.current !== seq) return;
        const right = await run(codeB,input);
        if (runSeqRef.current !== seq) return;
        if (left.status !== 'ok' || right.status !== 'ok' || left.output !== right.output) {
          busyRef.current = false;
          setBusy(false);
          setMessage('');
          replay(input);
          return;
        }
        if (!stress) setRows(prev => [...prev,{n,left:left.ops,right:right.ops}]);
      }
      setMessage(stress ? (es ? `${sizes.length} pruebas sin diferencias` : `${sizes.length} matching tests`) :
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

  return <section className="lab shrink-0 border-b border-subtle bg-panel px-3 py-1.5 max-h-[35vh] overflow-auto">
    <div className="flex items-center flex-wrap gap-2">
      <select aria-label={es ? 'Formato de entrada' : 'Input format'} value={shape} disabled={busy} onChange={e => setShape(e.target.value as Shape)}>
        <option value="number">n</option>
        <option value="array">n · aᵢ &gt; 0</option>
        <option value="signed">n · −8 ≤ aᵢ ≤ 8</option>
        <option value="window">n K · aᵢ &gt; 0</option>
      </select>
      {busy ? <button onClick={() => { cancel(); setBusy(false); setMessage(''); }}>{es ? 'Cancelar' : 'Cancel'}</button> : <>
        <button disabled={running} onClick={() => void measure(true)}>{es ? 'Buscar diferencias' : 'Stress test'}</button>
        <button disabled={running} onClick={() => void measure(false)}>{es ? 'Medir crecimiento' : 'Measure growth'}</button>
      </>}
      <span role="status">{message}</span>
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
