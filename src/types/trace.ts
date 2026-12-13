export type Language = 'cpp' | 'python';
export type Locale = 'es' | 'en';
export type ThemeMode = 'dark' | 'light';
export type CodeViewMode = 'full' | 'active_fn' | 'progressive';

export type PrimitiveRole =
  | 'loop_counter'
  | 'pointer_index'
  | 'accumulator'
  | 'flag'
  | 'general';

export interface PrimitiveValue {
  readonly kind: 'primitive';
  readonly typeName: string;
  readonly value: number | string | boolean;
  readonly role: PrimitiveRole;
}

export interface ArrayValue {
  readonly originalLength?: number;
  readonly kind: 'array';
  readonly typeName: string;
  readonly elementVids: readonly number[];
  readonly chunks?: readonly (readonly number[] | Uint32Array)[];
  readonly length?: number;
  readonly capacity: number;
  readonly is2D?: boolean;
}

export interface StlLinearValue {
  readonly kind: 'stl_linear';
  readonly container: 'stack' | 'queue' | 'deque';
  readonly typeName: string;
  readonly elementVids: readonly number[];
}

export interface StlHeapValue {
  readonly kind: 'stl_heap';
  readonly container: 'priority_queue' | 'heapq';
  readonly typeName: string;
  readonly isMinHeap: boolean;
  readonly heapNodeVids: readonly number[];
}

export interface StlAssociativeEntry {
  readonly keyVid: number;
  readonly valueVid?: number;
}

export interface StlAssociativeValue {
  readonly kind: 'stl_associative';
  readonly container:
    | 'map'
    | 'set'
    | 'multiset'
    | 'unordered_map'
    | 'unordered_set'
    | 'dict';
  readonly typeName: string;
  readonly entries: readonly StlAssociativeEntry[];
}

export interface PairValue {
  readonly kind: 'pair';
  readonly typeName: string;
  readonly firstVid: number;
  readonly secondVid: number;
}

export interface StructValue {
  readonly kind: 'struct';
  readonly typeName: string;
  readonly fields: Readonly<Record<string, number>>;
}

export interface BitsetValue {
  readonly kind: 'bitset';
  readonly typeName: string;
  readonly width: number;
  readonly bits: string;
}

export interface NdArrayValue {
  readonly kind: 'ndarray';
  readonly typeName: string;
  readonly dtype: string;
  readonly shape: readonly number[];
  readonly ndim?: number;
  readonly size?: number;
  readonly sampleRows: number;
  readonly sampleCols: number;
  readonly values: readonly (number | string | boolean | null)[];
  readonly slices?: readonly (readonly (number | string | boolean | null)[])[];
  readonly sliceLabels?: readonly string[];
  readonly min?: number | null;
  readonly max?: number | null;
  readonly mean?: number | null;
  readonly std?: number | null;
  readonly sum?: number | null;
  readonly trueCount?: number;
  readonly nanCount?: number;
  readonly infCount?: number;
  readonly truncated?: boolean;
}

export interface DataFrameColStats {
  readonly nullCount: number;
  readonly uniqueCount?: number;
  readonly min?: number | null;
  readonly max?: number | null;
  readonly mean?: number | null;
  readonly std?: number | null;
}

export interface DataFrameValue {
  readonly kind: 'dataframe';
  readonly typeName: 'DataFrame' | 'Series';
  readonly columns: readonly string[];
  readonly dtypes: readonly string[];
  readonly indexName?: string;
  readonly indexLabels: readonly string[];
  readonly rows: readonly (readonly (number | string | boolean | null)[])[];
  readonly colStats?: readonly DataFrameColStats[];
  readonly totalRows: number;
  readonly totalCols: number;
  readonly truncatedRows?: boolean;
  readonly truncatedCols?: boolean;
  readonly nullCount?: number;
}

export type TraceValue =
  | PrimitiveValue
  | ArrayValue
  | StlLinearValue
  | StlHeapValue
  | StlAssociativeValue
  | PairValue
  | StructValue
  | BitsetValue
  | NdArrayValue
  | DataFrameValue;

export interface FrameAliasTarget {
  frameId?: string;
  path: string[];
}

export interface CompactCallFrame {
  frameId: string;
  functionName: string;
  callSiteLine: number | null;
  args: Record<string, number>;
  locals: Record<string, number>;
  returnValueVid?: number;
  selfOwner?: FrameAliasTarget;
  refAliases?: Record<string, FrameAliasTarget>;
}

export interface KeyframeSnapshot {
  stepIndex: number;
  globals: Record<string, number>;
  callStack: CompactCallFrame[];
}

export interface FrameStateUpdate {
  frameIndex: number;
  removedLocals?: string[];
  removedArgs?: string[];
  argUpdates?: Record<string, number>;
  localUpdates?: Record<string, number>;
  returnValueVid?: number;
}

export interface StepStateDiff {
  removedGlobals?: string[];
  removedLocals?: string[];
  removedArgs?: string[];
  globalUpdates?: Record<string, number>;
  stackPopCount?: number;
  stackPushedFrames?: CompactCallFrame[];
  topFrameArgUpdates?: Record<string, number>;
  topFrameLocalUpdates?: Record<string, number>;
  topFrameReturnVid?: number;
  frameUpdates?: FrameStateUpdate[];
}

