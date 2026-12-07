import { useRef, useState } from 'react';
import { DEFAULT_LIMITS, LIMIT_RANGES } from '../engines/limits';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';

export function LimitSettings() {
  const dialog = useRef<HTMLDialogElement>(null);
  const limits = useWorkbenchStore(s => s.limits);
  const save = useWorkbenchStore(s => s.setLimits);
  const locale = useWorkbenchStore(s => s.locale);
  const label = (key: string) => t(locale, 'limits.' + key);
  const [values, setValues] = useState({ maxSteps: '', memoryMiB: '' });
  const load = (v: typeof limits) => setValues({ maxSteps: String(v.maxSteps), memoryMiB: String(v.memoryMiB) });
  return <>
    <button type="button" className="h-7 rounded border border-subtle px-2 text-xs hover:bg-hover"
      onClick={() => { load(limits); dialog.current?.showModal(); }}>
      {label('title')} · {limits.maxSteps} / {limits.memoryMiB} MiB
    </button>
    <dialog ref={dialog} aria-labelledby="limits-title"
      className="m-auto w-[min(92vw,26rem)] rounded-xl border border-subtle bg-panel text-primary p-5 shadow-xl backdrop:bg-black/60">
      <form className="flex flex-col gap-4 text-sm" onSubmit={event => {
        event.preventDefault();
        save({ maxSteps: Number(values.maxSteps), memoryMiB: Number(values.memoryMiB) });
        dialog.current?.close();
      }}>
        <h2 id="limits-title" className="text-lg font-semibold">{label('title')}</h2>
        {(['maxSteps', 'memoryMiB'] as const).map(key => {
          const [min, max] = LIMIT_RANGES[key];
          return <label key={key} className="grid gap-1">
            <span>{label(key === 'maxSteps' ? 'steps' : 'memory')} <small className="text-secondary">({min}–{max})</small></span>
            <input type="number" required min={min} max={max} step="1" value={values[key]}
              className="bg-stage border border-subtle rounded px-3 py-2 font-mono"
              onChange={event => setValues({ ...values, [key]: event.target.value })} />
          </label>;
        })}
        <p className="text-xs leading-relaxed text-secondary">{label('help')}</p>
        <div className="flex flex-wrap gap-3 items-center">
          <button type="button" className="mr-auto underline" onClick={() => load(DEFAULT_LIMITS)}>{label('reset')}</button>
          <button type="button" onClick={() => dialog.current?.close()}>{label('cancel')}</button>
          <button type="submit" className="bg-accent-run text-white px-3 py-2 rounded">{label('save')}</button>
        </div>
      </form>
    </dialog>
  </>;
}
