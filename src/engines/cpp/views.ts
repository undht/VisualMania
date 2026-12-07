import type { CallGraphNode, DetectedView, VizDirective } from '../../types/trace';
import type { ValuePoolBuilder } from '../../types/traceHelpers';

export function detectVisualizationViews(
  directives: VizDirective[],
  callGraphNodes: Record<string, CallGraphNode>,
  seenVarVids: Map<string, number>,
  seenStringVids: Map<string, number>,
  pool: ValuePoolBuilder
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

  for (const [name, vid] of seenVarVids.entries()) {
    if (usedTargets.has(name)) continue;
    const val = pool.get(vid);
    if (!val) continue;
    if (val.kind === 'array') {
      if (val.is2D && /^(trie)$/i.test(name)) {
        views.push({
          id: `auto_trie_${name}`,
          type: 'trie',
          confidence: 0.94,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (/^(maze|board)$/i.test(name)) {
        views.push({
          id: `auto_grid_${name}`,
          type: 'grid_maze',
          confidence: 0.93,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (val.is2D && /^(dp|lcs|grid)$/i.test(name)) {
        views.push({
          id: `auto_dp_${name}`,
          type: 'dp_table',
          confidence: 0.92,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (val.is2D && /^(adj|graph|g)$/i.test(name)) {
        views.push({
          id: `auto_graph_${name}`,
          type: 'graph',
          confidence: 0.92,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (!val.is2D && /^(parent|par|dsu)$/i.test(name)) {
        views.push({
          id: `auto_ufds_${name}`,
          type: 'ufds',
          confidence: 0.9,
          primaryVars: [name],
          options: {},
          title: name,
        });
      } else if (!val.is2D && /^(bit|fenwick)$/i.test(name)) {
        views.push({
          id: `auto_bit_${name}`,
          type: 'segment_tree',
          confidence: 0.9,
          primaryVars: [name],
          options: { mode: 'fenwick' },
          title: name,
        });
      } else if (!val.is2D && /^(is_prime|sieve|criba|primes?|primos?)$/i.test(name)) {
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
    } else if (val.kind === 'primitive' && /^(mask|bitmask)$/i.test(name)) {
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
