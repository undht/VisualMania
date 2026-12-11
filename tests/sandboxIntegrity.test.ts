import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PyodideIntegrityError, PyodideSandboxClient, verifyPyodideAsset } from '../src/workers/pyodideSandboxClient';
import { createTraceRunner } from '../src/workers/traceClient';

test('wheel verification rejects absent, malformed and incorrect hashes', async () => {
  const bytes = new TextEncoder().encode('verified wheel').buffer;
  const digest = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  await verifyPyodideAsset(bytes, digest, 'test.whl');
  for (const expected of ['', 'bad', '0'.repeat(64)]) {
    await assert.rejects(verifyPyodideAsset(bytes, expected, 'test.whl'), PyodideIntegrityError);
  }
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    await assert.rejects(verifyPyodideAsset(bytes, digest, 'test.whl'), PyodideIntegrityError);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { subtle: { digest: async () => { throw new Error('unavailable'); } } } });
    await assert.rejects(verifyPyodideAsset(bytes, digest, 'test.whl'), PyodideIntegrityError);
  } finally {
    if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
    else Reflect.deleteProperty(globalThis, 'crypto');
  }
});

test('missing or malformed transitive package metadata fails closed', () => {
  const client = new PyodideSandboxClient();
  const internal = client as any;
  const valid = { file_name: 'numpy-1.whl', sha256: 'a'.repeat(64), depends: ['dep'] };
  for (const packages of [{}, { numpy: { ...valid, sha256: '' } }, { numpy: { ...valid, file_name: '../numpy.whl' } }, { numpy: valid }]) {
    internal.lockData = { packages };
    assert.throws(() => internal.resolveTransitiveWheels(['numpy']), PyodideIntegrityError);
  }
  internal.lockData = { packages: { numpy: valid, dep: { file_name: 'dep.whl', sha256: 'b'.repeat(64) } } };
  assert.equal(internal.resolveTransitiveWheels(['numpy']).length, 2);
  client.dispose();
});

test('integrity failure never starts fallback worker; next run retries sandbox', async () => {
  const original = { window: globalThis.window, document: globalThis.document, Worker: globalThis.Worker };
  const oldRun = PyodideSandboxClient.prototype.run;
  let workers = 0, calls = 0;
  Object.assign(globalThis, {
    window: {}, document: { createElement: () => ({}), body: {}, baseURI: 'https://example.test/' },
    Worker: class { constructor() { workers++; throw new Error('Unexpected fallback'); } },
  });
  PyodideSandboxClient.prototype.run = async () => { calls++; throw new PyodideIntegrityError('bad wheel'); };
  const runner = createTraceRunner();
  try {
    for (let i = 0; i < 2; i++) {
      const result = await runner.run('python', 'import numpy as np', '', { maxSteps: 20, memoryMiB: 4 });
      assert.equal(result.status, 'runtime_error');
      assert.equal(result.runtimeError?.signal, 'PYODIDE_INTEGRITY_ERR');
    }
    assert.equal(calls, 2);
    assert.equal(workers, 0);
  } finally {
    runner.dispose();
    PyodideSandboxClient.prototype.run = oldRun;
    Object.assign(globalThis, original);
  }
});

test('disposing sandbox settles pending asset and trace promises and aborts fetches', async () => {
  const client = new PyodideSandboxClient();
  const internal = client as any;
  const pending = new Promise<void>((resolve, reject) => internal.pendingAcks.set(1, { resolve, reject }));
  const trace = new Promise((resolve, reject) => { internal.activeRequest = { resolve, reject }; });
  const results = Promise.all([assert.rejects(pending, /disposed/), assert.rejects(trace, /disposed/)]);
  client.dispose();
  await results;
  assert.equal(internal.abortController.signal.aborted, true);
  assert.equal(internal.pendingAcks.size, 0);
  assert.equal(internal.activeRequest, null);
});

test('unavailable wheel is an integrity failure, not a compatibility fallback', async () => {
  const original = { fetch: globalThis.fetch, document: globalThis.document };
  const client = new PyodideSandboxClient();
  const internal = client as any;
  let sent = false;
  internal.port = { postMessage: () => { sent = true; }, close: () => {} };
  Object.assign(globalThis, { document: { baseURI: 'https://example.test/' } });
  try {
    for (const fetchMock of [
      async () => { throw new Error('network unavailable'); },
      async () => new Response('', { status: 404 }),
    ]) {
      globalThis.fetch = fetchMock as typeof fetch;
      await assert.rejects(internal.transferAssets([{ name: 'numpy.whl', expectedSha256: 'a'.repeat(64) }]), PyodideIntegrityError);
      assert.equal(sent, false);
    }
  } finally {
    client.dispose();
    Object.assign(globalThis, original);
  }
});

test('releasePython cancels an active sandbox run without starting a worker', async () => {
  const original = { window: globalThis.window, document: globalThis.document, Worker: globalThis.Worker };
  const oldRun = PyodideSandboxClient.prototype.run;
  const oldDispose = PyodideSandboxClient.prototype.dispose;
  let rejectRun: (error: Error) => void = () => {};
  let workers = 0;
  Object.assign(globalThis, {
    window: {}, document: { createElement: () => ({}), body: {}, baseURI: 'https://example.test/' },
    Worker: class { constructor() { workers++; throw new Error('Unexpected fallback'); } },
  });
  PyodideSandboxClient.prototype.run = () => new Promise((_resolve, reject) => { rejectRun = reject; });
  PyodideSandboxClient.prototype.dispose = function () { rejectRun(new Error('disposed')); oldDispose.call(this); };
  const runner = createTraceRunner();
  try {
    const pending = runner.run('python', 'import numpy as np', '', { maxSteps: 20, memoryMiB: 4 });
    runner.releasePython();
    assert.equal((await pending).status, 'aborted');
    await Promise.resolve();
    assert.equal(workers, 0);
  } finally {
    runner.dispose();
    PyodideSandboxClient.prototype.run = oldRun;
    PyodideSandboxClient.prototype.dispose = oldDispose;
    Object.assign(globalThis, original);
  }
});
