import type { ArrayValue, CallGraphNode, DetectedView, VizDirective } from '../../types/trace';
import { getArrayLength, readArrayElements, type ValuePoolBuilder } from '../../types/traceHelpers';

const GRID_VAR_NAME_RE =
  /^(maze|board|tablero|bosque|forest|mapa|map|cuadricula|grid|campo|field|laberinto|lab|matriz|matrix|mat|terreno|ciudad|city|isla|island|plano|canvas|mundo|world|sala|room|nivel|level|arena|juego|game)$/i;

const NUMERIC_MAZE_NAME_RE = /^(maze|board|laberinto|tablero)$/i;

const NON_GRID_VAR_NAME_RE =
  /^(words?|palabras?|names?|nombres?|strs?|strings?|dict|diccionario|keys?|queries|cmds?|commands?|tokens?|lines?|lineas?|ans|res|result|out|output|trie)$/i;

const GRID_SYMBOL_RE = /[#.@*+\-_?]/;

function isCharGridArray(
  name: string,
  val: ArrayValue,
  pool: ValuePoolBuilder,
  mutated2DVars?: ReadonlySet<string>
): boolean {
  if (NON_GRID_VAR_NAME_RE.test(name)) return false;
  const rowVids = readArrayElements(val);
  if (rowVids.length === 0) return false;

  const isNamedGrid = GRID_VAR_NAME_RE.test(name);
  const firstRow = pool.get(rowVids[0]);
  if (!firstRow) return false;

  // Case 1: vector<string> / string[N]
  if (firstRow.kind === 'primitive' && firstRow.typeName === 'string') {
    const rows: string[] = [];
    for (const rVid of rowVids) {
      const rv = pool.get(rVid);
      if (!rv || rv.kind !== 'primitive' || rv.typeName !== 'string') return false;
      rows.push(String(rv.value ?? ''));
    }
    const nonEmpty = rows.filter((r) => r.length > 0);
    if (nonEmpty.length === 0) return isNamedGrid;

    const cols = nonEmpty[0].length;
    const uniformCols = nonEmpty.every((r) => r.length === cols);
    if (!uniformCols) return false;

    if (isNamedGrid) return cols >= 1 && (rows.length >= 2 || cols >= 2);

    if (nonEmpty.length < 2 || cols < 2) return false;
    if (mutated2DVars?.has(name)) return true;

    const distinct = new Set<string>();
    let hasGridSymbol = false;
    let allDigits = true;
    let allUpperOrSymbol = true;
    let hasLower = false;

    for (const row of nonEmpty) {
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        distinct.add(ch);
        if (GRID_SYMBOL_RE.test(ch)) hasGridSymbol = true;
        if (ch < '0' || ch > '9') allDigits = false;
        if (ch >= 'a' && ch <= 'z') {
          hasLower = true;
          allUpperOrSymbol = false;
        } else if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || GRID_SYMBOL_RE.test(ch) || ch === ' ')) {
          allUpperOrSymbol = false;
        }
      }
    }

    if (hasGridSymbol) return true;
    if (allDigits && distinct.size <= 10) return true;
    if (allUpperOrSymbol && !hasLower && distinct.size <= 8 && nonEmpty.length * cols >= 6) {
      return true;
    }
    return false;
  }

  // Case 2: vector<vector<char>> / char[N][M]
  if (firstRow.kind === 'array') {
    let nonEmptyRows = 0;
    let maxCols = 0;
    for (const rVid of rowVids) {
      const rv = pool.get(rVid);
      if (!rv || rv.kind !== 'array') return false;
      const cellVids = readArrayElements(rv);
      if (cellVids.length > 0) {
        nonEmptyRows++;
        if (cellVids.length > maxCols) maxCols = cellVids.length;
      }
      for (const cVid of cellVids) {
        const cv = pool.get(cVid);
        if (!cv || cv.kind !== 'primitive' || cv.typeName !== 'char') return false;
      }
    }
    if (nonEmptyRows === 0) return isNamedGrid;
    return isNamedGrid || (nonEmptyRows >= 2 && maxCols >= 2);
  }

  return false;
}

