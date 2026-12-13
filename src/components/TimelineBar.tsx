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
  RotateCcwIcon,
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

  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const thumbWrapRef = useRef<HTMLDivElement | null>(null);
  const stepCounterRef = useRef<HTMLSpanElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement | null>(null);
  const fwdBtnRef = useRef<HTMLButtonElement | null>(null);
  const stepOverBtnRef = useRef<HTMLButtonElement | null>(null);
  const scrubRafRef = useRef<number | null>(null);
  const latestScrubXRef = useRef<number | null>(null);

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

  // Imperatively drive playhead transform, step counter & button states with ZERO React re-renders
  useEffect(() => {
    const syncUi = (idx: number, total: number) => {
      const maxIdx = Math.max(0, total - 1);
      const ratio = maxIdx > 0 ? Math.max(0, Math.min(1, idx / maxIdx)) : 0;
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (thumbWrapRef.current) {
        thumbWrapRef.current.style.transform = `translateX(${ratio * 100}%)`;
      }
      if (stepCounterRef.current) {
        stepCounterRef.current.textContent =
          total > 0 ? t(locale, 'narration.stepCounter', { current: idx + 1, total }) : '0 / 0';
      }
      if (backBtnRef.current) {
        backBtnRef.current.disabled = total === 0 || idx <= 0;
      }
      if (fwdBtnRef.current) {
        fwdBtnRef.current.disabled = total === 0 || idx >= maxIdx;
      }
      if (stepOverBtnRef.current) {
        stepOverBtnRef.current.disabled = total === 0 || idx >= maxIdx;
      }
    };

    const st0 = useWorkbenchStore.getState();
    syncUi(st0.stepIndex, st0.trace?.steps.length ?? 0);

    let prevIdx = st0.stepIndex;
    let prevTotal = st0.trace?.steps.length ?? 0;

    return useWorkbenchStore.subscribe((st) => {
      const curTotal = st.trace?.steps.length ?? 0;
      if (st.stepIndex === prevIdx && curTotal === prevTotal) return;
      prevIdx = st.stepIndex;
      prevTotal = curTotal;
      syncUi(st.stepIndex, curTotal);
    });
  }, [trace, locale]);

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
    <footer className="sm:h-10 shrink-0 bg-canvas px-2.5 pb-1 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1 sm:gap-3 select-none">
      {/* Left: Transport strip */}
      <div className="flex items-center gap-0.5 bg-panel border border-subtle rounded-md px-1 h-8 shrink-0">
        <button
          type="button"
          onClick={() => setStepIndex(0)}
          disabled={totalSteps === 0}
          title={t(locale, 'timeline.reset')}
          className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30"
        >
          <RotateCcwIcon className="w-3.5 h-3.5" />
        </button>

        <button
          ref={backBtnRef}
          type="button"
          onClick={stepBackward}
          title={t(locale, 'timeline.stepBack')}
          className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30"
        >
          <ChevronLeftIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={togglePlay}
          disabled={totalSteps <= 1}
          title={isPlaying ? t(locale, 'timeline.pauseTip') : t(locale, 'timeline.playTip')}
          className="mx-0.5 h-6 px-2.5 inline-flex items-center gap-1 rounded text-[11.5px] font-medium bg-elevated hover:bg-control text-primary disabled:opacity-30"
          style={isPlaying ? { color: 'var(--accent-warn)' } : { color: 'var(--accent-run)' }}
        >
          {isPlaying ? (
            <PauseIcon className="w-3 h-3" />
          ) : (
            <PlayIcon className="w-3 h-3 fill-current" />
          )}
          <span>{isPlaying ? t(locale, 'timeline.pause') : t(locale, 'timeline.play')}</span>
        </button>

        <button
          ref={fwdBtnRef}
          type="button"
          onClick={stepForward}
          title={t(locale, 'timeline.stepForward')}
          className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-30"
        >
          <ChevronRightIcon className="w-3.5 h-3.5" />
        </button>

        <span className="h-3.5 w-px bg-subtle mx-0.5" aria-hidden="true" />

        <button
          ref={stepOverBtnRef}
          type="button"
          onClick={stepOver}
          title={t(locale, 'timeline.stepOverTip')}
          className="h-6 px-1.5 inline-flex items-center gap-1 rounded text-[11px] font-medium text-secondary hover:text-primary hover:bg-hover disabled:opacity-30"
        >
          <SkipForwardIcon className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t(locale, 'timeline.stepOver')}</span>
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
          <span className="hidden md:inline">{t(locale, 'timeline.breakpoint')}</span>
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
            <span className="hidden lg:inline">{t(locale, 'timeline.condBreakpoint')}</span>
          </button>

          {condOpen && (
            <form
              onSubmit={(e) => void handleRunCondition(e)}
                className="absolute right-0 sm:right-auto sm:left-0 bottom-8 z-40 w-72 max-sm:w-[min(14rem,65vw)] bg-elevated border border-active rounded-md p-2 flex items-center gap-1.5"
            >
              <input
                type="text"
                autoFocus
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
      <div className="flex-1 min-w-[120px] h-8 bg-panel border border-subtle rounded-md px-3 flex items-center gap-3">
        <span
          ref={stepCounterRef}
          className="text-[11px] font-mono text-secondary tabular-nums shrink-0 min-w-[70px]"
        />
        <div
          ref={trackRef}
          onMouseDown={handleTrackMouseDown}
          className="relative flex-1 h-5 flex items-center cursor-pointer"
        >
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
            <div
              ref={fillRef}
              className="w-full h-full rounded-full origin-left pointer-events-none"
              style={{ transform: 'scaleX(0)', backgroundColor: 'var(--accent-run)' }}
            />
            <div
              ref={thumbWrapRef}
              className="absolute inset-0 pointer-events-none"
              style={{ transform: 'translateX(0%)' }}
            >
              <div className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-primary border border-panel pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      {/* Right: Speed selector */}
      <div className="flex items-center bg-panel border border-subtle rounded-md p-0.5 h-8 shrink-0">
        {SPEEDS.map((sp) => (
          <button
            key={sp}
            type="button"
            onClick={() => setPlaySpeed(sp)}
            className={`h-6 px-2 font-mono text-[11px] tabular-nums rounded-sm ${
              playSpeed === sp
                ? 'bg-control text-primary font-semibold'
                : 'text-secondary hover:text-primary'
            }`}
          >
            {sp}x
          </button>
        ))}
      </div>
    </footer>
  );
});
