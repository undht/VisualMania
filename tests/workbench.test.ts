import test from 'node:test';
import assert from 'node:assert/strict';
import { useWorkbenchStore as store } from '../src/store/useWorkbenchStore';
import { decodeShareHash, encodeShareHash } from '../src/utils/urlShare';
import { executeCppTrace } from '../src/engines/cpp/tracer';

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
