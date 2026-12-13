import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { DetectedView, Locale } from '../types/trace';
import { resolveStepState } from '../types/traceHelpers';
import {
  HoverProvider,
  StageLensProvider,
  useSplitViewport,
  type LensPrefsState,
} from './lenses/HoverContext';
import { InterpretationMenu } from './lenses/InterpretationMenu';
import { useWorkbenchSelection } from './WorkbenchSelection';
import {
  extractStructureCandidates,
  interpretCandidateView,
  getStepActivities,
  indexActivitiesByStructure,
} from './structures/extractor';
import { resolveVisualizationSlots } from './structures/focusEngine';
import type {
  HoveredEntity,
  StructureCandidate,
  StructureInterpretation,
  StructureSlotResolution,
  VisualizationSelection,
} from './structures/types';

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
const SparseTableVisualizer = lazy(() => import('./SparseTableVisualizer'));
const DataFrameVisualizer = lazy(() => import('./DataFrameVisualizer'));

const DEFAULT_SELECTION: VisualizationSelection = {
  mode: 'auto',
  pinnedIds: [],
  interpretations: {},
};

const MAX_PINNED_STRUCTURES = 3;

export function MaximizedStructure({ fallback }: { fallback: React.ReactNode }) {
  const trace = useWorkbenchStore(s => s.trace);
  const step = useWorkbenchStore(s => s.stepIndex);
  const panel = useWorkbenchStore(s => s.maximizedPanel);
  const locale = useWorkbenchStore(s => s.locale);
  const shared = useWorkbenchSelection();
  const canSplit = useSplitViewport();
  const current = useMemo(() => trace && extractStructureCandidates(trace, step)
    .find(candidate => candidate.view.id === panel), [trace, step, panel]);
  const view = current
    ? interpretCandidateView(current, shared?.selection.interpretations?.[current.id] ?? 'auto')
    : trace?.detectedViews.find(v => v.id === panel);
  const rendered = view && renderViewByDescriptor(view, true, t(locale, 'viz.loading'));
  if (!rendered || !shared) return rendered ?? fallback;
  return <StageLensProvider canSplit={canSplit} prefsMap={shared.prefs} onChangePrefs={shared.changePrefs}>
    {rendered}
  </StageLensProvider>;
}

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
  if (!targetVar && view.type !== 'interactive') return null;

  const instanceKey = `${view.id}:${view.type}:${String(view.options?.mode ?? '')}`;
  let node: React.ReactNode = null;
  if (view.type === 'recursion_tree') {
    node = (
      <RecursionTreeVisualizer
        key={instanceKey}
        viewId={view.id}
        fnName={targetVar}
        options={view.options}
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
        key={instanceKey}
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
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'graph') {
    node = (
      <GraphVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'dp_table') {
    node = (
      <DpTableVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'sparse_table') {
    node = (
      <SparseTableVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'segment_tree') {
    node = (
      <SegmentTreeVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'ufds') {
    node = (
      <UfdsVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'bitmask') {
    node = (
      <BitmaskVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'interactive') {
    node = (
      <InteractiveJudgeVisualizer
        key={instanceKey}
        viewId={view.id}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'math_sieve') {
    node = (
      <MathSieveVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'grid_maze') {
    node = (
      <GridVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'tree_list') {
    node = (
      <TreeListVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'trie') {
    node = (
      <TrieVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  } else if (view.type === 'dataframe') {
    node = (
      <DataFrameVisualizer
        key={instanceKey}
        viewId={view.id}
        varName={targetVar}
        options={view.options}
        isMaximized={isMaximized}
      />
    );
  }

  if (!node) return null;
  return (
    <ErrorBoundary key={instanceKey} compact resetKey={instanceKey}>
      <Suspense fallback={<VisualizerFallback label={loadingLabel} />}>
        {node}
      </Suspense>
    </ErrorBoundary>
  );
}

function PinIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 16 16"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      <path d="M5.5 2.5h5l-.8 4 2.3 2v1H8.75v4.5l-.75.75-.75-.75V9.5H4v-1l2.3-2-.8-4z" />
    </svg>
  );
}

function formatDims(dims: number[]): string {
  if (dims.length === 0) return '';
  return dims.join('×');
}

function MissingSlotCard({
  slot,
  label,
  locale,
  onRestoreAuto,
  onUnpin,
}: {
  slot: StructureSlotResolution;
  label: string;
  locale: Locale;
  onRestoreAuto?: () => void;
  onUnpin?: () => void;
}) {
  const msg =
    slot.missingReason === 'not_created_yet'
      ? t(locale, 'viz.notCreatedYet')
      : t(locale, 'viz.outOfScope');

  return (
    <div className="viz-dot-grid flex-1 min-h-[160px] flex flex-col items-center justify-center p-4 text-center gap-2">
      <div className="font-mono text-xs font-semibold text-primary px-2 py-0.5 rounded border border-subtle bg-elevated">
        {label}
      </div>
      <p className="text-xs text-muted max-w-xs">{msg}</p>
      <div className="flex items-center gap-2">
        {slot.slotKind === 'manual' && onRestoreAuto && (
          <button
            type="button"
            onClick={onRestoreAuto}
            className="px-2.5 py-1 rounded border border-sky-500/40 bg-sky-500/15 text-sky-300 text-[11px] font-medium hover:bg-sky-500/25 transition-colors"
          >
            {t(locale, 'viz.restoreAuto')}
          </button>
        )}
        {slot.slotKind === 'pin' && onUnpin && (
          <button
            type="button"
            onClick={onUnpin}
            className="px-2.5 py-1 rounded border border-subtle text-secondary text-[11px] font-medium hover:text-primary hover:bg-hover transition-colors"
          >
            {t(locale, 'viz.unpinStructure')}
          </button>
        )}
      </div>
    </div>
  );
}

export interface VisualizerStageProps {
  isDesktop: boolean;
  topBarSlot?: React.ReactNode;
  externalSelection?: VisualizationSelection;
  onSelectionChange?: (selection: VisualizationSelection) => void;
  hoveredEntity?: HoveredEntity | null;
  onHoverEntityChange?: (entity: HoveredEntity | null) => void;
}

export const VisualizerStage = React.memo(function VisualizerStage({
  isDesktop,
  topBarSlot,
  externalSelection,
  onSelectionChange,
  hoveredEntity,
  onHoverEntityChange,
}: VisualizerStageProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const hiddenVars = useWorkbenchStore((s) => s.hiddenVars);

  const stageSplitRef = useRef<HTMLDivElement | null>(null);
  const knownLabelsRef = useRef<Map<string, string>>(new Map());

  const [internalSelection, setInternalSelection] = useState<VisualizationSelection>(DEFAULT_SELECTION);
  const [lensPrefs, setLensPrefs] = useState<Record<string, LensPrefsState>>({});
  const [mobilePaneIdx, setMobilePaneIdx] = useState(0);

  useEffect(() => {
    setInternalSelection(DEFAULT_SELECTION);
    setLensPrefs({});
    setMobilePaneIdx(0);
    knownLabelsRef.current.clear();
  }, [trace]);

  const shared = useWorkbenchSelection();
  const selection = externalSelection ?? shared?.selection ?? internalSelection;
  const updateSelection = useCallback(
    (updater: (prev: VisualizationSelection) => VisualizationSelection) => {
      const next = updater(selection);
      if (externalSelection === undefined) {
        (shared?.update ?? setInternalSelection)(next);
      }
      onSelectionChange?.(next);
    },
    [selection, externalSelection, onSelectionChange, shared]
  );

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const hiddenSet = useMemo(() => new Set(hiddenVars), [hiddenVars]);

  const candidates = useMemo(() => {
    if (!trace || !resolved) return [];
    const list = extractStructureCandidates(trace, stepIndex, resolved).filter(
      (c) => !hiddenSet.has(c.varPath)
    );
    for (const c of list) {
      knownLabelsRef.current.set(c.id, c.label);
    }
    return list;
  }, [trace, stepIndex, resolved, hiddenSet]);

  const slotResolution = useMemo(
    () => resolveVisualizationSlots(trace, stepIndex, selection, candidates),
    [trace, stepIndex, selection, candidates]
  );

  const activities = useMemo(() => {
    if (!trace || !resolved) return [];
    return getStepActivities(trace, stepIndex, candidates, resolved);
  }, [trace, stepIndex, candidates, resolved]);

  const activityById = useMemo(
    () => indexActivitiesByStructure(activities),
    [activities]
  );

  const { primarySlot, pinnedSlots, autoFocusedId } = slotResolution;
  const sidePins = useMemo(
    () =>
      pinnedSlots
        .filter((p) => p.structureId !== primarySlot?.structureId)
        .slice(0, MAX_PINNED_STRUCTURES),
    [pinnedSlots, primarySlot]
  );

  const canSplit = useSplitViewport(pinnedSlots.length);
  const handleChangeLensPrefs = useCallback((key: string, next: LensPrefsState) => {
    setLensPrefs((prev) => ({ ...prev, [key]: next }));
  }, []);

  const handleSelectAuto = useCallback(() => {
    updateSelection((prev) => ({ ...prev, mode: 'auto', primaryId: undefined }));
  }, [updateSelection]);

  const handleSelectManual = useCallback(
    (id: string) => {
      updateSelection((prev) => ({ ...prev, mode: 'manual', primaryId: id }));
    },
    [updateSelection]
  );

  const handleTogglePin = useCallback(
    (id: string) => {
      updateSelection((prev) => {
        const exists = prev.pinnedIds.includes(id);
        if (exists) {
          return { ...prev, pinnedIds: prev.pinnedIds.filter((p) => p !== id) };
        }
        if (prev.pinnedIds.length >= MAX_PINNED_STRUCTURES) {
          return prev;
        }
        return { ...prev, pinnedIds: [...prev.pinnedIds, id] };
      });
    },
    [updateSelection]
  );

  const handleChangeInterpretation = useCallback(
    (structureId: string, interp: StructureInterpretation) => {
      updateSelection((prev) => ({
        ...prev,
        interpretations: {
          ...(prev.interpretations ?? {}),
          [structureId]: interp,
        },
      }));
    },
    [updateSelection]
  );

  const loadingLabel = t(locale, 'viz.loading');
  const candidateMap = useMemo(
    () => new Map<string, StructureCandidate>(candidates.map((c) => [c.id, c])),
    [candidates]
  );
  const autoCand = autoFocusedId ? candidateMap.get(autoFocusedId) ?? null : null;

  // Include non-live selected/pinned IDs in tray so the user can unpin or switch back to Auto seamlessly
  const ghostTrayIds = useMemo(() => {
    const ids: string[] = [];
    if (
      selection.mode === 'manual' &&
      selection.primaryId &&
      !candidateMap.has(selection.primaryId)
    ) {
      ids.push(selection.primaryId);
    }
    for (const pid of selection.pinnedIds) {
      if (!candidateMap.has(pid) && !ids.includes(pid)) {
        ids.push(pid);
      }
    }
    return ids;
  }, [selection, candidateMap]);

  const showTray =
    Boolean(trace && trace.steps.length > 0) &&
    (candidates.length > 0 || ghostTrayIds.length > 0);

  const renderSlotContent = (
    slot: StructureSlotResolution,
    compactHeader: boolean
  ) => {
    const label =
      slot.candidate?.label ??
      knownLabelsRef.current.get(slot.structureId) ??
      slot.structureId.replace(/^.*?::/, '');
    if (!slot.resolvedView || !slot.candidate) {
      return (
        <MissingSlotCard
          slot={slot}
          label={label}
          locale={locale}
          onRestoreAuto={slot.slotKind === 'manual' ? handleSelectAuto : undefined}
          onUnpin={slot.slotKind === 'pin' ? () => handleTogglePin(slot.structureId) : undefined}
        />
      );
    }

    const bucket = activityById.get(slot.structureId);
    const hasWrite = (bucket?.writes.length ?? 0) > 0;
    const hasRead = (bucket?.reads.length ?? 0) > 0;
    const hasReturn =
      (bucket?.returns.length ?? 0) + (bucket?.outputs.length ?? 0) > 0;

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {compactHeader && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 border-b border-subtle bg-elevated/50 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {hasWrite ? (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              ) : hasReturn ? (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              ) : hasRead ? (
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-slate-500/60 shrink-0" />
              )}
              <span className="font-mono text-[11px] font-semibold text-primary truncate">
                {label}
              </span>
              {slot.candidate.dimensions.length > 0 && (
                <span className="font-mono text-[10px] text-muted shrink-0">
                  {formatDims(slot.candidate.dimensions)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <InterpretationMenu
                locale={locale}
                supported={slot.candidate.supportedInterpretations}
                value={slot.interpretation}
                onChange={(next) => handleChangeInterpretation(slot.structureId, next)}
              />
              <button
                type="button"
                onClick={() => handleTogglePin(slot.structureId)}
                title={t(locale, 'viz.unpinStructure')}
                aria-label={t(locale, 'viz.unpinStructure')}
                className="h-5 w-5 flex items-center justify-center rounded text-secondary hover:text-primary hover:bg-hover text-xs"
              >
                ×
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {renderViewByDescriptor(slot.resolvedView, false, loadingLabel)}
        </div>
      </div>
    );
  };

  // Fallback for legacy traces with pre-existing detectedViews when no live composite candidates appeared yet
  const showStateConsoleFallback =
    Boolean(resolved && trace && trace.steps.length > 0) &&
    candidates.length === 0 &&
    !primarySlot &&
    (trace?.detectedViews.length ?? 0) === 0;

  const mobileSlots: StructureSlotResolution[] = useMemo(() => {
    const out: StructureSlotResolution[] = [];
    if (primarySlot) out.push(primarySlot);
    for (const p of sidePins) out.push(p);
    return out;
  }, [primarySlot, sidePins]);

  const clampedMobileIdx =
    mobileSlots.length > 0 ? Math.min(mobilePaneIdx, mobileSlots.length - 1) : 0;

  const stage = (
      <StageLensProvider
        canSplit={canSplit}
        prefsMap={shared?.prefs ?? lensPrefs}
        onChangePrefs={shared?.changePrefs ?? handleChangeLensPrefs}
      >
        <div
          ref={stageSplitRef}
          className="flex-1 min-h-0 flex flex-col gap-1.5 lg:gap-0 overflow-hidden"
        >
          <div
            data-viz-stage="primary"
            className="flex-1 min-h-[240px] lg:min-h-0 flex flex-col rounded-lg border border-subtle bg-panel overflow-hidden"
          >
            {topBarSlot}

            {showTray && (
              <div
                data-viz-tray="true"
                className="flex items-center gap-1.5 px-2.5 py-1 border-b border-subtle bg-elevated/40 shrink-0 min-w-0"
              >
                <div className="flex-1 min-w-0 pr-2 flex items-center gap-1 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    data-tray-auto="true"
                    onClick={handleSelectAuto}
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors duration-100 ${
                      selection.mode === 'auto'
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        : 'border-subtle text-secondary hover:text-primary hover:bg-hover'
                    }`}
                  >
                    <span>{t(locale, 'viz.autoFocus')}</span>
                    {selection.mode === 'auto' && autoCand && (
                      <>
                        <span className="opacity-60">·</span>
                        <span className="font-mono">{autoCand.label}</span>
                        {autoCand.dimensions.length > 0 && (
                          <span className="font-mono text-[10px] opacity-80">
                            {formatDims(autoCand.dimensions)}
                          </span>
                        )}
                      </>
                    )}
                  </button>

                  {candidates.map((cand) => {
                    const isPrimary = primarySlot?.structureId === cand.id;
                    const isManualPrimary =
                      selection.mode === 'manual' && selection.primaryId === cand.id;
                    const isPinned = selection.pinnedIds.includes(cand.id);
                    const bucket = activityById.get(cand.id);
                    const hasWrite = (bucket?.writes.length ?? 0) > 0;
                    const hasReturn =
                      (bucket?.returns.length ?? 0) + (bucket?.outputs.length ?? 0) > 0;
                    const hasRead = (bucket?.reads.length ?? 0) > 0;
                    const pinDisabled =
                      !isPinned && selection.pinnedIds.length >= MAX_PINNED_STRUCTURES;

                    return (
                      <div
                        key={cand.id}
                        data-tray-chip={cand.id}
                        data-primary={isPrimary || undefined}
                        className={`shrink-0 inline-flex items-center rounded border text-[11px] transition-colors duration-100 ${
                          isManualPrimary
                            ? 'bg-amber-500/15 text-amber-200 border-amber-500/45'
                            : isPrimary
                            ? 'bg-sky-500/10 text-primary border-sky-500/35'
                            : 'bg-panel text-secondary border-subtle hover:border-slate-500/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectManual(cand.id)}
                          aria-pressed={isPrimary}
                          className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 hover:text-primary"
                        >
                          {hasWrite ? (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                            />
                          ) : hasReturn ? (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                            />
                          ) : hasRead ? (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-slate-500/50 shrink-0"
                            />
                          )}
                          <span className="font-mono font-medium">{cand.label}</span>
                          {cand.dimensions.length > 0 && (
                            <span className="font-mono text-[10px] text-muted">
                              {formatDims(cand.dimensions)}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          data-pin-toggle={cand.id}
                          disabled={pinDisabled}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePin(cand.id);
                          }}
                          title={
                            isPinned
                              ? t(locale, 'viz.unpinStructure')
                              : pinDisabled
                              ? t(locale, 'viz.pinnedLimit')
                              : t(locale, 'viz.pinStructure')
                          }
                          aria-label={
                            isPinned
                              ? t(locale, 'viz.unpinStructure')
                              : t(locale, 'viz.pinStructure')
                          }
                          className={`pr-1.5 pl-1 py-0.5 border-l border-subtle/60 flex items-center transition-colors ${
                            isPinned
                              ? 'text-amber-300'
                              : pinDisabled
                              ? 'text-muted/40 cursor-not-allowed'
                              : 'text-muted hover:text-primary'
                          }`}
                        >
                          <PinIcon filled={isPinned} />
                        </button>
                      </div>
                    );
                  })}

                  {ghostTrayIds.map((gid) => {
                    const label =
                      knownLabelsRef.current.get(gid) ?? gid.replace(/^.*?::/, '');
                    const isPinned = selection.pinnedIds.includes(gid);
                    return (
                      <div
                        key={gid}
                        className="shrink-0 inline-flex items-center rounded border border-dashed border-subtle/70 text-[11px] text-muted bg-base/40"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectManual(gid)}
                          className="pl-2 pr-1.5 py-0.5 font-mono opacity-80 hover:opacity-100"
                        >
                          {label}
                        </button>
                        {isPinned && (
                          <button
                            type="button"
                            onClick={() => handleTogglePin(gid)}
                            title={t(locale, 'viz.unpinStructure')}
                            className="pr-1.5 pl-1 py-0.5 text-amber-300/80 hover:text-amber-200 flex items-center"
                          >
                            <PinIcon filled />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {primarySlot?.candidate &&
                  primarySlot.candidate.supportedInterpretations.length > 1 && (
                    <div className="shrink-0 pl-1.5 border-l border-subtle">
                      <InterpretationMenu
                        locale={locale}
                        supported={primarySlot.candidate.supportedInterpretations}
                        value={primarySlot.interpretation}
                        onChange={(next) =>
                          handleChangeInterpretation(primarySlot.structureId, next)
                        }
                      />
                    </div>
                  )}
              </div>
            )}

            {/* Mobile pinned pane tabs when multi-pin active on narrow viewports */}
            {!isDesktop && sidePins.length > 0 && mobileSlots.length > 1 && (
              <div className="flex items-center gap-1 px-2.5 py-1 border-b border-subtle bg-panel overflow-x-auto no-scrollbar shrink-0">
                {mobileSlots.map((slot, idx) => {
                  const lbl =
                    slot.candidate?.label ??
                    knownLabelsRef.current.get(slot.structureId) ??
                    slot.structureId.replace(/^.*?::/, '');
                  const active = idx === clampedMobileIdx;
                  return (
                    <button
                      key={slot.structureId}
                      type="button"
                      onClick={() => setMobilePaneIdx(idx)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono border shrink-0 ${
                        active
                          ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                          : 'border-subtle text-secondary hover:text-primary'
                      }`}
                    >
                      {slot.slotKind === 'pin' ? `Pin · ${lbl}` : lbl}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex-1 min-h-0 flex overflow-hidden">
              {resolved && primarySlot ? (
                !isDesktop && sidePins.length > 0 ? (
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                    {renderSlotContent(mobileSlots[clampedMobileIdx] ?? primarySlot, false)}
                  </div>
                ) : (
                  <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
                    <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                      {renderSlotContent(
                        primarySlot,
                        pinnedSlots.some((p) => p.structureId === primarySlot.structureId) &&
                          sidePins.length > 0
                      )}
                    </div>
                    {sidePins.length > 0 && (
                      <div
                        data-viz-pins="true"
                        className="w-[42%] max-w-[520px] min-w-[260px] min-h-0 flex flex-col divide-y divide-subtle border-l border-subtle overflow-y-auto"
                      >
                        {sidePins.map((pinSlot) => (
                          <div
                            key={pinSlot.structureId}
                            className="flex-1 min-h-[180px] flex flex-col overflow-hidden"
                          >
                            {renderSlotContent(pinSlot, true)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              ) : showStateConsoleFallback ? (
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
        </div>
      </StageLensProvider>
  );
  return shared && hoveredEntity === undefined && !onHoverEntityChange ? stage : (
    <HoverProvider externalHovered={hoveredEntity} onExternalHoverChange={onHoverEntityChange}>
      {stage}
    </HoverProvider>
  );
});
