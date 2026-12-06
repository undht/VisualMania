import React, { useMemo, useRef } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FastForwardIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SkipForwardIcon,
} from './Icons';

const SPEEDS = [0.5, 1, 2, 4] as const;

export const TimelineBar = React.memo(function TimelineBar() {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const isPlaying = useWorkbenchStore((s) => s.isPlaying);
  const playSpeed = useWorkbenchStore((s) => s.playSpeed);
  const hasBreakpoints = useWorkbenchStore((s) => s.breakpoints.length > 0);

  const setStepIndex = useWorkbenchStore((s) => s.setStepIndex);
  const stepBackward = useWorkbenchStore((s) => s.stepBackward);
  const stepForward = useWorkbenchStore((s) => s.stepForward);
  const togglePlay = useWorkbenchStore((s) => s.togglePlay);
  const stepOver = useWorkbenchStore((s) => s.stepOver);
  const jumpToNextBreakpoint = useWorkbenchStore((s) => s.jumpToNextBreakpoint);
  const setPlaySpeed = useWorkbenchStore((s) => s.setPlaySpeed);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const scrubRafRef = useRef<number | null>(null);
  const latestScrubXRef = useRef<number | null>(null);
  const totalSteps = trace?.steps.length ?? 0;
  const maxIndex = Math.max(0, totalSteps - 1);
  const progressPct = maxIndex > 0 ? (stepIndex / maxIndex) * 100 : 0;

  const milestoneTicks = useMemo(() => {
    if (!trace || trace.steps.length <= 1) return [];
    const maxIdx = trace.steps.length - 1;
    const ticks: Array<{ idx: number; pct: number; color: string }> = [];
    // Cap rendered ticks to prevent DOM bloat on huge traces
    const stride = trace.steps.length > 400 ? Math.ceil(trace.steps.length / 200) : 1;
    for (let i = 0; i < trace.steps.length; i += stride) {
      const m = trace.steps[i].milestone;
      if (!m) continue;
      ticks.push({
        idx: i,
        pct: (i / maxIdx) * 100,
        color: m === 'call' ? '#3B82F6' : m === 'return' ? '#EAB308' : '#22C55E',
      });
    }
    return ticks;
  }, [trace]);

  const scrubFromPointer = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || maxIndex <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setStepIndex(Math.round(ratio * maxIndex));
  };

  const handleTrackMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    scrubFromPointer(e.clientX);

    const flushScrub = () => {
      scrubRafRef.current = null;
      if (latestScrubXRef.current !== null) {
        scrubFromPointer(latestScrubXRef.current);
      }
    };

    const onMove = (me: MouseEvent) => {
      latestScrubXRef.current = me.clientX;
      if (scrubRafRef.current === null) {
        scrubRafRef.current = requestAnimationFrame(flushScrub);
      }
    };

    const onUp = () => {
      if (scrubRafRef.current !== null) {
        cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = null;
      }
      latestScrubXRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <footer className="h-12 shrink-0 bg-elevated border-t border-subtle px-3 flex items-center justify-between gap-4 select-none">
      {/* Left: Transport controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setStepIndex(0)}
          disabled={totalSteps === 0}
          title={t(locale, 'timeline.reset')}
          className="h-7 w-7 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary disabled:opacity-35 transition-colors duration-100"
        >
          <RotateCcwIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={stepBackward}
          disabled={stepIndex <= 0}
          title={t(locale, 'timeline.stepBack')}
          className="h-7 w-7 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary disabled:opacity-35 transition-colors duration-100"
        >
          <ChevronLeftIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={togglePlay}
          disabled={totalSteps <= 1}
          title={isPlaying ? t(locale, 'timeline.pause') : t(locale, 'timeline.play')}
          className="h-7 px-3 inline-flex items-center gap-1.5 rounded text-xs font-semibold text-white disabled:opacity-35 transition-opacity duration-100 hover:opacity-90"
          style={{ backgroundColor: '#3B82F6' }}
        >
          {isPlaying ? (
            <PauseIcon className="w-3.5 h-3.5" />
          ) : (
            <PlayIcon className="w-3.5 h-3.5 fill-current" />
          )}
          <span>{isPlaying ? t(locale, 'timeline.pause') : t(locale, 'timeline.play')}</span>
        </button>

        <button
          type="button"
          onClick={stepForward}
          disabled={stepIndex >= maxIndex}
          title={t(locale, 'timeline.stepForward')}
          className="h-7 w-7 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary disabled:opacity-35 transition-colors duration-100"
        >
          <ChevronRightIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={stepOver}
          disabled={stepIndex >= maxIndex}
          title={t(locale, 'timeline.stepOverTip')}
          className="h-7 px-2 inline-flex items-center gap-1 rounded border border-subtle hover:border-active bg-panel text-[11px] font-medium text-secondary hover:text-primary disabled:opacity-35 transition-colors duration-100"
        >
          <SkipForwardIcon className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t(locale, 'timeline.stepOver')}</span>
        </button>

        <button
          type="button"
          onClick={jumpToNextBreakpoint}
          disabled={!hasBreakpoints || totalSteps === 0}
          title={t(locale, 'timeline.breakpointTip')}
          className="h-7 px-2 inline-flex items-center gap-1 rounded border border-subtle hover:border-active bg-panel text-[11px] font-medium disabled:opacity-35 transition-colors duration-100"
          style={{ color: '#F67070' }}
        >
          <FastForwardIcon className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t(locale, 'timeline.breakpoint')}</span>
        </button>
      </div>

      {/* Center: 3px DAW scrubber track with subtle vertical milestone ticks */}
      <div className="flex-1 min-w-[120px] flex items-center gap-3">
        <div
          ref={trackRef}
          onMouseDown={handleTrackMouseDown}
          className="relative flex-1 h-6 flex items-center cursor-pointer group"
        >
          <div className="w-full h-[3px] bg-subtle relative overflow-visible">
            {/* Milestone ticks */}
            {milestoneTicks.map((tick) => (
              <span
                key={tick.idx}
                style={{ left: `${tick.pct}%`, backgroundColor: tick.color }}
                className="absolute -top-[3px] w-px h-[9px] opacity-60 pointer-events-none"
              />
            ))}
            {/* Active fill */}
            <div
              className="h-full pointer-events-none"
              style={{ width: `${progressPct}%`, backgroundColor: '#3B82F6' }}
            />
            {/* Playhead thumb */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-sm border border-panel pointer-events-none"
              style={{ left: `${progressPct}%`, backgroundColor: '#3B82F6' }}
            />
          </div>
        </div>

        <span className="hidden lg:inline-flex items-center gap-1 text-[10px] font-mono text-muted shrink-0">
          <kbd className="px-1 py-0.5 border border-subtle bg-panel rounded-sm">←</kbd>
          <kbd className="px-1 py-0.5 border border-subtle bg-panel rounded-sm">→</kbd>
          <kbd className="px-1 py-0.5 border border-subtle bg-panel rounded-sm">Space</kbd>
        </span>
      </div>

      {/* Right: Speed selector */}
      <div className="flex items-center gap-1 shrink-0">
        <span className="text-[11px] text-secondary mr-1 hidden sm:inline">
          {t(locale, 'timeline.speed')}
        </span>
        {SPEEDS.map((sp) => (
          <button
            key={sp}
            type="button"
            onClick={() => setPlaySpeed(sp)}
            className={`h-6 px-1.5 font-mono text-[11px] tabular-nums rounded border transition-colors duration-100 ${
              playSpeed === sp
                ? 'bg-accent-primary border-accent-primary text-white font-semibold'
                : 'bg-panel border-subtle text-secondary hover:text-primary hover:border-active'
            }`}
          >
            {sp}x
          </button>
        ))}
      </div>
    </footer>
  );
});
