import test from 'node:test';
import assert from 'node:assert/strict';
import { useWorkbenchStore as store } from '../src/store/useWorkbenchStore';
import { decodeShareHash, encodeShareHash } from '../src/utils/urlShare';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import {
  computeZoomAroundPoint,
  createSvgViewBoxMapper,
} from '../src/visualizers/useZoomPan';

class FakeWorker {
  static last: FakeWorker;
  message!: { requestId: number; maxSteps: number; memoryMiB: number };
  onmessage!: (event: unknown) => void;
  postMessage(m: typeof this.message) { this.message = m; FakeWorker.last = this; }
  terminate() {}
}
Object.assign(globalThis, { Worker: FakeWorker });

test('a cancelled request cannot clear its successor', async () => {
  store.getState().setLimits({maxSteps: 7, memoryMiB: 2});
  const first = store.getState().runTrace();
  const second = store.getState().runTrace();
  await first;
  assert.equal(store.getState().isRunning, true);
  const w = FakeWorker.last;
  assert.equal(w.message.maxSteps, 7);
  assert.equal(w.message.memoryMiB, 2);
  const payload = executeCppTrace('int main(){return 0;}');
  w.onmessage({data:{requestId:w.message.requestId, payload, opsBuf:new ArrayBuffer(payload.steps.length * 20)}});
  await second;
  assert.equal(store.getState().trace?.status, 'ok');
  store.getState().setStdin('new input');
  assert.equal(store.getState().isStale, true);
  assert.ok(store.getState().trace !== null);
});

test('shared input stays temporary and does not run implicitly', async () => {
  store.getState().setCode('private draft');
  const shared = {l:'python' as const, c:'print(1)', i:'', s:3, p:'fib_memo'};
  const hash = await encodeShareHash(shared);
  assert.deepEqual(await decodeShareHash(hash), shared);
  await store.getState().restoreSharedState(shared);
  assert.equal(store.getState().isRunning, false);
  assert.equal(store.getState().trace, null);
  const persisted = store.persist.getOptions().partialize!(store.getState());
  assert.equal(persisted.code, 'private draft');
  store.getState().closeShared();
  assert.equal(store.getState().code, 'private draft');
  assert.equal(await decodeShareHash('#vm=' + 'x'.repeat(13000)), null);
});

test('language changes preserve separate test cases', () => {
  store.getState().setStdin('cpp input');
  store.getState().setLanguage('python');
  store.getState().setStdin('py input');
  store.getState().setLanguage('cpp');
  assert.equal(store.getState().stdin, 'cpp input');
  store.getState().stopTrace();
});

test('data watchpoints, conditional breakpoints, and watches work on active trace', async () => {
  const payload = executeCppTrace('int main(){ int s = 0; for (int i = 1; i <= 4; i++) s += i; return 0; }');
  store.setState({ trace: payload, stepIndex: 0, watchExprs: [] });
  store.getState().addWatchExpr('s + i');
  assert.deepEqual(store.getState().watchExprs, ['s + i']);
  const hit = await store.getState().jumpToCondition('s == 6');
  assert.ok(hit !== null && hit > 0);
  const movedNext = store.getState().jumpToNextWrite('s', 'next');
  assert.equal(movedNext, true);
  const movedPrev = store.getState().jumpToNextWrite('s', 'prev');
  assert.equal(movedPrev, true);
  store.getState().removeWatchExpr('s + i');
  assert.deepEqual(store.getState().watchExprs, []);
});

test('drawer tab and collapsed state transitions persist safely', () => {
  store.setState({ activeDrawerTab: 'variables', drawerCollapsed: false });
  store.getState().toggleDrawerCollapsed();
  assert.equal(store.getState().drawerCollapsed, true);
  store.getState().setActiveDrawerTab('stdout');
  assert.equal(store.getState().activeDrawerTab, 'stdout');
  assert.equal(store.getState().drawerCollapsed, false);

  const persisted = store.persist.getOptions().partialize!(store.getState()) as Record<string, unknown>;
  assert.equal(persisted.activeDrawerTab, 'stdout');
  assert.equal(persisted.drawerCollapsed, false);

  // Restore defaults cleanly
  store.setState({ activeDrawerTab: 'variables', drawerCollapsed: false });
});

