import { parseVizDirectives } from '../engines/directives';
import type { TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL } from '../types/traceHelpers';
import { readPythonTrace, validPythonStatus } from './pythonTraceProtocol';

export type SandboxStatus = 'idle' | 'loading' | 'loading_ds' | 'ready' | 'error';

interface PyodideLockPackage {
  name: string;
  file_name: string;
  sha256: string;
  depends?: string[];
}

interface PyodideLockFile {
  packages: Record<string, PyodideLockPackage>;
}

const CORE_ASSETS = [
  'pyodide.asm.js',
  'pyodide.js',
  'pyodide.asm.wasm',
  'pyodide-lock.json',
  'python_stdlib.zip',
] as const;

/** Detects whether user code imports NumPy or Pandas so wheels load strictly on demand. */
export function detectRequiredDsPackages(sourceCode: string): string[] {
  const needed = new Set<string>();
  const lines = sourceCode.split('\n');
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, '');
    if (!/\b(?:import|from)\b/.test(line)) continue;
    if (/\b(?:from\s+pandas(?:\.|\b)|import\s+[^;]*\bpandas(?:\.|\b))/.test(line)) {
      needed.add('numpy');
      needed.add('pandas');
    }
    if (/\b(?:from\s+numpy(?:\.|\b)|import\s+[^;]*\bnumpy(?:\.|\b))/.test(line)) {
      needed.add('numpy');
    }
  }
  return Array.from(needed);
}

export class PyodideIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PyodideIntegrityError';
  }
}

export async function verifyPyodideAsset(buffer: ArrayBuffer, expected: string, name: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/i.test(expected)) throw new PyodideIntegrityError(`Missing or invalid SHA-256 for ${name}`);
  if (typeof crypto === 'undefined' || !crypto.subtle) throw new PyodideIntegrityError('SHA-256 requires a secure context');
  let digest: ArrayBuffer;
  try {
    digest = await crypto.subtle.digest('SHA-256', buffer);
  } catch {
    throw new PyodideIntegrityError(`SHA-256 verification unavailable for ${name}`);
  }
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  if (hex !== expected.toLowerCase()) throw new PyodideIntegrityError(`SHA-256 verification failed for ${name}`);
}

export interface SandboxRunParams {
  requestId: number;
  sourceCode: string;
  stdin: string;
  maxSteps: number;
  memoryMiB: number;
  interactiveStdinMode?: boolean;
  eofClosed?: boolean;
  onStatus?: (status: SandboxStatus, message?: string) => void;
}

/**
 * Hosts Tier 2 Pyodide inside an opaque-origin `<iframe sandbox="allow-scripts">`
 * (NO `allow-same-origin`). The parent fetches same-origin assets from `./pyodide/`,
 * validates wheel SHA-256 digests against `pyodide-lock.json`, and transfers raw
 * `ArrayBuffer`s to the sandbox via a dedicated `MessageChannel`.
 */
export class PyodideSandboxClient {
  private iframe: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private readyPromise: Promise<void> | null = null;
  private lockData: PyodideLockFile | null = null;
  private transferredAssets = new Set<string>();
  private ackSeq = 0;
  private pendingAcks = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  private abortController = new AbortController();
  private activeRequest: {
    requestId: number;
    resolve: (payload: TracePayload) => void;
    reject: (err: Error) => void;
    onStatus?: (status: SandboxStatus, message?: string) => void;
    sourceCode: string;
    stdin: string;
    memoryMiB: number;
    maxSteps: number;
    interactiveStdinMode?: boolean;
    eofClosed?: boolean;
  } | null = null;
  private disposed = false;
  private cancelBoot: (() => void) | null = null;

  private get pyodideBaseUrl(): string {
    return new URL('pyodide/', document.baseURI).href;
  }

  private get sandboxPageUrl(): string {
    return new URL('py-sandbox.html', document.baseURI).href;
  }

  private async ensureIframe(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.display = 'none';

      const channel = new MessageChannel();
      const port = channel.port1;
      let initSent = false;
      let settled = false;

      const cleanupBoot = () => {
        clearTimeout(bootTimer);
        window.removeEventListener('message', onBootMessage);
        this.cancelBoot = null;
      };

      const sendInit = () => {
        if (initSent || settled || this.disposed || !iframe.contentWindow) return;
        initSent = true;
        try {
          iframe.contentWindow.postMessage({ type: 'VM_SANDBOX_INIT' }, '*', [channel.port2]);
        } catch (err) {
          settled = true;
          cleanupBoot();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };

      const onBootMessage = (ev: MessageEvent) => {
        if (ev.source !== iframe.contentWindow || ev.origin !== 'null') return;
        if (ev.data && ev.data.type === 'VM_SANDBOX_BOOT') {
          sendInit();
        }
      };

      const bootTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanupBoot();
        reject(new Error('Python sandbox iframe timed out during bootstrap'));
      }, 15_000);

