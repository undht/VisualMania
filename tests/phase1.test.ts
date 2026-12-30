import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { evaluateWatchExpression } from '../src/analysis/watchEval';
import { detectCpTraps } from '../src/analysis/cpTraps';
import { getJudgeUrl } from '../src/oie/OiePracticePanel';
import { resolveStepState } from '../src/types/traceHelpers';
import { PyodideSandboxClient } from '../src/workers/pyodideSandboxClient';
import { createTraceRunner } from '../src/workers/traceClient';

test('Tier 1 Python interactive stdin reports stdinRequest with accurate line number', () => {
  const code = ['a = 1', 'b = 2', 'name = input()', 'print(name)'].join('\n');
  const stdin = '';
  const trace = executeFastPythonTrace(code, stdin, undefined, { interactiveStdinMode: true });
  assert.equal(trace.status, 'waiting_for_input');
  assert.ok(trace.stdinRequest, 'Expected stdinRequest on TracePayload');
  assert.equal(trace.stdinRequest.line, 3);
});

test('C++ interactive getline(cin, s) pauses on empty stdin and resumes once a line arrives', () => {
  const code = ['#include <iostream>', '#include <string>', 'using namespace std;', 'int main() {', '  string line;', '  getline(cin, line);', '  cout << line;', '  return 0;', '}'].join('\n');
  let stdin = '';
  const paused = executeCppTrace(code, stdin, { interactiveStdin: true });
  assert.equal(paused.status, 'waiting_for_input');
  assert.equal(paused.stdinRequest?.targetName, 'line');
  assert.equal(paused.stdinRequest?.expectedType, 'line');
  assert.equal(paused.stdinRequest?.line, 6);

  stdin = 'hola oie\n';
  const resumed = executeCppTrace(code, stdin, { interactiveStdin: true });
  assert.equal(resumed.status, 'ok');
  assert.equal(resumed.fullStdout, 'hola oie');
});

test('C++ interactive cin >> populates stdinRequest.targetName', () => {
  const code = ['#include <iostream>', 'using namespace std;', 'int main() {', '  int edad = 0;', '  cin >> edad;', '  return 0;', '}'].join('\n');
  const stdin = '';
  const paused = executeCppTrace(code, stdin, { interactiveStdin: true });
  assert.equal(paused.status, 'waiting_for_input');
  assert.equal(paused.stdinRequest?.targetName, 'edad');
  assert.equal(paused.stdinRequest?.line, 5);
});

test('C++ and Python interactive judges accept flushed queries without a newline', () => {
  const cpp = [
    '#include <iostream>',
    'using namespace std;',
    'int main() {',
    '  // @viz interactive(judge, secret=37, max_queries=10)',
    '  cout << "? " << 37 << flush;',
    '  int resp;',
    '  cin >> resp;',
    '  cout << "! " << 37 << endl;',
    '}',
  ].join('\n');
  const cppTrace = executeCppTrace(cpp, '');
  assert.equal(cppTrace.interactiveLog?.[0]?.text, '? 37');
  assert.equal(cppTrace.interactiveLog?.at(-1)?.verdict, 'AC');
  assert.ok(!cppTrace.interactiveLog?.some((item) => item.missingFlush));

  const python = [
    '# @viz interactive(judge, secret=37, max_queries=10)',
    'print(f"? {37}", end="", flush=True)',
    'resp = input().strip()',
    'print(f"! {37}", flush=True)',
  ].join('\n');
  const pythonTrace = executeFastPythonTrace(python, '');
  assert.equal(pythonTrace.interactiveLog?.[0]?.text, '? 37');
  assert.equal(pythonTrace.interactiveLog?.at(-1)?.verdict, 'AC');
  assert.ok(!pythonTrace.interactiveLog?.some((item) => item.missingFlush));
});

