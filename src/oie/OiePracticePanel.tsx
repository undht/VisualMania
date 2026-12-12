import { LocalJudge } from './LocalJudge';
import { readDraft } from './exerciseDrafts';
import { readRuns } from '../utils/runHistory';
import React, { useEffect, useState } from 'react';
import { ActivityIcon, CheckIcon, CodeIcon, PlayIcon, TargetIcon } from '../components/Icons';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { OieExercise } from './oieExercises';
import { getActiveOieExercise, setActiveOieExercise } from './oieActiveExercise';
import { OIE_VERDICT_EVENT, type OieVerdictDetail } from './OieCatCompanion';
import {
  OIE_PROGRESS_EVENT,
  readSolvedMap,
} from './oieProgress';

interface Props {
  lessonId: string;
  exercises: OieExercise[];
  onOpenVisualizer: () => void;
}

export function getJudgeUrl(source: string): { label: string; url: string } | null {
  const aer = source.match(/AceptaElReto\s*#(\d+)/i);
  if (aer) {
    return {
      label: `Abrir #${aer[1]} en AceptaElReto`,
      url: `https://aceptaelreto.com/problem/statement.php?id=${aer[1]}`,
    };
  }
  const euler = source.match(/Project\s*Euler\s*#(\d+)/i);
  if (euler) {
    return {
      label: `Abrir #${euler[1]} en Project Euler`,
      url: `https://projecteuler.net/problem=${euler[1]}`,
    };
  }
  return null;
}

function cleanCodeForJudge(code: string): string {
  return code
    .split('\n')
    .filter((ln) => !/^\s*\/\/\s*@viz\b/.test(ln))
    .join('\n')
    .trimEnd() + '\n';
}

const JUDGE_SKELETONS = [
  {
    id: 'cases_t',
    title: '1. Número de casos al principio (T)',
    desc: 'Cuando la primera línea indica cuántos casos vienen después.',
    code: `int T;\ncin >> T;\nwhile (T--) {\n    // Lee un caso y resuélvelo aquí\n}`,
  },
  {
    id: 'sentinel',
    title: '2. Termina con centinela (ej. 0 o 0 0)',
    desc: 'Cuando la entrada acaba al leer un valor especial que no se procesa.',
    code: `int n;\nwhile (cin >> n && n != 0) {\n    // Resuelve el caso aquí\n}`,
  },
  {
    id: 'eof',
    title: '3. Hasta fin de entrada (EOF)',
    desc: 'Cuando no avisan cuántos casos hay y lees hasta que se acaban los datos.',
    code: `int x;\nwhile (cin >> x) {\n    // Resuelve el caso aquí\n}`,
  },
];

export const OiePracticePanel = React.memo(function OiePracticePanel({
  lessonId,
  exercises,
  onOpenVisualizer,
}: Props) {
  const activeId = useWorkbenchStore(s => s.exerciseId);
  const lastExercise = () => exercises.findIndex(item => item.id ===
    (useWorkbenchStore.getState().exerciseId ?? getActiveOieExercise()?.id));
  const [selectedIdx, setSelectedIdx] = useState(() => Math.max(0, lastExercise()));
  const [showHint, setShowHint] = useState(false);
  const [showJudgeHelp, setShowJudgeHelp] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [checkedId, setCheckedId] = useState<string | null>(null);
  const [solvedMap, setSolvedMap] = useState<Record<string, boolean>>(() =>
    typeof window !== 'undefined' ? readSolvedMap() : {}
  );

  const batchResults = useWorkbenchStore((s) => s.batchResults);
  const isRunningBatch = useWorkbenchStore((s) => s.isRunningBatch);
  const loadOieLesson = useWorkbenchStore((s) => s.loadOieLesson);
  const runAllTestCases = useWorkbenchStore((s) => s.runAllTestCases);

  useEffect(() => {
    const sync = () => setSolvedMap(readSolvedMap());
    window.addEventListener(OIE_PROGRESS_EVENT, sync);
    return () => window.removeEventListener(OIE_PROGRESS_EVENT, sync);
  }, []);

  useEffect(() => {
    setSelectedIdx(Math.max(0, lastExercise()));
    setShowHint(false);
    setShowJudgeHelp(false);
    setCheckedId(null);
  }, [lessonId, exercises]);

  const ex = exercises[selectedIdx] ?? exercises[0];

  useEffect(() => {
    if (!ex) return;
    setActiveOieExercise(ex);
    setCheckedId(null);
  }, [ex]);

  const showResults = Boolean(ex && checkedId === ex.id);
  const allPassed = Boolean(
    ex &&
      showResults &&
      ex.cases.length > 0 &&
      ex.cases.every((_, i) => batchResults[ex.id + '_' + i]?.status === 'AC')
  );

  useEffect(() => {
    if (!ex || !showResults || isRunningBatch || ex.cases.length === 0) return;
    const results = ex.cases.map((c, i) => ({ c, r: batchResults[ex.id + '_' + i] }));
    if (results.some((item) => !item.r)) return;

    let detail: OieVerdictDetail;
    if (results.every((item) => item.r?.status === 'AC')) {
      detail = {
        kind: 'ac',
        title: `Ejemplos superados en "${ex.title}"`,
        detail: `Tu solución pasa los ${ex.cases.length} casos de prueba. Prueba ahora los casos adicionales.`,
      };
    } else {
      const fail = results.find((item) => item.r?.status !== 'AC');
      const isErr = fail?.r?.status === 'ERR';
      const got = fail?.r?.errorMessage || fail?.r?.actual.trim() || '(vacía)';
      const exp = fail?.c.expectedOutput.trim() || '';
      detail = {
        kind: isErr ? 'err' : 'wa',
        title: isErr
          ? `Error al evaluar ${fail?.c.name ?? 'un caso'}`
          : `Wrong Answer en ${fail?.c.name ?? 'un caso'}`,
        detail: isErr
          ? `Detalle: ${got}. Revisa el código y prueba ese caso en el visualizador.`
          : `Se esperaba "${exp.slice(0, 60)}" pero tu programa imprimió "${got.slice(0, 60)}". Revisa los casos o compáralo paso a paso.`,
      };
    }
    window.dispatchEvent(new CustomEvent<OieVerdictDetail>(OIE_VERDICT_EVENT, { detail }));
  }, [ex, showResults, isRunningBatch, batchResults]);

  if (!ex) return null;

  const solvedInLesson = exercises.filter((item) => solvedMap[item.id]).length;
  const judgeLink = getJudgeUrl(ex.source);

  const draft = readDraft(ex.id);
  const isEditing = activeId === ex.id;
  const runs = readRuns('cpp', ex.id);
  const loadCode = (code: string, preview = false, input?: string) => {
    setCheckedId(null);
    loadOieLesson({
      id: lessonId,
      exerciseId: preview ? undefined : ex.id,
      code,
      stdin: ex.cases[0]?.stdin ?? '',
      expectedOutput: ex.cases[0]?.expectedOutput,
      cases: input === undefined
        ? (!preview && draft?.cases.length ? draft.cases : ex.cases)
        : [{ name: 'Entrada recuperada', stdin: input }, ...(draft?.cases ?? ex.cases).filter(c => c.stdin !== input && c.name !== 'Entrada recuperada')],
      interactive: false,
    });
  };

  const handleCheck = async () => {
    setCheckedId(ex.id);
    await runAllTestCases(ex.cases.map((c,i) => ({ ...c, id: ex.id + '_' + i })));
  };

  const copyText = (id: string, text: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopiedId(id);
        setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
      });
    }
  };

  return (
    <div className="flex flex-col gap-3 text-[12.5px] leading-relaxed">
      <div className="flex items-center justify-between gap-2 text-[11px] text-secondary">
        <span>Deberes del tema ({exercises.length})</span>
        <span className="font-mono font-semibold" style={{ color: 'var(--accent-run)' }}>
          Completados: {solvedInLesson} / {exercises.length}
        </span>
      </div>

      {exercises.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {exercises.map((item, i) => {
            const done = Boolean(solvedMap[item.id]);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (i !== selectedIdx) {
                    const saved = readDraft(item.id);
                    loadOieLesson({
                      id: lessonId, exerciseId: item.id, code: saved?.code ?? item.starterCode,
                      stdin: item.cases[0]?.stdin ?? '', cases: saved?.cases.length ? saved.cases : item.cases,
                    });
                  }
                  setSelectedIdx(i);
                  setShowHint(false);
                }}
                className={`px-2 py-1 rounded border text-[11.5px] font-medium inline-flex items-center gap-1 ${
                  i === selectedIdx
                    ? 'bg-control border-active text-primary'
                    : 'bg-elevated border-subtle text-secondary hover:text-primary'
                }`}
              >
                {done && (
                  <span style={{ color: 'var(--accent-run)' }} aria-label="Completado">
                    ✓
                  </span>
                )}
                <span>{i + 1}. {item.title}</span>
                {item.isStar && (
                  <span style={{ color: 'var(--accent-warn)' }} title="Ejercicio reto">
                    ★
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="rounded-md border border-subtle bg-elevated/40 p-3 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span
              className="px-1.5 py-0.5 rounded bg-panel border border-subtle font-mono text-[10.5px] font-semibold"
              style={{ color: 'var(--accent-warn)' }}
            >
              {ex.source}
            </span>
            {ex.isStar && (
              <span
                className="px-1.5 py-0.5 rounded bg-panel border border-subtle text-[10.5px] font-semibold"
                style={{ color: 'var(--accent-warn)' }}
              >
                ★ Reto
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {judgeLink && (
              <a
                href={judgeLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-medium text-secondary hover:text-primary no-underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                {judgeLink.label} ↗
              </a>
            )}
            <span className="text-[11px] text-muted">{ex.cases.length} casos</span>
          </div>
        </div>
        <h2 className="text-[14px] font-semibold text-primary m-0">{ex.title}</h2>
        <p className="text-secondary m-0">{ex.statement}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isEditing} onClick={() => loadCode(draft?.code ?? ex.starterCode)}
          className="h-8 px-3 rounded-md text-[12px] font-semibold text-white bg-accent-primary hover:opacity-90 inline-flex items-center gap-1.5"
        >
          <TargetIcon className="w-3.5 h-3.5" />
          <span>{isEditing ? 'En el editor' : draft ? 'Retomar ejercicio' : 'Intentar ejercicio'}</span>
        </button>

        {!ex.isJudgeInteractive && (
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={() => void handleCheck()}
            className="h-8 px-3 rounded-md text-[12px] font-semibold text-white bg-accent-run hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <PlayIcon className="w-3 h-3 fill-current" />
            <span>{isRunningBatch ? 'Comprobando…' : 'Probar ejemplos'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowHint((h) => !h)}
          className="h-8 px-2.5 rounded-md text-[12px] font-medium bg-elevated border border-subtle hover:border-active text-primary"
        >
          {showHint ? 'Ocultar pista' : 'Ver pista'}
        </button>

        <button
          type="button"
          onClick={() => {
            loadCode(ex.solutionCode, true);
            onOpenVisualizer();
          }}
          className="h-8 px-2.5 rounded-md text-[12px] font-medium bg-elevated border border-subtle hover:border-active text-secondary hover:text-primary inline-flex items-center gap-1.5"
        >
          <ActivityIcon className="w-3.5 h-3.5" />
          <span>Ver solución animada</span>
        </button>

        <button
          type="button"
          onClick={() => copyText('judge_code', cleanCodeForJudge(useWorkbenchStore.getState().code))}
          title="Copia tu código actual del editor sin comentarios // @viz para enviarlo al juez"
          className="h-8 px-2.5 rounded-md text-[12px] font-medium bg-elevated border border-subtle hover:border-active text-secondary hover:text-primary inline-flex items-center gap-1.5"
        >
          {copiedId === 'judge_code' ? (
            <>
              <CheckIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-run)' }} />
              <span>Copiado</span>
            </>
          ) : (
            <>
              <CodeIcon className="w-3.5 h-3.5" />
              <span>Copiar para el juez</span>
            </>
          )}
        </button>
      </div>

      {judgeLink && (
        <div className="rounded-md border border-subtle bg-elevated/30 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowJudgeHelp((v) => !v)}
            className="w-full px-3 py-2 text-left text-[11.5px] font-medium text-secondary hover:text-primary flex items-center justify-between gap-2"
          >
            <span>Esqueleto para entregar varios casos en el juez oficial</span>
            <span className="font-mono text-[10.5px]">{showJudgeHelp ? 'Ocultar' : 'Mostrar'}</span>
          </button>
          {showJudgeHelp && (
            <div className="px-3 pb-3 pt-1 border-t border-subtle flex flex-col gap-2.5">
              <p className="m-0 text-[11.5px] text-secondary">
                Aquí probamos 1 caso por pestaña para que la animación sea corta y clara. Al enviar tu solución a AceptaElReto, envuelve tu código con el bucle que indique el enunciado oficial:
              </p>
              {JUDGE_SKELETONS.map((sk) => (
                <div
                  key={sk.id}
                  className="rounded border border-subtle bg-panel/70 overflow-hidden"
                >
                  <div className="px-2.5 py-1.5 border-b border-subtle bg-elevated/50 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-primary">{sk.title}</span>
                    <button
                      type="button"
                      onClick={() => copyText(sk.id, sk.code)}
                      className="text-[10.5px] font-medium text-secondary hover:text-primary"
                    >
                      {copiedId === sk.id ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                  <div className="px-2.5 py-1.5 text-[11px] text-secondary">{sk.desc}</div>
                  <pre className="m-0 px-2.5 pb-2 font-code text-[11px] text-primary overflow-x-auto whitespace-pre">
                    {sk.code}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showHint && (
        <div
          className="rounded-md border p-2.5 text-[12px] text-primary"
          style={{
            borderColor: 'rgba(255,161,22,0.4)',
            backgroundColor: 'rgba(255,161,22,0.08)',
          }}
        >
          <strong style={{ color: 'var(--accent-warn)' }}>Pista: </strong>
          {ex.hint}
        </div>
      )}

      <LocalJudge key={ex.id} ex={ex} visualize={onOpenVisualizer} />
      <div className="lab flex flex-wrap gap-2">
        {draft && <button onClick={() => loadCode(ex.starterCode)}>Cargar plantilla</button>}
        {draft?.best && <button onClick={() => loadCode(draft.best!)}>Última solución válida</button>}
        {runs.length > 0 && <select value="" aria-label="Intentos anteriores" onChange={event => {
          const run = runs[Number(event.target.value)];
          if (run) loadCode(run.code, false, run.stdin);
        }}>
          <option value="" disabled>Intentos anteriores</option>
          {runs.map((run, i) => <option key={i} value={i}>{new Date(run.time).toLocaleString('es')} · {run.code.length} caracteres</option>)}
        </select>}
      </div>
      {allPassed && (
        <div
          className="rounded-md border p-2.5 text-[12px] font-semibold"
          style={{
            borderColor: 'var(--accent-run)',
            backgroundColor: 'rgba(44,187,93,0.12)',
            color: 'var(--accent-run)',
          }}
        >
          Ejemplos superados. Comprueba también las pruebas locales.
        </div>
      )}

      {!ex.isJudgeInteractive && (
        <div className="flex flex-col gap-2">
          <div className="text-[11.5px] font-semibold text-primary">Casos de prueba</div>
          {ex.cases.map((c, idx) => {
            const res = showResults ? batchResults[ex.id + '_' + idx] : undefined;
            const color =
              res?.status === 'AC'
                ? 'var(--accent-run)'
                : res
                ? 'var(--accent-danger)'
                : 'var(--text-muted)';
            return (
              <div
                key={c.name}
                className="rounded-md border border-subtle bg-elevated/30 p-2.5 flex flex-col gap-1.5 font-mono text-[11.5px]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-sans font-semibold text-primary">{c.name}</span>
                  {res && (
                    <span className="font-bold" style={{ color }}>
                      {res.status}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="font-sans text-[10px] text-muted">Entrada</div>
                    <pre className="m-0 whitespace-pre-wrap text-secondary">{c.stdin}</pre>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-muted">Salida esperada</div>
                    <pre className="m-0 whitespace-pre-wrap text-primary">
                      {c.expectedOutput.replace(/\n$/, '')}
                    </pre>
                  </div>
                </div>
                {res && res.status !== 'AC' && (
                  <div
                    className="pt-1 border-t border-subtle text-[11px]"
                    style={{ color: 'var(--accent-danger)' }}
                  >
                    Tu salida: {res.errorMessage || res.actual.trim() || '(vacía)'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
