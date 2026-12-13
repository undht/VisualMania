import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const chrome = process.platform === 'win32'
  ? [process.env.CHROME_BIN, join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe')]
    .find((path): path is string => !!path && existsSync(path))
  : [process.env.CHROME_BIN, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
  .filter((name): name is string => Boolean(name))
  .find(name => spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0);

// Test the real opaque-origin iframe using the pinned local WASM and wheels.
// No browser automation dependency or external service is needed.
test('browser: opaque Pyodide sandbox executes Python/NumPy/Pandas and rejects corrupt wheels', {
  skip: !chrome || process.env.VM_SKIP_WHEEL_DOWNLOAD === '1',
  timeout: 180_000,
}, async () => {
  const prepared = spawnSync(process.execPath, ['prepare-python.mjs'], { encoding: 'utf8', timeout: 90_000 });
  assert.equal(prepared.status, 0, prepared.stderr || String(prepared.error ?? ''));
  const headers = (await readFile('public/_headers', 'utf8')).replace(/\r\n/g, '\n');
  const sandboxHeaders = headers.split('/py-sandbox.html\n')[1]?.split('\n\n')[0];
  const csp = sandboxHeaders?.match(/Content-Security-Policy: (.+)/)?.[1];
  assert.ok(csp, 'Missing production sandbox CSP');
  const profile = await mkdtemp(join(tmpdir(), 'vm-browser-'));
  let receive!: (value: string) => void;
  const result = new Promise<string>(resolve => { receive = resolve; });
  let server: Awaited<ReturnType<typeof createServer>> | undefined;
  let browser: ReturnType<typeof spawn> | undefined;
  let stderr = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [{
        name: 'visualmania-browser-smoke',
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url === '/py-sandbox.html') {
              res.setHeader('Content-Security-Policy', csp);
              res.setHeader('X-Frame-Options', 'SAMEORIGIN');
            }
            if (req.url === '/__sandbox_result' && req.method === 'POST') {
              let body = '';
              req.on('data', chunk => { body += String(chunk); });
              req.on('end', () => { res.end('ok'); receive(body); });
              return;
            }
            if (req.url !== '/__sandbox_smoke') return next();
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(`<!doctype html><meta charset="utf-8"><script type="module">
import { PyodideSandboxClient, PyodideIntegrityError } from '/src/workers/pyodideSandboxClient.ts';
let client;
const report = async (result) => fetch('/__sandbox_result', { method: 'POST', body: JSON.stringify(result) });
try {
  client = new PyodideSandboxClient();
  const run = (sourceCode, requestId) => client.run({ sourceCode, requestId, stdin: '', maxSteps: 500, memoryMiB: 64 });
  const first = await run('print(6*7)', 1);
  if (first.status !== 'ok' || first.fullStdout !== '42\\n') throw Error('Python: ' + JSON.stringify({ status: first.status, stdout: first.fullStdout, error: first.runtimeError }));
  if ((await run('if :', 11)).status !== 'compile_error') throw Error('Expected Python syntax error');
  if ((await run('print(1 / 0)', 12)).status !== 'runtime_error') throw Error('Expected Python runtime error');
  if ((await run('for i in range(600): print(i)', 13)).status !== 'step_limit_exceeded') throw Error('Expected step limit');
  const iframe = document.querySelector('iframe[sandbox="allow-scripts"]');
  if (!iframe || iframe.contentDocument !== null) throw Error('Expected inaccessible opaque-origin iframe');
  const second = await run('import numpy as np\\nprint(int(np.array([1,2,3]).sum()))', 2);
  if (second.status !== 'ok' || second.fullStdout !== '6\\n') throw Error('NumPy: ' + JSON.stringify({ status: second.status, stdout: second.fullStdout, error: second.runtimeError }));
  const third = await run('import pandas as pd\\nprint(int(pd.Series([4,5]).sum()))', 3);
  if (third.status !== 'ok' || third.fullStdout !== '9\\n') throw Error('Pandas: ' + JSON.stringify({ status: third.status, stdout: third.fullStdout, error: third.runtimeError }));
  client.dispose();
  client = new PyodideSandboxClient();
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => String(input).endsWith('.whl') ? Promise.resolve(new Response('corrupt wheel')) : realFetch(input, init);
  let rejected = false;
  try {
    await run('import numpy as np', 4);
  } catch (error) {
    rejected = error instanceof PyodideIntegrityError;
    if (!rejected) throw error;
  } finally { window.fetch = realFetch; }
  if (!rejected) throw Error('Corrupt wheel was accepted');
  await report({ ok: true });
} catch (error) {
  await report({ ok: false, error: String(error), stack: error?.stack });
} finally { client?.dispose(); }
</script>`);
          });
        },
      }],
    });
    await server.listen();
    const address = server.httpServer?.address();
    assert.ok(address && typeof address !== 'string');
    browser = spawn(chrome!, [
      '--headless=new', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--disable-gpu', '--disable-dev-shm-usage',
      '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + profile,
      `http://127.0.0.1:${address.port}/__sandbox_smoke`,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    browser.stderr?.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-8000); });
    const exited = new Promise<string>((_resolve, reject) => {
      browser!.once('error', reject);
      browser!.once('exit', code => reject(new Error(`Browser exited (${code}): ${stderr}`)));
    });
    const timeout = new Promise<string>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Browser sandbox smoke timed out: ' + stderr)), 110_000);
    });
    const outcome = JSON.parse(await Promise.race([result, exited, timeout]));
    assert.equal(outcome.ok, true, JSON.stringify(outcome));
  } finally {
    if (timer) clearTimeout(timer);
    if (browser && browser.exitCode === null) {
      const exited = new Promise<void>(resolve => browser!.once('exit', () => resolve()));
      browser.kill('SIGKILL');
      await exited;
    }
    await server?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
