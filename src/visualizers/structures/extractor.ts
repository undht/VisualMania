import type {
  AccessOperation,
  DetectedView,
  ResolvedStepState,
  TraceAccessEvent,
  TracePayload,
  TraceValue,
  ViewType,
  VizDirective,
} from '../../types/trace';
import {
  getArrayElementAt,
  getArrayLength,
  readArrayElements,
  resolveScopedPathVid,
  resolveStepState,
} from '../../types/traceHelpers';
import { getLineFirstSeenMaps, getTraceSourceLines } from '../../utils/traceStepIndex';
import type {
  StructureActivity,
  StructureCandidate,
  StructureInterpretation,
  StructureKind,
  StructureSemanticHints,
} from './types';

const GRID_VAR_NAME_RE =
  /^(maze|board|tablero|bosque|forest|mapa|map|cuadricula|grid|campo|field|laberinto|lab|matriz|matrix|mat|terreno|ciudad|city|isla|island|plano|canvas|mundo|world|sala|room|nivel|level|arena|juego|game)$/i;
const NUMERIC_MAZE_NAME_RE = /^(maze|board|laberinto|tablero)$/i;
const NON_GRID_VAR_NAME_RE =
  /^(words?|palabras?|names?|nombres?|strs?|strings?|dict|diccionario|keys?|queries|cmds?|commands?|tokens?|lines?|lineas?|ans|res|result|out|output|trie)$/i;
