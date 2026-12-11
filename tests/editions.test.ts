import assert from 'node:assert/strict';
import test from 'node:test';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { extraInputs } from '../src/oie/caseInputs';
import { OIE_EXERCISES } from '../src/oie/oieExercises';
import { firstDifference } from '../src/components/Experiments';
import { VERSUS_PRESETS } from '../src/components/VersusWorkbench';

test('every OIE exercise has additional distinct inputs or an interactive judge', () => {
  for (const ex of OIE_EXERCISES) {
    if (ex.isJudgeInteractive) {
      for (const secret of [1,42,100]) {
        const trace = executeCppTrace(ex.solutionCode.replace('secret=42', 'secret=' + secret));
        assert.equal(trace.interactiveLog?.at(-1)?.verdict, 'AC');
        assert.ok(!trace.interactiveLog?.some(x => x.missingFlush));
      }
      continue;
    }
    const examples = ex.cases.map(c => c.stdin.trim());
    const inputs = extraInputs(ex.id,examples);
    assert.equal(new Set(inputs).size,10,ex.id);
    for (const input of inputs) assert.ok(!examples.includes(input),ex.id);
    for (const c of ex.cases) {
      const result = executeCppTrace(ex.solutionCode,c.stdin);
      assert.equal(result.status,'ok',ex.id);
      assert.equal(result.fullStdout.trimEnd(),c.expectedOutput.trimEnd(),ex.id);
    }
  }
});

test('both sorting visualizations handle negative and repeated elements', () => {
  const sort = VERSUS_PRESETS.find(p => p.id === 'sorting')!;
  const input = '5\n2 -1 4 0 2';
  for (const result of [executeCppTrace(sort.cppA,input), executeCppTrace(sort.cppB,input),
    executeFastPythonTrace(sort.pyA,input), executeFastPythonTrace(sort.pyB,input)]) {
    assert.equal(result.status, 'ok');
    assert.equal(result.fullStdout.trim(), '-1 0 2 2 4');
  }
});

test('first output difference handles delayed output and a missing suffix', () => {
  const a = executeCppTrace('int main(){ cout << 1; cout << 2; }');
  const b = executeCppTrace('int main(){ int x = 1; cout << x; }');
  assert.equal(firstDifference(a,b)?.index,1);
  assert.equal(firstDifference(a,a),null);
});