test('computeZoomAroundPoint keeps cursor world coordinate invariant and clamps scale', () => {
  const initial = { scale: 1.5, tx: -40, ty: 25 };
  const pivotX = 310;
  const pivotY = 185;
  const worldBeforeX = (pivotX - initial.tx) / initial.scale;
  const worldBeforeY = (pivotY - initial.ty) / initial.scale;

  const zoomedIn = computeZoomAroundPoint(initial, pivotX, pivotY, 1.4, 0.25, 5);
  assert.ok(Math.abs((pivotX - zoomedIn.tx) / zoomedIn.scale - worldBeforeX) < 1e-9);
  assert.ok(Math.abs((pivotY - zoomedIn.ty) / zoomedIn.scale - worldBeforeY) < 1e-9);

  const clampedMax = computeZoomAroundPoint(initial, pivotX, pivotY, 100, 0.25, 5);
  assert.equal(clampedMax.scale, 5);

  const clampedMin = computeZoomAroundPoint(initial, pivotX, pivotY, 0.001, 0.25, 5);
  assert.equal(clampedMin.scale, 0.25);
});

test('createSvgViewBoxMapper maps pillarboxed and letterboxed SVG viewports accurately', () => {
  const mapper = createSvgViewBoxMapper(() => ({ width: 560, height: 300 }));
  // Wide container (pillarboxed horizontally): 1000x300 => svgScale=1, padX=(1000-560)/2=220, padY=0
  const widePt = mapper(220 + 280, 150, { left: 0, top: 0, width: 1000, height: 300 });
  assert.equal(widePt.scaleFactor, 1);
  assert.equal(widePt.x, 280);
  assert.equal(widePt.y, 150);

  // Tall container (letterboxed vertically): 560x500 => svgScale=1, padX=0, padY=(500-300)/2=100
  const tallPt = mapper(110, 100 + 200, { left: 10, top: 20, width: 560, height: 500 });
  assert.equal(tallPt.scaleFactor, 1);
  assert.equal(tallPt.x, 100);
  assert.equal(tallPt.y, 180);

  // YMin align mapping (e.g. SegmentTree) ignores vertical centering padY
  const topAlignMapper = createSvgViewBoxMapper(() => ({ width: 560, height: 300 }), 'min');
  const topPt = topAlignMapper(110, 220, { left: 10, top: 20, width: 560, height: 500 });
  assert.equal(topPt.x, 100);
  assert.equal(topPt.y, 200);
});

import { ValuePoolBuilder, readArrayElements, resolveStepState } from '../src/types/traceHelpers';
import { attachTraceZram } from '../src/types/traceZram';

test('ValuePoolBuilder hash-conses small structures and packs chunked arrays into Uint32Array', () => {
  const pool = new ValuePoolBuilder();
  const a = pool.allocPrimitive(10);
  const b = pool.allocPrimitive(20);
  const p1 = pool.allocPair('pair<int,int>', a, b);
  const p2 = pool.allocPair('pair<int,int>', a, b);
  assert.equal(p1, p2);

  const s1 = pool.allocStruct('Node', { u: a, d: b });
  const s2 = pool.allocStruct('Node', { d: b, u: a });
  assert.equal(s1, s2);

  const b1 = pool.allocBitset('bitset<4>', 4, '101');
  const b2 = pool.allocBitset('bitset<4>', 4, '0101');
  assert.equal(b1, b2);

  const arr1 = pool.allocArray('vector<int>', [a, b, a]);
  const arr2 = pool.allocArray('vector<int>', [a, b, a]);
  assert.equal(arr1, arr2);

  const bigElems = Array.from({ length: 40 }, (_, i) => pool.allocPrimitive(i));
  const bigVid = pool.allocArray('vector<int>', bigElems);
  const bigNode = pool.get(bigVid);
  assert.equal(bigNode.kind, 'array');
  assert.ok(bigNode.chunks && bigNode.chunks[0] instanceof Uint32Array);

  const setVid = pool.cloneWithArraySet(bigVid, 5, a);
  const setNode = pool.get(setVid);
  assert.equal(setNode.kind, 'array');
  assert.ok(setNode.chunks && setNode.chunks[0] instanceof Uint32Array);
  assert.equal(readArrayElements(setNode)[5], a);

  const pushVid = pool.cloneWithArrayPush(setVid, b);
  const pushNode = pool.get(pushVid);
  assert.equal(pushNode.kind, 'array');
  assert.equal(readArrayElements(pushNode).length, 41);
  assert.equal(readArrayElements(pushNode)[40], b);

  const popVid = pool.cloneWithArrayPop(pushVid);
  const popNode = pool.get(popVid);
  assert.equal(popNode.kind, 'array');
  assert.equal(readArrayElements(popNode).length, 40);
});

