import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CodeEditorPanel } from './components/CodeEditorPanel';
import { ErrorBanner } from './components/ErrorBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VariablesIcon, EyeIcon, XIcon } from './components/Icons';
import { NarrationBar } from './components/NarrationBar';
import { buildPredictionPrompt } from './analysis/predictionPrompt';
import { ResizeDivider } from './components/ResizeDivider';
import { StdinPanel } from './components/StdinPanel';
import { StdoutPanel } from './components/StdoutPanel';
import { TimelineBar } from './components/TimelineBar';
import { TopBar } from './components/TopBar';
import { VariableInspector, WatchPanel } from './components/VariableInspector';
import { WorkbenchDrawer } from './components/WorkbenchDrawer';
import { t } from './i18n';
import { useWorkbenchStore } from './store/useWorkbenchStore';
import { VisualizerStage, MaximizedStructure } from './visualizers/VisualizerStage';

const VersusWorkbench = lazy(() => import('./components/VersusWorkbench'));
const StateConsoleVisualizer = lazy(() => import('./visualizers/StateConsoleVisualizer'));
const GuideModal = lazy(() => import('./components/GuideModal'));

const TraceLab = lazy(() => import('./components/TraceLab'));
const StandardCatCompanion = lazy(() => import('./components/StandardCatCompanion'));
const StandardMascotTour = lazy(() => import('./components/StandardMascotTour'));

type StageTool = 'lab' | 'visualizer' | 'console';

function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

const PredictOverlay = lazy(() => import('./components/PredictOverlay').then(m => ({ default: m.PredictOverlay })));

function PredictOverlayActive() {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const pendingPredictionStep = useWorkbenchStore((s) => s.pendingPredictionStep);
  const predictStats = useWorkbenchStore((s) => s.predictStats);
  const recordPredictionResult = useWorkbenchStore((s) => s.recordPredictionResult);
  const clearPendingPrediction = useWorkbenchStore((s) => s.clearPendingPrediction);

  const activePrompt = useMemo(() => {
    if (pendingPredictionStep !== stepIndex) return null;
    return buildPredictionPrompt(trace, stepIndex, locale);
  }, [pendingPredictionStep, trace, stepIndex, locale]);

  if (!activePrompt) return null;
  return (
    <PredictOverlay
      prompt={activePrompt}
      locale={locale}
      stats={predictStats}
      onResolve={recordPredictionResult}
      onSkip={clearPendingPrediction}
    />
  );
}

function PredictOverlayHost() {
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  if (!predictMode) return null;
  return <Suspense fallback={null}><PredictOverlayActive /></Suspense>;
}

function NotInitializedFallback() {
  const locale = useWorkbenchStore((s) => s.locale);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);

  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 bg-panel rounded-lg border border-subtle p-6 text-xs text-secondary">
      <p>{t(locale, 'panel.notInitialized', { step: stepIndex + 1 })}</p>
      <button
        type="button"
        onClick={() => toggleMaximize(null)}
        className="h-7 px-3 rounded text-xs font-medium bg-control text-primary hover:bg-hover"
      >
        {t(locale, 'panel.restoreLayout')}
      </button>
    </div>
  );
}

