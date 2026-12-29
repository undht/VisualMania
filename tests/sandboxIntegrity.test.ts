import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PyodideIntegrityError, PyodideSandboxClient, verifyPyodideAsset } from '../src/workers/pyodideSandboxClient';
import { buildAbortedPayload, createTraceRunner } from '../src/workers/traceClient';
import { readPythonTrace, validPythonStatus } from '../src/workers/pythonTraceProtocol';

test('Python transport checks request identity, sizes, step order and keyframes before profiling', () => {
  const run = { sourceCode: 'print(1)', stdin: '', maxSteps: 1, memoryMiB: 1 };
  const step = { stepIndex: 0, line: 1, mutations: [], io: { stdoutLen: 2 } };
  const sample = {
    ...buildAbortedPayload(run.sourceCode, run.stdin, 'python'),
    status: 'ok', fullStdout: '1\n', steps: [step], metadata: { totalSteps: 1 },
    keyframes: { 0: { stepIndex: 0, callStack: [], globals: {} } },
  };
  const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj)).buffer;
  assert.deepEqual(readPythonTrace(encode(sample), run), JSON.parse(JSON.stringify(sample)));
  for (const change of [{ sourceCode: '' }, { stdin: '1' }, { language: 'cpp' },
    { keyframes: {} }, { status: 'unknown' }, { valuePool: {} }, { zram: {} },
    { steps: [step, step], metadata: { totalSteps: 2 } }, { metadata: { totalSteps: 0 } },
    { steps: [{ ...step, stepIndex: 1 }] }, { steps: [{ ...step, io: { stdoutLen: 3 } }] }]) {
    assert.throws(() => readPythonTrace(encode({ ...sample, ...change }), run), /Invalid Python/);
  }
  assert.throws(() => readPythonTrace(new ArrayBuffer(5 * 1048576), run), /budget/);
  assert.equal(validPythonStatus('ready', undefined), true);
  assert.equal(validPythonStatus('unknown', undefined), false);
  assert.equal(validPythonStatus('loading', {}), false);

  const waiting = {
    ...sample,
    status: 'waiting_for_input',
    stdinRequest: { line: 1, targetName: 'stdin' },
  };
  assert.equal(readPythonTrace(encode(waiting), run).status, 'waiting_for_input');
});

test('opaque sandbox accepts exactly one channel from its deployment parent', () => {
  const script = readFileSync('public/py-sandbox.html', 'utf8').split('<script>')[1].split('</script>')[0];
  const parent = { postMessage() {} };
  const origin = 'https://school.example';
  let init!: (event: object) => void;
  const window = {
    parent, origin: 'null',
    addEventListener(type: string, handler: typeof init) {
      if (type === 'message') init = handler;
    },
  };
  runInNewContext(script, { URL, window, location: { href: origin + '/course/py-sandbox.html' } });
  const messages: string[] = [];
  const port = { start() {}, postMessage(msg: { type: string }) { messages.push(msg.type); },
    onmessage: (_event: { data: unknown }) => {} };
  const request = { source: parent, origin, ports: [port], data: { type: 'VM_SANDBOX_INIT' } };
  for (const invalid of [{ origin: 'null' }, { origin: 'https://another.example' },
    { source: {} }, { ports: [] }, { ports: [port, port] }, { data: null }]) {
    init({ ...request, ...invalid });
  }
  assert.deepEqual(messages, []);
  init(request);
  init(request);
  assert.deepEqual(messages, ['SANDBOX_READY']);
  port.onmessage({ data: { type: 'LOAD_ASSETS', assets: [{ name: 'unknown.js' }], id: 1 } });
  port.onmessage({ data: { type: 'RUN_TRACE', requestId: 1, maxSteps: -1 } });
  assert.deepEqual(messages, ['SANDBOX_READY', 'ASSETS_ERROR', 'TRACE_ERROR']);
});

test('service worker protects sibling caches and only stores valid local responses', async () => {
  const scope = 'https://school.example/oie/';
  const events: Record<string, (event: any) => void> = {};
  const removed: string[] = [], stored: string[] = [];
  const prefix = 'vm:' + encodeURIComponent(scope) + ':';
  let override = {};
  const cache = {
    match: async () => undefined,
    put: async (req: Request) => { stored.push(req.url); },
  };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    URL, Request, Response,
    self: {
      registration: { scope }, clients: { claim() {} }, skipWaiting() {},
      addEventListener(name: string, handler: typeof events[string]) { events[name] = handler; },
    },
    caches: {
      keys: async () => ['other-site', 'vm:other:app-v1', prefix + 'app-v1'],
      delete: async (key: string) => removed.push(key), open: async () => cache,
    },
    fetch: async (req: Request) => ({
      url: req.url, type: 'basic', status: req.url.endsWith('py-sandbox.html') ? 404 : 200,
      headers: new Headers({ 'Content-Type': req.url.endsWith('.js') ? 'text/javascript' : 'text/html' }),
      clone() { return this; }, ...override,
    }),
  });
  let result: Promise<any> | undefined;
  const capture = (p: Promise<any>) => { result = p; };
  for (const name of ['install', 'activate']) {
    events[name]({ waitUntil: capture });
    await result;
  }
  assert.deepEqual(removed, [prefix + 'app-v1']);
  assert.deepEqual(stored, [scope, scope + 'index.html']);
  stored.length = 0;
  function request(path: string) {
    result = undefined;
    events.fetch({ request: new Request(new URL(path, scope)), respondWith: capture });
    return result;
  }
  for (const path of ['../private', 'https://elsewhere.example/', 'profile']) assert.equal(request(path), undefined);
  for (override of [{ status: 206 }, { redirected: true }, { url: 'https://elsewhere.example/' },
    { headers: new Headers({ 'Content-Type': 'text/html' }) },
    { headers: new Headers({ 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }) }]) {
    await request('assets/app.js');
  }
  override = {};
  await request('assets/app.js');
  assert.deepEqual(stored, [scope + 'assets/app.js']);
});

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
