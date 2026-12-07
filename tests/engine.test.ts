import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { executeCppTrace as run } from '../src/engines/cpp/tracer';
import { normalizeLimits } from '../src/engines/limits';
import { parseVizDirectives } from '../src/engines/directives';
import { CPP_PRESETS } from '../src/presets/cppPresets';
import { PYTHON_PRESETS } from '../src/presets/pythonPresets';
import { clearStepCache, resolveStepState, getStdoutAtStep } from '../src/types/traceHelpers';
import { buildOpsProfile } from '../src/analysis/opsProfiler';
import { escapeXml } from '../src/utils/exportVisualizer';
import type { TracePayload } from '../src/types/trace';

function replay(trace: TracePayload) {
  assert.equal(trace.status, 'ok', JSON.stringify(trace.runtimeError ?? trace.compileErrors));
  assert.ok(trace.steps.length);
  const forward = trace.steps.map((_, i) => resolveStepState(trace, i));
  clearStepCache();
  for (let i = forward.length - 1; i >= 0; i--) assert.deepEqual(resolveStepState(trace, i), forward[i]);
  assert.equal(getStdoutAtStep(trace, forward.length - 1), trace.fullStdout);
}

for (const p of CPP_PRESETS) test('C++ ' + p.id, () => replay(run(p.code, p.stdin)));
for (const p of PYTHON_PRESETS) test('Python ' + p.id, () => {
  const result = spawnSync('python', ['-B', '-X', 'utf8', 'tests/trace_bridge.py'], {
    input: JSON.stringify([p.code, p.stdin, 5000, JSON.stringify(parseVizDirectives(p.code))]),
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
  });
  assert.equal(result.status, 0, result.stderr);
  replay(JSON.parse(result.stdout));
});

const cpp = (body: string, stdin = '') => run('int main(){' + body + '}', stdin);
for (const [body, expected] of [
  ['long long x=1;cout<<(x<<40);', '1099511627776'],
  ['long long x=9007199254740993;cout<<x;', '9007199254740993'],
  ['long long x=9007199254740993;x++;x+=2;cout<<x;', '9007199254740996'],
  ['cout<<true<<false;', '10'],
  ['cout<<boolalpha<<true<<noboolalpha<<false;', 'true0'],
  ['int x=0;{x=4;int x=2;}cout<<x;', '4'],
  ['cout<<(-5%2);', '-1'],
  ['cout<<__builtin_popcountll((1LL<<48)+1);', '2'],
  ['cout<<gcd(9007199254740993,3);', '3'],
  ['cout<<min(9007199254740993,9007199254740994);', '9007199254740993'],
  ['cout<<(1LL<<50);', '1125899906842624']
]) test(body, () => assert.equal(cpp(body).fullStdout, expected));
test('large stdin', () => assert.equal(cpp('long long x;cin>>x;cout<<x;', '9007199254740993').fullStdout, '9007199254740993'));
test('invalid expressions stop', () => {
  for (const body of ['int x=4;x%=0;', '{int x=3;}cout<<x;', 'for(int i=0;i<2;i++){}cout<<i;'])
    assert.equal(cpp(body).status, 'runtime_error', body);
});
test('limits preserve completed steps', () => {
  const a = run('int main(){while(true){}}', '', {maxSteps: 3});
  assert.equal(a.status, 'step_limit_exceeded');
  assert.equal(a.steps.length, 3);
  const b = run('int main(){int x=2;vector<int> v(2000000);}', '', {memoryMiB: 1});
  assert.equal(b.status, 'memory_limit_exceeded');
  assert.ok(b.steps.length);
  assert.equal(run('int main(){vector<int> v(100000);}', '', {memoryMiB: 64}).status, 'ok');
  assert.deepEqual(normalizeLimits({maxSteps: -1, memoryMiB: Infinity}), {maxSteps: 1, memoryMiB: 64});
});
test('ordinary calls are not recursive', () => {
  assert.equal(buildOpsProfile(run('int f(){return 3;} int main(){cout<<f();}')).recursiveCalls.at(-1), 0);
  assert.ok(buildOpsProfile(run(CPP_PRESETS[0].code, '5')).recursiveCalls.at(-1)! > 0);
});
test('directives and XML', () => {
  assert.equal(parseVizDirectives('# @viz graph(adj, directed=False)')[0].options.directed, false);
  assert.equal(escapeXml('a<b & c>'), 'a&lt;b &amp; c&gt;');
});
