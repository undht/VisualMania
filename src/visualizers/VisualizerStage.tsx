import React, { Suspense, lazy, useMemo, useRef } from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ResizeDivider } from '../components/ResizeDivider';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { DetectedView } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';

const RecursionTreeVisualizer = lazy(() => import('./RecursionTreeVisualizer'));
const ArrayPointersVisualizer = lazy(() => import('./ArrayPointersVisualizer'));
const StlContainerVisualizer = lazy(() => import('./StlContainerVisualizer'));
const GraphVisualizer = lazy(() => import('./GraphVisualizer'));
const DpTableVisualizer = lazy(() => import('./DpTableVisualizer'));
const SegmentTreeVisualizer = lazy(() => import('./SegmentTreeVisualizer'));
const UfdsVisualizer = lazy(() => import('./UfdsVisualizer'));
const BitmaskVisualizer = lazy(() => import('./BitmaskVisualizer'));
const InteractiveJudgeVisualizer = lazy(() => import('./InteractiveJudgeVisualizer'));
const MathSieveVisualizer = lazy(() => import('./MathSieveVisualizer'));
const StateConsoleVisualizer = lazy(() => import('./StateConsoleVisualizer'));
const GridVisualizer = lazy(() => import('./GridVisualizer'));
const TreeListVisualizer = lazy(() => import('./TreeListVisualizer'));
const TrieVisualizer = lazy(() => import('./TrieVisualizer'));
const DataFrameVisualizer = lazy(() => import('./DataFrameVisualizer'));

const HERO_VIEW_TYPES = new Set([
  'recursion_tree',
  'graph',
  'dp_table',
  'segment_tree',
  'ufds',
  'bitmask',
  'interactive',
  'math_sieve',
  'grid_maze',
  'tree_list',
  'trie',
  'dataframe',
]);

function VisualizerFallback({ label }: { label: string }) {
  return (
    <div className="h-full min-h-0 flex items-center justify-center bg-panel text-xs text-muted">
      {label}
    </div>
  );
}

