import { useEffect, useRef, useState } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { createTraceRunner } from '../workers/traceClient';
import { saveRun } from '../utils/runHistory';
import { extraInputs } from './caseInputs';
import { readDraft, writeDraft } from './exerciseDrafts';
import type { OieExercise } from './oieExercises';
import { markExerciseSolved } from './oieProgress';
import { OIE_VERDICT_EVENT } from './OieCatCompanion';

const normalize = (text: string) => text.replace(/\r\n/g, '\n').trimEnd();
const secrets = [42, 1, 100, 50, 99, 2, 75, 25, 49, 51, 37, 84];
const withSecret = (code: string, secret: number) =>
  '// @viz interactive(judge, secret=' + secret + ', max_queries=8)\n' +
  code.replace(/\/\/\s*@viz\s+interactive[^\n]*/g, '');

interface Failure {
  input: string;
  expected: string;
  actual: string;
  secret?: number;
}

export function LocalJudge({ ex, visualize }: { ex: OieExercise; visualize: () => void }) {
  const code = useWorkbenchStore(s => s.code);
  const exerciseId = useWorkbenchStore(s => s.exerciseId);
  const shared = useWorkbenchStore(s => !!s.sharedBackup);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const [official, setOfficial] = useState(!!readDraft(ex.id)?.official);
  const active = useRef<ReturnType<typeof createTraceRunner>>();
  const cancel = () => {
    active.current?.dispose();
    active.current = undefined;
  };
  useEffect(() => {
    setFailure(undefined);
    setBusy(false);
    setMessage('');
    return cancel;
  }, [code, shared, exerciseId]);

  async function check(search: boolean) {
    cancel();
    const runner = createTraceRunner();
    active.current = runner;
    setBusy(true);
    setFailure(undefined);
    const state = useWorkbenchStore.getState();
    const run = (source: string, input: string) =>
      runner.run('cpp', source, input, state.limits, undefined, { strictIntOverflow: state.strictIntOverflow });
    const examples = ex.cases.map(c => c.stdin);
    const generated = extraInputs(ex.id, examples, search ? Math.floor(Math.random()*32) : 0, search ? 32 : 10);
    const inputs = ex.isJudgeInteractive ? secrets.map(() => '') : search ? generated : examples.concat(generated);
    if (!shared && exerciseId === ex.id) saveRun('cpp', code, state.stdin, ex.id);
    try {
      for (const [i, input] of inputs.entries()) {
        setMessage(`Probando ${i+1} de ${inputs.length}…`);
        const secret = ex.isJudgeInteractive ? secrets[i] : undefined;
        let expected = search ? undefined : ex.cases[i]?.expectedOutput;
        if (secret) expected = '! ' + secret;
        if (expected === undefined) {
          const ref = await run(ex.solutionCode, input);
          ref.zram?.dispose();
          if (active.current !== runner) return;
          if (ref.status !== 'ok') {
            setMessage('La referencia no terminó. Revisa los límites de ejecución.');
            return;
          }
          expected = ref.fullStdout;
        }
        const result = await run(secret ? withSecret(code, secret) : code, input);
        result.zram?.dispose();
        if (active.current !== runner) return;
        const log = result.interactiveLog ?? [];
        const correct = secret ? log.at(-1)?.verdict === 'AC' &&
          !log.some(x => x.missingFlush || x.verdict === 'WA' || x.verdict === 'QLE') :
          normalize(result.fullStdout) === normalize(expected);
        if (!correct || result.status !== 'ok') {
          const actual = result.runtimeError?.message || result.compileErrors?.[0]?.message ||
            (result.status === 'ok' ? result.fullStdout : result.status);
          setFailure({ input, expected, actual, secret });
          setMessage(result.status === 'ok' ? 'Encontré un contraejemplo.' : 'La ejecución se interrumpió.');
          window.dispatchEvent(new CustomEvent(OIE_VERDICT_EVENT, { detail: {
            kind: result.status === 'ok' ? 'wa' : 'err', title: ex.title, detail: 'Revisa el primer caso fallido en Deberes.',
          }}));
          return;
        }
      }
      const detail = search ? `Sin diferencias en ${inputs.length} pruebas.` :
        `Superadas las ${inputs.length} pruebas locales.`;
      setMessage(detail);
      if (!search && !shared && exerciseId === ex.id) {
        markExerciseSolved(ex.id);
        const draft = readDraft(ex.id);
        writeDraft(ex.id, { ...draft, code, cases: state.testCases, best: code });
        window.dispatchEvent(new CustomEvent(OIE_VERDICT_EVENT, { detail: { kind: 'ac', title: ex.title, detail } }));
      }
    } catch {
      if (active.current === runner) setMessage('No se pudo completar la comprobación.');
    } finally {
      if (active.current === runner) {
        cancel();
        setBusy(false);
      }
    }
  }

  function replay(f: Failure) {
    const state = useWorkbenchStore.getState();
    if (f.secret) {
      state.loadOieLesson({ id: ex.lessonId, code: withSecret(code, f.secret), stdin: '', exerciseId: ex.id });
    } else {
      state.addTestCase();
      state.setStdin(f.input);
      void state.runTrace();
    }
    visualize();
  }

  return <section className="lab flex flex-col gap-2">
    {exerciseId !== ex.id && <span>Para guardar el intento, abre este ejercicio en el editor.</span>}
    <div className="flex flex-wrap gap-2">
      {busy ? <button onClick={() => { cancel(); setBusy(false); setMessage('Cancelado'); }}>Cancelar</button> : <>
        <button onClick={() => void check(false)}>Comprobar pruebas locales</button>
        {!ex.isJudgeInteractive && <button onClick={() => void check(true)}>Buscar contraejemplo</button>}
      </>}
    </div>
    {message && <strong role="status">{message}</strong>}
    {failure && <div className="rounded border border-subtle p-2">
      <pre className="whitespace-pre-wrap max-h-40 overflow-auto">{failure.secret ? 'Secreto: ' + failure.secret : 'Entrada: ' + failure.input}
        {'\nEsperado: ' + failure.expected + '\nObtenido: ' + (failure.actual.slice(0,1000) || '(vacío)')}</pre>
      <button onClick={() => replay(failure)}>Visualizar este caso</button>
    </div>}
    {!shared && ex.source.includes('AceptaElReto') && <label>
      <input type="checkbox" checked={official} onChange={event => {
        const value = event.target.checked;
        const draft = readDraft(ex.id) ?? { code: ex.starterCode, cases: [] };
        writeDraft(ex.id, { ...draft, official: value });
        setOfficial(value);
      }} /> He recibido AC en el juez oficial
    </label>}
  </section>;
}