const GRID_SYMBOL_RE = /[#.@*+\-_?]/;

const INTERPRETATIONS_BY_KIND: Record<StructureKind, StructureInterpretation[]> = {
  array: ['array_pointers', 'segment_tree', 'fenwick', 'ufds', 'math_sieve', 'bitmask'],
  matrix_2d: ['dp_table', 'dp_heatmap', 'sparse_table', 'graph_matrix', 'graph_adj', 'grid_maze', 'array_pointers'],
  // DataFrameVisualizer manages its own schema, table and numeric lenses.
  dataframe: ['auto'],
  dp_table: ['dp_table', 'dp_heatmap', 'sparse_table', 'graph_matrix', 'grid_maze'],
  sparse_table: ['sparse_table', 'dp_table', 'dp_heatmap', 'array_pointers'],
  segment_tree: ['segment_tree', 'array_pointers', 'fenwick'],
  fenwick: ['fenwick', 'segment_tree', 'array_pointers'],
  graph: ['graph_adj', 'graph_matrix', 'dp_table', 'grid_maze'],
  ufds: ['ufds', 'array_pointers'],
  bitmask: ['bitmask'],
  stl_container: ['stl_container', 'array_pointers'],
  trie: ['trie', 'dp_table'],
  grid_maze: ['grid_maze', 'dp_table', 'dp_heatmap', 'graph_matrix'],
  tree_list: ['tree_list', 'array_pointers'],
  recursion: ['recursion_tree'],
  interactive: ['interactive'],
  math_sieve: ['math_sieve', 'array_pointers'],
  string: ['array_pointers', 'trie'],
  struct: ['array_pointers'],
  scalar: ['bitmask'],
};

const VIEW_TO_KIND: Record<ViewType, StructureKind> = {
  recursion_tree: 'recursion',
  array_pointers: 'array',
  binary_search: 'array',
  monotonic_bars: 'array',
  stl_container: 'stl_container',
  graph: 'graph',
  dp_table: 'dp_table',
  segment_tree: 'segment_tree',
  ufds: 'ufds',
  bitmask: 'bitmask',
  interactive: 'interactive',
  math_sieve: 'math_sieve',
  grid_maze: 'grid_maze',
  tree_list: 'tree_list',
  trie: 'trie',
  dataframe: 'dataframe',
  sparse_table: 'sparse_table',
};

const executedTextCache = new WeakMap<TracePayload, Map<number, string>>();

function getExecutedSourceLinesText(trace: TracePayload, stepIndex: number): string {
  // Exact prefix text slices computed lazily per step for O(sourceLines) causality.
  let stepMap = executedTextCache.get(trace);
  if (!stepMap) {
    stepMap = new Map<number, string>();
    executedTextCache.set(trace, stepMap);
  }
  const existing = stepMap.get(stepIndex);
  if (existing !== undefined) return existing;

  const lines = getTraceSourceLines(trace);
  const { any } = getLineFirstSeenMaps(trace);
  const parts: string[] = [];
  for (let ln = 1; ln <= lines.length; ln++) {
    const firstSeen = any.get(ln);
    if (firstSeen !== undefined && firstSeen <= stepIndex) {
      parts.push(lines[ln - 1]);
    }
  }
  const text = parts.join('\n');
  if (stepMap.size < 64) stepMap.set(stepIndex, text);
  return text;
}

function getLeafName(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? path.slice(dot + 1) : path;
}

function getParentPrefix(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? path.slice(0, dot) : '';
}

function isLogTableArray(trace: TracePayload, val: TraceValue): boolean {
  if (val.kind !== 'array' || val.is2D) return false;
  const elems = readArrayElements(val);
  if (elems.length < 3 || elems.length > 100000) return false;
  let checked = 0;
  const limit = Math.min(elems.length, 32);
  for (let i = 1; i < limit; i++) {
    const ev = trace.valuePool[elems[i]];
    if (!ev || ev.kind !== 'primitive' || typeof ev.value === 'boolean') return false;
    const n = Number(ev.value);
    if (!Number.isInteger(n) || n !== Math.floor(Math.log2(i))) return false;
    checked++;
  }
  return checked >= 2;
}

function inspect2DArray(
  trace: TracePayload,
  arrVid: number
): {
  rows: number;
  cols: number;
  isUniform: boolean;
  isRagged: boolean;
  isCharGrid: boolean;
  isPairRows: boolean;
  isNumericMatrix: boolean;
  maxAbsValue: number;
} {
  const val = trace.valuePool[arrVid];
  if (!val || val.kind !== 'array') {
    return {
      rows: 0,
      cols: 0,
      isUniform: false,
      isRagged: false,
      isCharGrid: false,
      isPairRows: false,
      isNumericMatrix: false,
      maxAbsValue: 0,
    };
  }
  const rowVids = readArrayElements(val);
  const rows = rowVids.length;
  if (rows === 0) {
    return {
      rows: 0,
      cols: 0,
      isUniform: false,
      isRagged: false,
      isCharGrid: false,
      isPairRows: false,
      isNumericMatrix: false,
      maxAbsValue: 0,
    };
  }

  const firstRow = trace.valuePool[rowVids[0]];
  if (firstRow?.kind === 'primitive' && firstRow.typeName === 'string') {
    let cols = -1;
    let uniform = true;
    let hasSymbol = false;
    let allDigits = true;
    let allUpperOrSymbol = true;
    let hasLower = false;
    const distinct = new Set<string>();
    for (let r = 0; r < Math.min(rows, 100); r++) {
      const rv = trace.valuePool[rowVids[r]];
      if (!rv || rv.kind !== 'primitive' || rv.typeName !== 'string') {
        uniform = false;
        break;
      }
      const str = String(rv.value ?? '');
      if (str.length > 0) {
        if (cols < 0) cols = str.length;
        else if (str.length !== cols) uniform = false;
        for (let i = 0; i < str.length; i++) {
          const ch = str[i];
          distinct.add(ch);
          if (GRID_SYMBOL_RE.test(ch)) hasSymbol = true;
          if (ch < '0' || ch > '9') allDigits = false;
          if (ch >= 'a' && ch <= 'z') {
            hasLower = true;
            allUpperOrSymbol = false;
          } else if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || GRID_SYMBOL_RE.test(ch) || ch === ' ')) {
            allUpperOrSymbol = false;
          }
        }
      }
    }
    const isContentGrid =
      hasSymbol ||
      (allDigits && distinct.size <= 10) ||
      (allUpperOrSymbol && !hasLower && distinct.size <= 8 && rows * Math.max(0, cols) >= 6);
    return {
      rows,
      cols: Math.max(0, cols),
      isUniform: uniform && cols > 0,
      isRagged: !uniform,
      isCharGrid: uniform && rows >= 2 && cols >= 2 && isContentGrid,
      isPairRows: false,
      isNumericMatrix: false,
      maxAbsValue: 0,
    };
  }

  let minCols = Infinity;
  let maxCols = 0;
  let allChar = true;
  let allNumeric = true;
  let hasPair = false;
  let maxAbs = 0;
  const sampleRows = Math.min(rows, 64);

  for (let r = 0; r < sampleRows; r++) {
    const rv = trace.valuePool[rowVids[r]];
    if (!rv || rv.kind !== 'array') {
      allChar = false;
      allNumeric = false;
      continue;
    }
    const len = getArrayLength(rv);
    if (len < minCols) minCols = len;
    if (len > maxCols) maxCols = len;
    const sampleCols = Math.min(len, 64);
    for (let c = 0; c < sampleCols; c++) {
      const cv = trace.valuePool[getArrayElementAt(rv, c)!];
      if (!cv) continue;
      if (cv.kind === 'pair' || cv.kind === 'struct') {
        hasPair = true;
        allNumeric = false;
        allChar = false;
      } else if (cv.kind === 'primitive') {
        if (cv.typeName !== 'char') allChar = false;
        if (cv.typeName === 'string' || cv.typeName === 'char') {
          if (cv.typeName === 'string') allNumeric = false;
        } else {
          const num = Math.abs(Number(cv.value ?? 0));
          if (Number.isFinite(num) && num > maxAbs) maxAbs = num;
        }
      } else {
        allNumeric = false;
        allChar = false;
      }
    }
  }

  if (minCols === Infinity) minCols = 0;
  return {
    rows,
    cols: maxCols,
    isUniform: maxCols > 0 && minCols === maxCols,
    isRagged: maxCols > minCols,
    isCharGrid: allChar && rows >= 2 && maxCols >= 2,
    isPairRows: hasPair,
    isNumericMatrix: allNumeric && !hasPair && maxCols > 0,
    maxAbsValue: maxAbs,
  };
}