export function detectVisualizationViews(
  directives: VizDirective[],
  callGraphNodes: Record<string, CallGraphNode>,
  seenVarVids: Map<string, number>,
  seenStringVids: Map<string, number>,
  pool: ValuePoolBuilder,
  mutated2DVars?: ReadonlySet<string>
): DetectedView[] {
  const views: DetectedView[] = [];
  const usedTargets = new Set<string>();

  const AUXILIARY_OPTION_KEYS = [
    'dist', 'visited', 'vis', 'lazy', 'rank', 'size', 'mst', 'indeg',
    'rows', 'cols', 'left', 'right', 'next', 'end', 'is_end',
  ];

  for (const dir of directives) {
    views.push({
      id: dir.id,
      type: dir.type,
      confidence: 1.0,
      primaryVars: [dir.targetVar],
      options: dir.options || {},
      title: dir.targetVar,
    });
    usedTargets.add(dir.targetVar);
    for (const k of AUXILIARY_OPTION_KEYS) {
      const optVal = dir.options?.[k];
      if (typeof optVal === 'string') usedTargets.add(optVal);
    }
  }

  const hasHeroDirective = directives.some((d) =>
    d.type === 'graph' ||
    d.type === 'dp_table' ||
    d.type === 'segment_tree' ||
    d.type === 'ufds' ||
    d.type === 'grid_maze' ||
    d.type === 'tree_list' ||
    d.type === 'trie'
  );

  if (!hasHeroDirective) {
    const recursiveFns = new Set<string>();
    for (const node of Object.values(callGraphNodes)) {
      if (node.parentFrameId && callGraphNodes[node.parentFrameId]?.functionName === node.functionName) {
        recursiveFns.add(node.functionName);
      }
    }
    for (const fnName of recursiveFns) {
      if (!usedTargets.has(fnName)) {
        views.push({
          id: `auto_rec_${fnName}`,
          type: 'recursion_tree',
          confidence: 0.98,
          primaryVars: [fnName],
          options: {},
          title: `${fnName}()`,
        });
        usedTargets.add(fnName);
      }
    }
  }

  const expandedStructFields: Array<[string, number]> = [];
  for (const [name, vid] of seenVarVids.entries()) {
    if (usedTargets.has(name)) continue;
    const val = pool.get(vid);
    if (!val || val.kind !== 'struct') continue;
    const stack: Array<{ prefix: string; structVid: number; depth: number }> = [{ prefix: name, structVid: vid, depth: 0 }];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur.depth >= 4) continue;
      const stVal = pool.get(cur.structVid);
      if (!stVal || stVal.kind !== 'struct') continue;
      for (const [field, fieldVid] of Object.entries(stVal.fields)) {
        const fullFieldName = `${cur.prefix}.${field}`;
        expandedStructFields.push([fullFieldName, fieldVid]);
        const fv = pool.get(fieldVid);
        if (fv && fv.kind === 'struct') {
          stack.push({ prefix: fullFieldName, structVid: fieldVid, depth: cur.depth + 1 });
        }
      }
    }
  }
  for (const [fullFieldName, fieldVid] of expandedStructFields) {
    const existingVid = seenVarVids.get(fullFieldName);
    if (existingVid === undefined) {
      seenVarVids.set(fullFieldName, fieldVid);
    } else {
      const existingVal = pool.get(existingVid);
      const nextVal = pool.get(fieldVid);
      if (
        existingVal?.kind === 'array' &&
        nextVal?.kind === 'array' &&
        getArrayLength(nextVal) > getArrayLength(existingVal)
      ) {
        seenVarVids.set(fullFieldName, fieldVid);
      }
    }
  }

  for (const [name, vid] of seenVarVids.entries()) {
    if (usedTargets.has(name)) continue;
    const val = pool.get(vid);
    if (!val || val.kind === 'struct') continue;
    const leafName = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
    if (val.kind === 'array') {
      if (val.is2D && /^(trie)$/i.test(leafName)) {
        views.push({
          id: `auto_trie_${name}`,
          type: 'trie',
          confidence: 0.94,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (
        isCharGridArray(leafName, val, pool, mutated2DVars) ||
        (val.is2D && NUMERIC_MAZE_NAME_RE.test(leafName))
      ) {
        views.push({
          id: `auto_grid_${name}`,
          type: 'grid_maze',
          confidence: 0.93,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (val.is2D && /^(dp|lcs|grid)$/i.test(leafName)) {
        views.push({
          id: `auto_dp_${name}`,
          type: 'dp_table',
          confidence: 0.92,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (val.is2D && /^(adj|graph|g)$/i.test(leafName)) {
        views.push({
          id: `auto_graph_${name}`,
          type: 'graph',
          confidence: 0.92,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (!val.is2D && /^(parent|par|dsu)$/i.test(leafName)) {
        views.push({
          id: `auto_ufds_${name}`,
          type: 'ufds',
          confidence: 0.9,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (!val.is2D && /^(bit|fenwick)$/i.test(leafName)) {
        views.push({
          id: `auto_bit_${name}`,
          type: 'segment_tree',
          confidence: 0.9,
          primaryVars: [name],
          options: { mode: 'fenwick' },
          title: name,
        });
      } else if (!val.is2D && /^(is_prime|sieve|criba|primes?|primos?)$/i.test(leafName)) {
        views.push({
          id: `auto_sieve_${name}`,
          type: 'math_sieve',
          confidence: 0.9,
          primaryVars: [name],
          options: { mode: 'sieve' },
          title: name,
        });
      } else {
        views.push({
          id: `auto_arr_${name}`,
          type: 'array_pointers',
          confidence: 0.85,
          primaryVars: [name],
          options: {},
          title: name,
        });
      }
      usedTargets.add(name);
    } else if (val.kind === 'primitive' && /^(mask|bitmask)$/i.test(leafName)) {
      views.push({
        id: `auto_mask_${name}`,
        type: 'bitmask',
        confidence: 0.88,
        primaryVars: [name],
        options: {},
        title: name,
      });
      usedTargets.add(name);
    } else if (
      val.kind === 'stl_linear' ||
      val.kind === 'stl_heap' ||
      val.kind === 'stl_associative' ||
      val.kind === 'bitset'
    ) {
      views.push({
        id: `auto_stl_${name}`,
        type: 'stl_container',
        confidence: 0.9,
        primaryVars: [name],
        options: {},
        title: name,
      });
      usedTargets.add(name);
    }
  }

  if (views.length === 0 && seenStringVids.size > 0) {
    let added = 0;
    for (const [name] of seenStringVids.entries()) {
      if (usedTargets.has(name) || added >= 3) continue;
      views.push({
        id: `auto_str_${name}`,
        type: 'array_pointers',
        confidence: 0.78,
        primaryVars: [name],
        options: {},
        title: name,
      });
      usedTargets.add(name);
      added++;
    }
  }

  return views;
}
