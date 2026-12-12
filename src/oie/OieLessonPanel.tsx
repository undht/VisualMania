import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIcon,
  AlertTriangleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CodeIcon,
  PlayIcon,
  RotateCcwIcon,
  TargetIcon,
} from '../components/Icons';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { OIE_BLOCKS, OIE_LESSONS, type OieLesson } from './oieCurriculum';
import { getExercisesForLesson } from './oieExercises';
import { setActiveOieExercise } from './oieActiveExercise';
import { OiePracticePanel } from './OiePracticePanel';
import { getCachedTheoryForLesson, loadTheoryForLesson, type OieChapterTheory, type OieTheoryBlock } from './theory';
import { getQuickChecksForLesson } from './theory/quickChecks';
import { OIE_VERDICT_EVENT, type OieVerdictDetail } from './OieCatCompanion';

interface Props {
  lesson: OieLesson;
  onSelectLesson: (lesson: OieLesson) => void;
  onResetCode: () => void;
  onOpenVisualizer: () => void;
}

const CALLOUT_STYLE: Record<
  'info' | 'warning' | 'tip',
  { border: string; bg: string; accent: string; defaultTitle: string }
> = {
  info: {
    border: 'var(--border-subtle)',
    bg: 'rgba(10, 132, 255, 0.06)',
    accent: 'var(--accent-primary)',
    defaultTitle: 'Nota',
  },
  warning: {
    border: 'rgba(239, 71, 67, 0.35)',
    bg: 'rgba(239, 71, 67, 0.06)',
    accent: 'var(--accent-danger)',
    defaultTitle: 'Atención',
  },
  tip: {
    border: 'rgba(255, 161, 22, 0.35)',
    bg: 'rgba(255, 161, 22, 0.06)',
    accent: 'var(--accent-warn)',
    defaultTitle: 'Consejo',
  },
};