function getArray1DElementsMaxAbs(trace: TracePayload, arrVid: number): number {
  const val = trace.valuePool[arrVid];
  if (!val || val.kind !== 'array') return 0;
  const len = Math.min(getArrayLength(val), 128);
  let maxAbs = 0;
  for (let i = 0; i < len; i++) {
    const cv = trace.valuePool[getArrayElementAt(val, i)!];
    if (cv?.kind === 'primitive' && typeof cv.value !== 'string') {
      const n = Math.abs(Number(cv.value ?? 0));
      if (Number.isFinite(n) && n > maxAbs) maxAbs = n;
    }
  }
  return maxAbs;
}

function isPowerOfTwo(n: number): boolean {
  return n >= 2 && (n & (n - 1)) === 0;
}

function makeCandidateId(frameId: string | number | undefined, varPath: string, kind: 'var' | 'function' | 'directive', dirId?: string): string {
  if (kind === 'directive' && dirId) return `dir::${dirId}`;
  if (kind === 'function') return `fn::${varPath}`;
  const scope = frameId === undefined || frameId === 'global' ? 'global' : `frame:${String(frameId)}`;
  return `${scope}::${varPath}`;
}

export function resolveStructureVid(
  trace: TracePayload | null,
  resolved: ResolvedStepState | null,
  varPath: string,
  explicitFrameId?: string | number
): number | undefined {
  if (!trace || !resolved || !varPath) return undefined;
  return resolveScopedPathVid(
    trace,
    resolved,
    varPath,
    explicitFrameId !== undefined ? String(explicitFrameId) : undefined
  );
}

interface RawVarEntry {
  varPath: string;
  vid: number;
  frameId: string | 'global';
  scopeKind: 'global' | 'local' | 'member';
  parentId?: string;
}

