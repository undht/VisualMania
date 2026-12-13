import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { defaults, reduceFailure, stressInputs, validConfig, type Shape } from '../src/analysis/stress';
import { OIE_EXERCISES } from '../src/oie/oieExercises';
import { extraInputs } from '../src/oie/caseInputs';
import bank from '../src/oie/nativeCases.json';
import { VERSUS_PRESETS } from '../src/components/VersusWorkbench';
import { CPP_PRESETS } from '../src/presets/cppPresets';
import { attachTraceZram } from '../src/types/traceZram';
import { parseVizDirectives } from '../src/engines/directives';
import { decodeShareHash, encodeShareHash } from '../src/utils/urlShare';
import { createTraceRunner } from '../src/workers/traceClient';
import lz from 'lz-string';

test('share codec preserves legacy links across dictionary widths and rejects oversized decoded text', async () => {
  const sample = { l: 'cpp' as const, c: 'á😀\n', i: '123', s: 7, p: 'demo' };
  const legacy = (value: unknown) => '#vm=' + lz.compressToEncodedURIComponent(JSON.stringify(value));
  for (const n of [1, 15, 127, 1024, 4096]) {
    const c = Array.from({ length: n }, (_, i) => String.fromCharCode((i * 197 + i * i) % 512)).join('');
    const item = { ...sample, c: sample.c + c };
    assert.deepEqual(await decodeShareHash(legacy(item)), item);
  }
  const big = { ...sample, c: 'a'.repeat(200001) };
  assert.ok(legacy(big).length < 12004);
  assert.equal(await decodeShareHash(legacy(big)), null);
  await assert.rejects(encodeShareHash(big), /too large/);
  assert.equal(await decodeShareHash(legacy({ ...sample, i: [] })), null);
  assert.equal(await decodeShareHash(legacy(sample).slice(0, -4)), null);
});

test('directive names and options cannot select inherited properties', () => {
  const [directive] = parseVizDirectives('// @viz constructor(a, __proto__=[x], constructor=y, left=i)');
  assert.equal(directive.type, 'array_pointers');
  assert.deepEqual(directive.options, { left: 'i' });
});

