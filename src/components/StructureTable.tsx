import { useState } from 'react';
import { t } from '../i18n';
import type { Locale, TraceValue } from '../types/trace';
import { formatTraceValueShort, getArrayElementAt, getArrayLength } from '../types/traceHelpers';

import { useHoverEntity } from '../visualizers/lenses/HoverContext';
type Props = { value: TraceValue; pool: readonly TraceValue[]; locale: Locale; name: string; structureId?: string };
const PAGE = 24;

export function hasTable(value: TraceValue) {
  return value.kind === 'array' || value.kind === 'struct' || value.kind === 'pair' ||
    value.kind === 'stl_associative' || value.kind === 'stl_linear' || value.kind === 'stl_heap' ||
    (value.kind === 'primitive' && typeof value.value === 'string' && !/^(?:int|long|unsigned|float|double)/.test(value.typeName));
}

function PageControls({ count, start, change, label, locale }: {
  count: number; start: number; change: (n: number) => void; label: string; locale: Locale;
}) {
  if (count <= PAGE) return null;
  return <div className="flex items-center gap-1">
    <button className="vm-action" disabled={!start} aria-label={t(locale, 'inspector.previous') + ' · ' + label}
      onClick={() => change(start - PAGE)}>‹</button>
    <span>{label} {start}–{Math.min(count, start + PAGE) - 1}</span>
    <button className="vm-action" disabled={start + PAGE >= count} aria-label={t(locale, 'inspector.next') + ' · ' + label}
      onClick={() => change(start + PAGE)}>›</button>
  </div>;
}

export function StructureTable({ value, pool, locale, name, structureId }: Props) {
  const { setHoveredEntity, clearHover, isHoveredMatch } = useHoverEntity();
  const [offset, setOffset] = useState(0);
  const [column, setColumn] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const fields = value.kind === 'struct' ? Object.entries(value.fields)
    : value.kind === 'pair' ? [['first', value.firstVid], ['second', value.secondVid]] as const : [];
  const str = value.kind === 'primitive' ? String(value.value) : '';
  const characters = value.kind === 'primitive' && value.typeName === 'str' ? Array.from(str) : str;
  const count = value.kind === 'array' ? getArrayLength(value)
    : value.kind === 'stl_linear' ? value.elementVids.length
    : value.kind === 'stl_heap' ? value.heapNodeVids.length
    : value.kind === 'stl_associative' ? value.entries.length
    : value.kind === 'primitive' ? characters.length : fields.length;
  const start = offset >= count ? 0 : offset;
  const visible = Array.from({ length: Math.min(PAGE, count - start) }, (_, i) => start + i);
  const get = (id?: number) => id === undefined ? undefined : pool[id];
  const rows = visible.map(i => {
    if (value.kind === 'struct' || value.kind === 'pair') return { key: fields[i][0], id: fields[i][1] };
    if (value.kind === 'stl_associative') {
      const { keyVid, valueVid } = value.entries[i];
      return valueVid === undefined ? { key: i, id: keyVid } : { key: formatTraceValueShort(pool, keyVid), id: valueVid };
    }
    return { key: i, id: value.kind === 'array' ? getArrayElementAt(value, i)
      : value.kind === 'stl_heap' ? value.heapNodeVids[i]
      : value.kind === 'stl_linear' ? value.elementVids[i] : undefined };
  });
  const matrix = value.kind === 'array' && rows.length > 0 && rows.every(r => get(r.id)?.kind === 'array');
  const width = matrix ? Math.max(...rows.map(r => {
    const row = get(r.id);
    return row?.kind === 'array' ? getArrayLength(row) : 0;
  })) : 1;
  const left = column >= width ? 0 : column;
  const cols = Array.from({ length: Math.min(PAGE, width - left) }, (_, i) => left + i);
  const cell = (id: number | undefined, path: string) => {
    const v = get(id);
    if (!v) return '—';
    const text = v.kind === 'primitive' ? String(v.value) : formatTraceValueShort(pool, id);
    if (v.kind === 'primitive' || !hasTable(v)) return text;
    return <>
      <button className="text-accent-primary" aria-expanded={expanded === path}
        onClick={() => setExpanded(expanded === path ? null : path)}>{expanded === path ? '▾' : '▸'} {text}</button>
      {expanded === path && <StructureTable value={v} pool={pool} name={path} locale={locale} />}
    </>;
  };
  return (
    <div className="bg-stage px-2 py-1 text-[11px] text-secondary">
      <div className="flex items-center flex-wrap gap-2">
        <span className="font-mono">{name} [{count}{matrix && ' × ' + width}]</span>
        <PageControls count={count} start={start} change={setOffset} label={t(locale,'inspector.rows')} locale={locale} />
        <PageControls count={width} start={left} change={setColumn} label={t(locale,'inspector.columns')} locale={locale} />
      </div>
      {count > 0 && <div className="overflow-auto max-h-80">
        <table className="font-mono text-primary border-collapse text-right" aria-label={name}>
          <thead className="sticky top-0 bg-control"><tr><th className="px-2">#</th>
            {cols.map(j => <th key={j} className="px-2">{matrix ? j : t(locale,'inspector.cellValue')}</th>)}
          </tr></thead>
          <tbody>{rows.map(({ key, id }, index) => {
            const row = get(id);
            return <tr key={start + index}>
              <th className="bg-control px-2 font-normal text-secondary">{key}</th>
              {cols.map(j => {
                const indices = matrix ? [start + index, j] : [start + index];
                const active = structureId && isHoveredMatch(structureId, indices);
                return <td key={j} data-linked-hover={active || undefined}
                  onMouseEnter={() => structureId && setHoveredEntity({ structureId, indices })}
                  onMouseLeave={clearHover}
                  className="border border-subtle px-2 py-1 max-w-[32rem] whitespace-pre-wrap break-all data-[linked-hover=true]:bg-control data-[linked-hover=true]:text-accent-primary">
                {value.kind === 'primitive' ? JSON.stringify(characters[start + index])
                  : matrix && row?.kind === 'array' ? cell(getArrayElementAt(row, j), name + '[' + (start + index) + '][' + j + ']')
                  : cell(id, name + '[' + key + ']')}
              </td>;
              })}
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </div>
  );
}