export default function App() {
  const theme = useWorkbenchStore((s) => s.theme);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const isPlaying = useWorkbenchStore((s) => s.isPlaying);
  const playSpeed = useWorkbenchStore((s) => s.playSpeed);
  const breakpoints = useWorkbenchStore((s) => s.breakpoints);
  const maximizedPanel = useWorkbenchStore((s) => s.maximizedPanel);
  const versusMode = useWorkbenchStore((s) => s.versusMode);
  const mascotEnabled = useWorkbenchStore((s) => s.mascotEnabled);
  const compilerOnlyMode = useWorkbenchStore((s) => s.compilerOnlyMode);
  const leftPanePct = useWorkbenchStore((s) => s.layout.leftPanePct);
  const codePanePct = useWorkbenchStore((s) => s.layout.codePanePct);
  const stdinPanePct = useWorkbenchStore((s) => s.layout.stdinPanePct);
  const drawerCollapsed = useWorkbenchStore((s) => s.drawerCollapsed);

  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const restoreSharedState = useWorkbenchStore((s) => s.restoreSharedState);
  const shared = useWorkbenchStore((s) => !!s.sharedBackup);
  const closeShared = useWorkbenchStore((s) => s.closeShared);
  const toast = useWorkbenchStore((s) => s.toast);
  const clearToast = useWorkbenchStore((s) => s.clearToast);
  const togglePlay = useWorkbenchStore((s) => s.togglePlay);
  const stepForward = useWorkbenchStore((s) => s.stepForward);
  const stepBackward = useWorkbenchStore((s) => s.stepBackward);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const setLayoutPct = useWorkbenchStore((s) => s.setLayoutPct);
  const resetLayoutPct = useWorkbenchStore((s) => s.resetLayoutPct);

  const [notice, setNotice] = useState('');
  const [stageTool, setStageTool] = useState<StageTool>('visualizer');
  const [inspector, setInspector] = useState<'variables' | 'watch' | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [compilerLeftPct, setCompilerLeftPct] = useState(58);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const mainRef = useRef<HTMLElement | null>(null);
  const editorColRef = useRef<HTMLElement | null>(null);
  const compilerIoColRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const warn = () => setNotice('storage');
    window.addEventListener('vm-storage-error', warn);
    return () => window.removeEventListener('vm-storage-error', warn);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.title = 'VisualMania';
  }, []);

  // Aggressively reclaim RAM when tab is backgrounded
  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const onVisibility = () => {
      const st = useWorkbenchStore.getState();
      if (document.visibilityState === 'hidden') {
        st.reclaimBackgroundMemory(false);
        if (hideTimer !== null) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          useWorkbenchStore.getState().reclaimBackgroundMemory(true);
        }, 3_000);
      } else {
        if (hideTimer !== null) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
        st.trace?.zram?.prefetchAround(st.stepIndex);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (hideTimer !== null) clearTimeout(hideTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Restore shared #vm= URL hash or trigger initial C++ trace
  useEffect(() => {
    let active = true;
    let revision = 0;
    const init = async () => {
      const current = ++revision;
      if (window.location.hash.startsWith('#vm=')) {
        const { decodeShareHash } = await import('./utils/urlShare');
        const decoded = await decodeShareHash(window.location.hash);
        if (!active || current !== revision) return;
        if (decoded) {
          await restoreSharedState(decoded);
          return;
        }
        if (active) setNotice('invalid');
        return;
      }
      if (useWorkbenchStore.getState().sharedBackup) {
        useWorkbenchStore.getState().closeShared();
      }
      if (active && useWorkbenchStore.getState().language === 'cpp') {
        void runTrace();
      }
    };
    void init();
    window.addEventListener('hashchange', init);
    return () => {
      window.removeEventListener('hashchange', init);
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const bpSet = useMemo(() => new Set(breakpoints), [breakpoints]);

  // Playback timer — updates store without re-rendering <App />
  useEffect(() => {
    if (!isPlaying || !trace || versusMode) return;
    const delay = Math.max(110, Math.round(680 / playSpeed));
    const intervalId = setInterval(() => {
      if (document.querySelector('dialog[open]') || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      useWorkbenchStore.getState().advancePlaybackStep(bpSet);
    }, delay);
    return () => clearInterval(intervalId);
  }, [isPlaying, playSpeed, trace, bpSet, versusMode]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        document.querySelector('dialog[open]') ||
        document.querySelector('[role="dialog"][aria-modal="true"]') ||
        versusMode
      ) {
        return;
      }
      if (e.key === 'Escape' && maximizedPanel) {
        e.preventDefault();
        toggleMaximize(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void runTrace();
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTextControl = Boolean(
        target &&
          (['TEXTAREA', 'INPUT', 'SELECT'].includes(target.tagName) ||
            target.isContentEditable ||
            target.closest('.cm-editor'))
      );
      if (isTextControl) return;

      if (compilerOnlyMode) return;

      if (!e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          e.preventDefault();
          stepForward();
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          stepBackward();
          return;
        }
      }
      if (e.key === ' ') {
        if (target && ['BUTTON', 'A'].includes(target.tagName)) return;
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    maximizedPanel,
    versusMode,
    compilerOnlyMode,
    toggleMaximize,
    runTrace,
    stepForward,
    stepBackward,
    togglePlay,
  ]);

  const codeOverlay =
    mascotEnabled && !versusMode && !compilerOnlyMode ? (
      <Suspense fallback={null}>
        <StandardCatCompanion hidden={guideOpen || tourOpen} onOpenTour={() => setTourOpen(true)} />
      </Suspense>
    ) : null;

  const renderMaximizedContent = () => {
    if (maximizedPanel === 'code') return <CodeEditorPanel isMaximized enableConceptZoom overlaySlot={codeOverlay} />;
    if (maximizedPanel === 'stdin') return <StdinPanel isMaximized defaultEditing={compilerOnlyMode} />;
    if (maximizedPanel === 'stdout') return <StdoutPanel isMaximized />;
    if (maximizedPanel === 'inspector') return <VariableInspector isMaximized />;
    if (maximizedPanel === 'watch') return <WatchPanel isMaximized />;
    if (maximizedPanel === 'state_console') {
      return (
        <Suspense
          fallback={
            <div className="h-full flex items-center justify-center bg-panel text-xs text-muted">
              {t(locale, 'viz.loading')}
            </div>
          }
        >
          <StateConsoleVisualizer isMaximized />
        </Suspense>
      );
    }

    return <MaximizedStructure fallback={<NotInitializedFallback />} />;
  };

  const showTool = (tool: StageTool) => {
    if (maximizedPanel) toggleMaximize(null);
    setStageTool(tool);
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-canvas text-primary">
      <TopBar onGuide={() => setGuideOpen(true)} onLab={() => showTool('lab')} onConsole={() => showTool('console')} />

      {notice && (
        <div
          role="alert"
          className="h-8 shrink-0 px-3 bg-elevated border-y border-subtle flex items-center justify-between gap-2 text-xs"
          style={{ color: 'var(--accent-warn)' }}
        >
          <span className="truncate">{t(locale, 'limits.' + notice)}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label={t(locale, 'limits.dismiss')}
            className="h-5 w-5 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover shrink-0"
          >
            <XIcon className="w-3 h-3" />
          </button>
        </div>
      )}

      {shared && (
        <div
          role="status"
          className="flex items-center gap-4 px-3 py-1.5 text-xs bg-elevated border-y border-subtle"
        >
          <span className="flex-1 text-secondary">{t(locale, 'limits.shared')}</span>
          <button
            type="button"
            className="underline font-semibold text-primary shrink-0"
            onClick={() => {
              history.replaceState(null, '', location.pathname + location.search);
              closeShared();
            }}
          >
            {t(locale, 'limits.back')}
          </button>
        </div>
      )}

      <ErrorBanner />

      {versusMode ? (
        <ErrorBoundary compact resetKey="versus">
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs text-muted">
                {t(locale, 'viz.loading')}
              </div>
            }
          >
            <VersusWorkbench />
          </Suspense>
        </ErrorBoundary>
      ) : compilerOnlyMode ? (
        maximizedPanel ? (
          <main
            className="flex-1 min-h-0 flex flex-col px-2.5 pb-2 overflow-hidden"
            data-compiler-mode="true"
          >
            {renderMaximizedContent()}
          </main>
        ) : (
          <main
            ref={mainRef}
            data-compiler-mode="true"
            className="flex-1 min-h-0 px-2.5 pb-2 flex flex-col gap-2 lg:gap-0 lg:flex-row lg:overflow-hidden"
          >
            <section
              style={isDesktop ? { width: `${compilerLeftPct}%` } : undefined}
              className="shrink-0 min-w-0 flex flex-col min-h-[380px] lg:min-h-0 lg:h-full lg:overflow-hidden"
            >
              <div className="lc-card flex-1 min-h-0">
                <CodeEditorPanel isMaximized={false} />
              </div>
            </section>

            {isDesktop && (
              <ResizeDivider
                direction="vertical"
                onReset={() => setCompilerLeftPct(58)}
                onDrag={(clientX) => {
                  const rect = mainRef.current?.getBoundingClientRect();
                  if (!rect || rect.width <= 0) return;
                  setCompilerLeftPct(clampPct(((clientX - rect.left) / rect.width) * 100, 30, 76));
                }}
              />
            )}

            <section
              ref={compilerIoColRef}
              className="min-w-0 flex-1 flex flex-col gap-2 lg:gap-0 min-h-[380px] lg:min-h-0 lg:h-full lg:overflow-hidden"
            >
              <div
                style={isDesktop ? { height: `${stdinPanePct}%` } : undefined}
                className="lc-card h-[200px] lg:h-auto lg:min-h-0 shrink-0"
              >
                <StdinPanel isMaximized={false} defaultEditing />
              </div>

              {isDesktop && (
                <ResizeDivider
                  direction="horizontal"
                  onReset={() => resetLayoutPct('stdinPanePct')}
                  onDrag={(_, clientY) => {
                    const rect = compilerIoColRef.current?.getBoundingClientRect();
                    if (!rect || rect.height <= 0) return;
                    setLayoutPct(
                      'stdinPanePct',
                      clampPct(((clientY - rect.top) / rect.height) * 100, 20, 80)
                    );
                  }}
                />
              )}

              <div className="lc-card flex-1 min-h-[180px] lg:min-h-0">
                <StdoutPanel isMaximized={false} />
              </div>
            </section>
          </main>
        )
      ) : (
        <>
          {maximizedPanel ? (
            <main
              className="flex-1 min-h-0 flex flex-col px-2.5 pb-1.5 overflow-hidden"
              data-viz-stage="primary"
            >
              {renderMaximizedContent()}
            </main>
          ) : (
            <main
              ref={mainRef}
              className="flex-1 min-h-0 px-2.5 pb-1.5 flex flex-col gap-2 lg:gap-0 lg:flex-row lg:overflow-hidden"
            >
              <section
                ref={editorColRef}
                style={isDesktop ? { width: `${leftPanePct}%` } : undefined}
                className="shrink-0 min-w-0 flex flex-col gap-2 lg:gap-0 min-h-[460px] lg:min-h-0 lg:h-full lg:overflow-hidden"
              >
                <div
                  style={isDesktop && !drawerCollapsed ? { height: `${codePanePct}%` } : undefined}
                  className={
                    isDesktop && drawerCollapsed
                      ? 'lc-card flex-1 min-h-0'
                      : drawerCollapsed
                      ? 'lc-card h-[340px] lg:h-auto lg:min-h-0 shrink-0'
                      : 'lc-card h-[280px] lg:h-auto lg:min-h-0 shrink-0'
                  }
                >
                  <CodeEditorPanel isMaximized={false} enableConceptZoom overlaySlot={codeOverlay} />
                </div>

                {isDesktop && !drawerCollapsed && (
                  <ResizeDivider
                    direction="horizontal"
                    onReset={() => resetLayoutPct('codePanePct')}
                    onDrag={(_, clientY) => {
                      const rect = editorColRef.current?.getBoundingClientRect();
                      if (!rect || rect.height <= 0) return;
                      setLayoutPct(
                        'codePanePct',
                        clampPct(((clientY - rect.top) / rect.height) * 100, 20, 88)
                      );
                    }}
                  />
                )}

                <div
                  className={
                    drawerCollapsed
                      ? 'h-9 shrink-0'
                      : 'flex-1 min-h-[160px] lg:min-h-[140px] flex flex-col overflow-hidden'
                  }
                >
                  <WorkbenchDrawer ioOnly />
                </div>
              </section>

              {isDesktop && (
                <ResizeDivider
                  direction="vertical"
                  onReset={() => resetLayoutPct('leftPanePct')}
                  onDrag={(clientX) => {
                    const rect = mainRef.current?.getBoundingClientRect();
                    if (!rect || rect.width <= 0) return;
                    setLayoutPct(
                      'leftPanePct',
                      clampPct(((clientX - rect.left) / rect.width) * 100, 25, 70)
                    );
                  }}
                />
              )}

              <section className="min-w-0 flex-1 flex flex-col min-h-[480px] lg:min-h-0 lg:h-full gap-1" data-workbench-stage>
                {stageTool === 'visualizer' ? (
                  <VisualizerStage isDesktop={isDesktop} topBarSlot={<PredictOverlayHost />} />
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden">
                    <div className="flex items-center justify-between border-b border-subtle px-3 h-9 shrink-0 text-xs">
                      {t(locale, stageTool === 'lab' ? 'topbar.history' : 'topbar.console')}
                      <button className="vm-action" onClick={() => setStageTool('visualizer')}>
                        {t(locale, 'topbar.back')} <XIcon className="w-3 h-3" />
                      </button>
                    </div>
                    <Suspense fallback={null}>
                      {stageTool === 'lab' ? <TraceLab /> : <StateConsoleVisualizer isMaximized={false} />}
                    </Suspense>
                  </div>
                )}
                <div className={inspector
                  ? 'h-[32%] min-h-[150px] shrink-0 flex flex-col rounded-lg bg-panel border border-subtle overflow-hidden'
                  : 'shrink-0 rounded-lg bg-panel border border-subtle'}>
                  <div className="flex items-center h-9 px-1.5 gap-1">
                    <button className="vm-action" aria-expanded={inspector === 'variables'}
                      onClick={() => setInspector(inspector === 'variables' ? null : 'variables')}>
                      <VariablesIcon className="w-3.5 h-3.5" />{t(locale,'inspector.title')}
                    </button>
                    <button className="vm-action" aria-expanded={inspector === 'watch'}
                      onClick={() => setInspector(inspector === 'watch' ? null : 'watch')}>
                      <EyeIcon className="w-3.5 h-3.5" />{t(locale,'inspector.watchTab')}
                    </button>
                    {inspector && <button className="vm-action ml-auto" onClick={() => toggleMaximize(inspector === 'variables' ? 'inspector' : 'watch')}>{t(locale, 'panel.maximize')}</button>}
                  </div>
                  {inspector === 'variables' && <VariableInspector embedded />}
                  {inspector === 'watch' && <WatchPanel embedded />}
                </div>
              </section>
            </main>
          )}

          <NarrationBar docked />
          <TimelineBar />
        </>
      )}

      {guideOpen && (
        <Suspense fallback={null}>
          <GuideModal
            locale={locale}
            onClose={() => setGuideOpen(false)}
            onStartTour={() => {
              setGuideOpen(false);
              setTourOpen(true);
            }}
          />
        </Suspense>
      )}

      {tourOpen && (
        <Suspense fallback={null}>
          <StandardMascotTour open={tourOpen} locale={locale} onClose={() => setTourOpen(false)} />
        </Suspense>
      )}

      {toast && (
        <div
          role="status"
          className="fixed top-14 right-4 z-50 max-w-sm px-3 py-2 rounded-md border bg-elevated text-xs text-primary flex items-center gap-2"
          style={{
            borderColor:
              toast.kind === 'error'
                ? 'var(--accent-danger)'
                : toast.kind === 'warn'
                ? 'var(--accent-warn)'
                : 'var(--border-active)',
          }}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={clearToast}
            aria-label={t(locale, 'limits.dismiss')}
            className="text-secondary hover:text-primary"
          >
            <XIcon className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}
