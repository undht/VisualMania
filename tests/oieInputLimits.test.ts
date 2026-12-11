import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeConditionLine } from '../src/oie/oieLogicEval';
import { importProgressJson, MAX_PROGRESS_LENGTH } from '../src/oie/oieProgress';
import { OIE_EXERCISES } from '../src/oie/oieExercises';

test('condition hints preserve symbolic and word separators and skip oversized lines', () => {
  for (const op of ['&&', 'and', '||', 'or']) {
    const hint = analyzeConditionLine(`if ((1) ${op} (0))`, {}, []);
    assert.deepEqual(hint?.clauses.map(c => c.value), [true, false]);
    assert.equal(hint?.overall, op === '||' || op === 'or');
  }
  assert.equal(analyzeConditionLine('if (1)'.padEnd(4096), {}, [])?.overall, true);
  assert.equal(analyzeConditionLine('if (1)'.padEnd(4097), {}, []), null);
});

test('progress import accepts the complete catalog and checks size before trimming', () => {
  const full = JSON.stringify({ solved: OIE_EXERCISES.map(ex => ex.id) });
  assert.deepEqual(importProgressJson(full.padEnd(MAX_PROGRESS_LENGTH)), {
    ok: true, added: OIE_EXERCISES.length, total: OIE_EXERCISES.length,
  });
  const oversized = importProgressJson(full.padEnd(MAX_PROGRESS_LENGTH + 1));
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.match(oversized.error, /16 384/);
});