test('attachTraceZram compresses cold pages and losslessly rehydrates on demand', async () => {
  const payload = executeCppTrace(
    'int main(){ int s = 0; for (int i = 0; i < 260; i++) { s += i; } return 0; }'
  );
  assert.ok(payload.steps.length > 600);
  const targetStep = 500;
  const expectedBefore = resolveStepState(payload, targetStep);
  assert.ok(expectedBefore !== null);

  const zram = attachTraceZram(payload, { autoCompress: false, keepStepIndex: 0 });
  assert.ok(zram !== undefined);
  await zram.compressAllCold(0, 1);

  assert.equal(payload.steps[targetStep], undefined);
  assert.equal(zram.isStepHot(targetStep), false);
  const stats = zram.getStats();
  assert.ok(stats.compressedPages >= 2);
  assert.ok(stats.ratio > 2);
  assert.equal(resolveStepState(payload, targetStep), null);
  assert.equal(
    typeof (payload.zram?.stepLines[targetStep]),
    'number'
  );

  await zram.ensureStepHot(targetStep);
  assert.equal(zram.isStepHot(targetStep), true);
  const actualAfter = resolveStepState(payload, targetStep);
  assert.deepEqual(actualAfter?.globals, expectedBefore?.globals);
  assert.deepEqual(actualAfter?.activeVarVids, expectedBefore?.activeVarVids);
  zram.dispose();
});

test('store jumpToNextBreakpoint, setStepIndex on cold pages, and reclaimBackgroundMemory succeed cleanly', async () => {
  const payload = executeCppTrace(
    'int main(){\nint s = 0;\nfor (int i = 0; i < 240; i++) {\ns += i;\n}\nreturn s;\n}'
  );
  const zram = attachTraceZram(payload, { autoCompress: false, keepStepIndex: 0 });
  assert.ok(zram);
  await zram.compressAllCold(0, 1);

  store.setState({ trace: payload, stepIndex: 0, breakpoints: [6], isPlaying: false });
  store.getState().jumpToNextBreakpoint();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(store.getState().stepIndex > 250);

  store.getState().setStepIndex(10);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(store.getState().stepIndex, 10);

  store.getState().reclaimBackgroundMemory();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(store.getState().trace?.zram?.getStats().hotPages === 1);
  zram.dispose();
  store.setState({ trace: null, breakpoints: [], stepIndex: 0 });
});


import { formatTraceValueShort } from '../src/types/traceHelpers';
import { detectRequiredDsPackages } from '../src/workers/pyodideSandboxClient';
import type { DataFrameValue, NdArrayValue, TracePayload } from '../src/types/trace';

