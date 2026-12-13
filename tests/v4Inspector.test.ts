import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StructureTable, hasTable } from '../src/components/StructureTable';
import type { TraceValue } from '../src/types/trace';

const number: TraceValue = { kind: 'primitive', typeName: 'int', value: 7, role: 'general' };
const vector: TraceValue = { kind: 'array', typeName: 'vector<int>', capacity: 3, elementVids: [0, 0, 0] };
const pool: TraceValue[] = [number, vector];
const render = (value: TraceValue) =>
  renderToStaticMarkup(createElement(StructureTable, { value, pool, name: 'data', locale: 'es' }));

test('inspector renders chunked matrices with absolute indices and a bounded row count', () => {
  const html = render({ kind: 'array', typeName: 'matrix', capacity: 30, elementVids: [],
    chunks: [new Uint32Array(30).fill(1)], length: 30 });
  assert.match(html, /30 × 3/);
  assert.match(html, /Siguiente · Filas/);
  assert.equal(html.match(/<td /g)?.length, 24 * 3);
  assert.equal(render(vector).match(/<td /g)?.length, 3);
  assert.equal(hasTable(number), false);
});

test('inspector exposes nested fields, associative entries and Unicode characters', () => {
  assert.match(render({ kind: 'struct', typeName: 'Box', fields: { values: 1 } }), /values/);
  assert.match(render({ kind: 'stl_associative', typeName: 'map', container: 'map',
    entries: [{ keyVid: 0, valueVid: 0 }] }), />7<\/td>/);
  assert.match(render({ kind: 'stl_associative', typeName: 'set', container: 'set',
    entries: [{ keyVid: 0 }] }), />7<\/td>/);
  const text = render({ kind: 'primitive', typeName: 'str', value: 'á😀', role: 'general' });
  assert.match(text, /😀/);
  assert.equal(text.match(/<td /g)?.length, 2);
});
