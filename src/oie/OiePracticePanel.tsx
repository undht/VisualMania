import React, { useEffect, useState } from 'react';
import { ActivityIcon, PlayIcon, TargetIcon } from '../components/Icons';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { OieExercise } from './oieExercises';

const SOLVED_KEY = 'vm_oie_solved_v1';

function readSolved(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(SOLVED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

interface Props {
  lessonId: string;
  exercises: OieExercise[];
  onOpenVisualizer: () => void;
}

export const OiePracticePanel = React.memo(function OiePracticePanel({
  lessonId,
  exercises,
  onOpenVisualizer,
}: Props) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [checkedId, setCheckedId] = useState<string | null>(null);
  const [solvedMap, setSolvedMap] = useState<Record<string, boolean>>(() =>
    typeof window !== 'undefined' ? readSolved() : {}
  );

  const batchResults = useWorkbenchStore((s) => s.batchResults);
  const isRunningBatch = useWorkbenchStore((s) => s.isRunningBatch);
  const loadOieLesson = useWorkbenchStore((s) => s.loadOieLesson);
  const syncOieCases = useWorkbenchStore((s) => s.syncOieCases);
  const runAllTestCases = useWorkbenchStore((s) => s.runAllTestCases);

  useEffect(() => {
    setSelectedIdx(0);
    setShowHint(false);
    setCheckedId(null);
  }, [lessonId]);

  const ex = exercises[selectedIdx] ?? exercises[0];

  useEffect(() => {
    if (!ex) return;
    syncOieCases(ex.cases);
    setCheckedId(null);
  }, [ex, syncOieCases]);

  const showResults = Boolean(ex && checkedId === ex.id);
  const allPassed = Boolean(
    ex &&
      showResults &&
      ex.cases.length > 0 &&
      ex.cases.every((_, i) => batchResults[`tc_${i + 1}`]?.status === 'AC')
  );

  useEffect(() => {
    if (!ex || !allPassed || solvedMap[ex.id]) return;
    const next = { ...solvedMap, [ex.id]: true };
    setSolvedMap(next);
    try {
      window.localStorage.setItem(SOLVED_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, [ex, allPassed, solvedMap]);

  if (!ex) return null;

  const solvedInLesson = exercises.filter((item) => solvedMap[item.id]).length;

  const loadCode = (code: string) => {
    setCheckedId(null);
    loadOieLesson({
      id: lessonId,
      code,
      stdin: ex.cases[0]?.stdin ?? '',
      expectedOutput: ex.cases[0]?.expectedOutput,
      cases: ex.cases,
      interactive: false,
    });
  };

  const handleCheck = async () => {
    syncOieCases(ex.cases);
    setCheckedId(ex.id);
    await runAllTestCases();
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
        <div className="flex items-center justify-between gap-2">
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
          <span className="text-[11px] text-muted">{ex.cases.length} casos</span>
        </div>
        <h2 className="text-[14px] font-semibold text-primary m-0">{ex.title}</h2>
        <p className="text-secondary m-0">{ex.statement}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => loadCode(ex.starterCode)}
          className="h-8 px-3 rounded-md text-[12px] font-semibold text-white bg-accent-primary hover:opacity-90 inline-flex items-center gap-1.5"
        >
          <TargetIcon className="w-3.5 h-3.5" />
          <span>Intentar ejercicio</span>
        </button>

        {!ex.isJudgeInteractive && (
          <button
            type="button"
            disabled={isRunningBatch}
            onClick={() => void handleCheck()}
            className="h-8 px-3 rounded-md text-[12px] font-semibold text-white bg-accent-run hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <PlayIcon className="w-3 h-3 fill-current" />
            <span>{isRunningBatch ? 'Comprobando…' : 'Comprobar (AC/WA)'}</span>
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
            loadCode(ex.solutionCode);
            onOpenVisualizer();
          }}
          className="h-8 px-2.5 rounded-md text-[12px] font-medium bg-elevated border border-subtle hover:border-active text-secondary hover:text-primary inline-flex items-center gap-1.5"
        >
          <ActivityIcon className="w-3.5 h-3.5" />
          <span>Ver solución animada</span>
        </button>
      </div>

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

      {allPassed && (
        <div
          className="rounded-md border p-2.5 text-[12px] font-semibold"
          style={{
            borderColor: 'var(--accent-run)',
            backgroundColor: 'rgba(44,187,93,0.12)',
            color: 'var(--accent-run)',
          }}
        >
          ✓ ¡Accepted! Tu solución pasa todos los casos de prueba.
        </div>
      )}

      {!ex.isJudgeInteractive && (
        <div className="flex flex-col gap-2">
          <div className="text-[11.5px] font-semibold text-primary">Casos de prueba</div>
          {ex.cases.map((c, idx) => {
            const res = showResults ? batchResults[`tc_${idx + 1}`] : undefined;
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