test('formatTraceValueShort and ZRAM roundtrip preserve NdArrayValue and DataFrameValue', async () => {
  const nd: NdArrayValue = {
    kind: 'ndarray',
    typeName: 'ndarray',
    dtype: 'float64',
    shape: [3, 4],
    sampleRows: 3,
    sampleCols: 4,
    values: [1, 2, 3, 4, 5, 6, null, 8, 9, 10, 11, 12],
    min: 1,
    max: 12,
    mean: 6.45,
    nanCount: 1,
  };
  const df: DataFrameValue = {
    kind: 'dataframe',
    typeName: 'DataFrame',
    columns: ['city', 'temp'],
    dtypes: ['object', 'float64'],
    indexLabels: ['0', '1'],
    rows: [['Madrid', 28.0], ['Valencia', null]],
    totalRows: 120,
    totalCols: 2,
    truncatedRows: true,
    nullCount: 1,
  };
  const pool = [nd, df];
  assert.equal(formatTraceValueShort(pool, 0), 'ndarray(3×4, float64)');
  assert.equal(formatTraceValueShort(pool, 1), 'DataFrame(120×2)');

  assert.deepEqual(detectRequiredDsPackages('import math\nprint(math.pi)'), []);
  assert.deepEqual(detectRequiredDsPackages('import numpy as np'), ['numpy']);
  assert.deepEqual(detectRequiredDsPackages('import pandas as pd').sort(), ['numpy', 'pandas']);

  const steps = Array.from({ length: 300 }, (_, i) => ({
    stepIndex: i,
    line: 1,
    nextLine: i + 1 < 300 ? 1 : null,
    eventType: 'line' as const,
    diff: i === 0 ? { globalUpdates: { arr: 0, df: 1 } } : {},
    mutations: [],
    io: { stdinCharsConsumed: 0, stdoutLen: 0, stdoutDelta: '' },
    narration: { key: 'narr.exprPlain' },
  }));
  const dsTrace: TracePayload = {
    schemaVersion: '2.0.0',
    language: 'python',
    status: 'ok',
    sourceCode: 'import pandas as pd',
    stdin: '',
    fullStdout: '',
    metadata: { totalSteps: steps.length, truncated: false, executionTimeMs: 1, interactiveMode: false },
    directives: [],
    detectedViews: [{ id: 'v_df', type: 'dataframe', confidence: 1, primaryVars: ['df'], options: {}, title: 'df' }],
    callGraphNodes: {},
    functionRanges: {},
    keyframeInterval: 32,
    valuePool: pool,
    keyframes: { 0: { stepIndex: 0, globals: { arr: 0, df: 1 }, callStack: [] } },
    steps,
  };
  const zram = attachTraceZram(dsTrace, { autoCompress: false, keepStepIndex: 0 });
  assert.ok(zram);
  await zram.compressAllCold(0, 1);
  assert.equal(zram.isStepHot(280), false);
  await zram.ensureStepHot(280);
  const st = resolveStepState(dsTrace, 280);
  assert.ok(st);
  assert.equal(dsTrace.valuePool[st.activeVarVids.arr].kind, 'ndarray');
  assert.equal(dsTrace.valuePool[st.activeVarVids.df].kind, 'dataframe');
  zram.dispose();
});

import {
  buildInteractivePresentationHtml,
  collectStepExportData,
  computeRecursionFocusCamera,
} from '../src/utils/exportPresentation';
import { CPP_PRESETS } from '../src/presets/cppPresets';

test('exportPresentation computes dynamic recursion camera, progressive active-fn code, and interactive HTML deck', () => {
  const fib = CPP_PRESETS.find((p) => p.id === 'fib_memo')!;
  const trace = executeCppTrace(fib.code, fib.stdin);
  assert.equal(trace.status, 'ok');

  const midStep = Math.floor(trace.steps.length / 2);
  const camMid = computeRecursionFocusCamera(trace, midStep, 'fib');
  assert.ok(camMid.zoom >= 1 && camMid.zoom <= 2.35);
  assert.ok(camMid.cx > 0 && camMid.cx < 1);
  assert.ok(camMid.cy > 0 && camMid.cy < 1);

  const camEnd = computeRecursionFocusCamera(trace, trace.steps.length - 1, 'fib');
  assert.equal(camEnd.zoom, 1);

  const snap = collectStepExportData(trace, midStep, 'es');
  assert.ok(snap.codeLines.length > 0);
  assert.ok(snap.codeLines.some((l) => l.isCurrent));

  const html = buildInteractivePresentationHtml({
    slides: [{ ...snap, narration: '<datos> con & y </script>', svgMarkup: '<svg viewBox="0 0 100 100"></svg>', svgWidth: 100, svgHeight: 100 }],
    title: 'fib_memo',
    locale: 'es',
    theme: 'dark',
    style: 'manim',
    orientation: 'vertical',
    speed: 0.25,
    dynamicZoom: true,
    typewriter: true,
  });
  assert.ok(html.includes('class="slide vertical"'));
  assert.ok(html.includes('data-style="manim"'));
  assert.ok(html.includes('VisualMania'));
  assert.ok(html.includes('0.25x'));
  assert.equal(html.includes('<datos>'), false);
  assert.equal(html.includes('innerHTML'), false);
  assert.equal(html.match(/<\/script>/gi)?.length, 1);
  assert.ok(html.includes('data:image/svg+xml'));
});
