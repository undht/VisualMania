import React, { useEffect, useMemo, useRef, useState } from 'react';
import { STANDARD_EDITION_URL } from '../oie/oieConfig';
import {
  OIE_BLOCKS,
  OIE_LESSONS,
  type OieBlockId,
  getOieLessonById,
} from '../oie/oieCurriculum';
import { OIE_EXERCISES, getExercisesForLesson } from '../oie/oieExercises';
import {
  OIE_PROGRESS_EVENT,
  MAX_PROGRESS_LENGTH,
  exportProgressJson,
  importProgressJson,
  readSolvedMap,
  writeSolvedMap,
} from '../oie/oieProgress';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  MoonIcon,
  PlayIcon,
  ShareIcon,
  StopIcon,
  SunIcon,
  TargetIcon,
  XIcon,
} from './Icons';
import { BrandLogo } from './BrandLogo';
import { LimitSettings } from './LimitSettings';

const BLOCKS: OieBlockId[] = ['basics', 'structures', 'techniques'];

export const TopBar = React.memo(function TopBar({ onAfterRun, mascotEnabled = true, onToggleMascot }: { onAfterRun?: () => void; mascotEnabled?: boolean; onToggleMascot?: () => void }) {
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
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [solvedMap, setSolvedMap] = useState<Record<string, boolean>>(() =>
    typeof window !== 'undefined' ? readSolvedMap() : {}
  );
  const [progressOpen, setProgressOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedProgress, setCopiedProgress] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [manualShareUrl, setManualShareUrl] = useState<string | null>(null);
  const progressDialogRef = useRef<HTMLDialogElement | null>(null);
  const shareDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const sync = () => setSolvedMap(readSolvedMap());
    window.addEventListener(OIE_PROGRESS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(OIE_PROGRESS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (manualShareUrl && shareDialogRef.current && !shareDialogRef.current.open) {
      shareDialogRef.current.showModal();
    }
  }, [manualShareUrl]);

  useEffect(() => {
    const dlg = progressDialogRef.current;
    if (!dlg) return;
    if (progressOpen && !dlg.open) {
      setImportFeedback(null);
      dlg.showModal();
    } else if (!progressOpen && dlg.open) {
      dlg.close();
    }
  }, [progressOpen]);

  const cur = useMemo(() => getOieLessonById(presetId), [presetId]);
  const idx = useMemo(() => OIE_LESSONS.findIndex((l) => l.id === cur.id), [cur.id]);
  const go = (d: number) =>
    loadLesson(OIE_LESSONS[(idx + d + OIE_LESSONS.length) % OIE_LESSONS.length]);

  const progressByLesson = useMemo(() => {
    const map: Record<string, { solved: number; total: number }> = {};
    for (const l of OIE_LESSONS) {
      const exs = getExercisesForLesson(l.id);
      const solved = exs.filter((e) => solvedMap[e.id]).length;
      map[l.id] = { solved, total: exs.length };
    }
    return map;
  }, [solvedMap]);

  const totalSolved = Object.keys(solvedMap).length;
  const totalExercises = OIE_EXERCISES.length;

  const handleDownloadJson = () => {
    const blob = new Blob([exportProgressJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'visualmania-oie-progreso.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    try {
      const st = useWorkbenchStore.getState();
      const { shareWorkspaceToUrl } = await import('../utils/urlShare');
      const result = await shareWorkspaceToUrl({
        l: st.language,
        c: st.code,
        i: st.stdin,
        s: st.stepIndex,
        p: st.selectedPresetId,
      });
      if (!result.copied) {
        setManualShareUrl(result.url);
        return;
      }
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1600);
    } catch (err) {
      const isLarge = err instanceof Error && /large/i.test(err.message);
      showToast(
        isLarge
          ? 'El código y la entrada superan el tamaño máximo para compartir.'
          : 'No se pudo generar el enlace para compartir.',
        'warn'
      );
    }
  };

  const handleCopyJson = () => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(exportProgressJson()).then(() => {
        setCopiedProgress(true);
        setTimeout(() => setCopiedProgress(false), 1500);
      });
    }
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = importProgressJson(importDraft);
    if (res.ok) {
      setImportFeedback({
        ok: true,
        text: `Progreso actualizado: ${res.added} añadidos (${res.total} / ${totalExercises} completados).`,
      });
      setImportDraft('');
    } else {
      setImportFeedback({ ok: false, text: res.error });
    }
  };

  return (
    <>
      <header className="min-h-[46px] py-1 shrink-0 bg-canvas px-3 flex flex-wrap items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <BrandLogo />
            <span
              className="px-1.5 py-0.5 rounded bg-elevated border border-subtle text-[10.5px] font-semibold"
              style={{ color: 'var(--accent-primary)' }}
            >
              OIE Inicial · C++
            </span>
          </div>
          <span className="h-3.5 w-px bg-subtle hidden sm:inline-block shrink-0" />
          <div className="flex items-center gap-0.5 min-w-0">
            <select
              aria-label="Tema OIE"
              value={cur.id}
              onChange={(e) => {
                const f = OIE_LESSONS.find((l) => l.id === e.target.value);
                if (f) loadLesson(f);
              }}
              className="h-7 px-2 text-[12px] font-medium bg-elevated border border-subtle text-primary rounded outline-none max-w-[260px] truncate cursor-pointer"
            >
              {BLOCKS.map((b) => (
                <optgroup key={b} label={OIE_BLOCKS[b]}>
                  {OIE_LESSONS.filter((l) => l.block === b).map((l) => {
                    const p = progressByLesson[l.id];
                    const suffix = p ? ` (${p.solved}/${p.total})` : '';
                    return (
                      <option key={l.id} value={l.id} className="bg-elevated text-primary">
                        {l.shortTitle}
                        {suffix}
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              onClick={() => go(-1)}
              title="Tema anterior"
              className="h-7 w-7 hidden sm:flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ChevronLeftIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              title="Tema siguiente"
              className="h-7 w-7 hidden sm:flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setProgressOpen(true)}
              title="Ver, exportar o importar tu progreso en los 81 deberes OIE"
              className="h-7 px-2 ml-0.5 rounded bg-elevated border border-subtle hover:border-active font-mono text-[11px] font-semibold tabular-nums inline-flex items-center gap-1"
              style={{ color: totalSolved > 0 ? 'var(--accent-run)' : 'var(--text-secondary)' }}
            >
              <span>
                {totalSolved}/{totalExercises}
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center bg-elevated border border-subtle rounded-md divide-x divide-subtle overflow-hidden">
          {running ? (
            <button
              type="button"
              onClick={stopTrace}
              className="h-7 px-3.5 inline-flex items-center gap-1.5 text-[12px] font-semibold hover:bg-hover"
              style={{ color: 'var(--accent-danger)' }}
            >
              <StopIcon className="w-3 h-3 fill-current" />
              <span>Detener</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                void runTrace();
                onAfterRun?.();
              }}
              title="Ejecutar (Ctrl+Enter)"
              className="h-7 px-3.5 inline-flex items-center gap-1.5 text-[12px] font-semibold hover:bg-hover"
              style={{ color: 'var(--accent-run)' }}
            >
              <PlayIcon className="w-3 h-3 fill-current" />
              <span>Ejecutar</span>
              {stale && (
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--accent-warn)' }}
                />
              )}
            </button>
          )}
          <button
            type="button"
            aria-pressed={predict}
            onClick={togglePredict}
            title="Modo Predice"
            className={`h-7 px-2.5 text-[12px] font-medium inline-flex items-center gap-1.5 ${
              predict ? 'bg-control' : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
            style={predict ? { color: 'var(--accent-warn)' } : undefined}
          >
            <TargetIcon className="w-3.5 h-3.5" />
            <span>Predice</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          {onToggleMascot && (
            <button
              type="button"
              aria-pressed={mascotEnabled}
              onClick={onToggleMascot}
              title={mascotEnabled ? 'Ocultar gatito asistente' : 'Mostrar gatito asistente'}
              aria-label={mascotEnabled ? 'Ocultar gatito asistente' : 'Mostrar gatito asistente'}
              className={`h-7 px-2 text-[12px] font-medium rounded inline-flex items-center gap-1 ${
                mascotEnabled
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              <svg viewBox="0 0 19 14" width="14" height="10" shapeRendering="crispEdges" aria-hidden="true">
                <path d="M2 1h1v1h-1zM16 1h1v1h-1zM2 2h2v1h-2zM15 2h2v1h-2zM2 3h3v1h-3zM14 3h3v1h-3zM2 4h15v8h-15zM3 12h13v1h-13z" fill="currentColor" opacity="0.85" />
                <path d="M4 7h2v2h-2zM13 7h2v2h-2z" fill="var(--bg-canvas)" />
              </svg>
              <span className="hidden sm:inline">Asistente</span>
            </button>
          )}
          <LimitSettings />
          <button
            type="button"
            onClick={() => void handleShare()}
            title={copiedShare ? 'Enlace copiado' : 'Compartir enlace (#vm=)'}
            aria-label="Compartir enlace"
            className="h-7 px-2 text-[12px] font-medium rounded text-secondary hover:text-primary hover:bg-hover inline-flex items-center gap-1"
            style={copiedShare ? { color: 'var(--accent-success)' } : undefined}
          >
            {copiedShare ? <CheckIcon className="w-3.5 h-3.5" /> : <ShareIcon className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline">{copiedShare ? 'Copiado' : 'Compartir'}</span>
          </button>
          {STANDARD_EDITION_URL && (
            <a
              href={STANDARD_EDITION_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-7 px-2.5 rounded border border-subtle bg-elevated hover:border-active text-[11.5px] font-medium text-secondary hover:text-primary inline-flex items-center gap-1 no-underline"
            >
              <span className="hidden md:inline">VisualMania completo</span>
              <span className="md:hidden">Original</span>
              <span>↗</span>
            </a>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            title="Cambiar tema"
            className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
          >
            {theme === 'dark' ? (
              <SunIcon className="w-3.5 h-3.5" />
            ) : (
              <MoonIcon className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      <dialog
        ref={progressDialogRef}
        onClose={() => setProgressOpen(false)}
        onClick={(e) => {
          if (e.target === progressDialogRef.current) setProgressOpen(false);
        }}
        className="m-auto w-[min(94vw,30rem)] rounded-lg border border-active bg-elevated text-primary p-4 backdrop:bg-black/60"
      >
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-primary m-0">
                Progreso del curso OIE Inicial
              </h2>
              <span className="text-[11px] text-secondary font-mono">
                {totalSolved} de {totalExercises} ejercicios completados
              </span>
            </div>
            <button
              type="button"
              onClick={() => setProgressOpen(false)}
              aria-label="Cerrar progreso"
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <XIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-md border border-subtle bg-panel divide-y divide-subtle">
            {OIE_LESSONS.map((l) => {
              const p = progressByLesson[l.id] ?? { solved: 0, total: 0 };
              const doneAll = p.total > 0 && p.solved === p.total;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    loadLesson(l);
                    setProgressOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-hover"
                >
                  <span className="text-primary truncate">{l.shortTitle}</span>
                  <span
                    className="font-mono text-[11px] font-semibold tabular-nums shrink-0"
                    style={{ color: doneAll ? 'var(--accent-run)' : 'var(--text-secondary)' }}
                  >
                    {p.solved} / {p.total}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-subtle">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="h-7 px-2.5 rounded bg-control hover:bg-hover border border-subtle text-primary font-medium inline-flex items-center gap-1.5"
            >
              <DownloadIcon className="w-3.5 h-3.5" />
              <span>Exportar .json</span>
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="h-7 px-2.5 rounded bg-panel hover:bg-hover border border-subtle text-secondary hover:text-primary font-medium inline-flex items-center gap-1.5"
            >
              {copiedProgress ? (
                <>
                  <CheckIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-run)' }} />
                  <span>Copiado</span>
                </>
              ) : (
                <span>Copiar JSON</span>
              )}
            </button>
            {totalSolved > 0 && (
              <button
                type="button"
                onClick={() => {
                  writeSolvedMap({});
                  setImportFeedback({ ok: true, text: 'Progreso reiniciado a 0.' });
                }}
                className="ml-auto h-7 px-2 rounded text-[11px] text-secondary hover:text-primary underline"
              >
                Reiniciar
              </button>
            )}
          </div>

          <form onSubmit={handleImportSubmit} className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-secondary">
              Importar progreso desde otro ordenador (pega aquí el JSON exportado):
            </span>
            <textarea
              rows={3}
              maxLength={MAX_PROGRESS_LENGTH + 1}
              value={importDraft}
              onChange={(e) => setImportDraft(e.target.value)}
              placeholder='{"solved": ["aer_116", ...]}'
              spellCheck={false}
              className="w-full rounded bg-panel border border-subtle focus:border-active p-2 font-code text-[11px] text-primary outline-none resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              {importFeedback ? (
                <span
                  className="text-[11px]"
                  style={{
                    color: importFeedback.ok ? 'var(--accent-run)' : 'var(--accent-danger)',
                  }}
                >
                  {importFeedback.text}
                </span>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={!importDraft.trim()}
                className="h-7 px-3 rounded bg-accent-run text-white font-semibold disabled:opacity-40"
              >
                Importar
              </button>
            </div>
          </form>
        </div>
      </dialog>

      <dialog
        ref={shareDialogRef}
        onClose={() => setManualShareUrl(null)}
        onClick={(e) => {
          if (e.target === shareDialogRef.current) shareDialogRef.current?.close();
        }}
        className="m-auto w-[min(92vw,30rem)] rounded-lg border border-active bg-elevated text-primary p-4 backdrop:bg-black/60"
      >
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold m-0">Enlace para compartir</h2>
            <button
              type="button"
              onClick={() => shareDialogRef.current?.close()}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
              aria-label="Cerrar"
            >
              <XIcon className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-secondary m-0">Copia el enlace manualmente:</p>
          <input
            type="text"
            readOnly
            value={manualShareUrl ?? ''}
            onFocus={(e) => e.currentTarget.select()}
            className="h-8 bg-panel border border-subtle rounded px-2.5 font-mono text-[11px] text-primary outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (manualShareUrl && navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(manualShareUrl);
                  setCopiedShare(true);
                  setTimeout(() => setCopiedShare(false), 1600);
                }
                shareDialogRef.current?.close();
              }}
              className="h-7 px-3 rounded bg-accent-run text-white font-semibold hover:opacity-90"
            >
              Copiar
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
});
