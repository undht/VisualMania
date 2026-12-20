import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { CPP_PRESETS } from '../presets/cppPresets';
import { PYTHON_CP_PRESETS, PYTHON_DS_PRESETS } from '../presets/pythonPresets';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ColumnsIcon,
  DownloadIcon,
  EyeIcon,
  MoonIcon,
  PlayIcon,
  ShareIcon,
  ShuffleIcon,
  StopIcon,
  SunIcon,
  TargetIcon,
  TerminalIcon,
  XIcon,
} from './Icons';
const ExportStudioModal = lazy(() => import('./ExportStudioModal').then((m) => ({ default: m.ExportStudioModal })));
import { BrandLogo } from './BrandLogo';
const LimitSettings = lazy(() => import('./LimitSettings').then(m => ({ default: m.LimitSettings })));

export const TopBar = React.memo(function TopBar({ onGuide, onLab, onConsole }: { onGuide: () => void; onLab: () => void; onConsole: () => void }) {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const versusMode = useWorkbenchStore((s) => s.versusMode);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const mascotEnabled = useWorkbenchStore((s) => s.mascotEnabled);
  const compilerOnlyMode = useWorkbenchStore((s) => s.compilerOnlyMode);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const isStale = useWorkbenchStore((s) => s.isStale);
  const trace = useWorkbenchStore((s) => s.trace);

  const setLanguage = useWorkbenchStore((s) => s.setLanguage);
  const setLocale = useWorkbenchStore((s) => s.setLocale);
  const selectPreset = useWorkbenchStore((s) => s.selectPreset);
  const toggleVersusMode = useWorkbenchStore((s) => s.toggleVersusMode);
  const togglePredictMode = useWorkbenchStore((s) => s.togglePredictMode);
  const toggleMascot = useWorkbenchStore((s) => s.toggleMascot);
  const setCompilerOnlyMode = useWorkbenchStore((s) => s.setCompilerOnlyMode);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const stopTrace = useWorkbenchStore((s) => s.stopTrace);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [manualShareUrl, setManualShareUrl] = useState<string | null>(null);

  const shareDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (manualShareUrl && shareDialogRef.current && !shareDialogRef.current.open) {
      shareDialogRef.current.showModal();
    }
  }, [manualShareUrl]);

  const allPresets = useMemo(
    () => (language === 'python' ? [...PYTHON_CP_PRESETS, ...PYTHON_DS_PRESETS] : CPP_PRESETS),
    [language]
  );

  const currentPresetIdx = useMemo(
    () => allPresets.findIndex((p) => p.id === selectedPresetId),
    [allPresets, selectedPresetId]
  );
  const matchesExample = useWorkbenchStore(s => s.code === allPresets[currentPresetIdx]?.code);

  const cyclePreset = (delta: number) => {
    if (allPresets.length === 0) return;
    const base = currentPresetIdx >= 0 ? currentPresetIdx : 0;
    const nextIdx = (base + delta + allPresets.length) % allPresets.length;
    selectPreset(allPresets[nextIdx].id);
  };

  const randomPreset = () => {
    if (allPresets.length <= 1) return;
    let nextIdx = Math.floor(Math.random() * allPresets.length);
    if (nextIdx === currentPresetIdx) nextIdx = (nextIdx + 1) % allPresets.length;
    selectPreset(allPresets[nextIdx].id);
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
      showToast(t(locale, 'topbar.copied'), 'info');
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (err) {
      const isLarge = err instanceof Error && /large/i.test(err.message);
      showToast(t(locale, isLarge ? 'limits.shareTooLarge' : 'limits.invalid'), 'warn');
    }
  };

  const hasStaleTrace = isStale && trace !== null;
  const [more, setMore] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!more) return;
    const dismiss = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) setMore(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setMore(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [more]);

  const groups = useMemo(() => {
    const structures = new Set(['monotonic_stack', 'stl_showcase', 'kruskal_ufds', 'segtree_lazy', 'fenwick_bit', 'trie_words']);
    const recursion = new Set(['fib_memo', 'binary_tree']);
    const cp = language === 'python' ? PYTHON_CP_PRESETS : CPP_PRESETS;
    return [
      ['presetGroupCp', cp.filter(p => !structures.has(p.id) && !recursion.has(p.id))],
      ['structures', cp.filter(p => structures.has(p.id))],
      ['recursion', cp.filter(p => recursion.has(p.id))],
      ['presetGroupDs', language === 'python' ? PYTHON_DS_PRESETS : []],
    ] as const;
  }, [language]);

  return (
    <>
      <header className="flex items-center shrink-0 gap-2 sm:gap-4 h-12 px-2.5 select-none">
        <BrandLogo hideWordmarkOnMobile />
          <div
            role="group"
            aria-label={t(locale, 'topbar.language')}
            className="flex items-center bg-elevated border border-subtle rounded p-0.5 shrink-0"
          >
                          <button
              type="button"
              aria-pressed={language === 'cpp'}
              onClick={() => setLanguage('cpp')}
              className={`h-7 sm:h-6 px-2 text-[11px] font-medium rounded-sm ${
                language === 'cpp'
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              {t(locale, 'topbar.langCpp')}
            </button>
            <button
              type="button"
              aria-pressed={language === 'python'}
              onClick={() => setLanguage('python')}
              className={`h-7 sm:h-6 px-2 text-[11px] font-medium rounded-sm ${
                language === 'python'
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              {t(locale, 'topbar.langPython')}
            </button>
          </div>
          <div
            role="group"
            aria-label={t(locale, 'topbar.modeGroup')}
            className="flex items-center bg-elevated border border-subtle rounded p-0.5 shrink-0"
          >
            <button
              type="button"
              aria-pressed={!compilerOnlyMode && !versusMode}
              onClick={() => {
                if (versusMode) toggleVersusMode();
                setCompilerOnlyMode(false);
              }}
              title={t(locale, 'topbar.modeVisualizerTip')}
              aria-label={t(locale, 'topbar.modeVisualizer')}
              className={`h-6 px-2 text-[11px] font-medium rounded-sm inline-flex items-center gap-1 transition-colors ${
                !compilerOnlyMode && !versusMode
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              <EyeIcon className="w-3 h-3 shrink-0" />
              <span className="max-md:sr-only">{t(locale, 'topbar.modeVisualizer')}</span>
            </button>
            <button
              type="button"
              aria-pressed={compilerOnlyMode && !versusMode}
              onClick={() => setCompilerOnlyMode(true)}
              title={t(locale, 'topbar.modeCompilerTip')}
              aria-label={t(locale, 'topbar.modeCompiler')}
              className={`h-6 px-2 text-[11px] font-medium rounded-sm inline-flex items-center gap-1 transition-colors ${
                compilerOnlyMode && !versusMode
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              <TerminalIcon className="w-3 h-3 shrink-0" />
              <span className="max-md:sr-only">{t(locale, 'topbar.modeCompiler')}</span>
            </button>
          </div>
        <select
          aria-label={t(locale, 'topbar.presetLabel')}
          value={matchesExample ? selectedPresetId : ''}
          onChange={e => selectPreset(e.target.value)}
          className="h-8 min-w-0 flex-1 max-w-[20rem] truncate bg-panel text-primary border border-subtle rounded-md px-2 text-xs cursor-pointer"
        >
          {!matchesExample && <option disabled value="">{t(locale, 'topbar.customCode')}</option>}
          {groups.map(([group, presets]) => presets.length > 0 && (
            <optgroup key={group} label={t(locale, 'topbar.' + group)}>
              {presets.map(p => <option key={p.id} value={p.id}>{t(locale, p.titleKey)}</option>)}
            </optgroup>
          ))}
        </select>
        <div className="shrink-0 flex items-center gap-1 ml-auto">
            {!versusMode &&
              (isRunning ? (
                <button
                  type="button"
                  onClick={stopTrace}
                  className="h-8 rounded-md bg-elevated px-3 inline-flex items-center gap-1.5 text-[12px] font-medium hover:bg-hover"
                  style={{ color: 'var(--accent-danger)' }}
                >
                  <StopIcon className="w-3 h-3 fill-current" />
                  <span className="max-sm:sr-only">{t(locale, 'topbar.stop')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void runTrace()}
                  title={hasStaleTrace ? t(locale, 'limits.staleTip') : `${t(locale, compilerOnlyMode ? 'topbar.runCompiler' : 'topbar.runTrace')} (Ctrl+Enter)`}
                  className="h-8 rounded-md bg-emerald-700 text-white px-3.5 inline-flex items-center gap-1.5 text-[12px] font-semibold hover:bg-emerald-800"
                >
                  <PlayIcon className="w-3 h-3 fill-current" />
                  <span className="max-sm:sr-only">
                    {t(locale, compilerOnlyMode ? 'topbar.runCompiler' : 'topbar.runTrace')}
                  </span>
                  {hasStaleTrace && (
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--accent-warn)' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
          {versusMode && <button className="vm-action" onClick={toggleVersusMode}><ChevronLeftIcon className="w-4 h-4" />{t(locale,'topbar.back')}</button>}
          <div className="relative" ref={menu}>
            <button ref={trigger} type="button" className="vm-action" aria-expanded={more}
              aria-haspopup="true" aria-label={t(locale,'topbar.more')} onClick={() => setMore(!more)}>
              <span className="hidden sm:inline">{t(locale,'topbar.more')}</span><span aria-hidden="true">···</span>
            </button>
            {more && (
              <div className="vm-actions" role="group" aria-label={t(locale,'topbar.more')}
                onClick={e => { if ((e.target as Element).closest('button')) { setMore(false); trigger.current?.focus(); } }}>
                <button aria-pressed={versusMode} onClick={toggleVersusMode}><ColumnsIcon />{t(locale,'topbar.versus')}</button>
                {!versusMode && !compilerOnlyMode && <>
                  <button aria-pressed={predictMode} onClick={togglePredictMode}><TargetIcon />{t(locale,'predict.toggle')}</button>
                  <button onClick={onLab}>{t(locale,'topbar.history')}</button>
                  <button onClick={onConsole}>{t(locale,'topbar.console')}</button>
                </>}
                <hr />
                <button onClick={() => void handleShare()}>{copied ? <CheckIcon /> : <ShareIcon />}{t(locale,copied ? 'topbar.copied' : 'topbar.share')}</button>
                {!compilerOnlyMode && (
                  <button onClick={() => setExportOpen(true)}><DownloadIcon />{t(locale,'topbar.export')}</button>
                )}
                <button onClick={() => setLimitsOpen(true)}>{t(locale,'limits.title')}</button>
                <hr />
                {!compilerOnlyMode && (
                  <button aria-pressed={mascotEnabled} onClick={toggleMascot}>{t(locale,'topbar.assistant')}</button>
                )}
                <button onClick={onGuide}>{t(locale,'topbar.guide')}</button>
                {import.meta.env.VITE_OIE_URL && (
                  <a className="vm-action flex w-full" href={import.meta.env.VITE_OIE_URL}>OIE Inicial ↗</a>
                )}
                <div className="flex gap-1">
                  <button aria-label={t(locale,'topbar.previousExample')} onClick={() => cyclePreset(-1)}><ChevronLeftIcon /></button>
                  <button aria-label={t(locale,'topbar.nextExample')} onClick={() => cyclePreset(1)}><ChevronRightIcon /></button>
                  <button onClick={randomPreset}><ShuffleIcon />{t(locale,'topbar.random')}</button>
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setLocale(locale === 'es' ? 'en' : 'es')}
            title="ES / EN"
            aria-label={locale === 'es' ? 'Cambiar idioma a inglés' : 'Switch language to Spanish'}
            className="h-8 px-2 text-[11px] font-mono font-medium rounded text-secondary hover:text-primary hover:bg-hover uppercase"
          >
            {locale}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={t(locale, 'topbar.themeToggle')}
            aria-label={t(locale, 'topbar.themeToggle')}
            className="h-8 w-8 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
          >
            {theme === 'dark' ? (
              <SunIcon className="w-3.5 h-3.5" />
            ) : (
              <MoonIcon className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      {limitsOpen && <Suspense fallback={null}><LimitSettings onDismiss={() => setLimitsOpen(false)} /></Suspense>}
      <dialog
        ref={shareDialogRef}
        aria-labelledby="vm-share-title"
        onClose={() => setManualShareUrl(null)}
        onClick={(e) => {
          if (e.target === shareDialogRef.current) shareDialogRef.current?.close();
        }}
        className="m-auto w-[min(92vw,30rem)] rounded-lg border border-active bg-elevated text-primary p-4 backdrop:bg-black/60"
      >
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 id="vm-share-title" className="text-sm font-semibold m-0">{t(locale, 'topbar.shareModalTitle')}</h2>
            <button
              type="button"
              onClick={() => shareDialogRef.current?.close()}
              className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
              aria-label={t(locale, 'limits.dismiss')}
            >
              <XIcon className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-secondary m-0">{t(locale, 'limits.copy')}</p>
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
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                }
                shareDialogRef.current?.close();
              }}
              className="h-7 px-3 rounded bg-accent-run text-white font-semibold hover:opacity-90"
            >
              {t(locale, 'topbar.copy')}
            </button>
          </div>
        </div>
      </dialog>
      {exportOpen && (
        <Suspense fallback={null}>
          <ExportStudioModal open={exportOpen} onClose={() => setExportOpen(false)} />
        </Suspense>
      )}
    </>
  );
});