test('a timeout terminates the C++ or fast Python worker and a new run gets a fresh worker', async (t) => {
  const original = globalThis.Worker;
  const terminated: number[] = [];
  let created = 0;
  Object.assign(globalThis, { Worker: class {
    id = ++created;
    postMessage() {}
    terminate() { terminated.push(this.id); }
  } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runner = createTraceRunner();
  try {
    for (const language of ['cpp', 'python'] as const) {
      const request = runner.run(language, language === 'cpp' ? 'int main(){}' : 'print(1)', '', { maxSteps: 10, memoryMiB: 1 });
      t.mock.timers.tick(15000);
      assert.equal((await request).status, 'timeout');
      const next = runner.run(language, '', '', { maxSteps: 10, memoryMiB: 1 });
      runner.cancel();
      assert.equal((await next).status, 'aborted');
    }
    assert.deepEqual(terminated, [1, 2, 3, 4]);
  } finally {
    runner.dispose();
    globalThis.Worker = original;
  }
});

test('ZRAM rejects invalid page lengths before restoring steps and can retry', async () => {
  const trace = executeCppTrace('int main(){for(int i=0;i<60;i++){cout<<i;}}');
  const zram = attachTraceZram(trace, { minSteps: 1, pageSize: 32, autoCompress: false });
  assert.ok(zram);
  const original = globalThis.DecompressionStream;
  const expected = trace.steps[40];
  await zram.compressAllCold(0, 1);
  try {
    for (const length of [1, 1024 * 1024]) {
      globalThis.DecompressionStream = class extends TransformStream {
        constructor() {
          super({ transform(_, controller) { controller.enqueue(new Uint8Array(length)); } });
        }
      } as unknown as typeof DecompressionStream;
      await assert.rejects(zram.ensureStepHot(40), {
        message: length === 1 ? 'Truncated ZRAM page' : 'ZRAM page exceeds original size',
      });
      assert.equal(trace.steps[40], undefined);
      assert.equal(zram.isStepHot(40), false);
    }
  } finally {
    globalThis.DecompressionStream = original;
  }
  await zram.ensureStepHot(40);
  assert.deepEqual(trace.steps[40], JSON.parse(JSON.stringify(expected)));
  zram.dispose();
});

test('unsigned comparisons, assignments, sizes and decimal rounding in both overflow modes', () => {
  for (const strictIntOverflow of [true,false]) {
    const t = executeCppTrace(`int main(){
      int i=-1; unsigned int b=1; vector<int> v={1}; string s="a";
      unsigned x=0; x--; long long y=-1;
      cout<<(i<b)<<(i<v.size())<<(i<s.length())<<(y<1U)<<(i<1ULL);
      cout<<" "<<x<<" "<<(v.size()-2)<<" "<<fixed<<setprecision(2)<<2.125<<" "<<-2.375;
    }`,'',{strictIntOverflow});
    assert.equal(t.status,'ok');
    assert.equal(t.fullStdout,'00010 4294967295 18446744073709551615 2.12 -2.38');
  }
});

test('native OIE bank covers all generated cases and teaching solutions', () => {
  for (const ex of OIE_EXERCISES) {
    if (ex.isJudgeInteractive) continue;
    const cases = bank[ex.id as keyof typeof bank];
    assert.ok(cases.length>=10);
    assert.deepEqual(cases.map(([input]) => input),extraInputs(ex.id,ex.cases.map(c=>c.stdin),0,64));
    for (const [input,expected] of cases) {
      const t = executeCppTrace(ex.solutionCode,input);
      assert.equal(t.status,'ok',ex.id+' '+input);
      assert.equal(t.fullStdout.trimEnd(),expected.trimEnd(),ex.id+' '+input);
    }
  }
});

test('default Versus searches finish with matching C++ and Python outputs', () => {
  for (const p of VERSUS_PRESETS) {
    const shape = p.id === 'sorting' ? 'signed' : p.id === 'fib_naive_vs_memo' ? 'number' : 'window';
    for (const input of stressInputs(shape,defaults(shape))) {
      const results = [
        ...[p.cppA,p.cppB].map(code=>executeCppTrace(code,input,{outputOnly:true})),
        ...[p.pyA,p.pyB].map(code=>executeFastPythonTrace(code,input,{}, {outputOnly:true})),
      ];
      for (const t of results) {
        assert.equal(t.status,'ok',p.id+' '+input+' '+t.runtimeError?.message);
        assert.equal(t.fullStdout.trimEnd(),results[0].fullStdout.trimEnd(),p.id+' '+input);
      }
    }
  }
});

test('stress search is reproducible and respects bounds and uniqueness', () => {
  const shapes:Shape[] = ['number','array','signed','window','permutation','matrix','graph','directed','tree','queries','string','batch'];
  for (const shape of shapes) {
    const c = defaults(shape);
    const cases = [...stressInputs(shape,c)];
    assert.ok(cases.length>1);
    assert.deepEqual(cases,[...stressInputs(shape,c)]);
    assert.equal(new Set(cases).size,cases.length);
    assert.notDeepEqual(cases,[...stressInputs(shape,{...c,seed:123})]);
  }
  const config = {...defaults('signed'),repeats:false,sorted:true,low:-10,high:5};
  assert.ok(!validConfig('signed',{...config,maxN:17}));
  for (const str of stressInputs('signed',config)) {
    const [n,...values] = str.split(/\s+/).map(Number);
    assert.equal(values.length,n);
    assert.equal(new Set(values).size,n);
    assert.ok(values.every((v,i)=>v>=-10 && v<=5 && (!i||v>values[i-1])));
  }
});

test('shrinking keeps the failure, input format, K and lower bound',async () => {
  const c = {...defaults('window'),minN:2};
  const result = await reduceFailure('window',c,'5 15\n1 2 3 4 5',async input => {
    const [n,k,...xs] = input.split(/\s+/).map(Number);
    assert.equal(k,15);
    assert.equal(xs.length,n);
    assert.ok(n>=2);
    return xs.includes(4);
  });
  assert.equal(result,'2 15\n4 1');
});

test('output-only execution preserves results and limits without snapshots', () => {
  for (const {code,stdin,id} of CPP_PRESETS) {
    const fast = executeCppTrace(code,stdin,{outputOnly:true});
    const full = executeCppTrace(code,stdin);
    assert.equal(fast.status,full.status,id);
    assert.equal(fast.fullStdout,full.fullStdout,id);
    assert.equal(fast.metadata.totalSteps,full.steps.length,id);
    assert.equal(fast.steps.length,0);
  }
  const code = 'n=int(input())\nfor i in range(n):\n    print(i)';
  const py = executeFastPythonTrace(code,'4',{}, {outputOnly:true});
  assert.equal(py.fullStdout,'0\n1\n2\n3\n');
  assert.equal(py.steps.length,0);
  assert.equal(executeFastPythonTrace(code,'4',{maxSteps:2},{outputOnly:true}).status,'step_limit_exceeded');
  assert.equal(executeCppTrace('int main(){while(true){} }','',{maxSteps:3,outputOnly:true}).status,'step_limit_exceeded');
});
