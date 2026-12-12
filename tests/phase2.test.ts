import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { analyzeForLoop } from '../src/oie/oieLogicEval';
import { getStepEventType, getStepLine } from '../src/types/traceHelpers';
import { getLineFirstSeenMaps, getTraceSourceLines } from '../src/utils/traceStepIndex';
import { createGifStreamEncoder } from '../src/workers/gifExport.worker';

test('createGifStreamEncoder encodes multi-frame GIF89a incrementally with valid header and trailer', () => {
  const width = 4;
  const height = 4;
  const encoder = createGifStreamEncoder(width, height, 10);

  const frame1 = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    frame1[i * 4] = 59;
    frame1[i * 4 + 1] = 130;
    frame1[i * 4 + 2] = 246;
    frame1[i * 4 + 3] = 255;
  }
  const frame2 = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    frame2[i * 4] = 15;
    frame2[i * 4 + 1] = 15;
    frame2[i * 4 + 2] = 17;
    frame2[i * 4 + 3] = 255;
  }

  encoder.addFrame(frame1.buffer);
  encoder.addFrame(frame2.buffer);
  const bytes = encoder.finish();

  const header = new TextDecoder().decode(bytes.slice(0, 6));
  assert.equal(header, 'GIF89a');
  assert.equal(bytes[6] | (bytes[7] << 8), width);
  assert.equal(bytes[8] | (bytes[9] << 8), height);
  assert.equal(bytes[bytes.length - 1], 0x3b);
  assert.ok(bytes.length > 800, 'Expected full global palette + 2 LZW frames');
});

test('analyzeForLoop matches naive O(N) visit counting across all steps of a loop', () => {
  const code = [
    '#include <iostream>',
    'using namespace std;',
    'int main() {',
    '  int sum = 0;',
    '  for (int i = 0; i < 6; i++) {',
    '    sum += i;',
    '  }',
    '  cout << sum;',
    '  return 0;',
    '}',
  ].join('\n');
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(getTraceSourceLines(trace).length, 10);

  const forLine = 5;
  let naiveVisits = 0;
  for (let stepIdx = 0; stepIdx < trace.steps.length; stepIdx++) {
    const curLn = getStepLine(trace, stepIdx);
    if (curLn === forLine) naiveVisits++;
    const info = analyzeForLoop(trace, stepIdx);
    if (curLn >= forLine && curLn <= 7) {
      assert.ok(info, `Expected ForVisual at step ${stepIdx} (line ${curLn})`);
      assert.equal(info.iteration, Math.max(1, naiveVisits));
      assert.equal(info.init, 'int i = 0');
      assert.equal(info.cond, 'i < 6');
      assert.equal(info.inc, 'i++');
    }
  }
});

test('getLineFirstSeenMaps matches naive prefix scan for both any and nonCall lines', () => {
  const code = [
    'int add(int x) {',
    '  return x + 1;',
    '}',
    'int main() {',
    '  int a = 0;',
    '  for (int i = 0; i < 4; i++) {',
    '    a = add(a);',
    '  }',
    '  return 0;',
    '}',
  ].join('\n');
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');

  const maps = getLineFirstSeenMaps(trace);
  for (let stepIdx = 0; stepIdx < trace.steps.length; stepIdx++) {
    const expectedAny = new Set<number>();
    const expectedNonCall = new Set<number>();
    for (let i = 0; i <= stepIdx; i++) {
      const ln = getStepLine(trace, i);
      expectedAny.add(ln);
      if (getStepEventType(trace, i) !== 'call') expectedNonCall.add(ln);
    }

    const gotAny = new Set<number>();
    for (const [ln, first] of maps.any) if (first <= stepIdx) gotAny.add(ln);
    assert.deepEqual(gotAny, expectedAny);

    const gotNonCall = new Set<number>();
    for (const [ln, first] of maps.nonCall) if (first <= stepIdx) gotNonCall.add(ln);
    assert.deepEqual(gotNonCall, expectedNonCall);
  }
});
