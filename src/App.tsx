import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditorPanel } from './components/CodeEditorPanel';
import { ErrorBanner } from './components/ErrorBanner';
import { NarrationBar } from './components/NarrationBar';
import { PredictOverlay, buildPredictionPrompt } from './components/PredictOverlay';
import { ResizeDivider } from './components/ResizeDivider';
import { StdinPanel } from './components/StdinPanel';
import { StdoutPanel } from './components/StdoutPanel';
import { TimelineBar } from './components/TimelineBar';
import { TopBar } from './components/TopBar';
import { VariableInspector } from './components/VariableInspector';
import { t } from './i18n';
import { useWorkbenchStore } from './store/useWorkbenchStore';
import { VisualizerStage, renderViewByDescriptor } from './visualizers/VisualizerStage';

const VersusWorkbench = lazy(() => import('./components/VersusWorkbench'));

function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export default function App() {
  const theme = useWorkbenchStore((s) => s.theme);
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const isPlaying = useWorkbenchStore((s) => s.isPlaying);
  const playSpeed = useWorkbenchStore((s) => s.playSpeed);
  const breakpoints = useWorkbenchStore((s) => s.breakpoints);
  const maximizedPanel = useWorkbenchStore((s) => s.maximizedPanel);
  const versusMode = useWorkbenchStore((s) => s.versusMode);
  const predictMode = useWorkbenchStore((s) => s.predictMode);
  const pendingPredictionStep = useWorkbenchStore((s) => s.pendingPredictionStep);
  const predictStats = useWorkbenchStore((s) => s.predictStats);
  const leftPanePct = useWorkbenchStore((s) => s.layout.leftPanePct);
  const codePanePct = useWorkbenchStore((s) => s.layout.codePanePct);
  const stdinPanePct = useWorkbenchStore((s) => s.layout.stdinPanePct);

  const runTrace = useWorkbenchStore((s) => s.runTrace);
  const restoreSharedState = useWorkbenchStore((s) => s.restoreSharedState);
  const setStepIndex = useWorkbenchStore((s) => s.setStepIndex);
  const setIsPlaying = useWorkbenchStore((s) => s.setIsPlaying);
  const togglePlay = useWorkbenchStore((s) => s.togglePlay);
  const stepForward = useWorkbenchStore((s) => s.stepForward);
  const stepBackward = useWorkbenchStore((s) => s.stepBackward);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const setLayoutPct = useWorkbenchStore((s) => s.setLayoutPct);
  const resetLayoutPct = useWorkbenchStore((s) => s.resetLayoutPct);
  const clearPendingPrediction = useWorkbenchStore((s) => s.clearPendingPrediction);
  const recordPredictionResult = useWorkbenchStore((s) => s.recordPredictionResult);

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const mainRef = useRef<HTMLElement | null>(null);
  const leftColRef = useRef<HTMLElement | null>(null);
  const ioRowRef = useRef<HTMLDivElement | null>(null);

  // Apply Carbon Ink / Technical Paper theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.title = 'VisualMania';
  }, []);

  // Restore shared #vm= URL hash if present, otherwise run initial trace on mount
  useEffect(() => {
    let active = true;
    const init = async () => {
      if (window.location.hash.startsWith('#vm=')) {
        const { decodeShareHash } = await import('./utils/urlShare');
        const decoded = await decodeShareHash(window.location.hash);
        if (active && decoded) {
          await restoreSharedState(decoded);
          return;
        }
      }
      if (active) void runTrace();
    };
    void init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Responsive desktop breakpoint listener
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const bpSet = useMemo(() => new Set(breakpoints), [breakpoints]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || !trace || versusMode) return;
    if (stepIndex >= trace.steps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const delay = Math.max(110, Math.round(680 / playSpeed));
    const timer = setTimeout(() => {
      const next = Math.min(trace.steps.length - 1, stepIndex + 1);
      setStepIndex(next);
      const nextLine = trace.steps[next]?.line;
      if (nextLine && bpSet.has(nextLine)) {
        setIsPlaying(false);
      } else if (next < trace.steps.length - 1) {
        setIsPlaying(true);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [isPlaying, stepIndex, playSpeed, trace, bpSet, versusMode, setStepIndex, setIsPlaying]);

  // Global keyboard shortcuts (Esc, Left, Right, Space, Ctrl/Cmd+Enter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (versusMode) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (['TEXTAREA', 'INPUT', 'SELECT'].includes(target.tagName) ||
          target.closest('.cm-editor'))
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBackward();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    maximizedPanel,
    versusMode,
    toggleMaximize,
    runTrace,
    stepForward,
    stepBackward,
    togglePlay,
  ]);

  const activePrompt = useMemo(() => {
    if (!predictMode || pendingPredictionStep !== stepIndex) return null;
    return buildPredictionPrompt(trace, stepIndex, locale);
  }, [predictMode, pendingPredictionStep, trace, stepIndex, locale]);

  const renderMaximizedContent = () => {
    if (maximizedPanel === 'code') return <CodeEditorPanel isMaximized />;
    if (maximizedPanel === 'stdin') return <StdinPanel isMaximized />;
    if (maximizedPanel === 'stdout') return <StdoutPanel isMaximized />;
    if (maximizedPanel === 'inspector') return <VariableInspector isMaximized />;

    const matchedView = trace?.detectedViews.find((v) => v.id === maximizedPanel);
    if (matchedView) {
      const rendered = renderViewByDescriptor(matchedView, true, t(locale, 'viz.loading'));
      if (rendered) return rendered;
    }

    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 bg-panel p-6 text-xs text-secondary">
        <p>{t(locale, 'panel.notInitialized', { step: stepIndex + 1 })}</p>
        <button
          type="button"
          onClick={() => toggleMaximize(null)}
          className="h-7 px-3 rounded text-xs font-semibold text-white"
          style={{ backgroundColor: '#3B82F6' }}
        >
          {t(locale, 'panel.restoreLayout')}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-canvas text-primary">
      <TopBar />
      <ErrorBanner />

      {versusMode ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center text-xs text-muted">
              {t(locale, 'viz.loading')}
            </div>
          }
        >
          <VersusWorkbench />
        </Suspense>
      ) : (
        <>
          {maximizedPanel ? (
            <main className="flex-1 min-h-0 flex flex-col overflow-hidden" data-viz-stage="primary">
              {renderMaximizedContent()}
            </main>
          ) : (
            <main
              ref={mainRef}
              className="flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden"
            >
              {/* LEFT WORKBENCH COLUMN: CodeMirror 6 + STDIN/STDOUT */}
              <section
                ref={leftColRef}
                style={isDesktop ? { width: `${leftPanePct}%` } : undefined}
                className="shrink-0 flex flex-col min-h-[420px] lg:min-h-0 lg:h-full lg:overflow-hidden"
              >
                <div
                  style={isDesktop ? { height: `${codePanePct}%` } : undefined}
                  className="min-h-[260px] lg:min-h-0 shrink-0"
                >
                  <CodeEditorPanel isMaximized={false} />
                </div>

                {isDesktop ? (
                  <ResizeDivider
                    direction="horizontal"
                    onReset={() => resetLayoutPct('codePanePct')}
                    onDrag={(_, clientY) => {
                      const rect = leftColRef.current?.getBoundingClientRect();
                      if (!rect || rect.height <= 0) return;
                      setLayoutPct(
                        'codePanePct',
                        clampPct(((clientY - rect.top) / rect.height) * 100, 30, 86)
                      );
                    }}
                  />
                ) : (
                  <div className="h-px bg-subtle shrink-0" />
                )}

                <div
                  ref={ioRowRef}
                  className="flex-1 min-h-[110px] lg:min-h-0 flex flex-col sm:flex-row overflow-hidden"
                >
                  <div
                    style={isDesktop ? { width: `${stdinPanePct}%` } : undefined}
                    className="shrink-0 min-h-[96px] lg:min-h-0 h-full"
                  >
                    <StdinPanel isMaximized={false} />
                  </div>

                  {isDesktop ? (
                    <ResizeDivider
                      direction="vertical"
                      onReset={() => resetLayoutPct('stdinPanePct')}
                      onDrag={(clientX) => {
                        const rect = ioRowRef.current?.getBoundingClientRect();
                        if (!rect || rect.width <= 0) return;
                        setLayoutPct(
                          'stdinPanePct',
                          clampPct(((clientX - rect.left) / rect.width) * 100, 22, 78)
                        );
                      }}
                    />
                  ) : (
                    <div className="h-px sm:h-auto sm:w-px bg-subtle shrink-0" />
                  )}

                  <div className="flex-1 min-w-0 min-h-[96px] lg:min-h-0 h-full">
                    <StdoutPanel isMaximized={false} />
                  </div>
                </div>
              </section>

              {isDesktop ? (
                <ResizeDivider
                  direction="vertical"
                  onReset={() => resetLayoutPct('leftPanePct')}
                  onDrag={(clientX) => {
                    const rect = mainRef.current?.getBoundingClientRect();
                    if (!rect || rect.width <= 0) return;
                    setLayoutPct(
                      'leftPanePct',
                      clampPct(((clientX - rect.left) / rect.width) * 100, 22, 72)
                    );
                  }}
                />
              ) : (
                <div className="h-px bg-subtle shrink-0" />
              )}

              {/* RIGHT WORKBENCH COLUMN: Narration Bar + Predict + Visualizer Stage & Inspector */}
              <section className="flex-1 min-w-0 flex flex-col min-h-[480px] lg:min-h-0 lg:h-full lg:overflow-hidden">
                <NarrationBar />
                {activePrompt && (
                  <PredictOverlay
                    prompt={activePrompt}
                    locale={locale}
                    stats={predictStats}
                    onResolve={recordPredictionResult}
                    onSkip={clearPendingPrediction}
                  />
                )}
                <VisualizerStage isDesktop={isDesktop} />
              </section>
            </main>
          )}

          <TimelineBar />
        </>
      )}
    </div>
  );
}
