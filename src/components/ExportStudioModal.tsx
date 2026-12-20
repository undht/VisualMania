import React, { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { ExportOrientation, ExportSpeed, ExportStyle } from '../utils/exportPresentation';
import { XIcon } from './Icons';

type ModalFormat = 'html' | 'webm' | 'gif' | 'svg';

interface ExportStudioModalProps {
  open: boolean;
  onClose: () => void;
}

export const ExportStudioModal = React.memo(function ExportStudioModal({
  open,
  onClose,
}: ExportStudioModalProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const theme = useWorkbenchStore((s) => s.theme);
  const selectedPresetId = useWorkbenchStore((s) => s.selectedPresetId);
  const setStepIndex = useWorkbenchStore((s) => s.setStepIndex);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [format, setFormat] = useState<ModalFormat>('html');
  const [style, setStyle] = useState<ExportStyle>('manim');
  const [orientation, setOrientation] = useState<ExportOrientation>('horizontal');
  const [speed, setSpeed] = useState<ExportSpeed>(0.5);
  const [dynamicZoom, setDynamicZoom] = useState(true);
  const [typewriter, setTypewriter] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const activeLang = useWorkbenchStore((s) => s.language);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setProgress(0);
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const runExport = async () => {
    const st = useWorkbenchStore.getState();
    const stageEl = document.querySelector<HTMLElement>('[data-viz-stage="primary"]');
    if (!stageEl || !st.trace) {
      showToast(t(locale, 'limits.exportError'), 'warn');
      return;
    }

    if (format === 'svg') {
      const { exportActiveVisualizerSvg } = await import('../utils/exportVisualizer');
      const ok = exportActiveVisualizerSvg(stageEl);
      if (!ok) showToast(t(locale, 'limits.exportError'), 'warn');
      onClose();
      return;
    }

    if (st.isPlaying) {
      useWorkbenchStore.setState({ isPlaying: false });
    }
    setExporting(true);
    setProgress(2);
    try {
      const mod = await import('../utils/exportVisualizer');
      const common = {
        stageEl,
        trace: st.trace,
        locale,
        theme,
        title: selectedPresetId || 'VisualMania',
        currentStepIndex: st.stepIndex,
        setStepIndex: (index: number) => {
          if (useWorkbenchStore.getState().trace !== st.trace) {
            throw new Error('Trace changed during export');
          }
          setStepIndex(index);
        },
        style,
        orientation,
        speed,
        dynamicZoom,
        typewriter,
        onProgress: (pct: number) => setProgress(pct),
      };

      const ok =
        format === 'html'
          ? await mod.exportStudioPresentationHtml(common)
          : format === 'webm'
          ? await mod.exportActiveVisualizerWebm(common)
          : await mod.exportActiveVisualizerGif(common);

      if (!ok) {
        showToast(t(locale, 'limits.exportError'), 'warn');
      } else {
        onClose();
      }
    } catch {
      showToast(t(locale, 'limits.exportError'), 'error');
    } finally {
      if (useWorkbenchStore.getState().trace === st.trace) {
        useWorkbenchStore.setState({
          isPlaying: st.isPlaying,
          pendingPredictionStep: st.pendingPredictionStep,
        });
      }
      setExporting(false);
    }
  };

  if (!open) return null;

  const isAnimated = format !== 'svg';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="vm-export-title"
      onClose={() => {
        if (!exporting) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !exporting) onClose();
      }}
      className="m-auto w-[min(94vw,29rem)] rounded-lg border border-active bg-elevated text-primary p-4 backdrop:bg-black/60"
    >
      <div className="flex flex-col gap-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <h2 id="vm-export-title" className="text-sm font-semibold text-primary m-0">
            {t(locale, 'exportStudio.title')}
          </h2>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label={t(locale, 'limits.dismiss')}
            className="h-6 w-6 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover disabled:opacity-40"
          >
            <XIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Format selector */}
        <div className="flex flex-col gap-1.5">
          <span className="text-secondary font-medium">{t(locale, 'exportStudio.format')}</span>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'html', label: t(locale, 'exportStudio.fmtHtml'), sub: t(locale, 'exportStudio.fmtHtmlSub') },
                { id: 'webm', label: t(locale, 'exportStudio.fmtWebm'), sub: '1920×1080 / 1080×1920' },
                { id: 'gif', label: t(locale, 'exportStudio.fmtGif'), sub: '1280×720 / 720×1280' },
                { id: 'svg', label: t(locale, 'exportStudio.fmtSvg'), sub: t(locale, 'exportStudio.fmtSvgSub') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={exporting}
                onClick={() => setFormat(opt.id)}
                className={`p-2 rounded-md border text-left transition-colors duration-100 ${
                  format === opt.id
                    ? 'bg-control border-active text-primary'
                    : 'bg-panel border-subtle text-secondary hover:text-primary hover:border-active'
                }`}
              >
                <div className="font-semibold text-[12px] text-primary">{opt.label}</div>
                <div className="text-[10.5px] text-muted mt-0.5">{opt.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {isAnimated && (
          <>
            {/* Visual style selector (Manim cinematic vs Studio UI) */}
            <div className="flex flex-col gap-1.5">
              <span className="text-secondary font-medium">
                {t(locale, 'exportStudio.styleLabel')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setStyle('manim')}
                  className={`p-2 rounded-md border text-left transition-colors duration-100 ${
                    style === 'manim'
                      ? 'bg-control border-active text-primary'
                      : 'bg-panel border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  <div className="font-semibold text-primary">
                    {t(locale, 'exportStudio.styleManim')}
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">
                    {t(locale, 'exportStudio.styleManimDesc')}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setStyle('studio')}
                  className={`p-2 rounded-md border text-left transition-colors duration-100 ${
                    style === 'studio'
                      ? 'bg-control border-active text-primary'
                      : 'bg-panel border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  <div className="font-semibold text-primary">
                    {t(locale, 'exportStudio.styleStudio')}
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">
                    {t(locale, 'exportStudio.styleStudioDesc')}
                  </div>
                </button>
              </div>
            </div>

            {/* Orientation selector */}
            <div className="flex flex-col gap-1.5">
              <span className="text-secondary font-medium">
                {t(locale, 'exportStudio.orientation')}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setOrientation('horizontal')}
                  className={`p-2 rounded-md border text-left transition-colors duration-100 ${
                    orientation === 'horizontal'
                      ? 'bg-control border-active text-primary'
                      : 'bg-panel border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  <div className="font-semibold text-primary">
                    {t(locale, 'exportStudio.horizontal')}
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">
                    {t(locale, 'exportStudio.horizontalDesc')}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => setOrientation('vertical')}
                  className={`p-2 rounded-md border text-left transition-colors duration-100 ${
                    orientation === 'vertical'
                      ? 'bg-control border-active text-primary'
                      : 'bg-panel border-subtle text-secondary hover:text-primary'
                  }`}
                >
                  <div className="font-semibold text-primary">
                    {t(locale, 'exportStudio.vertical')}
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">
                    {t(locale, 'exportStudio.verticalDesc')}
                  </div>
                </button>
              </div>
            </div>

            {/* Speed selector */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-secondary font-medium">{t(locale, 'exportStudio.speed')}</span>
              <div className="flex items-center bg-panel border border-subtle rounded-md p-0.5 gap-0.5">
                {([0.25, 0.5, 1] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    disabled={exporting}
                    onClick={() => setSpeed(sp)}
                    className={`h-6 px-2.5 rounded text-[11px] font-semibold tabular-nums transition-colors duration-100 ${
                      speed === sp
                        ? 'bg-control text-primary'
                        : 'text-secondary hover:text-primary'
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Zoom & Typewriter toggles */}
            <div className="flex flex-col gap-2 pt-0.5">
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={dynamicZoom}
                  onChange={(e) => setDynamicZoom(e.target.checked)}
                  className="mt-0.5 accent-blue-500"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-primary font-medium">
                    {t(locale, 'exportStudio.dynamicZoom')}
                  </span>
                  <span className="text-[11px] text-secondary">
                    {t(locale, 'exportStudio.dynamicZoomHelp')}
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={typewriter}
                  onChange={(e) => setTypewriter(e.target.checked)}
                  className="mt-0.5 accent-blue-500"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-primary font-medium">
                    {t(locale, 'exportStudio.typewriter')}
                  </span>
                  <span className="text-[11px] text-secondary">
                    {t(locale, 'exportStudio.typewriterHelp')}
                  </span>
                </span>
              </label>
            </div>
          </>
        )}

        {exporting && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] text-secondary tabular-nums">
              <span>{t(locale, 'topbar.exporting')}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-stage overflow-hidden">
              <div
                className="h-full transition-all duration-150"
                style={{ width: `${progress}%`, backgroundColor: '#3B82F6' }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              const st = useWorkbenchStore.getState();
              void import('../utils/downloadCode').then(({ downloadSourceCode }) => {
                downloadSourceCode(st.code, st.language, st.exerciseId || st.selectedPresetId);
              });
            }}
            className="mr-auto h-7 px-2.5 rounded-md border border-subtle bg-panel hover:border-active text-primary font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <span>
              {locale === 'es'
                ? `Descargar .${activeLang === 'python' ? 'py' : 'cpp'}`
                : `Download .${activeLang === 'python' ? 'py' : 'cpp'}`}
            </span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="h-7 px-2.5 rounded-md text-secondary hover:text-primary hover:bg-hover disabled:opacity-40"
          >
            {t(locale, 'limits.cancel')}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void runExport()}
            className="h-7 px-3.5 rounded-md bg-accent-run text-white font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {exporting ? t(locale, 'topbar.exporting') : t(locale, 'exportStudio.download')}
          </button>
        </div>
      </div>
    </dialog>
  );
});
