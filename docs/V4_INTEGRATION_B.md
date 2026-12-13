# VisualMania v4.0 — Team B -> Team A Integration Contract

This document defines the exact APIs, shared contracts, props, and synchronization guarantees exposed by **Team B** on branch `v4-engines` for **Team A** (`v4-interface` / `v4-release` integration).

---

## 1. Team Boundary & File Safety

- **Zero Team A Reserved Files Modified:** None of `src/App.tsx`, `src/OieApp.tsx`, `src/components/*`, `src/store/*`, `src/index.css`, `src/types/traceZram.ts`, `src/oie/*`, `src/visualizers/DataFrameVisualizer.tsx`, `public/*`, `.github/*`, `wrangler.jsonc`, `wrangler.oie.jsonc`, `README.md`, `CHANGELOG.md`, `SECURITY.md`, or `CONTRIBUTING.md` were altered on `v4-engines`.
- All changes are backward-compatible and optional when extending shared files (`src/types/trace.ts`, `src/types/traceHelpers.ts`, `src/i18n/en.json`, `src/i18n/es.json`).

---

## 2. Shared Trace Schema Additions (`src/types/trace.ts`, `src/types/traceHelpers.ts`)

All new fields are optional so legacy traces, ZRAM compressed pages, and Python traces continue to work unmodified:

- `AccessOperation = 'read' | 'write' | 'return' | 'output'`
- `TraceAccessEvent`:
  - `target: string`
  - `frameId?: string`
  - `op: AccessOperation`
  - `indices?: number[]`
  - `range?: [number, number]`
  - `valueSummary?: string`
- `TraceStep.accesses?: TraceAccessEvent[]`
- `CompactCallFrame.selfOwner?: FrameAliasTarget` and `CompactCallFrame.refAliases?: Record<string, FrameAliasTarget>`
- `FrameStateUpdate` & `StepStateDiff.frameUpdates?: FrameStateUpdate[]`
- `ViewType` includes `'sparse_table'` (also supported via `@viz sparse`, `@viz sparse_table`, `@viz sparsetable` in `src/engines/directives.ts`).
- Helper exports in `src/types/traceHelpers.ts`:
  - `resolvePathVid(valuePool, rootVids, dottedPath): number | undefined`
  - `resolveScopedPathVid(trace, resolved, dottedPath, ownerFrameId?): number | undefined`

---

## 3. Core Team B Types (`src/visualizers/structures/types.ts`)

```ts
export interface StructureCandidate {
  id: string;
  label: string;
  varPath: string;
  kind: StructureKind;
  defaultViewType: ViewType;
  supportedInterpretations: StructureInterpretation[];
  dimensions: number[];
  valueId: number;
  frameId?: string | number;
  scopeKind: 'global' | 'local' | 'member' | 'function' | 'directive';
  parentId?: string;
  view: DetectedView;
  isDirective?: boolean;
  semanticHints?: StructureSemanticHints;
}

export interface StructureActivity {
  structureId: string;
  target: string;
  operation: AccessOperation;
  indices?: number[];
  range?: [number, number];
  stepIndex: number;
  valueSummary?: string;
  frameId?: string;
}

export interface HoveredEntity {
  structureId?: string;
  frameId?: string | number;
  indices?: number[];
  nodeId?: string | number;
  range?: [number, number];
}

export interface VisualizationSelection {
  mode: 'auto' | 'manual';
  primaryId?: string;
  pinnedIds: string[];
  interpretations?: Record<string, StructureInterpretation>;
  lenses?: Record<string, string>;
  splitLensByStructure?: Record<string, [string, string] | null>;
}

export interface StructureSlotResolution {
  slotKind: 'auto' | 'manual' | 'pin';
  structureId: string;
  candidate: StructureCandidate | null;
  missingReason?: 'not_created_yet' | 'out_of_scope' | 'not_found';
  interpretation: StructureInterpretation;
  resolvedView: DetectedView | null;
}
```

---

## 4. Connecting Global State & Cross-Panel Synchronization (`VisualizerStage.tsx`)

`VisualizerStage` works both **uncontrolled** (standalone default state resetting cleanly on `trace` change) and **controlled** (when Team A wires Zustand / Variable Inspector / Timeline / Code Editor):