export function renderViewByDescriptor(
  view: DetectedView,
  isMaximized: boolean,
  loadingLabel: string
): React.ReactNode {
  const targetVar = view.primaryVars[0];
  if (!targetVar) return null;

  let node: React.ReactNode = null;
  if (view.type === 'recursion_tree') {
    node = (
      <RecursionTreeVisualizer
        key={view.id}
        viewId={view.id}
        fnName={targetVar}
        isMaximized={isMaximized}
      />
    );
  } else if (
    view.type === 'array_pointers' ||
    view.type === 'binary_search' ||
    view.type === 'monotonic_bars'
  ) {
    node = (
      <ArrayPointersVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        mode={view.type}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'stl_container') {
    node = (
      <StlContainerVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'graph') {
    node = (
      <GraphVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'dp_table') {
    node = (
      <DpTableVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'segment_tree') {
    node = (
      <SegmentTreeVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'ufds') {
    node = (
      <UfdsVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'bitmask') {
    node = (
      <BitmaskVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'interactive') {
    node = (
      <InteractiveJudgeVisualizer
        key={view.id}
        viewId={view.id}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'math_sieve') {
    node = (
      <MathSieveVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'grid_maze') {
    node = (
      <GridVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'tree_list') {
    node = (
      <TreeListVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'trie') {
    node = (
      <TrieVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'dataframe') {
    node = (
      <DataFrameVisualizer
        key={view.id}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  }

  if (!node) return null;
  return (
    <ErrorBoundary key={view.id} compact resetKey={view.id}>
      <Suspense fallback={<VisualizerFallback label={loadingLabel} />}>
        {node}
      </Suspense>
    </ErrorBoundary>
  );
}

function clampPct(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const VisualizerStage = React.memo(function VisualizerStage({
  isDesktop,
  topBarSlot,
}: {
  isDesktop: boolean;
  topBarSlot?: React.ReactNode;
}) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const hiddenVars = useWorkbenchStore((s) => s.hiddenVars);
  const topStagePct = useWorkbenchStore((s) => s.layout.topStagePct);
  const setLayoutPct = useWorkbenchStore((s) => s.setLayoutPct);
  const resetLayoutPct = useWorkbenchStore((s) => s.resetLayoutPct);

  const stageSplitRef = useRef<HTMLDivElement | null>(null);

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const hiddenSet = useMemo(() => new Set(hiddenVars), [hiddenVars]);

  const [picked, setPicked] = React.useState<string[]>([]);
  const automatic = useMemo(() => {
    if (!trace || !resolved) return { primaryViews: [], secondaryViews: [] };
    const visible = trace.detectedViews.filter((view) => {
      const targetVar = view.primaryVars[0];
      if (!targetVar || hiddenSet.has(targetVar)) return false;
      if (view.type === 'recursion_tree' || view.type === 'interactive') return true;
      return resolved.activeVarVids[targetVar] !== undefined;
    });

    const hasGraph = visible.some((v) => v.type === 'graph');
    const hasUfds = visible.some((v) => v.type === 'ufds');
    if (hasGraph && hasUfds) {
      return {
        primaryViews: visible.filter((v) => v.type === 'graph'),
        secondaryViews: visible.filter((v) => v.type !== 'graph'),
      };
    }

    const heroViews = visible.filter((v) => HERO_VIEW_TYPES.has(v.type));
    if (heroViews.length > 0) {
      return {
        primaryViews: heroViews,
        secondaryViews: visible.filter((v) => !HERO_VIEW_TYPES.has(v.type)),
      };
    }

    return {
      primaryViews: visible,
      secondaryViews: [],
    };
  }, [trace, resolved, hiddenSet]);

  const loadingLabel = t(locale, 'viz.loading');
  const available = [...automatic.primaryViews, ...automatic.secondaryViews];
  const chosen = picked.map(id => available.find(v => v.id === id));
  const split = chosen[0] && chosen[1] && chosen[0] !== chosen[1];
  const primaryViews = split ? [chosen[0]!] : automatic.primaryViews;
  const secondaryViews = split ? [chosen[1]!] : automatic.secondaryViews;
  const hasSecondary = secondaryViews.length > 0;

  return (
    <div
      ref={stageSplitRef}
      className="flex-1 min-h-0 flex flex-col gap-1.5 lg:gap-0 overflow-hidden"
    >
      {/* Top Primary Visual Card (NarrationBar + PredictOverlay + Primary Visualizer) */}
      <div
        data-viz-stage="primary"
        style={isDesktop && hasSecondary ? { height: `${topStagePct}%` } : undefined}
        className={`${
          hasSecondary ? 'shrink-0 min-h-[220px] lg:min-h-0' : 'flex-1 min-h-[240px] lg:min-h-0'
        } flex flex-col rounded-lg border border-subtle bg-panel overflow-hidden`}
      >
        {topBarSlot}
        {available.length > 1 && <div className="lab flex gap-2 px-2 py-1 items-center">
          <button onClick={() => setPicked(split ? [] : available.slice(0,2).map(v => v.id))}>
            {split ? 'Auto' : locale === 'es' ? 'Dividir vista' : 'Split view'}
          </button>
          {split && picked.map((id,i) => <select className="min-w-0 flex-1" key={i} value={id}
            aria-label={(locale === 'es' ? 'Vista ' : 'View ') + (i+1)}
            onChange={event => {
              const next = [...picked];
              if (next[1-i] === event.target.value) next[1-i] = id;
              next[i] = event.target.value;
              setPicked(next);
            }}>
            {available.map(v => <option key={v.id} value={v.id}>{v.primaryVars.join(', ')} · {v.title}</option>)}
          </select>)}
        </div>}
        <div className="flex-1 min-h-0 flex flex-col divide-y divide-subtle overflow-y-auto">
          {resolved && primaryViews.length > 0 ? (
            primaryViews.map((view) => (
              <div key={view.id} className="flex-1 min-h-[160px] flex flex-col">
                {renderViewByDescriptor(view, false, loadingLabel)}
              </div>
            ))
          ) : resolved && trace && trace.detectedViews.length === 0 && trace.steps.length > 0 ? (
            <div className="flex-1 min-h-[160px] flex flex-col">
              <Suspense fallback={<VisualizerFallback label={loadingLabel} />}>
                <StateConsoleVisualizer isMaximized={false} />
              </Suspense>
            </div>
          ) : (
            <div className="viz-dot-grid flex-1 flex items-center justify-center p-4 text-center text-xs text-muted">
              {trace && trace.detectedViews.length > 0
                ? t(locale, 'viz.stagePlaceholder')
                : t(locale, 'viz.noStructures')}
            </div>
          )}
        </div>
      </div>

      {hasSecondary && isDesktop && (
        <ResizeDivider
          direction="horizontal"
          onReset={() => resetLayoutPct('topStagePct')}
          onDrag={(_, clientY) => {
            const rect = stageSplitRef.current?.getBoundingClientRect();
            if (!rect || rect.height <= 0) return;
            setLayoutPct('topStagePct', clampPct(((clientY - rect.top) / rect.height) * 100, 25, 82));
          }}
        />
      )}

      {/* Full-width Secondary Visualizers Container */}
      {hasSecondary && (
        <div
          className={`flex-1 min-h-[150px] lg:min-h-0 rounded-lg border border-subtle bg-panel ${
            secondaryViews.length >= 2
              ? `grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-subtle ${
                  secondaryViews.length === 2 ? 'xl:auto-rows-fr overflow-y-auto xl:overflow-hidden' : 'overflow-y-auto'
                }`
              : 'flex flex-col overflow-hidden'
          }`}
        >
          {secondaryViews.map((view) => (
            <div key={view.id} className="flex-1 min-h-[140px] lg:min-h-0 flex flex-col overflow-hidden">
              {renderViewByDescriptor(view, false, loadingLabel)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