test('live interactive mode waits for manual responses instead of auto-answering', () => {
  const cpp = [
    '#include <iostream>',
    'using namespace std;',
    'int main() {',
    '  // @viz interactive(judge, secret=37, max_queries=10)',
    '  cout << "? " << 37 << endl;',
    '  char resp;',
    '  cin >> resp;',
    '}',
  ].join('\n');
  const cppTrace = executeCppTrace(cpp, '', { interactiveStdin: true });
  assert.equal(cppTrace.status, 'waiting_for_input');
  assert.equal(cppTrace.interactiveLog?.length, 1);

  const python = [
    '# @viz interactive(judge, secret=37, max_queries=10)',
    'print("? 37", flush=True)',
    'resp = input().strip()',
  ].join('\n');
  const pythonTrace = executeFastPythonTrace(python, '', undefined, { interactiveStdinMode: true });
  assert.equal(pythonTrace.status, 'waiting_for_input');
  assert.equal(pythonTrace.interactiveLog?.length, 1);
});

test('C++ sort() custom comparators satisfy strict weak ordering on ties (fn, lambda, struct)', () => {
  const code = `
#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

bool byMod3(int a, int b) { return (a % 3) < (b % 3); }
struct CmpMod3 {
  bool operator()(int a, int b) { return (a % 3) < (b % 3); }
};

int main() {
  vector<int> a = {5, 2, 3, 6, 4, 1, 9, 0};
  vector<int> b = a;
  vector<int> c = a;
  sort(a.begin(), a.end(), byMod3);
  sort(b.begin(), b.end(), [](int x, int y) { return (x % 3) < (y % 3); });
  CmpMod3 cmp;
  sort(c.begin(), c.end(), cmp);
  for (int i = 0; i < (int)a.size(); i++) {
    if (i > 0 && (a[i - 1] % 3) > (a[i] % 3)) cout << "BAD_FN";
    if (i > 0 && (b[i - 1] % 3) > (b[i] % 3)) cout << "BAD_LAM";
    if (i > 0 && (c[i - 1] % 3) > (c[i] % 3)) cout << "BAD_STR";
  }
  cout << "OK:" << (a[0] % 3) << "," << (a.back() % 3);
  return 0;
}
`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok', JSON.stringify(trace.runtimeError ?? trace.compileErrors));
  assert.equal(trace.fullStdout, 'OK:0,2');
});

test('watchEval handles bitwise precedence, negative //, div-by-zero, unclosed delimiters, and 64-bit ints', () => {
  const code = `
int main() {
  long long big = 9223372036854775806LL;
  int x = 1;
  return 0;
}
`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  const resolved = resolveStepState(trace, trace.steps.length - 1);

  assert.equal(evaluateWatchExpression('1 | 2 & 0', trace, resolved).display, '1');
  assert.equal(evaluateWatchExpression('1 | 2 & 0 == 1', trace, resolved).truthy, true);
  assert.equal(evaluateWatchExpression('3 ^ 1 | 4', trace, resolved).display, '6');
  assert.equal(evaluateWatchExpression('1 + 2 & 3', trace, resolved).display, '3');
  assert.equal(evaluateWatchExpression('-7 // 2', trace, resolved).display, '-4');
  assert.equal(evaluateWatchExpression('5 / 0', trace, resolved).ok, false);
  assert.equal(evaluateWatchExpression('5 // 0', trace, resolved).ok, false);
  assert.equal(evaluateWatchExpression('5 % 0', trace, resolved).ok, false);
  assert.equal(evaluateWatchExpression('(1 + 2', trace, resolved).ok, false);
  assert.equal(evaluateWatchExpression('big == 9223372036854775807', trace, resolved).truthy, false);
  assert.equal(evaluateWatchExpression('big + 1 == 9223372036854775807', trace, resolved).truthy, true);
});

