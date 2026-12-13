import React, { useMemo, useState } from 'react';
import { evaluateWatchExpression } from '../analysis/watchEval';
import { t } from '../i18n';
import { useWorkbenchStore } from '../store/useWorkbenchStore';
import type { MutationRecord, TraceValue } from '../types/trace';
import { formatTraceValueShort, resolveStepState } from '../types/traceHelpers';
import {
  BarChartIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  FilterIcon,
  PinIcon,
  PlusIcon,
  VariablesIcon,
  XIcon,
} from './Icons';
import { PanelHeader } from './PanelHeader';
import { hasTable, StructureTable } from './StructureTable';
import { useWorkbenchSelection } from '../visualizers/WorkbenchSelection';
import { useHoverEntity } from '../visualizers/lenses/HoverContext';
import { extractStructureCandidates } from '../visualizers/structures/extractor';

const MAX_GROUP_ROWS = 50;

interface VarEntry {
  name: string;
  vid: number;
  val: TraceValue;
}

interface VariableRowProps {
  structureId?: string;
  pool: readonly TraceValue[];
  name: string;
  val: TraceValue;
  formattedValue: string;
  mutation?: MutationRecord;
  isPinned: boolean;
  isHidden: boolean;
  viewModeOverride?: string;
  locale: 'es' | 'en';
  onTogglePin: (name: string) => void;
  onToggleHide: (name: string) => void;
  onToggleBars: (name: string, nextMode: string) => void;
  onJumpWrite: (name: string, dir: 'prev' | 'next') => void;
}

