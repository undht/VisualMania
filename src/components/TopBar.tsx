import React, { useMemo } from 'react';
import {
  OIE_BLOCKS, OIE_LESSONS, type OieBlockId, getOieLessonById,
} from '../oie/oieCurriculum';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  ChevronLeftIcon, ChevronRightIcon, MoonIcon,
  PlayIcon, StopIcon, SunIcon, TargetIcon,
} from './Icons';

const BLOCKS: OieBlockId[] = ['basics', 'structures', 'techniques'];

export const TopBar = React.memo(function TopBar({ onAfterRun }: { onAfterRun?: () => void }) {
  const theme = useWorkbenchStore((s) => s.theme);
  const presetId = useWorkbenchStore((s) => s.selectedPresetId);
  const predict = useWorkbenchStore((s) => s.predictMode);
  const running = useWorkbenchStore((s) => s.isRunning);
  const stale = useWorkbenchStore((s) => s.isStale && s.trace !== null);
  const loadLesson = useWorkbenchStore((s) => s.loadOieLesson);
  const togglePredict = useWorkbenchStore((s) => s.togglePredictMode);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const stopTrace = useWorkbenchStore((s) => s.stopTrace);

  const cur = useMemo(() => getOieLessonById(presetId), [presetId]);
  const idx = useMemo(() => OIE_LESSONS.findIndex((l) => l.id === cur.id), [cur.id]);
  const go = (d: number) => loadLesson(OIE_LESSONS[(idx + d + OIE_LESSONS.length) % OIE_LESSONS.length]);

  return (
    <header className="min-h-[46px] py-1 shrink-0 bg-canvas px-3 flex flex-wrap items-center justify-between gap-2 select-none">
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="w-5 h-5 rounded flex items-center justify-center font-mono text-[11px] font-bold bg-elevated border border-subtle" style={{ color: 'var(--accent-warn)' }}>V</span>
          <span className="text-[13px] font-semibold text-primary">VisualMania</span>
          <span className="px-1.5 py-0.5 rounded bg-elevated border border-subtle text-[10.5px] font-semibold" style={{ color: 'var(--accent-primary)' }}>OIE Inicial · C++</span>
        </div>
        <span className="h-3.5 w-px bg-subtle hidden sm:inline-block shrink-0" />
        <div className="flex items-center gap-0.5 min-w-0">
          <select aria-label="Tema OIE" value={cur.id}
            onChange={(e) => { const f = OIE_LESSONS.find((l) => l.id === e.target.value); if (f) loadLesson(f); }}
            className="h-7 px-2 text-[12px] font-medium bg-elevated border border-subtle text-primary rounded outline-none max-w-[230px] truncate cursor-pointer">
            {BLOCKS.map((b) => (
              <optgroup key={b} label={OIE_BLOCKS[b]}>
                {OIE_LESSONS.filter((l) => l.block === b).map((l) => (
                  <option key={l.id} value={l.id} className="bg-elevated text-primary">{l.shortTitle}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <button type="button" onClick={() => go(-1)} title="Anterior" className="h-7 w-7 hidden sm:flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"><ChevronLeftIcon className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => go(1)} title="Siguiente" className="h-7 w-7 hidden sm:flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"><ChevronRightIcon className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      <div className="flex items-center bg-elevated border border-subtle rounded-md divide-x divide-subtle overflow-hidden">
        {running ? (
          <button type="button" onClick={stopTrace} className="h-7 px-3.5 inline-flex items-center gap-1.5 text-[12px] font-semibold hover:bg-hover" style={{ color: 'var(--accent-danger)' }}>
            <StopIcon className="w-3 h-3 fill-current" /><span>Detener</span>
          </button>
        ) : (
          <button type="button" onClick={() => { void runTrace(); onAfterRun?.(); }} title="Ejecutar (Ctrl+Enter)" className="h-7 px-3.5 inline-flex items-center gap-1.5 text-[12px] font-semibold hover:bg-hover" style={{ color: 'var(--accent-run)' }}>
            <PlayIcon className="w-3 h-3 fill-current" /><span>Ejecutar</span>
            {stale && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent-warn)' }} />}
          </button>
        )}
        <button type="button" aria-pressed={predict} onClick={togglePredict} title="Modo Predice"
          className={`h-7 px-2.5 text-[12px] font-medium inline-flex items-center gap-1.5 ${predict ? 'bg-control' : 'text-secondary hover:text-primary hover:bg-hover'}`}
          style={predict ? { color: 'var(--accent-warn)' } : undefined}>
          <TargetIcon className="w-3.5 h-3.5" /><span>Predice</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <a href="https://visualmania.visualmania.workers.dev" target="_blank" rel="noopener noreferrer"
          className="h-7 px-2.5 rounded border border-subtle bg-elevated hover:border-active text-[11.5px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1 no-underline">
          <span className="hidden md:inline">VisualMania completo</span><span className="md:hidden">Original</span><span>↗</span>
        </a>
        <button type="button" onClick={toggleTheme} title="Cambiar tema" className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover">
          {theme === 'dark' ? <SunIcon className="w-3.5 h-3.5" /> : <MoonIcon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </header>
  );
});
