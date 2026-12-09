import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIcon, AlertTriangleIcon, ChevronLeftIcon,
  ChevronRightIcon, RotateCcwIcon, TargetIcon,
} from '../components/Icons';
import { OIE_BLOCKS, OIE_LESSONS, type OieLesson } from './oieCurriculum';
import { getExercisesForLesson } from './oieExercises';
import { OiePracticePanel } from './OiePracticePanel';

interface Props {
  lesson: OieLesson;
  onSelectLesson: (lesson: OieLesson) => void;
  onResetCode: () => void;
  onOpenVisualizer: () => void;
}

export const OieLessonPanel = React.memo(function OieLessonPanel({
  lesson, onSelectLesson, onResetCode, onOpenVisualizer,
}: Props) {
  const [mode, setMode] = useState<'learn' | 'practice'>('learn');
  useEffect(() => { setMode('learn'); }, [lesson.id]);

  const exercises = useMemo(() => getExercisesForLesson(lesson.id), [lesson.id]);
  const idx = OIE_LESSONS.findIndex((l) => l.id === lesson.id);
  const prev = idx > 0 ? OIE_LESSONS[idx - 1] : null;
  const next = idx >= 0 && idx < OIE_LESSONS.length - 1 ? OIE_LESSONS[idx + 1] : null;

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
          <button type="button" onClick={() => setMode('learn')}
            className={`px-2.5 py-1 rounded text-[11.5px] font-semibold ${mode === 'learn' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'}`}>
            📖 Aprender
          </button>
          <button type="button" onClick={() => setMode('practice')}
            className={`px-2.5 py-1 rounded text-[11.5px] font-semibold ${mode === 'practice' ? 'bg-control text-primary' : 'text-secondary hover:text-primary'}`}>
            🏆 Practicar ({exercises.length})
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
          <p className="text-secondary m-0">{lesson.summary}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onOpenVisualizer}
              className="h-8 px-3 rounded-md text-[12px] font-semibold text-white bg-accent-run hover:opacity-90 inline-flex items-center gap-1.5">
              <ActivityIcon className="w-3.5 h-3.5" />
              <span>Ver animación paso a paso</span>
            </button>
            <button type="button" onClick={onResetCode}
              className="h-8 px-2.5 rounded-md text-[12px] font-medium bg-elevated border border-subtle hover:border-active text-primary inline-flex items-center gap-1.5">
              <RotateCcwIcon className="w-3.5 h-3.5" />
              <span>Restaurar ejemplo</span>
            </button>
          </div>

          <section className="flex flex-col gap-1.5">
            <h2 className="text-[12px] font-semibold text-primary m-0">Sintaxis clave de este tema</h2>
            <div className="rounded-md border border-subtle overflow-hidden divide-y divide-subtle bg-elevated/30">
              {lesson.syntax.map((row) => (
                <div key={row.code} className="px-2.5 py-2 flex flex-col gap-0.5">
                  <code className="font-code text-[12px] text-primary break-all">{row.code}</code>
                  <span className="text-[11.5px] text-secondary">{row.meaning}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-subtle bg-elevated/40 p-2.5 flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--accent-primary)' }}>
              <ActivityIcon className="w-3.5 h-3.5" /><span>Qué observar en la animación</span>
            </div>
            <p className="text-[12px] text-primary m-0">{lesson.watchTip}</p>
          </section>

          <section className="rounded-md border p-2.5 flex flex-col gap-1"
            style={{ borderColor: 'rgba(239, 71, 67, 0.35)', backgroundColor: 'rgba(239, 71, 67, 0.06)' }}>
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--accent-danger)' }}>
              <AlertTriangleIcon className="w-3.5 h-3.5" /><span>Error típico que debes evitar</span>
            </div>
            <p className="text-[12px] text-primary m-0">{lesson.commonMistake}</p>
          </section>

          <section className="rounded-md border p-2.5 flex flex-col gap-1"
            style={{ borderColor: 'rgba(255, 161, 22, 0.35)', backgroundColor: 'rgba(255, 161, 22, 0.06)' }}>
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--accent-warn)' }}>
              <TargetIcon className="w-3.5 h-3.5" /><span>Mini-reto en el editor</span>
            </div>
            <p className="text-[12px] text-primary m-0">{lesson.challenge}</p>
          </section>
        </>
      )}

      <div className="mt-auto pt-2 border-t border-subtle flex items-center justify-between gap-2">
        <button type="button" disabled={!prev} onClick={() => prev && onSelectLesson(prev)}
          className="h-7 px-2.5 rounded bg-elevated border border-subtle hover:border-active text-[11.5px] font-medium text-primary disabled:opacity-35 inline-flex items-center gap-1">
          <ChevronLeftIcon className="w-3.5 h-3.5" />
          <span className="truncate max-w-[140px]">{prev ? prev.shortTitle : 'Inicio'}</span>
        </button>
        <button type="button" disabled={!next} onClick={() => next && onSelectLesson(next)}
          className="h-7 px-2.5 rounded bg-elevated border border-subtle hover:border-active text-[11.5px] font-medium text-primary disabled:opacity-35 inline-flex items-center gap-1">
          <span className="truncate max-w-[140px]">{next ? next.shortTitle : 'Fin del curso'}</span>
          <ChevronRightIcon className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});