function collectRawVariables(
  trace: TracePayload,
  resolved: ResolvedStepState
): RawVarEntry[] {
  const entries: RawVarEntry[] = [];
  const pythonClaimedVids = new Set<number>();

  const pushStructFields = (
    prefixPath: string,
    structVid: number,
    frameId: string | 'global',
    parentId: string,
    depth: number
  ) => {
    if (depth >= 4) return;
    const stVal = trace.valuePool[structVid];
    if (!stVal || stVal.kind !== 'struct') return;
    for (const [field, fieldVid] of Object.entries(stVal.fields)) {
      const fv = trace.valuePool[fieldVid];
      if (!fv) continue;
      if (fv.kind === 'struct') {
        const subId = makeCandidateId(frameId, `${prefixPath}.${field}`, 'var');
        pushStructFields(`${prefixPath}.${field}`, fieldVid, frameId, subId, depth + 1);
      } else if (
        fv.kind === 'array' ||
        fv.kind === 'stl_linear' ||
        fv.kind === 'stl_heap' ||
        fv.kind === 'stl_associative' ||
        fv.kind === 'bitset' ||
        (fv.kind === 'primitive' && fv.typeName === 'string' && String(fv.value).length > 0)
      ) {
        if (trace.language === 'python' && fv.kind !== 'primitive') {
          if (pythonClaimedVids.has(fieldVid)) continue;
          pythonClaimedVids.add(fieldVid);
        }
        entries.push({
          varPath: `${prefixPath}.${field}`,
          vid: fieldVid,
          frameId,
          scopeKind: 'member',
          parentId,
        });
      }
    }
  };

  const pushBinding = (
    name: string,
    vid: number,
    frameId: string | 'global',
    scopeKind: 'global' | 'local'
  ) => {
    if (name.startsWith('__')) return;
    const val = trace.valuePool[vid];
    if (!val) return;
    if (val.kind === 'struct') {
      const stId = makeCandidateId(frameId, name, 'var');
      if (trace.language === 'python') {
        if (pythonClaimedVids.has(vid)) return;
        pythonClaimedVids.add(vid);
      }
      pushStructFields(name, vid, frameId, stId, 0);
      return;
    }
    if (
      val.kind === 'dataframe' ||
      val.kind === 'ndarray' ||
      val.kind === 'array' ||
      val.kind === 'stl_linear' ||
      val.kind === 'stl_heap' ||
      val.kind === 'stl_associative' ||
      val.kind === 'bitset' ||
      (val.kind === 'primitive' && val.typeName === 'string' && String(val.value).length > 0) ||
      (val.kind === 'primitive' && /^(mask|bitmask)$/i.test(name))
    ) {
      if (trace.language === 'python' && val.kind !== 'primitive') {
        if (pythonClaimedVids.has(vid)) return;
        pythonClaimedVids.add(vid);
      }
      entries.push({ varPath: name, vid, frameId, scopeKind });
    }
  };

  for (const [name, vid] of Object.entries(resolved.globals)) {
    pushBinding(name, vid, 'global', 'global');
  }

  for (const frame of resolved.callStack) {
    const ownerFields = new Set<string>();
    if (frame.selfOwner) {
      const ownerPath = frame.selfOwner.path.join('.');
      const ownerVid = resolveScopedPathVid(trace, resolved, ownerPath, frame.selfOwner.frameId ?? 'global');
      const ownerVal = ownerVid !== undefined ? trace.valuePool[ownerVid] : undefined;
      if (ownerVal?.kind === 'struct') {
        for (const k of Object.keys(ownerVal.fields)) ownerFields.add(k);
      }
    }

    const argAliases = frame.refAliases ?? {};
    for (const [argName, vid] of Object.entries(frame.args)) {
      if (trace.language === 'python' && argName === 'self') continue;
      const alias = argAliases[argName];
      if (alias) {
        const canonicalVid = resolveScopedPathVid(
          trace,
          resolved,
          alias.path.join('.'),
          alias.frameId ?? 'global'
        );
        if (canonicalVid !== undefined) continue;
      }
      pushBinding(argName, vid, frame.frameId, 'local');
    }

    for (const [localName, vid] of Object.entries(frame.locals)) {
      if (ownerFields.has(localName) && !Object.prototype.hasOwnProperty.call(frame.args, localName)) {
        continue;
      }
      pushBinding(localName, vid, frame.frameId, 'local');
    }
  }

  return entries;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectFenwickPattern(leafName: string, executedCode: string): boolean {
  if (/^(bit|fenwick)$/i.test(leafName)) return true;
  if (!executedCode.includes('&') || !executedCode.includes('-')) return false;
  const escaped = escapeRegExp(leafName);
  const hasBitOp = /&\s*-|\(\s*\w+\s*\+\s*1\s*\)\s*&\s*-\s*\(/.test(executedCode);
  return hasBitOp && new RegExp(`\\b${escaped}\\s*\\[`).test(executedCode);
}

function detectSegTreePattern(
  trace: TracePayload,
  stepIndex: number,
  val: TraceValue,
  varPath: string,
  leafName: string,
  len: number,
  executedCode: string
): boolean {
  if (len < 4 || isLogTableArray(trace, val)) return false;
  const escaped = escapeRegExp(leafName);
  const accessesArr = new RegExp(`\\b${escaped}\\s*\\[`).test(executedCode);
  if (!accessesArr) return false;

  const hasDirectTreeIdx = new RegExp(
    `\\b${escaped}\\s*\\[[^\\]]*(?:<<\\s*1|>>\\s*1|\\*\\s*2|2\\s*\\*)`
  ).test(executedCode);
  const hasShiftIndexing = /\b(\w+)\s*(<<\s*1(\s*\|\s*1)?|>>\s*1)/.test(executedCode);
  const hasRecursiveNodeMul = /\b(2\s*\*\s*\w+|\w+\s*\*\s*2)\s*(\+\s*[12])?/.test(executedCode);
  const hasMidSplit = /\b(tm|mid)\s*=\s*\(?(\w+\s*\+\s*\w+)\)?\s*(\/|>>)\s*2|\+\s*\(\w+\s*-\s*\w+\)\s*\/\s*2/.test(executedCode);

  if (hasDirectTreeIdx && hasShiftIndexing && len % 2 === 0 && len >= 6) return true;
  if (hasMidSplit && (hasDirectTreeIdx || hasRecursiveNodeMul || hasShiftIndexing)) {
    for (const node of Object.values(trace.callGraphNodes)) {
      if (node.createdAtStep <= stepIndex && node.parentFrameId) {
        const parent = trace.callGraphNodes[node.parentFrameId];
        if (parent && parent.functionName === node.functionName) return true;
      }
    }
    return hasDirectTreeIdx || /^(tree|seg|segtree|st|t)$/i.test(leafName);
  }
  return /^(segtree|seg_tree)$/i.test(leafName) && (len >= 4 || getParentPrefix(varPath).length > 0);
}

function getDirectiveForEntry(
  directives: VizDirective[],
  entry: RawVarEntry
): VizDirective | undefined {
  return directives.find((d) => {
    const t = d.targetVar;
    return d.type !== 'recursion_tree' && (t === entry.varPath || t === getLeafName(entry.varPath));
  });
}

export function extractStructureCandidates(
  trace: TracePayload,
  stepIndex: number,
  providedResolved?: ResolvedStepState | null
): StructureCandidate[] {
  const resolved = providedResolved ?? resolveStepState(trace, stepIndex);
  if (!resolved) return [];

  const executedCode = getExecutedSourceLinesText(trace, stepIndex);
  const rawEntries = collectRawVariables(trace, resolved);
  const usedDirectiveIds = new Set<string>();
  const auxiliaryUsed = new Set<string>();

  const AUX_KEYS = [
    'dist', 'visited', 'vis', 'lazy', 'rank', 'size', 'mst', 'indeg',
    'rows', 'cols', 'left', 'right', 'next', 'end', 'is_end',
  ];
  for (const d of trace.directives) {
    for (const k of AUX_KEYS) {
      const ov = d.options?.[k];
      if (typeof ov === 'string') auxiliaryUsed.add(ov);
    }
  }

  // Precompute same-scope sibling metadata (e.g. companion log arrays, strings, lazy arrays)
  const siblingMetaByScope = new Map<
    string,
    {
      logArrays: Array<{ varPath: string; len: number }>;
      strings: Array<{ varPath: string; len: number }>;
      oneDArrays: Array<{ varPath: string; len: number }>;
    }
  >();

  for (const entry of rawEntries) {
    const scopeKey = `${entry.frameId}::${getParentPrefix(entry.varPath)}`;
    let meta = siblingMetaByScope.get(scopeKey);
    if (!meta) {
      meta = { logArrays: [], strings: [], oneDArrays: [] };
      siblingMetaByScope.set(scopeKey, meta);
    }
    const val = trace.valuePool[entry.vid];
    if (!val) continue;
    if (val.kind === 'array' && !val.is2D) {
      const len = getArrayLength(val);
      meta.oneDArrays.push({ varPath: entry.varPath, len });
      if (isLogTableArray(trace, val)) {
        meta.logArrays.push({ varPath: entry.varPath, len });
      }
    } else if (val.kind === 'primitive' && val.typeName === 'string') {
      meta.strings.push({ varPath: entry.varPath, len: String(val.value ?? '').length });
    }
  }

  const labelCounts = new Map<string, number>();
  for (const entry of rawEntries) {
    labelCounts.set(entry.varPath, (labelCounts.get(entry.varPath) ?? 0) + 1);
  }
  const frameNameById = new Map<string, string>();
  for (const f of resolved.callStack) frameNameById.set(f.frameId, f.functionName);

  const candidates: StructureCandidate[] = [];

  for (const entry of rawEntries) {
    if (auxiliaryUsed.has(entry.varPath) || auxiliaryUsed.has(getLeafName(entry.varPath))) {
      // Allow explicit inspection in tray only if not already merged as primary? Keep auxiliary vars available when mutated unless directive owns them
    }
    const val = trace.valuePool[entry.vid];
    if (!val) continue;

    const leafName = getLeafName(entry.varPath);
    const scopeKey = `${entry.frameId}::${getParentPrefix(entry.varPath)}`;
    const siblings = siblingMetaByScope.get(scopeKey);
    const ownerFrameOpt = entry.frameId === 'global' ? undefined : entry.frameId;
    const directive = getDirectiveForEntry(trace.directives, entry);
    if (directive) usedDirectiveIds.add(directive.id);

    const dupCount = labelCounts.get(entry.varPath) ?? 1;
    const fnName = ownerFrameOpt ? frameNameById.get(ownerFrameOpt) : undefined;
    const label =
      dupCount > 1 && fnName
        ? `${entry.varPath} (${fnName.split('::').pop()})`
        : entry.varPath;

    let kind: StructureKind = 'array';
    let defaultViewType: ViewType = 'array_pointers';
    let dimensions: number[] = [];
    const semanticHints: StructureSemanticHints = {};
    const extraOptions: Record<string, string | number | boolean | string[]> = {
      ...(directive?.options ?? {}),
      ...(ownerFrameOpt ? { ownerFrameId: ownerFrameOpt } : {}),
    };

    if (val.kind === 'dataframe' || val.kind === 'ndarray') {
      kind = 'dataframe';
      defaultViewType = 'dataframe';
      dimensions = val.kind === 'dataframe' ? [val.totalRows, val.totalCols] : [...val.shape];
    } else if (val.kind === 'array') {
      const len = getArrayLength(val);
      if (val.is2D) {
        const info = inspect2DArray(trace, entry.vid);
        dimensions = info.cols > 0 ? [info.rows, info.cols] : [info.rows];
        semanticHints.rowCount = info.rows;
        semanticHints.colCount = info.cols;
        semanticHints.isRagged = info.isRagged;
        semanticHints.maxAbsValue = info.maxAbsValue;

        const companionLog = siblings?.logArrays.find(
          (l) => l.varPath !== entry.varPath && l.len >= info.rows
        );
        const companionStr =
          siblings?.strings[0] ??
          rawEntries.find((e) => trace.valuePool[e.vid]?.typeName === 'string');

        const cleanedCodeForBits = executedCode
          .replace(/\b(?:std::)?(?:cout|cerr|clog)\b[^;\n]*/g, '')
          .replace(/\b(?:1|1U|1LL|1ULL)\s*<<\s*(?:\(\s*)?[a-zA-Z_]\w*(?:\s*-\s*1\s*)?\)?/g, 'POW2');
        const hasBitOpsInCode =
          /(?:^|[^|])\|(?:[^|]|$)/.test(cleanedCodeForBits) ||
          /<<|\b__builtin_popcount(?:ll)?\b/.test(cleanedCodeForBits);
        const hasCharAlphaSub = /-\s*'a'|-\s*'A'/.test(executedCode);
        const maxSparseCols = Math.ceil(Math.log2(Math.max(2, info.rows))) + 2;
        const looksLikeSparseTable =
          info.isNumericMatrix &&
          info.isUniform &&
          info.rows >= 2 &&
          info.cols >= 2 &&
          info.cols <= maxSparseCols &&
          (companionLog !== undefined ||
            /\b__lg\s*\(/.test(executedCode) ||
            (/\b1\s*<<\s*\([^)]*-\s*1\)/.test(executedCode) && hasBitOpsInCode));

        if (directive) {
          defaultViewType = directive.type;
          kind = VIEW_TO_KIND[directive.type] ?? 'matrix_2d';
        } else if (/^(trie)$/i.test(leafName)) {
          kind = 'trie';
          defaultViewType = 'trie';
        } else if (
          (!NON_GRID_VAR_NAME_RE.test(leafName) && info.isUniform && (info.isCharGrid || (GRID_VAR_NAME_RE.test(leafName) && info.cols >= 1))) ||
          NUMERIC_MAZE_NAME_RE.test(leafName)
        ) {
          kind = 'grid_maze';
          defaultViewType = 'grid_maze';
        } else if (looksLikeSparseTable) {
          kind = 'sparse_table';
          defaultViewType = 'sparse_table';
          if (companionLog) semanticHints.hasCompanionLogArray = companionLog.varPath;
          if (hasBitOpsInCode) semanticHints.isBitmaskLike = true;
          if (hasCharAlphaSub && info.maxAbsValue < 1 << 26) semanticHints.hasCharIndexOps = true;
          if (companionLog) extraOptions.logVar = companionLog.varPath;
          if (companionStr) extraOptions.textVar = companionStr.varPath;
        } else if (/^(adj|graph|g)$/i.test(leafName) || (info.isRagged && info.isPairRows)) {
          kind = 'graph';
          defaultViewType = 'graph';
        } else if (info.isPairRows && !info.isNumericMatrix) {
          kind = 'graph';
          defaultViewType = 'graph';
        } else if (info.isUniform && info.isNumericMatrix) {
          kind = 'dp_table';
          defaultViewType = 'dp_table';
          if (companionLog) semanticHints.hasCompanionLogArray = companionLog.varPath;
          if (hasBitOpsInCode) semanticHints.isBitmaskLike = true;
          if (hasCharAlphaSub && info.maxAbsValue < 1 << 26) semanticHints.hasCharIndexOps = true;
        } else {
          kind = 'matrix_2d';
          defaultViewType = 'dp_table';
        }
      } else {
        dimensions = [len];
        semanticHints.isPowerOfTwoWidth = isPowerOfTwo(len);
        semanticHints.maxAbsValue = getArray1DElementsMaxAbs(trace, entry.vid);

        if (directive) {
          defaultViewType = directive.type;
          kind = directive.options?.mode === 'fenwick' ? 'fenwick' : VIEW_TO_KIND[directive.type] ?? 'array';
        } else if (/^(parent|par|dsu)$/i.test(leafName)) {
          kind = 'ufds';
          defaultViewType = 'ufds';
        } else if (detectFenwickPattern(leafName, executedCode)) {
          kind = 'fenwick';
          defaultViewType = 'segment_tree';
          extraOptions.mode = 'fenwick';
        } else if (detectSegTreePattern(trace, stepIndex, val, entry.varPath, leafName, len, executedCode)) {
          kind = 'segment_tree';
          defaultViewType = 'segment_tree';
          const companionLazy = siblings?.oneDArrays.find(
            (o) =>
              o.varPath !== entry.varPath &&
              o.len === len &&
              /lazy|tag|prop|add/i.test(getLeafName(o.varPath))
          );
          if (companionLazy) {
            semanticHints.hasCompanionLazyArray = companionLazy.varPath;
            extraOptions.lazy = getLeafName(companionLazy.varPath);
            extraOptions.lazyPath = companionLazy.varPath;
          }
          const companionBase = siblings?.oneDArrays.find(
            (o) => o.varPath !== entry.varPath && o.len * 2 <= len && !isLogTableArray(trace, trace.valuePool[rawEntries.find((e) => e.varPath === o.varPath && e.frameId === entry.frameId)?.vid ?? 0] ?? { kind: 'primitive', typeName: 'int', value: 0 })
          );
          if (companionBase) {
            semanticHints.hasCompanionBaseArray = companionBase.varPath;
          }
        } else if (/^(is_prime|sieve|criba|primes?|primos?)$/i.test(leafName)) {
          kind = 'math_sieve';
          defaultViewType = 'math_sieve';
          extraOptions.mode = 'sieve';
        } else {
          kind = 'array';
          defaultViewType = 'array_pointers';
        }
      }
    } else if (
      val.kind === 'stl_linear' ||
      val.kind === 'stl_heap' ||
      val.kind === 'stl_associative' ||
      val.kind === 'bitset'
    ) {
      const sz =
        val.kind === 'stl_linear'
          ? val.elementVids.length
          : val.kind === 'stl_heap'
          ? val.heapNodeVids.length
          : val.kind === 'stl_associative'
          ? val.entries.length
          : val.width;
      dimensions = [sz];
      if (directive) {
        defaultViewType = directive.type;
        kind = VIEW_TO_KIND[directive.type] ?? 'stl_container';
      } else if (val.kind === 'bitset') {
        kind = 'stl_container';
        defaultViewType = 'stl_container';
      } else {
        kind = 'stl_container';
        defaultViewType = 'stl_container';
      }
    } else if (val.kind === 'primitive' && val.typeName === 'string') {
      const strLen = String(val.value ?? '').length;
      dimensions = [strLen];
      kind = 'string';
      defaultViewType = directive?.type ?? 'array_pointers';
    } else {
      dimensions = [1];
      kind = directive ? VIEW_TO_KIND[directive.type] ?? 'bitmask' : 'bitmask';
      defaultViewType = directive?.type ?? 'bitmask';
    }

    const id = makeCandidateId(entry.frameId, entry.varPath, 'var');
    extraOptions.structureId = id;

    const view: DetectedView = {
      id: directive?.id ?? `v4_${id}`,
      type: defaultViewType,
      confidence: directive ? 1.0 : kind === 'sparse_table' || kind === 'segment_tree' ? 0.96 : 0.88,
      primaryVars: [entry.varPath],
      options: extraOptions,
      title: entry.varPath,
    };

    candidates.push({
      id,
      label,
      varPath: entry.varPath,
      kind,
      defaultViewType,
      supportedInterpretations: [...INTERPRETATIONS_BY_KIND[kind]],
      dimensions,
      valueId: entry.vid,
      frameId: entry.frameId,
      scopeKind: entry.scopeKind,
      ...(entry.parentId ? { parentId: entry.parentId } : {}),
      view,
      ...(directive ? { isDirective: true } : {}),
      semanticHints,
    });
  }

  // An annotated function can show its root call before a nested call occurs.
  const seenRecursiveFns = new Set<string>();
  const frameCountByFn = new Map<string, number>();
  for (const node of Object.values(trace.callGraphNodes)) {
    if (node.createdAtStep > stepIndex) continue;
    frameCountByFn.set(node.functionName, (frameCountByFn.get(node.functionName) ?? 0) + 1);
    if (node.parentFrameId) {
      const parent = trace.callGraphNodes[node.parentFrameId];
      if (parent && parent.createdAtStep <= stepIndex && parent.functionName === node.functionName) {
        seenRecursiveFns.add(node.functionName);
      }
    }
  }
  const recursionDirectives = new Map(
    trace.directives.filter(d => d.type === 'recursion_tree').map(d => [d.targetVar, d])
  );
  for (const name of recursionDirectives.keys()) {
    if (frameCountByFn.has(name)) seenRecursiveFns.add(name);
  }
  for (const fnName of seenRecursiveFns) {
    const directive = recursionDirectives.get(fnName);
    const id = makeCandidateId(undefined, fnName, 'function');
    const view: DetectedView = {
      id: directive?.id ?? `v4_rec_${fnName}`,
      type: 'recursion_tree',
      confidence: directive ? 1 : 0.98,
      primaryVars: [fnName],
      options: { ...directive?.options, structureId: id },
      title: `${fnName}()`,
    };
    candidates.push({
      id,
      label: `${fnName}()`,
      varPath: fnName,
      kind: 'recursion',
      defaultViewType: 'recursion_tree',
      supportedInterpretations: ['recursion_tree'],
      dimensions: [frameCountByFn.get(fnName) ?? 1],
      valueId: -1,
      scopeKind: 'function',
      ...(directive ? { isDirective: true } : {}),
      view,
    });
  }

  // Interactive judge / explicit unattached directives that have already started by stepIndex
  for (const dir of trace.directives) {
    if (usedDirectiveIds.has(dir.id)) continue;
    if (dir.type === 'interactive') {
      const hasStarted =
        (trace.interactiveLog?.some((ex) => ex.stepIndex <= stepIndex) ?? false) ||
        stepIndex >= 0;
      if (!hasStarted) continue;
      const id = makeCandidateId(undefined, dir.targetVar || 'interactive', 'directive', dir.id);
      candidates.push({
        id,
        label: dir.targetVar || 'Interactive',
        varPath: dir.targetVar || 'interactive',
        kind: 'interactive',
        defaultViewType: 'interactive',
        supportedInterpretations: ['interactive'],
        dimensions: [trace.interactiveLog?.filter((ex) => ex.stepIndex <= stepIndex).length ?? 0],
        valueId: -1,
        scopeKind: 'directive',
        view: {
          id: dir.id,
          type: 'interactive',
          confidence: 1.0,
          primaryVars: [dir.targetVar],
          options: { ...(dir.options || {}), structureId: id },
          title: dir.targetVar || 'Interactive',
        },
        isDirective: true,
      });
    }
  }

  return candidates;
}

export function interpretCandidateView(
  candidate: StructureCandidate,
  interpretation: StructureInterpretation
): DetectedView {
  if (interpretation === 'auto') return candidate.view;

  const baseOptions: Record<string, string | number | boolean | string[]> = {
    ...(candidate.view.options ?? {}),
    ...(candidate.frameId !== undefined && candidate.frameId !== 'global'
      ? { ownerFrameId: candidate.frameId }
      : {}),
    structureId: candidate.id,
  };
  const { mode: _omitMode, ...cleanOptions } = baseOptions;

  switch (interpretation) {
    case 'dp_heatmap':
      return { ...candidate.view, type: 'dp_table', options: { ...baseOptions, mode: 'heatmap' } };
    case 'graph_matrix':
      return { ...candidate.view, type: 'graph', options: { ...baseOptions, mode: 'adj_matrix' } };
    case 'graph_adj':
      return { ...candidate.view, type: 'graph', options: { ...baseOptions, mode: 'adj_list' } };
    case 'fenwick':
      return { ...candidate.view, type: 'segment_tree', options: { ...baseOptions, mode: 'fenwick' } };
    case 'sparse_table':
      return { ...candidate.view, type: 'sparse_table', options: { ...cleanOptions } };
    case 'dp_table':
      return { ...candidate.view, type: 'dp_table', options: { ...cleanOptions } };
    case 'segment_tree':
      return { ...candidate.view, type: 'segment_tree', options: { ...cleanOptions } };
    default:
      return {
        ...candidate.view,
        type: interpretation as ViewType,
        options: baseOptions,
      };
  }
}

export function getStepActivities(
  trace: TracePayload,
  stepIndex: number,
  candidates: StructureCandidate[],
  providedResolved?: ResolvedStepState | null
): StructureActivity[] {
  const step = trace.steps[stepIndex];
  if (!step) return [];

  const resolved = providedResolved ?? resolveStepState(trace, stepIndex);
  const byScopeAndPath = new Map<string, StructureCandidate>();
  const byPathOnly = new Map<string, StructureCandidate[]>();
  for (const c of candidates) {
    const scopeKey = `${c.frameId !== undefined ? String(c.frameId) : 'global'}::${c.varPath}`;
    byScopeAndPath.set(scopeKey, c);
    const list = byPathOnly.get(c.varPath) ?? [];
    list.push(c);
    byPathOnly.set(c.varPath, list);
  }

  const matchCandidate = (target: string, frameId?: string): StructureCandidate | undefined => {
    if (frameId !== undefined) {
      const exact = byScopeAndPath.get(`${frameId}::${target}`);
      if (exact) return exact;
    }
    const globalMatch = byScopeAndPath.get(`global::${target}`);
    if (globalMatch) return globalMatch;
    const list = byPathOnly.get(target);
    if (!list || list.length === 0) return undefined;
    // Prefer deepest stack frame match when frameId wasn't provided (e.g. legacy mutations)
    if (list.length === 1) return list[0];
    if (resolved) {
      for (let i = resolved.callStack.length - 1; i >= 0; i--) {
        const fid = resolved.callStack[i].frameId;
        const found = list.find((c) => String(c.frameId) === fid);
        if (found) return found;
      }
    }
    return list[0];
  };

  const result: StructureActivity[] = [];
  const seenKeys = new Set<string>();
  const pushActivity = (act: StructureActivity) => {
    const idxKey = act.indices?.join(',') ?? '';
    const rKey = act.range ? `${act.range[0]}..${act.range[1]}` : '';
    const k = `${act.structureId}|${act.operation}|${idxKey}|${rKey}`;
    if (seenKeys.has(k)) return;
    seenKeys.add(k);
    result.push(act);
  };

  const events: TraceAccessEvent[] | undefined = step.accesses;
  if (events && events.length > 0) {
    for (const ev of events) {
      const cand = matchCandidate(ev.target, ev.frameId);
      if (!cand) continue;
      pushActivity({
        structureId: cand.id,
        target: cand.varPath,
        operation: ev.op,
        indices: ev.indices,
        range: ev.range,
        stepIndex,
        valueSummary: ev.valueSummary,
        frameId: ev.frameId,
      });
    }
  }

  // Fallback for traces/mutators that only populated MutationRecord (e.g. Python fast path or legacy traces)
  if (step.mutations && step.mutations.length > 0) {
    for (const mut of step.mutations) {
      const op: AccessOperation = 'write';
      const cand = matchCandidate(mut.variableName);
      if (!cand) continue;
      pushActivity({
        structureId: cand.id,
        target: cand.varPath,
        operation: op,
        indices: mut.indices.length > 0 ? mut.indices : undefined,
        stepIndex,
        valueSummary: mut.newSummary,
      });
    }
  }

  // Recursive step activity (call / return on active recursive function candidate)
  const topFrame = resolved?.callStack[resolved.callStack.length - 1];
  if (topFrame) {
    const recCand = candidates.find((c) => c.kind === 'recursion' && c.varPath === topFrame.functionName);
    if (recCand && (step.eventType === 'call' || step.eventType === 'return')) {
      pushActivity({
        structureId: recCand.id,
        target: recCand.varPath,
        operation: step.eventType === 'return' ? 'return' : 'read',
        stepIndex,
        frameId: topFrame.frameId,
      });
    }
  }

  return result;
}

export function indexActivitiesByStructure(
  activities: StructureActivity[]
): Map<string, { reads: StructureActivity[]; writes: StructureActivity[]; returns: StructureActivity[]; outputs: StructureActivity[] }> {
  const map = new Map<
    string,
    { reads: StructureActivity[]; writes: StructureActivity[]; returns: StructureActivity[]; outputs: StructureActivity[] }
  >();
  for (const act of activities) {
    let bucket = map.get(act.structureId);
    if (!bucket) {
      bucket = { reads: [], writes: [], returns: [], outputs: [] };
      map.set(act.structureId, bucket);
    }
    if (act.operation === 'write') bucket.writes.push(act);
    else if (act.operation === 'return') bucket.returns.push(act);
    else if (act.operation === 'output') bucket.outputs.push(act);
    else bucket.reads.push(act);
  }
  return map;
}
