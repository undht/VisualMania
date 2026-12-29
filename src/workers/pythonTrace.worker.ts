import { parseVizDirectives } from '../engines/directives';
import { PYTHON_TRACER_SOURCE } from '../engines/python';
import type { TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL } from '../types/traceHelpers';

export interface PythonWorkerRequest {
  indexURL: string;
  requestId: number;
  sourceCode: string;
  stdin: string;
  maxSteps: number;
  memoryMiB: number;
  packagesToLoad?: string[];
  interactiveStdinMode?: boolean;
  eofClosed?: boolean;
}

export type PythonWorkerResponse =
  | {
      type: 'PYODIDE_STATUS';
      status: 'loading' | 'loading_ds' | 'ready' | 'error';
      message?: string;
    }
  | {
      type: 'TRACE_RESULT';
      requestId: number;
      payloadBuffer?: ArrayBuffer;
      payload?: TracePayload;
    };

interface PyodideInstance {
  runPythonAsync: (code: string) => Promise<unknown>;
  loadPackage: (names: string | string[]) => Promise<unknown>;
  globals: {
    get: (name: string) => unknown;
    set: (name: string, value: unknown) => void;
    delete: (name: string) => void;
  };
}

// Capture trusted messaging channel before locking worker globals against untrusted Python escapes.
const trustedPostMessage = self.postMessage.bind(self);

function hardenWorkerScope(): void {
  const blockedGlobals = [
    'indexedDB',
    'caches',
    'BroadcastChannel',
    'WebSocket',
    'EventSource',
    'XMLHttpRequest',
    'SharedWorker',
    'Worker',
    'importScripts',
    'FileSystemSyncAccessHandle',
    'showOpenFilePicker',
    'showSaveFilePicker',
    'postMessage',
  ];
  for (const name of blockedGlobals) {
    try {
      Object.defineProperty(self, name, {
        value: undefined,
        writable: false,
        configurable: false,
      });
    } catch {
      // Ignore non-configurable host accessors
    }
  }
}

let pyodidePromise: Promise<PyodideInstance> | null = null;
let scopeHardened = false;
const loadedPackages = new Set<string>();

async function ensurePyodide(indexURL: string): Promise<PyodideInstance> {
  if (pyodidePromise) return pyodidePromise;

  trustedPostMessage({
    type: 'PYODIDE_STATUS',
    status: 'loading',
  } satisfies PythonWorkerResponse);

  pyodidePromise = (async () => {
    const moduleUrl = `${indexURL}pyodide.mjs`;
    const pyodideMod = (await import(/* @vite-ignore */ moduleUrl)) as {
      loadPyodide: (opts: { indexURL: string }) => Promise<PyodideInstance>;
    };
    const instance = await pyodideMod.loadPyodide({
      indexURL,
    });
    await instance.runPythonAsync(PYTHON_TRACER_SOURCE);
    if (!scopeHardened) {
      hardenWorkerScope();
      scopeHardened = true;
    }
    trustedPostMessage({
      type: 'PYODIDE_STATUS',
      status: 'ready',
    } satisfies PythonWorkerResponse);
    return instance;
  })();

  try {
    return await pyodidePromise;
  } catch (err) {
    pyodidePromise = null;
    throw err;
  }
}

async function ensurePackages(pyodide: PyodideInstance, packages?: string[]): Promise<void> {
  const missing = (packages ?? []).filter((p) => !loadedPackages.has(p));
  if (missing.length === 0) return;

  trustedPostMessage({
    type: 'PYODIDE_STATUS',
    status: 'loading_ds',
  } satisfies PythonWorkerResponse);

  await pyodide.loadPackage(missing);
  for (const p of missing) {
    if (p === 'numpy' || p === 'pandas') {
      await pyodide.runPythonAsync('import ' + p);
    }
    loadedPackages.add(p);
  }

  trustedPostMessage({
    type: 'PYODIDE_STATUS',
    status: 'ready',
  } satisfies PythonWorkerResponse);
}

self.onmessage = async (event: MessageEvent<PythonWorkerRequest>) => {
  const {
    requestId,
    sourceCode,
    stdin,
    maxSteps,
    memoryMiB,
    packagesToLoad,
    interactiveStdinMode,
    eofClosed,
  } = event.data;

  try {
    const pyodide = await ensurePyodide(event.data.indexURL);
    await ensurePackages(pyodide, packagesToLoad);
    const directives = parseVizDirectives(sourceCode);

    pyodide.globals.set('_vm_arg_source', sourceCode);
    pyodide.globals.set('_vm_arg_stdin', stdin);
    pyodide.globals.set('_vm_arg_max_steps', maxSteps);
    pyodide.globals.set('_vm_memory', memoryMiB);
    pyodide.globals.set('_vm_arg_directives', JSON.stringify(directives));
    pyodide.globals.set('_vm_arg_interactive', interactiveStdinMode && !eofClosed ? 1 : 0);
    pyodide.globals.set('_vm_arg_eof_closed', eofClosed ? 1 : 0);

    let jsonStr: string;
    try {
      jsonStr = (await pyodide.runPythonAsync(
        '_visualmania_run_trace(_vm_arg_source, _vm_arg_stdin, int(_vm_arg_max_steps), _vm_arg_directives, int(_vm_memory), bool(_vm_arg_interactive), bool(_vm_arg_eof_closed))'
      )) as string;
    } finally {
      for (const k of [
        '_vm_arg_source',
        '_vm_arg_stdin',
        '_vm_arg_max_steps',
        '_vm_memory',
        '_vm_arg_directives',
        '_vm_arg_interactive',
        '_vm_arg_eof_closed',
      ]) {
        try {
          pyodide.globals.delete(k);
        } catch {
          // ignore if absent
        }
      }
    }

    const encoded = new TextEncoder().encode(jsonStr);
    const payloadBuffer = encoded.buffer as ArrayBuffer;
    trustedPostMessage(
      {
        type: 'TRACE_RESULT',
        requestId,
        payloadBuffer,
      } satisfies PythonWorkerResponse,
      [payloadBuffer]
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    trustedPostMessage({
      type: 'PYODIDE_STATUS',
      status: 'error',
      message,
    } satisfies PythonWorkerResponse);

    const errorPayload: TracePayload = {
      schemaVersion: '2.0.0',
      language: 'python',
      status: 'runtime_error',
      sourceCode,
      stdin,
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
    };
    trustedPostMessage({
      type: 'TRACE_RESULT',
      requestId,
      payload: errorPayload,
    } satisfies PythonWorkerResponse);
  }
};
