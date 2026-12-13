import React from 'react';
import { t } from '../../i18n';
import type { Locale } from '../../types/trace';
import type { StructureInterpretation } from '../structures/types';

interface LocalizedInterpretationMenuProps {
  locale: Locale;
  supported: readonly StructureInterpretation[];
  value: StructureInterpretation;
  onChange: (interp: StructureInterpretation) => void;
}

const INTERP_I18N: Record<StructureInterpretation, { key: string; es: string; en: string }> = {
  auto: { key: 'viz.interpAuto', es: 'Auto', en: 'Auto' },
  array_pointers: { key: 'viz.interpArray', es: 'Array 1D', en: '1D Array' },
  dp_table: { key: 'viz.interpDpTable', es: 'Tabla DP / 2D', en: '2D / DP Table' },
  dp_heatmap: { key: 'viz.interpHeatmap', es: 'Mapa de calor', en: 'Heatmap' },
  sparse_table: { key: 'viz.interpSparseTable', es: 'Sparse Table', en: 'Sparse Table' },
  segment_tree: { key: 'viz.interpSegTree', es: 'Segment Tree', en: 'Segment Tree' },
  fenwick: { key: 'viz.interpFenwick', es: 'Fenwick / BIT', en: 'Fenwick / BIT' },
  graph_adj: { key: 'viz.interpGraphAdj', es: 'Lista de adyacencia', en: 'Adjacency List' },
  graph_matrix: { key: 'viz.interpGraphMatrix', es: 'Matriz de adyacencia', en: 'Adjacency Matrix' },
  ufds: { key: 'viz.interpUfds', es: 'UFDS / DSU', en: 'UFDS / DSU' },
  grid_maze: { key: 'viz.interpGrid', es: 'Cuadrícula', en: '2D Grid' },
  bitmask: { key: 'viz.interpBitmask', es: 'Máscara de bits', en: 'Bitmask' },
  stl_container: { key: 'viz.interpStl', es: 'Contenedor STL', en: 'STL Container' },
  trie: { key: 'viz.interpTrie', es: 'Trie', en: 'Trie' },
  tree_list: { key: 'viz.interpTreeList', es: 'Árbol / Lista', en: 'Tree / List' },
  recursion_tree: { key: 'viz.interpRecursion', es: 'Recursividad', en: 'Recursion' },
  math_sieve: { key: 'viz.interpSieve', es: 'Criba / Modular', en: 'Sieve / Modular' },
  interactive: { key: 'viz.interpInteractive', es: 'Juez interactivo', en: 'Interactive Judge' },
};

export const InterpretationMenu = React.memo(function InterpretationMenu({
  locale,
  supported,
  value,
  onChange,
}: LocalizedInterpretationMenuProps) {
  if (supported.length <= 1) return null;

  const options: StructureInterpretation[] = ['auto', ...supported.filter((s) => s !== 'auto')];

  return (
    <select
      data-no-pan="true"
      aria-label={t(locale, 'viz.interpretationLabel')}
      title={t(locale, 'viz.interpretationLabel')}
      value={value}
      onChange={(e) => onChange(e.target.value as StructureInterpretation)}
      className="h-6 px-1.5 rounded border border-subtle bg-elevated text-secondary hover:text-primary text-[11px] font-medium focus:outline-none focus:border-sky-500/60"
    >
      {options.map((opt) => {
        const meta = INTERP_I18N[opt];
        const translated = meta ? t(locale, meta.key) : '';
        const text =
          translated && meta && translated !== meta.key
            ? translated
            : locale === 'es'
            ? meta?.es ?? opt
            : meta?.en ?? opt;
        return (
          <option key={opt} value={opt}>
            {opt === 'auto'
              ? `${t(locale, 'viz.interpretationAutoPrefix')}`
              : text}
          </option>
        );
      })}
    </select>
  );
});
