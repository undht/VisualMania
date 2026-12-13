import { useEffect, useRef, useState } from 'react';
import { DEFAULT_LIMITS, LIMIT_RANGES } from '../engines/limits';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { TraceZramStats } from '../types/trace';
import { SlidersIcon } from './Icons';

export function LimitSettings({ onDismiss }: { onDismiss?: () => void } = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const limits = useWorkbenchStore((s) => s.limits);
  const strictIntOverflow = useWorkbenchStore((s) => s.strictIntOverflow);
  const save = useWorkbenchStore((s) => s.setLimits);
  const setStrictIntOverflow = useWorkbenchStore((s) => s.setStrictIntOverflow);
  const reclaimBackgroundMemory = useWorkbenchStore((s) => s.reclaimBackgroundMemory);
  const locale = useWorkbenchStore((s) => s.locale);
  const label = (key: string, params?: Record<string, string | number>) =>
    t(locale, 'limits.' + key, params);

  const [values, setValues] = useState({ maxSteps: '', memoryMiB: '' });
  const [strictWrap, setStrictWrap] = useState(strictIntOverflow);
  const [zramStats, setZramStats] = useState<TraceZramStats | null>(null);
  const [freedNotice, setFreedNotice] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
    };
  }, []);

  const refreshZram = () => {
    setZramStats(useWorkbenchStore.getState().trace?.zram?.getStats() ?? null);
  };

  const load = (v: typeof limits, wrap: boolean) => {
    setValues({ maxSteps: String(v.maxSteps), memoryMiB: String(v.memoryMiB) });
    setStrictWrap(wrap);
    setFreedNotice(false);
    refreshZram();
  };

  const controlled = !!onDismiss;
  useEffect(() => {
    if (!controlled) return;
    load(limits, strictIntOverflow);
    dialog.current?.showModal();
  }, [controlled]);

  return (
    <>
      {!controlled && <button
        type="button"
        title={`${label('title')} · ${limits.maxSteps} / ${limits.memoryMiB} MiB`}
        aria-label={`${label('title')} · ${limits.maxSteps} / ${limits.memoryMiB} MiB`}
        className="h-7 px-2 rounded-md text-xs font-medium text-secondary hover:text-primary hover:bg-hover inline-flex items-center gap-1.5 transition-colors duration-100"
        onClick={() => {
          load(limits, strictIntOverflow);
          dialog.current?.showModal();
        }}
      >
        <SlidersIcon className="w-3.5 h-3.5" />
        <span className="hidden xl:inline font-mono text-[11px] tabular-nums">
          {limits.maxSteps >= 1000 ? `${Math.round(limits.maxSteps / 1000)}k` : limits.maxSteps}/{limits.memoryMiB}M
        </span>
      </button>}

      <dialog
        ref={dialog}
        onClose={onDismiss}
        aria-labelledby="limits-title"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
        className="m-auto w-[min(92vw,25rem)] rounded-lg border border-active bg-elevated text-primary p-4 backdrop:bg-black/60"
      >
        <form
          className="flex flex-col gap-3.5 text-xs"
          onSubmit={(event) => {
            event.preventDefault();
            save({ maxSteps: Number(values.maxSteps), memoryMiB: Number(values.memoryMiB) });
            setStrictIntOverflow(strictWrap);
            dialog.current?.close();
          }}
        >
          <h2 id="limits-title" className="text-sm font-semibold text-primary m-0">
            {label('title')}
          </h2>

          {(['maxSteps', 'memoryMiB'] as const).map((key) => {
            const [min, max] = LIMIT_RANGES[key];
            return (
              <label key={key} className="grid gap-1">
                <span className="text-secondary font-medium">
                  {label(key === 'maxSteps' ? 'steps' : 'memory')}{' '}
                  <span className="text-muted font-mono">({min}–{max})</span>
                </span>
                <input
                  type="number"
                  required
                  min={min}
                  max={max}
                  step="1"
                  value={values[key]}
                  className="h-8 bg-panel border border-subtle focus:border-active rounded-md px-2.5 font-mono text-xs text-primary outline-none"
                  onChange={(event) => setValues({ ...values, [key]: event.target.value })}
                />
              </label>
            );
          })}

          <label className="flex items-start gap-2 pt-0.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={strictWrap}
              onChange={(e) => setStrictWrap(e.target.checked)}
              className="mt-0.5 accent-blue-500"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-primary font-medium">{label('strictOverflow')}</span>
              <span className="text-[11px] text-secondary">{label('strictOverflowHelp')}</span>
            </span>
          </label>

          <div className="rounded-md border border-subtle bg-panel px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <span className="text-[11px] text-secondary leading-snug">
                {zramStats && zramStats.compressedPages > 0
                  ? label('zramStatus', {
                      rawKb: Math.max(1, Math.round(zramStats.rawBytes / 1024)),
                      compressedKb: Math.max(1, Math.round(zramStats.compressedBytes / 1024)),
                      ratio: zramStats.ratio.toFixed(1),
                      hot: zramStats.hotPages,
                      total: zramStats.totalPages,
                    })
                  : label('zramStandby')}
              </span>
              {freedNotice && (
                <span className="text-[11px]" style={{ color: 'var(--accent-success)' }}>
                  {label('ramFreed')}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                reclaimBackgroundMemory();
                setFreedNotice(true);
                refreshZram();
                if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
                refreshTimer.current = setTimeout(refreshZram, 180);
              }}
              className="h-6 px-2 shrink-0 rounded border border-subtle bg-elevated text-[11px] font-medium text-primary hover:bg-hover transition-colors duration-100"
            >
              {label('freeRam')}
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-secondary m-0">{label('help')}</p>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              className="mr-auto text-secondary hover:text-primary underline"
              onClick={() => load(DEFAULT_LIMITS, false)}
            >
              {label('reset')}
            </button>
            <button
              type="button"
              className="h-7 px-2.5 rounded-md text-secondary hover:text-primary hover:bg-hover"
              onClick={() => dialog.current?.close()}
            >
              {label('cancel')}
            </button>
            <button
              type="submit"
              className="h-7 px-3 rounded-md bg-accent-run text-white font-semibold hover:opacity-90"
            >
              {label('save')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