```ts
export interface VisualizerStageProps {
  isDesktop: boolean;
  topBarSlot?: React.ReactNode;
  externalSelection?: VisualizationSelection;
  onSelectionChange?: (selection: VisualizationSelection) => void;
  hoveredEntity?: HoveredEntity | null;
  onHoverEntityChange?: (entity: HoveredEntity | null) => void;
}
```

### 4.1 Recommended Zustand / Inspector / Timeline Wiring for Team A

1. **Variable Inspector -> Stage Selection & Hover:**
   - Pass `externalSelection` + `onSelectionChange` when synchronizing clicked variables in the Variable Inspector with the Stage's tray (`primaryId` with `mode: 'manual'`, or toggling `pinnedIds` up to 3 items).
   - Pass `hoveredEntity` + `onHoverEntityChange` so hovering a variable/field/cell in the Variable Inspector highlights the matching cell/node/interval inside all visible lenses (and hovering inside any lens updates Inspector hover highlight via `onHoverEntityChange`).
   - Standalone panels outside `VisualizerStage` (e.g. a maximized panel rendered via `renderViewByDescriptor`) can be wrapped in `<HoverProvider externalHovered={hoveredEntity} onExternalHoverChange={onHoverEntityChange}>` from `src/visualizers/lenses/HoverContext.tsx`. Use `sameHoveredEntity(a, b)` for cheap reference equality checks.
2. **Timeline / Step Navigation Invariant:**
   - All structure extraction (`extractStructureCandidates`), focus lookup (`getAutoFocusedStructureId`), slot resolution (`resolveVisualizationSlots`), and visualizer rendering are **pure functions of `(trace, stepIndex, selection)`**.
   - Auto-focus never depends on navigation order (`0 -> k`, `0 -> 100 -> k`, `200 -> k` produce identical output).
   - Never inject delay-copy `useEffect` hooks on derived visual state; Team A only needs to update `stepIndex` in Zustand.
3. **Timeline Markers & Focus Inspection Helpers (from `focusEngine.ts` & `extractor.ts`):**
   - `buildFocusTimeline(trace): TraceFocusTimeline` — `O(T)` WeakMap-cached timeline (`focusedIndexPerStep: Uint16Array`, `idTable: string[]`, `firstSeenStep: Map<string, number>`). ZRAM-safe: does not decompress cold pages.
   - `getAutoFocusedStructureId(trace, stepIndex): string | null`
   - `resolveVisualizationSlots(trace, stepIndex, selection, candidatesInput?)`
   - `extractStructureCandidates(trace, stepIndex, resolvedState?)`
   - `getStepActivities(trace, stepIndex, candidates, resolvedState?)` and `indexActivitiesByStructure(activities)` — useful if Team A wants to color Variable Inspector rows or Timeline ticks by read/write/return activity.
   - `interpretCandidateView(candidate, interpretation)` & `resolveStructureVid(trace, resolved, varPath, explicitFrameId?)`

---

## 5. Camera & i18n Contracts

- **`useZoomPan` (`src/visualizers/useZoomPan.ts`):**
  - Preserves zoom and translation across step changes; resets only when `resetKey` (`viewId` — container/slot change, **not** variable values or step index) changes or when the user double-clicks / clicks Reset.
  - Exposes `viewportRef`, `viewportElRef`, `zoomLabelRef`, `getState()`, `setTransformState(next)`, `fitToBounds(contentW, contentH, padding?)`, `zoomBy(factor)`, and `resetView()`.
- **Symmetric i18n Keys Added (`src/i18n/en.json`, `src/i18n/es.json`):**
  - `viz.fitView`, `viz.followActive`, `viz.autoFocus`, `viz.pinStructure`, `viz.unpinStructure`, `viz.pinnedLimit`
  - `viz.notCreatedYet`, `viz.outOfScope`, `viz.restoreAuto`, `viz.splitLens`, `viz.secondaryLens`
  - `viz.interpretationLabel`, `viz.interpretationAutoPrefix`, `viz.interp*` (18 interpretation labels)
  - `viz.sparseTableTitle`, `viz.lensMatrix`, `viz.lensIntervals`, `viz.lensTree`, `viz.lensArray`, `viz.lensCallTree`, `viz.lensCallStack`, `viz.lensFlamegraph`, `viz.lensMemo`, `viz.lensTable`, `viz.lensHeatmap`, `viz.lensGraph`, `viz.lensAdjacency`, `viz.lensBits`, `viz.lensSubset`, `viz.lensForest`, `viz.lensInternalArrays`, `viz.dagGroup`
