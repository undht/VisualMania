import React, { useState } from 'react';
import { t } from '../i18n';
import { CPP_PRESETS } from '../presets/cppPresets';
import { PYTHON_PRESETS } from '../presets/pythonPresets';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import { MoonIcon, PlayIcon, StopIcon, SunIcon } from './Icons';

export const TopBar = React.memo(function TopBar() {
  const language = useWorkbenchStore((s) => s.language);
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const focusMode = useWorkbenchStore((s) => s.focusMode);
  const versusMode = useWorkbenchStore((s) => s.versusMode);
  const isRunning = useWorkbenchStore((s) => s.isRunning);
  const code = useWorkbenchStore((s) => s.code);
  const stdin = useWorkbenchStore((s) => s.stdin);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const trace = useWorkbenchStore((s) => s.trace);

  const setLanguage = useWorkbenchStore((s) => s.setLanguage);
  const setLocale = useWorkbenchStore((s) => s.setLocale);
  const selectPreset = useWorkbenchStore((s) => s.selectPreset);
  const toggleFocusMode = useWorkbenchStore((s) => s.toggleFocusMode);
  const toggleVersusMode = useWorkbenchStore((s) => s.toggleVersusMode);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const stopTrace = useWorkbenchStore((s) => s.stopTrace);
  const setStepIndex = useWorkbenchStore((s) => s.setStepIndex);

  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingGif, setExportingGif] = useState(false);

  const handleShare = async () => {
    const { shareWorkspaceToUrl } = await import('../utils/urlShare');
    await shareWorkspaceToUrl({
      l: language,
      c: code,
      i: stdin,
      s: stepIndex,
      p: selectedPresetId,
    });
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleExportSvg = async () => {
    setExportOpen(false);
    const stageEl = document.querySelector<HTMLElement>('[data-viz-stage="primary"]');
    const { exportActiveVisualizerSvg } = await import('../utils/exportVisualizer');
    exportActiveVisualizerSvg(stageEl);
  };

  const handleExportGif = async () => {
    setExportOpen(false);
    const stageEl = document.querySelector<HTMLElement>('[data-viz-stage="primary"]');
    if (!stageEl || !trace) return;
    setExportingGif(true);
    try {
      const { exportActiveVisualizerGif } = await import('../utils/exportVisualizer');
      await exportActiveVisualizerGif({
        stageEl,
        totalSteps: trace.steps.length,
        currentStepIndex: stepIndex,
        setStepIndex,
      });
    } finally {
      setExportingGif(false);
    }
  };

  return (
    <header className="h-11 shrink-0 bg-elevated border-b border-subtle px-3 flex items-center justify-between gap-2 select-none">
      {/* Left: ONLY VisualMania typographic wordmark + Language & Preset */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-[17px] font-extrabold tracking-tight leading-none whitespace-nowrap">
          <span style={{ color: '#3B82F6' }}>Visual</span>
          <span style={{ color: '#F67070' }}>Mania</span>
        </span>

        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex items-center border border-subtle bg-panel rounded p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setLanguage('cpp')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors duration-100 ${
                language === 'cpp'
                  ? 'bg-accent-primary text-white'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              {t(locale, 'topbar.langCpp')}
            </button>
            <button
              type="button"
              onClick={() => setLanguage('python')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors duration-100 ${
                language === 'python'
                  ? 'bg-accent-primary text-white'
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
            className="h-7 px-2 text-xs font-medium bg-panel border border-subtle hover:border-active focus:border-accent-primary text-primary rounded outline-none max-w-[205px] truncate transition-colors duration-100"
          >
            {(language === 'python' ? PYTHON_PRESETS : CPP_PRESETS).map((p) => (
              <option key={p.id} value={p.id}>
                {t(locale, p.titleKey)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Right: ES | EN, Versus, Focus Mode, Share, Export, Theme, Run & Trace */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center border border-subtle bg-panel rounded p-0.5">
          <button
            type="button"
            onClick={() => setLocale('es')}
            className={`px-1.5 py-0.5 text-[11px] font-mono font-medium rounded-sm transition-colors duration-100 ${
              locale === 'es'
                ? 'bg-accent-primary text-white'
                : 'text-secondary hover:text-primary'
            }`}
          >
            ES
          </button>
          <button
            type="button"
            onClick={() => setLocale('en')}
            className={`px-1.5 py-0.5 text-[11px] font-mono font-medium rounded-sm transition-colors duration-100 ${
              locale === 'en'
                ? 'bg-accent-primary text-white'
                : 'text-secondary hover:text-primary'
            }`}
          >
            EN
          </button>
        </div>

        <button
          type="button"
          onClick={toggleVersusMode}
          className={`h-7 px-2 text-[11px] font-medium rounded border transition-colors duration-100 ${
            versusMode
              ? 'border-accent-primary text-accent-primary bg-panel'
              : 'border-subtle text-secondary hover:text-primary hover:border-active bg-panel'
          }`}
        >
          {t(locale, 'topbar.versus')}
        </button>

        <button
          type="button"
          onClick={toggleFocusMode}
          title={t(locale, 'topbar.focusModeTip')}
          className={`h-7 px-2 text-[11px] font-medium rounded border transition-colors duration-100 ${
            focusMode
              ? 'border-accent-primary text-accent-primary bg-panel'
              : 'border-subtle text-secondary hover:text-primary hover:border-active bg-panel'
          }`}
        >
          {t(locale, 'topbar.focusMode')}
        </button>

        <button
          type="button"
          onClick={() => void handleShare()}
          className="h-7 px-2 text-[11px] font-medium rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary transition-colors duration-100"
          style={copied ? { borderColor: '#22C55E', color: '#22C55E' } : undefined}
        >
          {copied ? t(locale, 'topbar.copied') : t(locale, 'topbar.share')}
        </button>

        <div className="relative">
          <button
            type="button"
            disabled={exportingGif}
            onClick={() => setExportOpen((o) => !o)}
            className="h-7 px-2 text-[11px] font-medium rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary disabled:opacity-40 transition-colors duration-100"
          >
            {exportingGif ? t(locale, 'topbar.exporting') : t(locale, 'topbar.export')}
          </button>
          {exportOpen && (
            <div className="absolute right-0 top-8 z-40 w-28 bg-elevated border border-active rounded py-1 flex flex-col text-xs">
              <button
                type="button"
                onClick={() => void handleExportSvg()}
                className="px-2.5 py-1 text-left text-primary hover:bg-panel"
              >
                {t(locale, 'topbar.exportSvg')}
              </button>
              <button
                type="button"
                onClick={() => void handleExportGif()}
                className="px-2.5 py-1 text-left text-primary hover:bg-panel"
              >
                {t(locale, 'topbar.exportGif')}
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          title={t(locale, 'topbar.themeToggle')}
          aria-label={t(locale, 'topbar.themeToggle')}
          className="h-7 w-7 flex items-center justify-center rounded border border-subtle hover:border-active bg-panel text-secondary hover:text-primary transition-colors duration-100"
        >
          {theme === 'dark' ? (
            <SunIcon className="w-3.5 h-3.5" />
          ) : (
            <MoonIcon className="w-3.5 h-3.5" />
          )}
        </button>

        {isRunning ? (
          <button
            type="button"
            onClick={stopTrace}
            className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded text-xs font-semibold text-white transition-opacity duration-100 hover:opacity-90"
            style={{ backgroundColor: '#F67070' }}
          >
            <StopIcon className="w-3 h-3 fill-current" />
            <span>{t(locale, 'topbar.stop')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void runTrace()}
            className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded text-xs font-semibold text-white transition-opacity duration-100 hover:opacity-90"
            style={{ backgroundColor: '#3B82F6' }}
          >
            <PlayIcon className="w-3 h-3 fill-current" />
            <span>{t(locale, 'topbar.runTrace')}</span>
          </button>
        )}
      </div>
    </header>
  );
});
