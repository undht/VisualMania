import type { AccessOperation, DetectedView, ViewType } from '../../types/trace';

export type StructureKind =
  | 'array'
  | 'matrix_2d'
  | 'dataframe'
  | 'string'
  | 'sparse_table'
  | 'segment_tree'
  | 'fenwick'
  | 'dp_table'
  | 'graph'
  | 'ufds'
  | 'bitmask'
  | 'stl_container'
  | 'trie'
  | 'grid_maze'
  | 'tree_list'
  | 'recursion'
  | 'interactive'
  | 'math_sieve'
  | 'struct'
  | 'scalar';

export type StructureInterpretation =
  | 'auto'
  | 'array_pointers'
  | 'dp_table'
  | 'dp_heatmap'
  | 'graph_adj'
  | 'graph_matrix'
  | 'sparse_table'
  | 'segment_tree'
  | 'fenwick'
  | 'ufds'
  | 'grid_maze'
  | 'bitmask'
  | 'stl_container'
  | 'trie'
  | 'tree_list'
  | 'recursion_tree'
  | 'math_sieve'
  | 'interactive';

export interface StructureSemanticHints {
  isPowerOfTwoWidth?: boolean;
  hasCompanionLogArray?: string;
  hasCompanionLazyArray?: string;
  hasCompanionBaseArray?: string;
  isBitmaskLike?: boolean;
  hasCharIndexOps?: boolean;
  isRagged?: boolean;
  rowCount?: number;
  colCount?: number;
  maxAbsValue?: number;
}

export interface StructureCandidate {
  /** Canonical deterministic ID (scope + path, e.g. "frame:f_1::st.st", "global::dp", "fn::solve"). */
  id: string;
  /** Compact user-facing label shown in the structure tray. */
  label: string;
  /** Variable path used to look up the container value in globals or the owning frame. */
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
