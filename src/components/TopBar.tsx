import React, { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { CPP_PRESETS } from '../presets/cppPresets';
import { PYTHON_CP_PRESETS, PYTHON_DS_PRESETS } from '../presets/pythonPresets';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import {
  CheckIcon,
  ColumnsIcon,
  DownloadIcon,
  MoonIcon,
  PlayIcon,
  ShareIcon,
  StopIcon,
  SunIcon,
  XIcon,
} from './Icons';
import { LimitSettings } from './LimitSettings';

export const TopBar = React.memo(function TopBar() {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const versusMode = useWorkbenchStore((s) => s.versusMode);
  const isRunning = useWorkbenchStore((s) => s.isRunning);

  const setLanguage = useWorkbenchStore((s) => s.setLanguage);
  const setLocale = useWorkbenchStore((s) => s.setLocale);
  const selectPreset = useWorkbenchStore((s) => s.selectPreset);
  const toggleVersusMode = useWorkbenchStore((s) => s.toggleVersusMode);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const stopTrace = useWorkbenchStore((s) => s.stopTrace);
  const setStepIndex = useWorkbenchStore((s) => s.setStepIndex);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingMedia, setExportingMedia] = useState(false);
  const [manualShareUrl, setManualShareUrl] = useState<string | null>(null);

  const exportWrapRef = useRef<HTMLDivElement | null>(null);
  const shareDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExportOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exportOpen]);

  useEffect(() => {
    if (manualShareUrl && shareDialogRef.current && !shareDialogRef.current.open) {
      shareDialogRef.current.showModal();
    }
  }, [manualShareUrl]);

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

  const handleExportSvg = async () => {
    setExportOpen(false);
    const stageEl = document.querySelector<HTMLElement>('[data-viz-stage="primary"]');
    const { exportActiveVisualizerSvg } = await import('../utils/exportVisualizer');
    const ok = exportActiveVisualizerSvg(stageEl);
    if (!ok) showToast(t(locale, 'limits.exportError'), 'warn');
  };

  const runMediaExport = async (kind: 'gif' | 'webm') => {
    setExportOpen(false);
    const st = useWorkbenchStore.getState();
    const stageEl = document.querySelector<HTMLElement>('[data-viz-stage="primary"]');
    if (!stageEl || !st.trace) {
      showToast(t(locale, 'limits.exportError'), 'warn');
      return;
    }
    setExportingMedia(true);
    try {
      const mod = await import('../utils/exportVisualizer');
      const fn =
        kind === 'webm' ? mod.exportActiveVisualizerWebm : mod.exportActiveVisualizerGif;
      const ok = await fn({
        stageEl,
        totalSteps: st.trace.steps.length,
        currentStepIndex: st.stepIndex,
        setStepIndex: (index) => {
          if (useWorkbenchStore.getState().trace !== st.trace) {
            throw new Error('Trace changed during export');
          }
          setStepIndex(index);
        },
      });
      if (!ok) showToast(t(locale, 'limits.exportError'), 'warn');
    } catch {
      showToast(t(locale, 'limits.exportError'), 'error');
    } finally {
      if (useWorkbenchStore.getState().trace === st.trace) {
        useWorkbenchStore.setState({
          isPlaying: st.isPlaying,
          pendingPredictionStep: st.pendingPredictionStep,
        });
      }
      setExportingMedia(false);
    }
  };

  return (
    <>
      <header className="min-h-11 py-1 shrink-0 bg-elevated border-b border-subtle px-3 flex flex-wrap items-center justify-between gap-2 select-none">
        {/* Left: VisualMania wordmark + Language & Preset */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-[17px] font-bold tracking-tight leading-none whitespace-nowrap">
            <span style={{ color: '#3B82F6' }}>Visual</span>
            <span style={{ color: '#F67070' }}>Mania</span>
          </span>

          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex items-center bg-stage rounded-md p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setLanguage('cpp')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors duration-100 ${
                  language === 'cpp'
                    ? 'bg-control text-primary'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                {t(locale, 'topbar.langCpp')}
              </button>
              <button
                type="button"
                onClick={() => setLanguage('python')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors duration-100 ${
                  language === 'python'
                    ? 'bg-control text-primary'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                {t(locale, 'topbar.langPython')}
              </button>
            </div>

            <select
              aria-label={t(locale, 'topbar.presetLabel')}
              value={selectedPresetId}
              onChange={(e) => selectPreset(e.target.value)}
              className="h-7 px-2 text-xs font-medium bg-stage border border-subtle hover:border-active focus:border-active text-primary rounded-md outline-none max-w-[215px] truncate transition-colors duration-100"
            >
              {language === 'python' ? (
                <>
                  <optgroup label={t(locale, 'topbar.presetGroupCp')}>
                    {PYTHON_CP_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {t(locale, p.titleKey)}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t(locale, 'topbar.presetGroupDs')}>
                    {PYTHON_DS_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {t(locale, p.titleKey)}
                      </option>
                    ))}
                  </optgroup>
                </>
              ) : (
                CPP_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {t(locale, p.titleKey)}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Right: Limits, ES | EN, Versus, Share, Export, Theme, Run */}
        <div className="flex flex-wrap items-center gap-1">
          <LimitSettings />

          <div className="flex items-center bg-stage rounded-md p-0.5 mr-0.5">
            <button
              type="button"
              onClick={() => setLocale('es')}
              className={`px-1.5 py-0.5 text-[11px] font-mono font-medium rounded transition-colors duration-100 ${
                locale === 'es'
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              ES
            </button>
            <button
              type="button"
              onClick={() => setLocale('en')}
              className={`px-1.5 py-0.5 text-[11px] font-mono font-medium rounded transition-colors duration-100 ${
                locale === 'en'
                  ? 'bg-control text-primary'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={toggleVersusMode}
            className={`h-7 px-2 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors duration-100 ${
              versusMode
                ? 'bg-control text-primary'
                : 'text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            <ColumnsIcon className="w-3.5 h-3.5" />
            <span>{t(locale, 'topbar.versus')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="h-7 px-2 text-xs font-medium rounded-md text-secondary hover:text-primary hover:bg-hover inline-flex items-center gap-1.5 transition-colors duration-100"
            style={copied ? { color: 'var(--accent-success)' } : undefined}
          >
            {copied ? <CheckIcon className="w-3.5 h-3.5" /> : <ShareIcon className="w-3.5 h-3.5" />}
            <span>{copied ? t(locale, 'topbar.copied') : t(locale, 'topbar.share')}</span>
          </button>

          <div ref={exportWrapRef} className="relative">
            <button
              type="button"
              disabled={exportingMedia}
              onClick={() => setExportOpen((o) => !o)}
              className="h-7 px-2 text-xs font-medium rounded-md text-secondary hover:text-primary hover:bg-hover disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors duration-100"
            >
              <DownloadIcon className="w-3.5 h-3.5" />
              <span>
                {exportingMedia ? t(locale, 'topbar.exporting') : t(locale, 'topbar.export')}
              </span>
            </button>
            {exportOpen && (
              <div className="absolute right-0 top-8 z-40 w-36 bg-elevated border border-active rounded-md py-1 flex flex-col text-xs">
                <button
                  type="button"
                  onClick={() => void handleExportSvg()}
                  className="px-2.5 py-1.5 text-left text-primary hover:bg-hover"
                >
                  {t(locale, 'topbar.exportSvg')}
                </button>
                <button
                  type="button"
                  onClick={() => void runMediaExport('gif')}
                  className="px-2.5 py-1.5 text-left text-primary hover:bg-hover"
                >
                  {t(locale, 'topbar.exportGif')}
                </button>
                <button
                  type="button"
                  onClick={() => void runMediaExport('webm')}
                  className="px-2.5 py-1.5 text-left text-primary hover:bg-hover"
                >
                  {t(locale, 'topbar.exportWebm')}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            title={t(locale, 'topbar.themeToggle')}
            aria-label={t(locale, 'topbar.themeToggle')}
            className="h-7 w-7 flex items-center justify-center rounded-md text-secondary hover:text-primary hover:bg-hover transition-colors duration-100"
          >
            {theme === 'dark' ? (
              <SunIcon className="w-3.5 h-3.5" />
            ) : (
              <MoonIcon className="w-3.5 h-3.5" />
            )}
          </button>

          {!versusMode &&
            (isRunning ? (
              <button
                type="button"
                onClick={stopTrace}
                className="ml-1 h-7 px-3 inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-white transition-opacity duration-100 hover:opacity-90"
                style={{ backgroundColor: '#DC2626' }}
              >
                <StopIcon className="w-3 h-3 fill-current" />
                <span>{t(locale, 'topbar.stop')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void runTrace()}
                className="ml-1 h-7 px-3 inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-white bg-accent-run transition-opacity duration-100 hover:opacity-90"
              >
                <PlayIcon className="w-3 h-3 fill-current" />
                <span>{t(locale, 'topbar.runTrace')}</span>
              </button>
            ))}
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
            className="h-8 bg-panel border border-subtle rounded-md px-2.5 font-mono text-[11px] text-primary outline-none"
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
              className="h-7 px-3 rounded-md bg-accent-run text-white font-semibold hover:opacity-90"
            >
              {t(locale, 'topbar.copy')}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
});