export const OieLessonPanel = React.memo(function OieLessonPanel({
  lesson,
  onSelectLesson,
  onResetCode,
  onOpenVisualizer,
}: Props) {
  const [mode, setMode] = useState<'learn' | 'practice'>('learn');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const loadOieLesson = useWorkbenchStore((s) => s.loadOieLesson);

  useEffect(() => {
    setMode('learn');
    setAnswers({});
  }, [lesson.id]);

  const exercises = useMemo(() => getExercisesForLesson(lesson.id), [lesson.id]);
  const [theory, setTheory] = useState<OieChapterTheory | null>(() => getCachedTheoryForLesson(lesson.id));
  const quickChecks = useMemo(() => getQuickChecksForLesson(lesson.id), [lesson.id]);

  useEffect(() => {
    const cached = getCachedTheoryForLesson(lesson.id);
    setTheory(cached);
    if (cached) return;
    let cancelled = false;
    void loadTheoryForLesson(lesson.id).then((loaded) => {
      if (!cancelled) setTheory(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [lesson.id]);

  const idx = OIE_LESSONS.findIndex((l) => l.id === lesson.id);
  const prev = idx > 0 ? OIE_LESSONS[idx - 1] : null;
  const next = idx >= 0 && idx < OIE_LESSONS.length - 1 ? OIE_LESSONS[idx + 1] : null;

  const jumpToSection = (sectionId: string) => {
    const el = document.getElementById(`oie-sec-${lesson.id}-${sectionId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderBlock = (block: OieTheoryBlock, key: number) => {
    switch (block.kind) {
      case 'paragraph':
        return (
          <p key={key} className="text-secondary m-0 leading-relaxed">
            {block.text}
          </p>
        );
      case 'list': {
        const Tag = block.ordered ? 'ol' : 'ul';
        return (
          <Tag
            key={key}
            className={`m-0 pl-4 flex flex-col gap-1 text-secondary ${
              block.ordered ? 'list-decimal' : 'list-disc'
            }`}
          >
            {block.items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </Tag>
        );
      }
      case 'table':
        return (
          <div
            key={key}
            className="rounded-md border border-subtle overflow-x-auto bg-elevated/30"
          >
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead>
                <tr className="border-b border-subtle bg-elevated/60 text-primary">
                  {block.headers.map((h, i) => (
                    <th key={i} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {block.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-2.5 py-1.5 ${
                          cIdx === 0 ? 'font-code text-primary whitespace-nowrap' : 'text-secondary'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'callout': {
        const st = CALLOUT_STYLE[block.variant];
        return (
          <div
            key={key}
            className="rounded-md border p-2.5 flex flex-col gap-1"
            style={{ borderColor: st.border, backgroundColor: st.bg }}
          >
            <span className="text-[11.5px] font-semibold" style={{ color: st.accent }}>
              {block.title ?? st.defaultTitle}
            </span>
            <p className="text-[12px] text-primary m-0">{block.text}</p>
          </div>
        );
      }
      case 'code': {
        const hasMain = /\bint\s+main\s*\(/.test(block.code);
        return (
          <div
            key={key}
            className="rounded-md border border-subtle bg-elevated/40 overflow-hidden flex flex-col"
          >
            {(block.title || hasMain) && (
              <div className="px-2.5 py-1.5 border-b border-subtle bg-elevated/60 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-primary">
                  <CodeIcon className="w-3.5 h-3.5 text-secondary" />
                  <span>{block.title ?? 'Ejemplo C++'}</span>
                </span>
                {hasMain && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveOieExercise(null);
                      loadOieLesson({
                        id: lesson.id,
                        code: block.code,
                        stdin: block.stdin ?? '',
                      });
                    }}
                    className="h-6 px-2 rounded bg-control hover:bg-hover border border-subtle text-[11px] font-semibold text-primary inline-flex items-center gap-1"
                  >
                    <PlayIcon
                      className="w-2.5 h-2.5 fill-current"
                      style={{ color: 'var(--accent-run)' }}
                    />
                    <span>Probar en el editor</span>
                  </button>
                )}
              </div>
            )}
            <pre className="m-0 p-2.5 font-code text-[12px] leading-snug text-primary overflow-x-auto whitespace-pre">
              {block.code}
            </pre>
            {(block.stdin !== undefined || block.caption) && (
              <div className="px-2.5 py-1.5 border-t border-subtle bg-panel/50 flex flex-col gap-0.5 text-[11px] text-secondary">
                {block.stdin !== undefined && block.stdin.length > 0 && (
                  <div className="font-mono">
                    <span className="text-muted">Entrada: </span>
                    <span className="text-primary">{block.stdin.replace(/\n/g, ' | ')}</span>
                  </div>
                )}
                {block.caption && <span>{block.caption}</span>}
              </div>
            )}
          </div>
        );
      }
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3.5 flex flex-col gap-3 text-[12.5px] leading-relaxed">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-secondary">{OIE_BLOCKS[lesson.block]}</span>
          <span className="px-1.5 py-0.5 rounded bg-elevated border border-subtle font-mono text-[10.5px] text-secondary tabular-nums">
            {lesson.number} / {OIE_LESSONS.length}
          </span>
        </div>
        <h1 className="text-[15px] font-semibold text-primary m-0">{lesson.title}</h1>

        <div className="flex items-center gap-1 p-0.5 rounded-md bg-elevated border border-subtle self-start">
          <button
            type="button"
            onClick={() => setMode('learn')}
            className={`px-2.5 py-1 rounded text-[11.5px] font-semibold ${
              mode === 'learn' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'
            }`}
          >
            Teoría
          </button>
          <button
            type="button"
            onClick={() => setMode('practice')}
            className={`px-2.5 py-1 rounded text-[11.5px] font-semibold ${
              mode === 'practice' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'
            }`}
          >
            Practicar ({exercises.length})
          </button>
        </div>
      </div>

      {mode === 'practice' ? (
        <OiePracticePanel
          lessonId={lesson.id}
          exercises={exercises}
          onOpenVisualizer={onOpenVisualizer}
        />
      ) : (
        <>
          <p className="text-secondary m-0">{theory ? theory.intro : lesson.summary}</p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenVisualizer}
              className="h-8 px-3 rounded-md text-[12px] font-semibold text-white bg-accent-run hover:opacity-90 inline-flex items-center gap-1.5"
            >
              <ActivityIcon className="w-3.5 h-3.5" />
              <span>Ver animación paso a paso</span>
            </button>
            <button
              type="button"
              onClick={() => { setActiveOieExercise(null); onResetCode(); }}
              className="h-8 px-2.5 rounded-md text-[12px] font-medium bg-elevated border border-subtle hover:border-active text-primary inline-flex items-center gap-1.5"
            >
              <RotateCcwIcon className="w-3.5 h-3.5" />
              <span>Restaurar ejemplo</span>
            </button>
          </div>

          {theory ? (
            <>
              <nav
                aria-label="Índice del tema"
                className="rounded-md border border-subtle bg-elevated/30 p-2 flex flex-wrap gap-1.5"
              >
                {theory.sections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => jumpToSection(sec.id)}
                    className="px-2 py-0.5 rounded bg-elevated border border-subtle hover:border-active text-[11px] font-medium text-secondary hover:text-primary"
                  >
                    {sec.title}
                  </button>
                ))}
              </nav>

              <div className="flex flex-col gap-4">
                {theory.sections.map((sec) => (
                  <section
                    key={sec.id}
                    id={`oie-sec-${lesson.id}-${sec.id}`}
                    className="flex flex-col gap-2 pt-1"
                  >
                    <h2 className="text-[13px] font-semibold text-primary m-0 pb-1 border-b border-subtle">
                      {sec.title}
                    </h2>
                    {sec.blocks.map((b, bIdx) => renderBlock(b, bIdx))}
                  </section>
                ))}
              </div>
            </>
          ) : (
            <section className="flex flex-col gap-1.5">
              <h2 className="text-[12px] font-semibold text-primary m-0">
                Sintaxis clave de este tema
              </h2>
              <div className="rounded-md border border-subtle overflow-hidden divide-y divide-subtle bg-elevated/30">
                {lesson.syntax.map((row) => (
                  <div key={row.code} className="px-2.5 py-2 flex flex-col gap-0.5">
                    <code className="font-code text-[12px] text-primary break-all">{row.code}</code>
                    <span className="text-[11.5px] text-secondary">{row.meaning}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {quickChecks.length > 0 && (
            <section className="flex flex-col gap-2.5 pt-2 border-t border-subtle">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-primary m-0">
                  Comprueba lo aprendido: ¿Qué imprime esto?
                </h2>
                <span className="text-[11px] font-mono text-muted">
                  {quickChecks.length} preguntas
                </span>
              </div>

              {quickChecks.map((qc, qIdx) => {
                const picked = answers[qc.id];
                const answered = picked !== undefined;
                const isCorrect = picked === qc.correctIndex;
                return (
                  <div
                    key={qc.id}
                    className="rounded-md border border-subtle bg-elevated/30 p-3 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-primary">
                        {qIdx + 1}. {qc.question}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveOieExercise(null);
                          loadOieLesson({ id: lesson.id, code: qc.code, stdin: '' });
                          onOpenVisualizer();
                        }}
                        className="h-6 px-2 rounded bg-panel border border-subtle hover:border-active text-[11px] font-medium text-secondary hover:text-primary shrink-0"
                      >
                        Ver en visualizador
                      </button>
                    </div>

                    <pre className="m-0 p-2 rounded bg-panel border border-subtle font-code text-[11.5px] leading-snug text-primary overflow-x-auto whitespace-pre">
                      {qc.code}
                    </pre>

                    <div className="grid grid-cols-2 gap-1.5">
                      {qc.options.map((opt, optIdx) => {
                        let border = 'var(--border-subtle)';
                        let bg = 'var(--bg-panel)';
                        let color = 'var(--text-primary)';
                        if (answered) {
                          if (optIdx === qc.correctIndex) {
                            border = 'var(--accent-run)';
                            bg = 'rgba(44, 187, 93, 0.12)';
                            color = 'var(--accent-run)';
                          } else if (optIdx === picked) {
                            border = 'var(--accent-danger)';
                            bg = 'rgba(239, 71, 67, 0.12)';
                            color = 'var(--accent-danger)';
                          }
                        }
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => {
                              setAnswers((prevAns) => ({ ...prevAns, [qc.id]: optIdx }));
                              const ok = optIdx === qc.correctIndex;
                              window.dispatchEvent(
                                new CustomEvent<OieVerdictDetail>(OIE_VERDICT_EVENT, {
                                  detail: {
                                    kind: ok ? 'quiz_ok' : 'quiz_wrong',
                                    title: ok ? 'Respuesta correcta' : 'Casi — revisa la traza',
                                    detail: qc.explanation,
                                  },
                                })
                              );
                            }}
                            style={{ borderColor: border, backgroundColor: bg, color }}
                            className="px-2.5 py-1.5 rounded border font-code text-[11.5px] font-medium text-left hover:border-active"
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    {answered && (
                      <div
                        className="rounded px-2.5 py-1.5 text-[11.5px] border"
                        style={{
                          borderColor: isCorrect ? 'var(--accent-run)' : 'var(--accent-danger)',
                          backgroundColor: isCorrect
                            ? 'rgba(44, 187, 93, 0.08)'
                            : 'rgba(239, 71, 67, 0.08)',
                        }}
                      >
                        <strong
                          className="mr-1"
                          style={{
                            color: isCorrect ? 'var(--accent-run)' : 'var(--accent-danger)',
                          }}
                        >
                          {isCorrect ? 'Correcto:' : 'Revisa esto:'}
                        </strong>
                        <span className="text-primary">{qc.explanation}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          <section className="rounded-md border border-subtle bg-elevated/40 p-2.5 flex flex-col gap-1">
            <div
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--accent-primary)' }}
            >
              <ActivityIcon className="w-3.5 h-3.5" />
              <span>Qué observar en la animación</span>
            </div>
            <p className="text-[12px] text-primary m-0">{lesson.watchTip}</p>
          </section>

          <section
            className="rounded-md border p-2.5 flex flex-col gap-1"
            style={{
              borderColor: 'rgba(239, 71, 67, 0.35)',
              backgroundColor: 'rgba(239, 71, 67, 0.06)',
            }}
          >
            <div
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--accent-danger)' }}
            >
              <AlertTriangleIcon className="w-3.5 h-3.5" />
              <span>Error típico que debes evitar</span>
            </div>
            <p className="text-[12px] text-primary m-0">{lesson.commonMistake}</p>
          </section>

          <section
            className="rounded-md border p-2.5 flex flex-col gap-1"
            style={{
              borderColor: 'rgba(255, 161, 22, 0.35)',
              backgroundColor: 'rgba(255, 161, 22, 0.06)',
            }}
          >
            <div
              className="flex items-center gap-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--accent-warn)' }}
            >
              <TargetIcon className="w-3.5 h-3.5" />
              <span>Mini-reto en el editor</span>
            </div>
            <p className="text-[12px] text-primary m-0">{lesson.challenge}</p>
          </section>

          {exercises.length > 0 && (
            <button
              type="button"
              onClick={() => setMode('practice')}
              className="h-8 px-3 rounded-md text-[12px] font-semibold bg-elevated border border-subtle hover:border-active text-primary inline-flex items-center justify-center gap-1.5 self-start"
            >
              <TargetIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-run)' }} />
              <span>Practicar ({exercises.length} ejercicios)</span>
            </button>
          )}
        </>
      )}

      <div className="mt-auto pt-2 border-t border-subtle flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={!prev}
          onClick={() => prev && onSelectLesson(prev)}
          className="h-7 px-2.5 rounded bg-elevated border border-subtle hover:border-active text-[11.5px] font-medium text-primary disabled:opacity-35 inline-flex items-center gap-1"
        >
          <ChevronLeftIcon className="w-3.5 h-3.5" />
          <span className="truncate max-w-[140px]">{prev ? prev.shortTitle : 'Inicio'}</span>
        </button>
        <button
          type="button"
          disabled={!next}
          onClick={() => next && onSelectLesson(next)}
          className="h-7 px-2.5 rounded bg-elevated border border-subtle hover:border-active text-[11.5px] font-medium text-primary disabled:opacity-35 inline-flex items-center gap-1"
        >
          <span className="truncate max-w-[140px]">{next ? next.shortTitle : 'Fin del curso'}</span>
          <ChevronRightIcon className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});
