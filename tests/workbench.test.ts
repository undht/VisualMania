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

test('data watchpoints, conditional breakpoints, and watches work on active trace', () => {
  const payload = executeCppTrace('int main(){ int s = 0; for (int i = 1; i <= 4; i++) s += i; return 0; }');
  store.setState({ trace: payload, stepIndex: 0, watchExprs: [] });
  store.getState().addWatchExpr('s + i');
  assert.deepEqual(store.getState().watchExprs, ['s + i']);
  const hit = store.getState().jumpToCondition('s == 6');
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
