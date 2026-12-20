import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { getStepMilestone } from '../types/traceHelpers';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FastForwardIcon,
  PauseIcon,
  PlayIcon,
  SkipForwardIcon,
  ZapIcon,
} from './Icons';

const SPEEDS = [0.5, 1, 2, 4] as const;

export const TimelineBar = React.memo(function TimelineBar() {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isPlaying = useWorkbenchStore((s) => s.isPlaying);
  const playSpeed = useWorkbenchStore((s) => s.playSpeed);
  const hasBreakpoints = useWorkbenchStore((s) => s.breakpoints.length > 0);
  const conditionalBreakpoint = useWorkbenchStore((s) => s.conditionalBreakpoint);

  const setStepIndex = useWorkbenchStore((s) => s.setStepIndex);
  const stepBackward = useWorkbenchStore((s) => s.stepBackward);
  const stepForward = useWorkbenchStore((s) => s.stepForward);
  const togglePlay = useWorkbenchStore((s) => s.togglePlay);
  const stepOver = useWorkbenchStore((s) => s.stepOver);
  const jumpToNextBreakpoint = useWorkbenchStore((s) => s.jumpToNextBreakpoint);
  const jumpToCondition = useWorkbenchStore((s) => s.jumpToCondition);
  const setConditionalBreakpoint = useWorkbenchStore((s) => s.setConditionalBreakpoint);
  const setPlaySpeed = useWorkbenchStore((s) => s.setPlaySpeed);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [condOpen, setCondOpen] = useState(false);
  const condWrapRef = useRef<HTMLDivElement | null>(null);

  const stepIndex = useWorkbenchStore(s => s.stepIndex);
  const totalSteps = trace?.steps.length ?? 0;
  const maxIndex = Math.max(0, totalSteps - 1);

  useEffect(() => {
    if (!condOpen) return;
    const onDown = (e: MouseEvent) => {
      if (condWrapRef.current && !condWrapRef.current.contains(e.target as Node)) {
        setCondOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCondOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [condOpen]);

  const position = maxIndex ? stepIndex / maxIndex : 0;
  const counter = totalSteps
    ? t(locale, 'narration.stepCounter', { current: stepIndex + 1, total: totalSteps })
    : '0 / 0';

  const milestonePaths = useMemo(() => {
    if (!trace || trace.steps.length <= 1) return null;
    const maxIdx = trace.steps.length - 1;
    const callPts: string[] = [];
    const retPts: string[] = [];
    const outPts: string[] = [];
    const stride = trace.steps.length > 400 ? Math.ceil(trace.steps.length / 200) : 1;
    for (let i = 0; i < trace.steps.length; i += stride) {
      const m = getStepMilestone(trace, i);
      if (!m) continue;
      const x = ((i / maxIdx) * 1000).toFixed(1);
      const seg = `M${x},0V9`;
      if (m === 'call') callPts.push(seg);
      else if (m === 'return') retPts.push(seg);
      else outPts.push(seg);
    }
    if (!callPts.length && !retPts.length && !outPts.length) return null;
    return { call: callPts.join(''), ret: retPts.join(''), out: outPts.join('') };
  }, [trace]);

  const handleRunCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    const hit = await jumpToCondition(conditionalBreakpoint);
    if (hit !== null) {
      showToast(t(locale, 'timeline.condBpHit', { step: hit + 1 }), 'info');
      setCondOpen(false);
    } else {
      showToast(t(locale, 'timeline.condBpMiss'), 'warn');
    }
  };

  return (
    <footer className="sm:h-11 shrink-0 bg-canvas px-2.5 pb-1 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1 sm:gap-2 select-none">
      {/* Left: Transport strip */}
      <div
        role="group"
        aria-label={t(locale, 'timeline.transport')}
        className="flex items-center gap-0.5 bg-panel border border-subtle rounded-md px-1 h-9 sm:h-8 shrink-0 max-w-full overflow-x-auto no-scrollbar"
      >
        <button
          type="button"
          onClick={() => setStepIndex(0)}
          disabled={!stepIndex}
          title={t(locale, 'timeline.reset')}
          aria-label={t(locale, 'timeline.reset')}
          className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30 shrink-0"
        >
          <SkipForwardIcon className="w-3.5 h-3.5 rotate-180" />
        </button>

        <button
          disabled={!stepIndex}
          type="button"
          onClick={stepBackward}
          title={t(locale, 'timeline.stepBack')}
          aria-label={t(locale, 'timeline.stepBack')}
          className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30 shrink-0"
        >
          <ChevronLeftIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={togglePlay}
          disabled={totalSteps <= 1}
          title={isPlaying ? t(locale, 'timeline.pauseTip') : t(locale, 'timeline.playTip')}
          aria-label={isPlaying ? t(locale, 'timeline.pause') : t(locale, 'timeline.play')}
          className="mx-0.5 h-7 sm:h-6 px-1.5 sm:px-2.5 inline-flex items-center gap-1 rounded text-[11.5px] font-medium bg-elevated hover:bg-control text-primary disabled:opacity-30 shrink-0"
          style={isPlaying ? { color: 'var(--accent-warn)' } : { color: 'var(--accent-run)' }}
        >
          {isPlaying ? (
            <PauseIcon className="w-3 h-3" />
          ) : (
            <PlayIcon className="w-3 h-3 fill-current" />
          )}
          <span className="max-sm:sr-only">{isPlaying ? t(locale, 'timeline.pause') : t(locale, 'timeline.play')}</span>
        </button>

        <button
          disabled={stepIndex >= maxIndex}
          type="button"
          onClick={stepForward}
          title={t(locale, 'timeline.stepForward')}
          aria-label={t(locale, 'timeline.stepForward')}
          className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30 shrink-0"
        >
          <ChevronRightIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={stepIndex >= maxIndex}
          onClick={() => setStepIndex(maxIndex)}
          title={t(locale, 'timeline.last')}
          aria-label={t(locale, 'timeline.last')}
          className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30 shrink-0"
        >
          <SkipForwardIcon className="w-3.5 h-3.5" />
        </button>
        <span className="h-3.5 w-px bg-subtle mx-0.5" aria-hidden="true" />

        <button
          disabled={stepIndex >= maxIndex}
          type="button"
          onClick={stepOver}
          title={t(locale, 'timeline.stepOverTip')}
          className="h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium text-secondary hover:text-primary hover:bg-hover disabled:opacity-30"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M2 9a6 6 0 0 1 12 0m-4-3 4 3 1-5" /><circle cx="8" cy="12" r="1" />
          </svg>
          <span className="hidden xl:inline">{t(locale, 'timeline.stepOver')}</span>
        </button>

        <button
          type="button"
          onClick={jumpToNextBreakpoint}
          disabled={!hasBreakpoints || totalSteps === 0}
          title={t(locale, 'timeline.breakpointTip')}
          className="h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium hover:bg-hover disabled:opacity-30"
          style={{ color: 'var(--accent-danger)' }}
        >
          <FastForwardIcon className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">{t(locale, 'timeline.breakpoint')}</span>
        </button>

        <div ref={condWrapRef} className="relative">
          <button
            type="button"
            disabled={totalSteps === 0}
            onClick={() => setCondOpen((o) => !o)}
            title={t(locale, 'timeline.condBpPlaceholder')}
            className={`h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium disabled:opacity-30 ${
              condOpen || conditionalBreakpoint
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            <ZapIcon className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{t(locale, 'timeline.condBreakpoint')}</span>
          </button>

          {condOpen && (
            <form
              onSubmit={(e) => void handleRunCondition(e)}
                className="absolute right-0 md:right-auto md:left-0 bottom-8 z-40 w-72 max-sm:w-[min(14rem,65vw)] bg-elevated border border-active rounded-md p-2 flex items-center gap-1.5"
            >
              <input
                type="text"
                autoFocus
                aria-label={t(locale, 'timeline.condBpPlaceholder')}
                value={conditionalBreakpoint}
                onChange={(e) => setConditionalBreakpoint(e.target.value)}
                placeholder={t(locale, 'timeline.condBpPlaceholder')}
                className="flex-1 min-w-0 h-7 px-2 bg-panel border border-subtle focus:border-active rounded font-mono text-[11px] text-primary outline-none"
              />
              <button
                type="submit"
                disabled={!conditionalBreakpoint.trim()}
                className="h-7 px-2.5 rounded bg-accent-run text-white text-[11px] font-semibold disabled:opacity-40"
              >
                →
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Center: Scrubber bar */}
      <div className="order-last sm:order-none basis-full sm:basis-auto sm:flex-1 min-w-[160px] h-8 bg-panel border border-subtle rounded-md px-3 flex items-center gap-3">
        <span data-step-counter className="text-xs font-mono text-primary tabular-nums shrink-0">
          {counter}
        </span>
        <div className="relative flex-1 h-6 flex items-center min-w-[60px]">
          <div className="w-full h-[3px] bg-control rounded-full relative overflow-visible">
            {milestonePaths && (
              <svg
                viewBox="0 0 1000 9"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="absolute left-0 -top-[3px] w-full h-[9px] opacity-60 pointer-events-none"
              >
                {milestonePaths.call && (
                  <path d={milestonePaths.call} stroke="#0a84ff" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                )}
                {milestonePaths.ret && (
                  <path d={milestonePaths.ret} stroke="#ffa116" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                )}
                {milestonePaths.out && (
                  <path d={milestonePaths.out} stroke="#2cbb5d" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                )}
              </svg>
            )}
            <div className="h-full origin-left bg-accent-primary" style={{ transform: 'scaleX(' + position + ')' }} />
          </div>
          <input
            type="range"
            aria-label={t(locale, 'timeline.seek')}
            aria-valuetext={counter}
            min={1}
            max={maxIndex + 1}
            value={stepIndex + 1}
            disabled={!maxIndex}
            onChange={event => setStepIndex(event.currentTarget.valueAsNumber - 1)}
            onKeyDown={event => {
              if (event.key === ' ') {
                event.preventDefault();
                togglePlay();
              }
            }}
            className="vm-scrubber absolute inset-0 w-full h-full cursor-pointer"
          />
        </div>
      </div>

      {/* Right: Speed selector */}
      <select aria-label={t(locale, 'timeline.speed')} value={playSpeed}
        onChange={e => setPlaySpeed(Number(e.target.value))}
        className="h-8 px-1 text-xs tabular-nums rounded-md border border-subtle bg-panel text-primary cursor-pointer">
        {SPEEDS.map(speed => <option key={speed} value={speed}>{speed}×</option>)}
      </select>
    </footer>
  );
});