test('cpTraps detects while(true) inside main() with return 0, ignores C++17 if-init, catches self-read uninit, and reports overflow line', () => {
  const infCode = ['int main() {', '  int x = 0;', '  while (true) {', '    x++;', '  }', '  return 0;', '}'].join('\n');
  const infTraps = detectCpTraps(infCode, 'cpp', null);
  assert.ok(infTraps.some((t) => t.id === 'infinite_loop' && t.line === 3), JSON.stringify(infTraps));

  const boundedCode = ['int main() {', '  int x = 0;', '  while (true) {', '    if (x > 2) break;', '    x++;', '  }', '  return 0;', '}'].join('\n');
  const boundedTraps = detectCpTraps(boundedCode, 'cpp', null);
  assert.equal(boundedTraps.some((t) => t.id === 'infinite_loop'), false);

  const ifInitCode = 'int main() {\n  if (int k = 1; k == 1) { return 0; }\n  return 0;\n}';
  const ifInitTraps = detectCpTraps(ifInitCode, 'cpp', null);
  assert.equal(ifInitTraps.some((t) => t.key === 'traps.assignInCond'), false);

  const selfUninit = 'int main() {\n  int x;\n  x = x + 1;\n  return 0;\n}';
  const selfTraps = detectCpTraps(selfUninit, 'cpp', null);
  assert.ok(selfTraps.some((t) => t.key === 'traps.uninitialized' && t.line === 3), JSON.stringify(selfTraps));

  const ovCode = ['int main() {', '  int a = 2000000000;', '  int b = a + a;', '  return 0;', '}'].join('\n');
  const ovTrace = executeCppTrace(ovCode, '');
  const ovTraps = detectCpTraps(ovCode, 'cpp', ovTrace);
  const ovTrap = ovTraps.find((t) => t.key === 'traps.int32Overflow');
  assert.ok(ovTrap && ovTrap.line === 3, JSON.stringify(ovTraps));
});

test('cpTraps checks each statement in order and locates multiline assignments', () => {
  const check = (body: string) => detectCpTraps('int main() {\n' + body + '\n}', 'cpp', null);
  assert.deepEqual(check('int x;\nx = 5; cout << x;'), []);
  assert.deepEqual(check('int x; x = 5; cout << x;'), []);
  assert.equal(check('int x; cout << x; x = 5;')[0]?.key, 'traps.uninitialized');
  assert.deepEqual(check('int x = 0; if (\n x == 5 /* if (a = b) */\n) {}'), []);
  for (const keyword of ['if', 'while']) {
    const result = check('int x = 0; ' + keyword + ' (\n (x\n = 5)\n) {}');
    assert.deepEqual(result.map(t => [t.key, t.line]), [['traps.assignInCond', 4]]);
  }
});

test('cpTraps warns on stalled while conditions but allows progress and skipped loops', () => {
  for (const [loop, expected] of [
    ['while (i < 10) {}', true],
    ['while (i < 10) { cout << i; }', true],
    ['while (i < 10000) { i++; }', false],
    ['while (i < 0) {}', false],
  ] as const) {
    const code = 'int main() { int i = 0;\n' + loop + '\n}';
    const trace = executeCppTrace(code, '', { maxSteps: 100 });
    assert.equal(trace.status, loop.includes('< 0') ? 'ok' : 'step_limit_exceeded');
    const warnings = detectCpTraps(code, 'cpp', trace);
    assert.equal(warnings.some(t => t.key === 'traps.stalledLoop' && t.line === 2), expected, loop);
  }
});

test('OiePracticePanel getJudgeUrl matches ProjectEuler without space', () => {
  const link = getJudgeUrl('ProjectEuler #1 · OIE');
  assert.deepEqual(link, {
    label: 'Abrir #1 en Project Euler',
    url: 'https://projecteuler.net/problem=1',
  });
});

test('non-integrity sandbox timeout fails closed without downgrading to same-origin worker', async () => {
  const original = { window: globalThis.window, document: globalThis.document, Worker: globalThis.Worker };
  const oldRun = PyodideSandboxClient.prototype.run;
  let workers = 0;
  let calls = 0;
  Object.assign(globalThis, {
    window: {},
    document: { createElement: () => ({}), body: {}, baseURI: 'https://example.test/' },
    Worker: class { constructor() { workers++; throw new Error('Unexpected fallback'); } },
  });
  PyodideSandboxClient.prototype.run = async () => {
    calls++;
    throw new Error('Python sandbox iframe timed out during bootstrap');
  };
  const runner = createTraceRunner();
  try {
    for (let i = 0; i < 2; i++) {
      const res = await runner.run('python', 'import numpy as np', '', { maxSteps: 20, memoryMiB: 4 });
      assert.equal(res.status, 'runtime_error');
      assert.equal(res.runtimeError?.signal, 'PYODIDE_SANDBOX_ERR');
    }
    assert.equal(calls, 2);
    assert.equal(workers, 0);
  } finally {
    runner.dispose();
    PyodideSandboxClient.prototype.run = oldRun;
    Object.assign(globalThis, original);
  }
});
