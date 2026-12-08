import { buildOpsProfile, unpackOpsProfileBuffer } from '../analysis/opsProfiler';
import { normalizeLimits, type TraceLimits } from '../engines/limits';
import type { Language, TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL } from '../types/traceHelpers';
import { attachTraceZram } from '../types/traceZram';
import type { WorkerTraceResponse } from './cppTrace.worker';
import type { PythonWorkerResponse } from './pythonTrace.worker';

export type PyodideStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface RunTraceOptions {
  strictIntOverflow?: boolean;
}

const PYTHON_IDLE_TTL_MS = 30_000;
const CPP_IDLE_TTL_MS = 15_000;

export function buildAbortedPayload(
  sourceCode: string,
  stdin: string,
  language: Language = 'cpp'
): TracePayload {
  return {
    schemaVersion: '2.0.0',
    language,
    status: 'aborted',
    sourceCode,
    stdin,
    fullStdout: '',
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
}

function buildRuntimeErrorPayload(
  sourceCode: string,
  stdin: string,
  language: Language,
  signal: string,
  message: string
): TracePayload {
  return {
    ...buildAbortedPayload(sourceCode, stdin, language),
    status: 'runtime_error',
    runtimeError: { stepIndex: 0, line: 1, signal, message },
  };
}

/**
 * Each workbench owns its own cancellation slot + warm worker pool:
 * - C++ runs in a reusable module Web Worker (auto-terminated after idle TTL, cancel, or timeout).
 * - Python runs in a hardened reusable Pyodide Web Worker (locked browser storage/messaging globals,
 *   Python import/builtin allowlist sandbox, strict Worker CSP) with an idle TTL so re-runs are <50ms
 *   while RAM is reclaimed automatically when idle or switching back to C++.
 */
export function createTraceRunner() {
  let cancelActive: (() => void) | undefined;
  let counter = 0;

  let warmCppWorker: Worker | null = null;
  let cppIdleTimer: ReturnType<typeof setTimeout> | null = null;

  let warmPyWorker: Worker | null = null;
  let pyIdleTimer: ReturnType<typeof setTimeout> | null = null;

  const clearCppIdle = () => {
    if (cppIdleTimer !== null) {
      clearTimeout(cppIdleTimer);
      cppIdleTimer = null;
    }
  };

  const destroyCppWorker = () => {
    clearCppIdle();
    if (warmCppWorker) {
      try {
        warmCppWorker.terminate();
      } catch {
        // ignore
      }
      warmCppWorker = null;
    }
  };

  const scheduleCppIdle = () => {
    clearCppIdle();
    cppIdleTimer = setTimeout(destroyCppWorker, CPP_IDLE_TTL_MS);
  };

  const clearPyIdle = () => {
    if (pyIdleTimer !== null) {
      clearTimeout(pyIdleTimer);
      pyIdleTimer = null;
    }
  };

  const destroyPyWorker = () => {
    clearPyIdle();
    if (warmPyWorker) {
      try {
        warmPyWorker.terminate();
      } catch {
        // ignore
      }
      warmPyWorker = null;
    }
  };

  const schedulePyIdle = () => {
    clearPyIdle();
    pyIdleTimer = setTimeout(destroyPyWorker, PYTHON_IDLE_TTL_MS);
  };

  function run(
    language: Language,
    sourceCode: string,
    stdin: string,
    limits: TraceLimits,
    onStatus?: (status: PyodideStatus, message?: string) => void,
    options?: RunTraceOptions
  ): Promise<TracePayload> {
    cancelActive?.();
    const requestId = ++counter;
    const python = language === 'python';
    const normalized = normalizeLimits(limits);

    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      let settled = false;
      let sawErrorStatus = false;

      const empty = () => buildAbortedPayload(sourceCode, stdin, language);

      const finish = (payload: TracePayload, recycleWorker: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cancelActive = undefined;

        if (python) {
          if (recycleWorker && warmPyWorker && payload.status !== 'memory_limit_exceeded') {
            warmPyWorker.onmessage = null;
            warmPyWorker.onerror = null;
            warmPyWorker.onmessageerror = null;
            schedulePyIdle();
          } else {
            destroyPyWorker();
          }
        } else {
          if (recycleWorker && warmCppWorker && payload.status !== 'memory_limit_exceeded') {
            warmCppWorker.onmessage = null;
            warmCppWorker.onerror = null;
            warmCppWorker.onmessageerror = null;
            scheduleCppIdle();
          } else {
            destroyCppWorker();
          }
        }

        if (!sawErrorStatus) {
          onStatus?.('idle');
        }
        resolve(payload);
      };

      const fail = (message: string, signal = 'WORKER_ERR') => {
        if (python) {
          sawErrorStatus = true;
          onStatus?.('error', message);
        }
        finish(buildRuntimeErrorPayload(sourceCode, stdin, language, signal, message), false);
      };

      const arm = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          finish({ ...empty(), status: 'timeout' }, false);
        }, ms);
      };

      cancelActive = () => finish(empty(), false);

      try {
        if (python) {
          clearPyIdle();
          const wasWarm = warmPyWorker !== null;
          if (!warmPyWorker) {
            warmPyWorker = new Worker(new URL('./pythonTrace.worker.ts', import.meta.url), {
              type: 'module',
            });
          }
          arm(wasWarm ? 15000 : 45000);
          warmPyWorker.onerror = (event) => fail(event.message || 'Python worker error', 'PYODIDE_ERR');
          warmPyWorker.onmessageerror = () => fail('Invalid worker message', 'PYODIDE_ERR');
          warmPyWorker.onmessage = ({ data }: MessageEvent<PythonWorkerResponse>) => {
            if (settled) return;
            try {
              if ('type' in data && data.type === 'PYODIDE_STATUS') {
                if (data.status === 'ready') arm(15000);
                if (data.status === 'error') sawErrorStatus = true;
                onStatus?.(data.status, data.message);
                return;
              }
              if (data.requestId !== requestId) return;
              const payload: TracePayload = data.payloadBuffer
                ? JSON.parse(new TextDecoder().decode(data.payloadBuffer))
                : data.payload ?? empty();
              payload.opsProfileData = buildOpsProfile(payload);
              attachTraceZram(payload, { keepStepIndex: 0 });
              finish(payload, !sawErrorStatus);
            } catch (error) {
              fail(String(error), 'PYODIDE_ERR');
            }
          };
          warmPyWorker.postMessage({
            indexURL: new URL('pyodide/', document.baseURI).href,
            requestId,
            sourceCode,
            stdin,
            ...normalized,
          });
        } else {
          clearCppIdle();
          if (!warmCppWorker) {
            warmCppWorker = new Worker(new URL('./cppTrace.worker.ts', import.meta.url), {
              type: 'module',
            });
          }
          arm(15000);
          warmCppWorker.onerror = (event) => fail(event.message || 'Worker error');
          warmCppWorker.onmessageerror = () => fail('Invalid worker message');
          warmCppWorker.onmessage = ({ data }: MessageEvent<WorkerTraceResponse>) => {
            if (settled) return;
            try {
              if (data.requestId !== requestId) return;
              data.payload.opsProfileData = unpackOpsProfileBuffer(
                data.opsBuf,
                data.payload.steps.length
              );
              attachTraceZram(data.payload, { keepStepIndex: 0 });
              finish(data.payload, true);
            } catch (error) {
              fail(String(error));
            }
          };
          warmCppWorker.postMessage({
            requestId,
            sourceCode,
            stdin,
            ...normalized,
            ...(options?.strictIntOverflow ? { strictIntOverflow: true } : {}),
          });
        }
      } catch (error) {
        fail(String(error));
      }
    });
  }

  return {
    run,
    cancel: () => cancelActive?.(),
    releasePython: () => destroyPyWorker(),
    reclaimIdleMemory: () => {
      if (cancelActive) return;
      destroyCppWorker();
      destroyPyWorker();
    },
    dispose: () => {
      cancelActive?.();
      destroyCppWorker();
      destroyPyWorker();
    },
  };
}

export const workbenchRunner = createTraceRunner();