export interface MutationRecord {
  path: string;
  variableName: string;
  indices: number[];
  action: 'init' | 'update' | 'push' | 'pop' | 'insert' | 'erase' | 'swap' | 'sort';
  oldSummary?: string;
  newSummary: string;
}

export interface IoSnapshot {
  stdinCharsConsumed: number;
  stdoutLen: number;
  stdoutDelta: string;
}

export interface NarrationEvent {
  key: string;
  params?: Record<string, string | number>;
}

export type StepEventType =
  | 'line'
  | 'call'
  | 'return'
  | 'io_read'
  | 'io_write';

export type AccessOperation = 'read' | 'write' | 'return' | 'output';

export interface TraceAccessEvent {
  target: string;
  frameId?: string;
  op: AccessOperation;
  indices?: number[];
  range?: [number, number];
  valueSummary?: string;
}

export interface TraceStep {
  stepIndex: number;
  line: number;
  nextLine: number | null;
  eventType: StepEventType;
  diff: StepStateDiff;
  mutations: MutationRecord[];
  accesses?: TraceAccessEvent[];
  io: IoSnapshot;
  narration: NarrationEvent;
  milestone?: 'call' | 'return' | 'output';
}

export interface CompileDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface RuntimeDiagnostic {
  stepIndex: number;
  line: number;
  signal: string;
  message: string;
}

export type ViewType =
  | 'recursion_tree'
  | 'array_pointers'
  | 'binary_search'
  | 'monotonic_bars'
  | 'stl_container'
  | 'graph'
  | 'dp_table'
  | 'segment_tree'
  | 'ufds'
  | 'bitmask'
  | 'interactive'
  | 'math_sieve'
  | 'grid_maze'
  | 'tree_list'
  | 'trie'
  | 'dataframe'
  | 'sparse_table';

export interface InteractiveExchange {
  stepIndex: number;
  direction: 'program' | 'judge';
  text: string;
  queryIndex: number;
  missingFlush?: boolean;
  verdict?: 'AC' | 'WA' | 'QLE';
}

export interface VizDirective {
  id: string;
  type: ViewType;
  targetVar: string;
  line: number;
  options: Record<string, string | number | boolean | string[]>;
}

export interface DetectedView {
  id: string;
  type: ViewType;
  confidence: number;
  primaryVars: string[];
  options: Record<string, string | number | boolean | string[]>;
  title: string;
}

export interface CallGraphNode {
  frameId: string;
  parentFrameId: string | null;
  functionName: string;
  argsSummary: string;
  createdAtStep: number;
  returnedAtStep: number | null;
  returnValueSummary?: string;
  outcome: 'normal' | 'base_case' | 'memo_hit';
}

export interface FunctionRange {
  startLine: number;
  endLine: number;
}

export interface TraceMetadata {
  totalSteps: number;
  truncated: boolean;
  executionTimeMs: number;
  interactiveMode: boolean;
}

export interface TraceZramStats {
  totalPages: number;
  hotPages: number;
  compressedPages: number;
  rawBytes: number;
  compressedBytes: number;
  ratio: number;
}

export interface TraceZramHandle {
  readonly pageSize: number;
  readonly totalSteps: number;
  readonly stepLines: Uint32Array;
  readonly stdoutLens: Uint32Array;
  readonly milestones: Uint8Array;
  readonly eventTypes: Uint8Array;
  isPageHot(pageIdx: number): boolean;
  isStepHot(stepIndex: number): boolean;
  ensureStepHot(stepIndex: number): Promise<void>;
  prefetchAround(stepIndex: number): void;
  evictColdPages(keepStepIndex: number, maxHotPages?: number): void;
  compressAllCold(keepStepIndex: number, maxHotPages?: number): Promise<void>;
  pageHasVarMutation(pageIdx: number, varName: string): boolean;
  getStats(): TraceZramStats;
  dispose(): void;
}

export interface StdinRequestInfo {
  line: number;
  prompt?: string;
  targetName?: string;
  expectedType?: string;
}

export interface TracePayload {
  schemaVersion: '2.0.0';
  language: Language;
  status: 'ok' | 'compile_error' | 'runtime_error' | 'step_limit_exceeded' | 'memory_limit_exceeded' | 'timeout' | 'aborted' | 'waiting_for_input';
  sourceCode: string;
  stdin: string;
  fullStdout: string;
  compileErrors?: CompileDiagnostic[];
  runtimeError?: RuntimeDiagnostic | null;
  stdinRequest?: StdinRequestInfo;
  metadata: TraceMetadata;
  directives: VizDirective[];
  detectedViews: DetectedView[];
  callGraphNodes: Record<string, CallGraphNode>;
  functionRanges: Record<string, FunctionRange>;
  keyframeInterval: number;
  valuePool: TraceValue[];
  keyframes: Record<number, KeyframeSnapshot>;
  steps: TraceStep[];
  interactiveLog?: InteractiveExchange[];
  opsProfileData?: {
    comparisons: Uint32Array;
    recursiveCalls: Uint32Array;
    arrayAccesses: Uint32Array;
    stlOps: Uint32Array;
    totalOps: Uint32Array;
  };
  zram?: TraceZramHandle;
}

export interface ResolvedStepState {
  step: TraceStep;
  globals: Record<string, number>;
  callStack: CompactCallFrame[];
  activeVarVids: Record<string, number>;
}