      this.cancelBoot = () => {
        if (settled) return;
        settled = true;
        cleanupBoot();
        reject(new Error('Sandbox client disposed'));
      };
      window.addEventListener('message', onBootMessage);

      port.onmessage = (event: MessageEvent) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'SANDBOX_READY') {
          if (!settled) {
            settled = true;
            cleanupBoot();
            if (msg.origin !== 'null') {
              reject(new PyodideIntegrityError('Python sandbox did not have an opaque origin'));
              return;
            }
            resolve();
          }
          return;
        }

        if (msg.type === 'ASSETS_ACK' || msg.type === 'ASSETS_ERROR') {
          const cb = this.pendingAcks.get(msg.id);
          if (cb) {
            this.pendingAcks.delete(msg.id);
            if (msg.type === 'ASSETS_ACK') cb.resolve();
            else cb.reject(new PyodideIntegrityError('Python sandbox rejected invalid assets'));
          }
          return;
        }

        const active = this.activeRequest;
        if (!active) return;

        if (msg.type === 'PYODIDE_STATUS') {
          if (validPythonStatus(msg.status, msg.message)) active.onStatus?.(msg.status, msg.message);
          return;
        }

        if (msg.requestId !== active.requestId) return;

        if (msg.type === 'TRACE_RESULT') {
          this.activeRequest = null;
          try {
            if (!(msg.payloadBuffer instanceof ArrayBuffer)) throw new Error('Missing Python trace buffer');
            active.resolve(readPythonTrace(msg.payloadBuffer, active));
          } catch {
            active.reject(new PyodideIntegrityError('Invalid Python sandbox response'));
          }
          return;
        }

        if (msg.type === 'TRACE_ERROR') {
          this.activeRequest = null;
          const message = typeof msg.message === 'string' ? msg.message : 'Pyodide sandbox error';
          active.resolve({
            schemaVersion: '2.0.0',
            language: 'python',
            status: 'runtime_error',
            sourceCode: active.sourceCode,
            stdin: active.stdin,
            fullStdout: '',
            runtimeError: {
              stepIndex: 0,
              line: 1,
              signal: 'PYODIDE_ERR',
              message,
            },
            metadata: {
              totalSteps: 0,
              truncated: false,
              executionTimeMs: 0,
              interactiveMode: false,
            },
            directives: [],
            detectedViews: [],
            callGraphNodes: {},
            functionRanges: {},
            keyframeInterval: KEYFRAME_INTERVAL,
            valuePool: [],
            keyframes: {},
            steps: [],
          });
        }
      };

      iframe.onload = () => {
        if (this.disposed || initSent || settled) return;
        setTimeout(sendInit, 60);
      };

      iframe.onerror = () => {
        if (settled) return;
        settled = true;
        cleanupBoot();
        reject(new Error('Failed to load Python sandbox iframe'));
      };

      this.iframe = iframe;
      this.port = port;
      port.start();
      iframe.src = this.sandboxPageUrl;
      document.body.appendChild(iframe);
    });

    return this.readyPromise;
  }

  private async transferAssets(
    files: Array<{ name: string; expectedSha256?: string }>
  ): Promise<void> {
    const missing = files.filter((f) => !this.transferredAssets.has(f.name));
    if (missing.length === 0) return;

    const base = this.pyodideBaseUrl;
    const fetched = await Promise.all(
      missing.map(async (f) => {
        let buffer: ArrayBuffer;
        try {
          const resp = await fetch(`${base}${f.name}`, { signal: this.abortController.signal, redirect: 'error' });
          if (!resp.ok) {
            throw new Error(`Failed to fetch Pyodide asset '${f.name}' (HTTP ${resp.status})`);
          }
          buffer = await resp.arrayBuffer();
        } catch (error) {
          if (this.disposed) throw new Error('Sandbox client disposed');
          // A wheel that cannot be retrieved cannot be verified either. Do not
          // downgrade on a parallel download error before other hashes finish.
          if (f.expectedSha256 !== undefined) {
            throw new PyodideIntegrityError(`Unable to retrieve verified Pyodide asset '${f.name}': ${String(error)}`);
          }
          throw error;
        }
        if (f.expectedSha256 !== undefined) await verifyPyodideAsset(buffer, f.expectedSha256, f.name);
        if (f.name === 'pyodide-lock.json' && !this.lockData) {
          try {
            this.lockData = JSON.parse(new TextDecoder().decode(buffer)) as PyodideLockFile;
          } catch {
            throw new PyodideIntegrityError('Invalid Pyodide lock file');
          }
        }
        return { name: f.name, buffer };
      })
    );

    if (this.disposed || !this.port) throw new Error('Sandbox client disposed');
    const id = ++this.ackSeq;
    const transferList = fetched.map((a) => a.buffer);

    await new Promise<void>((resolve, reject) => {
      this.pendingAcks.set(id, { resolve, reject });
      try {
        this.port!.postMessage({ type: 'LOAD_ASSETS', id, assets: fetched }, transferList);
      } catch (error) {
        this.pendingAcks.delete(id);
        reject(error);
      }
    });

    if (this.disposed) throw new Error('Sandbox client disposed');
    for (const f of missing) this.transferredAssets.add(f.name);
  }

  private resolveTransitiveWheels(rootPackages: string[]): Array<{ name: string; expectedSha256: string }> {
    if (!this.lockData?.packages) throw new PyodideIntegrityError('Missing Pyodide package metadata');
    const seen = new Set<string>();
    const out: Array<{ name: string; expectedSha256: string }> = [];
    const walk = (pkgName: string) => {
      if (seen.has(pkgName)) return;
      const entry = this.lockData?.packages?.[pkgName];
      if (!entry || typeof entry.file_name !== 'string' || !/^[a-zA-Z0-9_.+-]+\.whl$/.test(entry.file_name) ||
          typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256) ||
          (entry.depends !== undefined && (!Array.isArray(entry.depends) || entry.depends.some((dep) => typeof dep !== 'string')))) {
        throw new PyodideIntegrityError(`Invalid Pyodide package metadata for ${pkgName}`);
      }
      seen.add(pkgName);
      out.push({ name: entry.file_name, expectedSha256: entry.sha256 });
      for (const dep of entry.depends ?? []) walk(dep);
    };
    for (const root of rootPackages) walk(root);
    return out;
  }

  async run(params: SandboxRunParams): Promise<TracePayload> {
    if (this.disposed) throw new Error('Sandbox client disposed');
    await this.ensureIframe();

    const dsPackages = detectRequiredDsPackages(params.sourceCode);
    const needsCoreTransfer = CORE_ASSETS.some((name) => !this.transferredAssets.has(name));
    if (needsCoreTransfer) {
      params.onStatus?.('loading');
      await this.transferAssets(CORE_ASSETS.map((name) => ({ name })));
    }

    if (dsPackages.length > 0) {
      const wheels = this.resolveTransitiveWheels(dsPackages);
      const needsWheels = wheels.some((w) => !this.transferredAssets.has(w.name));
      if (needsWheels) {
        params.onStatus?.('loading_ds');
        await this.transferAssets(wheels);
      }
    }

    if (this.disposed || !this.port) {
      throw new Error('Sandbox terminated before execution');
    }

    const directivesJson = JSON.stringify(parseVizDirectives(params.sourceCode));
    const { PYTHON_TRACER_SOURCE } = await import('../engines/python');
    if (this.disposed || !this.port) throw new Error('Sandbox client disposed');

    return new Promise<TracePayload>((resolve, reject) => {
      this.activeRequest = {
        requestId: params.requestId,
        resolve,
        reject,
        onStatus: params.onStatus,
        sourceCode: params.sourceCode,
        stdin: params.stdin,
        memoryMiB: params.memoryMiB,
        maxSteps: params.maxSteps,
        interactiveStdinMode: params.interactiveStdinMode,
        eofClosed: params.eofClosed,
      };
      this.port!.postMessage({
        type: 'RUN_TRACE',
        requestId: params.requestId,
        sourceCode: params.sourceCode,
        stdin: params.stdin,
        maxSteps: params.maxSteps,
        memoryMiB: params.memoryMiB,
        directivesJson,
        tracerSource: PYTHON_TRACER_SOURCE,
        packagesToLoad: dsPackages,
      });
    });
  }

  dispose(): void {
    this.disposed = true;
    const error = new Error('Sandbox client disposed');
    this.abortController.abort();
    this.cancelBoot?.();
    for (const ack of this.pendingAcks.values()) ack.reject(error);
    this.pendingAcks.clear();
    if (this.activeRequest) {
      const active = this.activeRequest;
      this.activeRequest = null;
      active.reject(error);
    }
    if (this.port) {
      try {
        this.port.close();
      } catch {
        // ignore
      }
      this.port = null;
    }
    if (this.iframe) {
      try {
        this.iframe.remove();
      } catch {
        // ignore
      }
      this.iframe = null;
    }
    this.transferredAssets.clear();
    this.readyPromise = null;
  }
}