const VariableRow = React.memo(function VariableRow({
  structureId,
  pool,
  name,
  val,
  formattedValue,
  mutation,
  isPinned,
  isHidden,
  viewModeOverride,
  locale,
  onTogglePin,
  onToggleHide,
  onToggleBars,
  onJumpWrite,
}: VariableRowProps) {
  const typeLabel = val.typeName;
  const [open, setOpen] = useState(false);
  const expandable = hasTable(val);
  const shared = useWorkbenchSelection();
  const { hoveredEntity, setHoveredEntity, clearHover } = useHoverEntity();
  const linked = structureId && shared && !isHidden;
  const highlighted = structureId && hoveredEntity?.structureId === structureId;

  return (
    <>
    <div
      data-linked-hover={highlighted || undefined}
      onMouseEnter={() => linked && setHoveredEntity({ structureId })}
      onMouseLeave={clearHover}
      className="group h-7 px-2.5 border-b border-subtle flex items-center justify-between gap-2 text-xs transition-colors duration-100"
      style={
        highlighted ? { boxShadow: 'inset 3px 0 var(--accent-primary)', background: 'var(--bg-control)' } : mutation
          ? { backgroundColor: 'rgba(245, 158, 11, 0.08)' }
          : undefined
      }
    >
      <div className="flex items-center gap-2 min-w-0">
        {expandable && <button type="button" className="text-secondary hover:text-primary px-1" aria-expanded={open}
          aria-label={t(locale, 'inspector.table') + ' · ' + name} title={t(locale, 'inspector.table')}
          onClick={() => setOpen(!open)}>{open ? '▾' : '▸'}</button>}
        {linked ? <button type="button"
          title={t(locale, 'inspector.showCanvas')}
          aria-label={t(locale, 'inspector.showCanvas') + ' · ' + name}
          className="font-mono font-semibold text-primary hover:underline hover:text-accent-primary truncate"
          onClick={() => {
            shared.update({ ...shared.selection, mode: 'manual', primaryId: structureId });
            const state = useWorkbenchStore.getState();
            if (state.maximizedPanel === 'inspector') state.toggleMaximize('inspector');
          }}>{name}</button> : <code
          className={`font-mono font-semibold shrink-0 ${mutation ? '' : 'text-primary'}`}
          style={mutation ? { color: 'var(--accent-warn)' } : undefined}
        >
          {name}
        </code>}
        <span className="text-[10px] font-mono text-muted truncate">{typeLabel}</span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {mutation?.oldSummary && (
          <>
            <span className="text-[11px] font-mono text-muted line-through tabular-nums hidden sm:inline max-w-[70px] truncate">
              {mutation.oldSummary}
            </span>
            <span className="text-[10px] text-muted hidden sm:inline">→</span>
          </>
        )}
        <code
          className="font-mono text-[11px] font-medium tabular-nums max-w-[130px] truncate"
          style={{ color: mutation ? 'var(--accent-warn)' : 'var(--text-primary)' }}
          title={formattedValue}
        >
          {formattedValue}
        </code>

        <span className="hidden group-hover:inline-flex items-center">
          <button
            type="button"
            onClick={() => onJumpWrite(name, 'prev')}
            title={t(locale, 'inspector.jumpPrevWrite')}
            className="p-0.5 text-muted hover:text-primary"
          >
            <ChevronLeftIcon className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onJumpWrite(name, 'next')}
            title={t(locale, 'inspector.jumpNextWrite')}
            className="p-0.5 text-muted hover:text-primary"
          >
            <ChevronRightIcon className="w-3 h-3" />
          </button>
        </span>

        {val.kind === 'array' && (
          <button
            type="button"
            onClick={() =>
              onToggleBars(
                name,
                viewModeOverride === 'monotonic_bars' ? 'array_pointers' : 'monotonic_bars'
              )
            }
            title={t(locale, 'inspector.toggleBars')}
            className={`p-0.5 transition-colors duration-100 ${
              viewModeOverride === 'monotonic_bars'
                ? 'text-accent-warn'
                : 'text-muted hover:text-primary'
            }`}
          >
            <BarChartIcon className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onTogglePin(name)}
          title={isPinned ? t(locale, 'inspector.unpin') : t(locale, 'inspector.pin')}
          className={`p-0.5 transition-colors duration-100 ${
            isPinned ? 'text-accent-primary' : 'text-muted hover:text-primary'
          }`}
        >
          <PinIcon className="w-3.5 h-3.5" />
        </button>

        {val.kind !== 'primitive' && (
          <button
            type="button"
            onClick={() => onToggleHide(name)}
            title={isHidden ? t(locale, 'inspector.showViz') : t(locale, 'inspector.hideViz')}
            className={`p-0.5 transition-colors duration-100 ${
              isHidden ? 'text-accent-danger' : 'text-muted hover:text-primary'
            }`}
          >
            {isHidden ? <EyeOffIcon className="w-3.5 h-3.5" /> : <EyeIcon className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
    </div>
    {open && expandable && <StructureTable name={name} structureId={structureId} locale={locale} pool={pool} value={val} />}
    </>
  );
});

interface VariableInspectorProps {
  isMaximized?: boolean;
  embedded?: boolean;
}

export const WatchPanel = React.memo(function WatchPanel({
  isMaximized = false,
  embedded = false,
}: {
  isMaximized?: boolean;
  embedded?: boolean;
}) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const watchExprs = useWorkbenchStore((s) => s.watchExprs);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const addWatchExpr = useWorkbenchStore((s) => s.addWatchExpr);
  const removeWatchExpr = useWorkbenchStore((s) => s.removeWatchExpr);

  const [watchInput, setWatchInput] = useState('');
  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const watchResults = useMemo(
    () =>
      watchExprs.map((expr) => ({
        expr,
        res: evaluateWatchExpression(expr, trace, resolved),
      })),
    [watchExprs, trace, resolved]
  );

  return (
    <div
      className={
        embedded
          ? 'h-full min-h-0 flex flex-col bg-panel overflow-hidden'
          : 'h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden'
      }
    >
      {!embedded && (
        <PanelHeader
          icon={<PlusIcon className="w-3.5 h-3.5" />}
          title={t(locale, 'inspector.watches')}
          meta={String(watchExprs.length)}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize('watch')}
        />
      )}

      <form
        className="h-9 shrink-0 flex items-center gap-1.5 px-2.5 border-b border-subtle bg-elevated/40"
        onSubmit={(e) => {
          e.preventDefault();
          if (watchInput.trim()) {
            addWatchExpr(watchInput);
            setWatchInput('');
          }
        }}
      >
        <input
          type="text"
          value={watchInput}
          onChange={(e) => setWatchInput(e.target.value)}
          placeholder={t(locale, 'inspector.addWatchPlaceholder')}
          className="flex-1 min-w-0 h-6 px-2 bg-panel border border-subtle focus:border-active rounded font-mono text-[11px] text-primary outline-none"
        />
        <button
          type="submit"
          aria-label={t(locale, 'inspector.watches')}
          className="h-6 px-2.5 rounded bg-control text-primary text-[11px] font-medium hover:bg-hover shrink-0"
        >
          +
        </button>
      </form>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {watchResults.length === 0 ? (
          <div className="text-xs text-muted text-center py-6 px-3">
            {t(locale, 'inspector.watchEmpty')}
          </div>
        ) : (
          watchResults.map(({ expr, res }) => (
            <div
              key={expr}
              className="h-7 px-2.5 flex items-center justify-between gap-2 text-xs font-mono border-b border-subtle"
            >
              <span className="text-secondary truncate" title={expr}>
                {expr}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className={res.ok ? 'text-primary font-semibold tabular-nums' : 'text-muted'}>
                  {res.display}
                </span>
                <button
                  type="button"
                  onClick={() => removeWatchExpr(expr)}
                  className="text-muted hover:text-accent-danger"
                  aria-label="Remove watch"
                >
                  <XIcon className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
});

export const VariableInspector = React.memo(function VariableInspector({
  isMaximized = false,
  embedded = false,
}: VariableInspectorProps) {
  const locale = useWorkbenchStore((s) => s.locale);
  const trace = useWorkbenchStore((s) => s.trace);
  const stepIndex = useWorkbenchStore((s) => s.stepIndex);
  const focusMode = useWorkbenchStore((s) => s.focusMode);
  const pinnedVars = useWorkbenchStore((s) => s.pinnedVars);
  const hiddenVars = useWorkbenchStore((s) => s.hiddenVars);
  const viewOverrides = useWorkbenchStore((s) => s.viewOverrides);

  const toggleFocusMode = useWorkbenchStore((s) => s.toggleFocusMode);
  const togglePin = useWorkbenchStore((s) => s.togglePin);
  const toggleHide = useWorkbenchStore((s) => s.toggleHide);
  const setViewOverride = useWorkbenchStore((s) => s.setViewOverride);
  const toggleMaximize = useWorkbenchStore((s) => s.toggleMaximize);
  const jumpToNextWrite = useWorkbenchStore((s) => s.jumpToNextWrite);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [expandedLimits, setExpandedLimits] = useState<Record<string, boolean>>({});

  const toggleGroup = (id: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resolved = useMemo(() => resolveStepState(trace, stepIndex), [trace, stepIndex]);
  const pinnedSet = useMemo(() => new Set(pinnedVars), [pinnedVars]);
  const hiddenSet = useMemo(() => new Set(hiddenVars), [hiddenVars]);

  const handleJumpWrite = (name: string, dir: 'prev' | 'next') => {
    const moved = jumpToNextWrite(name, dir);
    if (!moved) {
      showToast(t(locale, 'inspector.noMoreWrites', { name }), 'info');
    }
  };

  const structureIds = useMemo(() => {
    const ids = new Map<string, string>();
    if (!trace || !resolved) return ids;
    const top = resolved.callStack.at(-1);
    for (const candidate of extractStructureCandidates(trace, stepIndex, resolved)) {
      const path = candidate.varPath;
      const local = top && (Object.hasOwn(top.args, path) || Object.hasOwn(top.locals, path));
      if (candidate.frameId === (local ? top.frameId : 'global') &&
          candidate.valueId === resolved.activeVarVids[path]) ids.set(path, candidate.id);
    }
    return ids;
  }, [trace, stepIndex, resolved]);

  const grouped = useMemo(() => {
    if (!resolved || !trace) {
      return { pinned: [], structures: [], locals: [], loopCounters: [], total: 0 };
    }
    const top = resolved.callStack[resolved.callStack.length - 1];
    const orderedEntries: Array<[string, number]> = [
      ...Object.entries(resolved.globals),
      ...Object.entries(top?.args ?? {}),
      ...Object.entries(top?.locals ?? {}),
    ];

    const dedup = new Map<string, VarEntry>();
    for (const [name, vid] of orderedEntries) {
      const val = trace.valuePool[vid];
      if (val) dedup.set(name, { name, vid, val });
    }

    const pinned: VarEntry[] = [];
    const structures: VarEntry[] = [];
    const locals: VarEntry[] = [];
    const loopCounters: VarEntry[] = [];

    for (const entry of dedup.values()) {
      if (pinnedSet.has(entry.name)) {
        pinned.push(entry);
      } else if (entry.val.kind !== 'primitive') {
        structures.push(entry);
      } else if (entry.val.role === 'loop_counter') {
        loopCounters.push(entry);
      } else {
        locals.push(entry);
      }
    }

    return { pinned, structures, locals, loopCounters, total: dedup.size };
  }, [resolved, trace, pinnedSet]);

  const mutationMap = useMemo(() => {
    const map: Record<string, MutationRecord> = {};
    for (const m of resolved?.step.mutations ?? []) {
      map[m.variableName] = m;
    }
    return map;
  }, [resolved]);

  const renderGroup = (groupId: string, label: string, items: VarEntry[]) => {
    if (items.length === 0 || !trace) return null;
    const isCollapsed = Boolean(collapsedGroups[groupId]);
    const showAllRows = Boolean(expandedLimits[groupId]);
    const visibleItems = showAllRows ? items : items.slice(0, MAX_GROUP_ROWS);
    const remainingCount = items.length - visibleItems.length;

    return (
      <div>
        <button
          type="button"
          onClick={() => toggleGroup(groupId)}
          className="w-full h-6 px-2.5 bg-elevated/60 border-b border-subtle flex items-center justify-between text-[11px] font-medium text-secondary hover:text-primary"
        >
          <span className="flex items-center gap-1">
            {isCollapsed ? (
              <ChevronRightIcon className="w-3 h-3" />
            ) : (
              <ChevronDownIcon className="w-3 h-3" />
            )}
            {label}
          </span>
          <span className="font-mono tabular-nums text-muted">{items.length}</span>
        </button>

        {!isCollapsed && (
          <>
            {visibleItems.map(({ name, vid, val }) => (
              <VariableRow
                key={name}
                structureId={structureIds.get(name)}
                pool={trace.valuePool}
                name={name}
                val={val}
                formattedValue={formatTraceValueShort(trace.valuePool, vid)}
                mutation={mutationMap[name]}
                isPinned={pinnedSet.has(name)}
                isHidden={hiddenSet.has(name)}
                viewModeOverride={viewOverrides[name]}
                locale={locale}
                onTogglePin={togglePin}
                onToggleHide={toggleHide}
                onToggleBars={setViewOverride}
                onJumpWrite={handleJumpWrite}
              />
            ))}
            {remainingCount > 0 && (
              <div className="px-2.5 py-1 border-b border-subtle bg-stage/60">
                <button
                  type="button"
                  onClick={() => setExpandedLimits((p) => ({ ...p, [groupId]: true }))}
                  className="text-[11px] font-mono text-secondary hover:text-primary hover:underline"
                >
                  {t(locale, 'panel.showMore', { count: remainingCount })}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  const focusButton = (
    <button
      type="button"
      onClick={toggleFocusMode}
      title={t(locale, 'topbar.focusModeTip')}
      className={`h-5 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium transition-colors duration-100 ${
        focusMode
          ? 'bg-control text-primary'
          : 'text-secondary hover:text-primary hover:bg-hover'
      }`}
    >
      <FilterIcon className="w-3 h-3" />
      <span>{t(locale, 'topbar.focusMode')}</span>
    </button>
  );

  return (
    <div
      className={
        embedded
          ? 'h-full min-h-0 flex flex-col bg-panel overflow-hidden'
          : 'h-full min-h-0 flex flex-col bg-panel rounded-lg border border-subtle overflow-hidden'
      }
    >
      {embedded ? (
        <div className="h-7 shrink-0 px-2.5 border-b border-subtle bg-elevated/40 flex items-center justify-between gap-2 text-xs">
          <span className="text-[11px] font-medium text-secondary tabular-nums">
            {t(locale, 'inspector.title')} · {grouped.total}
          </span>
          {focusButton}
        </div>
      ) : (
        <PanelHeader
          icon={<VariablesIcon className="w-3.5 h-3.5" />}
          title={t(locale, 'inspector.title')}
          meta={String(grouped.total)}
          isMaximized={isMaximized}
          onToggleMaximize={() => toggleMaximize('inspector')}
          rightSlot={focusButton}
        />
      )}

      <div className="flex-1 min-h-0 overflow-y-auto">
        {grouped.total === 0 ? (
          <div className="text-xs text-muted text-center py-6 px-3">
            {t(locale, 'inspector.empty')}
          </div>
        ) : (
          <>
            {renderGroup('pinned', t(locale, 'inspector.groupPinned'), grouped.pinned)}
            {renderGroup('structures', t(locale, 'inspector.groupStructures'), grouped.structures)}
            {renderGroup('locals', t(locale, 'inspector.groupLocals'), grouped.locals)}
            {!focusMode &&
              renderGroup('loops', t(locale, 'inspector.groupLoops'), grouped.loopCounters)}
          </>
        )}
      </div>
    </div>
  );
});
