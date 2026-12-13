import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { useWorkbenchStore as store } from '../src/store/useWorkbenchStore';
import { getStdoutAtStep, resolveStepState } from '../src/types/traceHelpers';
import { attachTraceZram } from '../src/types/traceZram';
import { translateError } from '../src/utils/errorTranslator';

async function fixture(keep = 0, cap = 3) {
  const trace = executeCppTrace('int main(){\nint s=0;\nfor(int i=0;i<110;i++){\ns+=i;\ncout<<s<<" ";\n}\nreturn 0;\n}');
  const last = trace.steps.length - 1;
  const zram = attachTraceZram(trace, { minSteps: 1, autoCompress: false, pageSize: 32, maxHotPages: cap });
  assert.ok(zram && last > 192);
  const index = keep < 0 ? last : keep;
  await zram.compressAllCold(index, 1);
  store.setState({ trace, stepIndex: index, isPlaying: false, predictMode: false });
  return { trace, zram, last };
}

test.afterEach(() => {
  store.getState().trace?.zram?.dispose();
  store.setState({ trace: null, stepIndex: 0, isPlaying: false });
});

test('pause cancels a pending replay before its page is restored', async () => {
  const { last, zram } = await fixture(-1);
  store.getState().togglePlay();
  store.getState().togglePlay();
  await zram.ensureStepHot(0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.getState().stepIndex, last);
  assert.equal(store.getState().isPlaying, false);
  assert.ok(zram.isStepHot(last));
});

test('jumps match sequential execution for variables, code line, input and output', async () => {
  const input = Array.from({ length: 90 }, (_, i) => i + 1).join(' ');
  const trace = executeCppTrace('int main(){\nint s=0,x;\nfor(int i=0;i<90;i++){\ncin>>x;\ns+=x;\ncout<<s<<" ";\n}\n}', input);
  function read(i: number) {
    const state = resolveStepState(trace, i);
    assert.ok(state);
    return {
      line: state.step.line, variables: state.activeVarVids,
      consumed: state.step.io.stdinCharsConsumed, output: getStdoutAtStep(trace, i),
    };
  }
  const expected = trace.steps.map((_, i) => read(i));
  assert.equal(expected.at(-1)?.output.trim().split(' ').at(-1), '4095');
  assert.equal(expected.at(-1)?.consumed, input.length);
  const zram = attachTraceZram(trace, { minSteps: 1, autoCompress: false, pageSize: 41, maxHotPages: 2 });
  assert.ok(zram);
  await zram.compressAllCold(0, 1);
  store.setState({ trace, stepIndex: 0, isPlaying: false, predictMode: false });
  const order = [59, 69, 59, expected.length - 1, 0];
  let seed = 53;
  for (let i = 0; i < 50; i++) {
    seed = (seed * 16807) % 2147483647;
    order.push(seed % expected.length);
  }
  for (const index of order) {
    store.getState().setStepIndex(index);
    await zram.ensureStepHot(index);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(store.getState().stepIndex, index);
    assert.deepEqual(read(index), expected[index]);
  }
});

test('unsupported operations are identified as interpreter limitations in both locales', () => {
  const raw = "Unsupported method '.reserve()' on 'v'";
  for (const locale of ['es', 'en'] as const) {
    const error = translateError('runtime', raw, 9, locale);
    assert.match(error.headline, locale === 'en' ? /Interpreter limitation/ : /Limitación del intérprete/);
    assert.match(error.headline, /reserve/);
    assert.equal(error.line, 9);
    assert.equal(error.raw, raw);
  }
});

test('a late cold jump cannot replace a newer visible step', async () => {
  const { zram } = await fixture();
  store.getState().setStepIndex(130);
  store.getState().setStepIndex(3);
  await zram.ensureStepHot(130);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.getState().stepIndex, 3);
  assert.ok(zram.isStepHot(3));
});

test('replay from the end never publishes a step before its snapshot is ready', async () => {
  const { trace, zram } = await fixture(-1);
  const missing: number[] = [];
  const unsub = store.subscribe(s => {
    if (!resolveStepState(trace, s.stepIndex)) missing.push(s.stepIndex);
  });
  try {
    store.getState().togglePlay();
    await zram.ensureStepHot(0);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(missing, []);
    assert.equal(store.getState().stepIndex, 0);
    assert.equal(store.getState().isPlaying, true);
  } finally { unsub(); }
});

test('prefetch cannot evict the displayed page when only one page fits', async () => {
  const { zram } = await fixture(0, 1);
  zram.prefetchAround(29);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(zram.isStepHot(29));
  assert.equal(zram.getStats().hotPages, 1);
});

test('a jump to a page start publishes both sides of the diff with one hot page', async () => {
  const { trace, zram } = await fixture(0, 1);
  const target = 160;
  const check = new Promise<boolean>(resolve => {
    const unsubscribe = store.subscribe(s => {
      if (s.stepIndex !== target) return;
      unsubscribe();
      resolve(Boolean(resolveStepState(trace, target - 1) && resolveStepState(trace, target)));
    });
  });
  store.getState().setStepIndex(target);
  assert.ok(await check);
  // The initial page must finish its first compression before eviction.
  await zram.compressAllCold(target, 1);
  assert.equal(zram.getStats().hotPages, 1);
  assert.ok(resolveStepState(trace, target - 1));
});

test('rapid arrows across a page boundary accumulate and navigate back to the same output', async () => {
  const { trace, zram } = await fixture(31);
  const before = getStdoutAtStep(trace, 31);
  store.getState().stepForward();
  store.getState().stepForward();
  await zram.ensureStepHot(33);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.getState().stepIndex, 33);
  store.getState().stepBackward();
  store.getState().stepBackward();
  assert.equal(store.getState().stepIndex, 31);
  assert.equal(getStdoutAtStep(trace, store.getState().stepIndex), before);
});
