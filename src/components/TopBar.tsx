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
  MoonIcon,
  PlayIcon,
  ShareIcon,
  ShuffleIcon,
  StopIcon,
  SunIcon,
  TargetIcon,
  XIcon,
} from './Icons';
const ExportStudioModal = lazy(() => import('./ExportStudioModal').then((m) => ({ default: m.ExportStudioModal })));
import { LimitSettings } from './LimitSettings';

export const TopBar = React.memo(function TopBar() {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const versusMode = useWorkbenchStore((s) => s.versusMode);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const mascotEnabled = useWorkbenchStore((s) => s.mascotEnabled);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const isStale = useWorkbenchStore((s) => s.isStale);
  const trace = useWorkbenchStore((s) => s.trace);

  const setLanguage = useWorkbenchStore((s) => s.setLanguage);
  const setLocale = useWorkbenchStore((s) => s.setLocale);
  const selectPreset = useWorkbenchStore((s) => s.selectPreset);
  const toggleVersusMode = useWorkbenchStore((s) => s.toggleVersusMode);
  const togglePredictMode = useWorkbenchStore((s) => s.togglePredictMode);
  const toggleMascot = useWorkbenchStore((s) => s.toggleMascot);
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
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (err) {
      const isLarge = err instanceof Error && /large/i.test(err.message);
      showToast(t(locale, isLarge ? 'limits.shareTooLarge' : 'limits.invalid'), 'warn');
    }
  };

  const hasStaleTrace = isStale && trace !== null;

  return (
    <>
      <header className="min-h-[46px] py-1 shrink-0 bg-canvas px-3 flex flex-wrap items-center justify-between gap-2 select-none">
        {/* Left: LeetCode-style logo mark + Problem/Preset selector + < > shuffle + Language */}
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 pr-1 shrink-0">
            <span
              className="w-5 h-5 rounded flex items-center justify-center font-mono text-[11px] font-bold"
              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-warn)' }}
              aria-hidden="true"
            >
              V
            </span>
            <span className="text-[13px] font-semibold tracking-tight text-primary hidden sm:inline">
              VisualMania
            </span>
          </div>

          <span className="h-3.5 w-px bg-subtle mx-0.5 shrink-0" aria-hidden="true" />

          <select
            aria-label={t(locale, 'topbar.presetLabel')}
            value={selectedPresetId}
            onChange={(e) => selectPreset(e.target.value)}
            className="h-7 px-2 text-[12px] font-medium bg-transparent hover:bg-hover focus:bg-elevated border border-transparent hover:border-subtle focus:border-active text-primary rounded outline-none max-w-[190px] sm:max-w-[220px] truncate cursor-pointer"
          >
            {language === 'python' ? (
              <>
                <optgroup label={t(locale, 'topbar.presetGroupCp')}>
                  {PYTHON_CP_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-elevated text-primary">
                      {t(locale, p.titleKey)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t(locale, 'topbar.presetGroupDs')}>
                  {PYTHON_DS_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-elevated text-primary">
                      {t(locale, p.titleKey)}
                    </option>
                  ))}
                </optgroup>
              </>
            ) : (
              CPP_PRESETS.map((p) => (
                <option key={p.id} value={p.id} className="bg-elevated text-primary">
                  {t(locale, p.titleKey)}
                </option>
              ))
            )}
          </select>

          <div className="hidden md:flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => cyclePreset(-1)}
              title={locale === 'es' ? 'Anterior' : 'Previous'}
              aria-label={locale === 'es' ? 'Anterior' : 'Previous'}
              className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ChevronLeftIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => cyclePreset(1)}
              title={locale === 'es' ? 'Siguiente' : 'Next'}
              aria-label={locale === 'es' ? 'Siguiente' : 'Next'}
              className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={randomPreset}
              title={locale === 'es' ? 'Aleatorio' : 'Random'}
              aria-label={locale === 'es' ? 'Aleatorio' : 'Random'}
              className="h-7 w-7 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover"
            >
              <ShuffleIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          <span className="h-3.5 w-px bg-subtle mx-0.5 shrink-0 hidden sm:inline-block" aria-hidden="true" />

          <div
            role="group"
            aria-label={t(locale, 'topbar.presetLabel')}
            className="flex items-center bg-elevated border border-subtle rounded p-0.5 shrink-0"
          >
            <button
              type="button"
              aria-pressed={language === 'cpp'}
              onClick={() => setLanguage('cpp')}
              className={`h-6 px-2 text-[11px] font-medium rounded-sm ${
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
              className={`h-6 px-2 text-[11px] font-medium rounded-sm ${
                language === 'python'
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              {t(locale, 'topbar.langPython')}
            </button>
          </div>
        </div>

        {/* Center: Iconic LeetCode segmented Run / Action bar */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center bg-elevated border border-subtle rounded-md divide-x divide-subtle overflow-hidden">
            {!versusMode &&
              (isRunning ? (
                <button
                  type="button"
                  onClick={stopTrace}
                  className="h-7 px-3 inline-flex items-center gap-1.5 text-[12px] font-medium hover:bg-hover"
                  style={{ color: 'var(--accent-danger)' }}
                >
                  <StopIcon className="w-3 h-3 fill-current" />
                  <span>{t(locale, 'topbar.stop')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void runTrace()}
                  title={hasStaleTrace ? t(locale, 'limits.staleTip') : undefined}
                  className="h-7 px-3 inline-flex items-center gap-1.5 text-[12px] font-semibold hover:bg-hover"
                  style={{ color: 'var(--accent-run)' }}
                >
                  <PlayIcon className="w-3 h-3 fill-current" />
                  <span>{t(locale, 'topbar.runTrace')}</span>
                  {hasStaleTrace && (
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--accent-warn)' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}

            <button
              type="button"
              aria-pressed={versusMode}
              onClick={toggleVersusMode}
              title={t(locale, 'topbar.versus')}
              className={`h-7 px-2.5 text-[12px] font-medium inline-flex items-center gap-1.5 ${
                versusMode
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary hover:bg-hover'
              }`}
            >
              <ColumnsIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(locale, 'topbar.versus')}</span>
            </button>

            {!versusMode && (
              <button
                type="button"
                aria-pressed={predictMode}
                onClick={togglePredictMode}
                title={t(locale, 'predict.toggleTip')}
                className={`h-7 px-2.5 text-[12px] font-medium inline-flex items-center gap-1.5 ${
                  predictMode
                    ? 'bg-control'
                    : 'text-secondary hover:text-primary hover:bg-hover'
                }`}
                style={predictMode ? { color: 'var(--accent-warn)' } : undefined}
              >
                <TargetIcon className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">{t(locale, 'predict.toggle')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Compact LeetCode utility icons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={mascotEnabled}
            onClick={toggleMascot}
            title={t(locale, 'topbar.assistantTip')}
            aria-label={t(locale, 'topbar.assistantTip')}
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
            <span className="hidden 2xl:inline">{t(locale, 'topbar.assistant')}</span>
          </button>

          <LimitSettings />

          <button
            type="button"
            onClick={() => void handleShare()}
            title={copied ? t(locale, 'topbar.copied') : t(locale, 'topbar.share')}
            aria-label={t(locale, 'topbar.share')}
            className="h-7 px-2 text-[12px] font-medium rounded text-secondary hover:text-primary hover:bg-hover inline-flex items-center gap-1"
            style={copied ? { color: 'var(--accent-success)' } : undefined}
          >
            {copied ? <CheckIcon className="w-3.5 h-3.5" /> : <ShareIcon className="w-3.5 h-3.5" />}
            <span className="hidden xl:inline">
              {copied ? t(locale, 'topbar.copied') : t(locale, 'topbar.share')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            title={t(locale, 'topbar.export')}
            aria-label={t(locale, 'topbar.export')}
            className="h-7 px-2 text-[12px] font-medium rounded text-secondary hover:text-primary hover:bg-hover inline-flex items-center gap-1"
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{t(locale, 'topbar.export')}</span>
          </button>

          <button
            type="button"
            onClick={() => setLocale(locale === 'es' ? 'en' : 'es')}
            title="ES / EN"
            className="h-7 px-2 text-[11px] font-mono font-medium rounded text-secondary hover:text-primary hover:bg-hover uppercase"
          >
            {locale}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={t(locale, 'topbar.themeToggle')}
            aria-label={t(locale, 'topbar.themeToggle')}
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
        ref={shareDialogRef}
        onClose={() => setManualShareUrl(null)}
        onClick={(e) => {
          if (e.target === shareDialogRef.current) shareDialogRef.current?.close();
        }}
        className="m-auto w-[min(92vw,30rem)] rounded-lg border border-active bg-elevated text-primary p-4 backdrop:bg-black/60"
      >
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold m-0">{t(locale, 'topbar.shareModalTitle')}</h2>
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
