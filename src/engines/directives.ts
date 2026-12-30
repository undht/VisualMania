import type { ViewType, VizDirective } from '../types/trace';

const TYPE_MAP: Record<string, ViewType> = {
  recursion: 'recursion_tree',
  graph: 'graph',
  array: 'array_pointers',
  pointers: 'array_pointers',
  bsearch: 'binary_search',
  bars: 'monotonic_bars',
  dp: 'dp_table',
  sparse: 'sparse_table',
  sparse_table: 'sparse_table',
  sparsetable: 'sparse_table',
  segtree: 'segment_tree',
  bit: 'segment_tree',
  fenwick: 'segment_tree',
  ufds: 'ufds',
  dsu: 'ufds',
  stl: 'stl_container',
  bitmask: 'bitmask',
  interactive: 'interactive',
  sieve: 'math_sieve',
  math: 'math_sieve',
  constructive: 'math_sieve',
  grid: 'grid_maze',
  maze: 'grid_maze',
  grid_maze: 'grid_maze',
  tree: 'tree_list',
  btree: 'tree_list',
  list: 'tree_list',
  linked_list: 'tree_list',
  tree_list: 'tree_list',
  trie: 'trie',
  dataframe: 'dataframe',
  df: 'dataframe',
  series: 'dataframe',
  ndarray: 'dataframe',
  tensor: 'dataframe',
};

export function parseVizDirectives(sourceCode: string): VizDirective[] {
  const directives: VizDirective[] = [];
  const lines = sourceCode.split('\n');
  const vizRegex = /(?:\/\/|#)\s*@viz\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)/;

  lines.forEach((rawLine, idx) => {
    const match = rawLine.match(vizRegex);
    if (!match) return;
    const rawKind = match[1].toLowerCase();
    const argStr = match[2].trim();

    const parts: string[] = [];
    let current = '';
    let bracketDepth = 0;
    let inQuotes = false;

    for (let i = 0; i < argStr.length; i++) {
      const ch = argStr[i];
      if (ch === '"' || ch === "'") inQuotes = !inQuotes;
      if (!inQuotes) {
        if (ch === '[') bracketDepth++;
        if (ch === ']') bracketDepth--;
      }
      if (ch === ',' && bracketDepth === 0 && !inQuotes) {
        parts.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) parts.push(current.trim());
    if (parts.length === 0) return;

    const targetVar = parts[0];
    if (rawKind === 'interactive' && targetVar.toLowerCase() !== 'judge') return;
    const options: Record<string, string | number | boolean | string[]> = {};

    for (let i = 1; i < parts.length; i++) {
      const eqIdx = parts[i].indexOf('=');
      if (eqIdx === -1) continue;
      const key = parts[i].slice(0, eqIdx).trim();
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const val = parts[i].slice(eqIdx + 1).trim();

      if (val.startsWith('[') && val.endsWith(']')) {
        options[key] = val
          .slice(1, -1)
          .split(',')
          .map((s) => s.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean);
      } else if (val.toLowerCase() === 'true') {
        options[key] = true;
      } else if (val.toLowerCase() === 'false') {
        options[key] = false;
      } else if (/^-?\d+(\.\d+)?$/.test(val)) {
        options[key] = Number(val);
      } else {
        options[key] = val.replace(/^["']|["']$/g, '');
      }
    }

    let resolvedType: ViewType = Object.hasOwn(TYPE_MAP, rawKind) ? TYPE_MAP[rawKind] : 'array_pointers';
    if (rawKind === 'array' && options.style === 'bars') {
      resolvedType = 'monotonic_bars';
    } else if (rawKind === 'bit' || rawKind === 'fenwick') {
      options.mode = 'fenwick';
    } else if (rawKind === 'sieve' || rawKind === 'math' || rawKind === 'constructive') {
      options.mode = rawKind;
    } else if (rawKind === 'list' || rawKind === 'linked_list') {
      options.mode = 'list';
    } else if (rawKind === 'tree' || rawKind === 'btree') {
      options.mode = 'tree';
    }

    directives.push({
      id: `dir_${idx + 1}_${targetVar}`,
      type: resolvedType,
      targetVar,
      line: idx + 1,
      options,
    });
  });

  return directives;
}
