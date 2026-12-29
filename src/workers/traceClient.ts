import { buildOpsProfile, unpackOpsProfileBuffer } from '../analysis/opsProfiler';
import { normalizeLimits, type TraceLimits } from '../engines/limits';
import { classifyPythonEngine } from '../engines/python/router';
import type { Language, TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL } from '../types/traceHelpers';
import { attachTraceZram } from '../types/traceZram';
import type { WorkerTraceResponse } from './cppTrace.worker';
import type { PyFastWorkerResponse } from './pyFastTrace.worker';
import { PyodideIntegrityError, PyodideSandboxClient, detectRequiredDsPackages } from './pyodideSandboxClient';
import type { PythonWorkerResponse } from './pythonTrace.worker';
import { readPythonTrace, validPythonStatus } from './pythonTraceProtocol';

export type PyodideStatus = 'idle' | 'loading' | 'loading_ds' | 'ready' | 'error';

export interface RunTraceOptions {
  strictIntOverflow?: boolean;
  outputOnly?: boolean;
  interactiveStdinMode?: boolean;
  eofClosed?: boolean;
}

const PYTHON_IDLE_TTL_MS = 30_000;
const PY_FAST_IDLE_TTL_MS = 15_000;
const CPP_IDLE_TTL_MS = 15_000;

function supportsOpaqueSandbox(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function' &&
    typeof MessageChannel !== 'undefined' &&
    Boolean(document.body)
  );
}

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
 * Each workbench owns its own cancellation slot + warm worker/sandbox pool:
 * - C++ runs in a reusable module Web Worker (15s idle TTL).
 * - Python 3 routes through Tier 1 pure-TS VM (`pyFastTrace.worker.ts`, <5ms boot, connect-src 'none', 15s TTL).
 * - Tier 2 Pyodide (for NumPy/Pandas or unsupported syntax) runs inside an opaque-origin
 *   sandboxed `<iframe>` (`sandbox="allow-scripts"`, NO `allow-same-origin`, 30s idle TTL)
 *   with SHA-256 verified parent-proxied assets.
 */
export function createTraceRunner() {
  let cancelActive: (() => void) | undefined;
  let activeLanguage: Language | undefined;
  let counter = 0;

  let warmCppWorker: Worker | null = null;
  let cppIdleTimer: ReturnType<typeof setTimeout> | null = null;

  let warmPyFastWorker: Worker | null = null;
  let pyFastIdleTimer: ReturnType<typeof setTimeout> | null = null;

  let warmPyWorker: Worker | null = null;
  let warmPySandbox: PyodideSandboxClient | null = null;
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

  const clearPyFastIdle = () => {
    if (pyFastIdleTimer !== null) {
      clearTimeout(pyFastIdleTimer);
      pyFastIdleTimer = null;
    }
  };

  const destroyPyFastWorker = () => {
    clearPyFastIdle();
    if (warmPyFastWorker) {
      try {
        warmPyFastWorker.terminate();
      } catch {
        // ignore
      }
      warmPyFastWorker = null;
    }
  };

  const schedulePyFastIdle = () => {
    clearPyFastIdle();
    pyFastIdleTimer = setTimeout(destroyPyFastWorker, PY_FAST_IDLE_TTL_MS);
  };

  const clearPyIdle = () => {
    if (pyIdleTimer !== null) {
      clearTimeout(pyIdleTimer);
      pyIdleTimer = null;
    }
  };

  const destroyPyTier2 = () => {
    clearPyIdle();
    if (warmPySandbox) {
      try {
        warmPySandbox.dispose();
      } catch {
        // ignore
      }
      warmPySandbox = null;
    }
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
    pyIdleTimer = setTimeout(destroyPyTier2, PYTHON_IDLE_TTL_MS);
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
      let activePyTier: 'none' | 'fast_ts' | 'pyodide' = 'none';

      const empty = () => buildAbortedPayload(sourceCode, stdin, language);

      const finish = (payload: TracePayload, recycleWorker: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cancelActive = undefined;
        activeLanguage = undefined;

        if (python) {
          if (activePyTier === 'fast_ts') {
            if (recycleWorker && warmPyFastWorker && payload.status !== 'memory_limit_exceeded') {
              warmPyFastWorker.onmessage = null;
              warmPyFastWorker.onerror = null;
              warmPyFastWorker.onmessageerror = null;
              schedulePyFastIdle();
            } else {
              destroyPyFastWorker();
            }
          } else if (activePyTier === 'pyodide') {
            if (
              recycleWorker &&
              (warmPySandbox || warmPyWorker) &&
              payload.status !== 'memory_limit_exceeded'
            ) {
              if (warmPyWorker) {
                warmPyWorker.onmessage = null;
                warmPyWorker.onerror = null;
                warmPyWorker.onmessageerror = null;
              }
              schedulePyIdle();
            } else {
              destroyPyTier2();
            }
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
        if (settled) return;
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
      activeLanguage = language;

      const startPyodideWorkerRun = () => {
        if (settled) return;
        activePyTier = 'pyodide';
        clearPyIdle();
        const dsPackages = detectRequiredDsPackages(sourceCode);
        const wasWarm = warmPyWorker !== null;
        if (!warmPyWorker) {
          warmPyWorker = new Worker(new URL('./pythonTrace.worker.ts', import.meta.url), {
            type: 'module',
          });
        }
        arm(wasWarm ? 45000 : 90000);
        warmPyWorker.onerror = (event) => fail(event.message || 'Python worker error', 'PYODIDE_ERR');
        warmPyWorker.onmessageerror = () => fail('Invalid worker message', 'PYODIDE_ERR');
        warmPyWorker.onmessage = ({ data }: MessageEvent<PythonWorkerResponse>) => {
          if (settled) return;
          try {
            if ('type' in data && data.type === 'PYODIDE_STATUS') {
              if (!validPythonStatus(data.status, data.message)) return;
              if (data.status === 'loading_ds') arm(90000);
              if (data.status === 'ready') arm(45000);
              if (data.status === 'error') sawErrorStatus = true;
              onStatus?.(data.status, data.message);
              return;
            }
            if (data.type !== 'TRACE_RESULT' || data.requestId !== requestId) return;
            const payload = readPythonTrace(data.payloadBuffer ?? data.payload, { sourceCode, stdin, ...normalized });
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
          packagesToLoad: dsPackages,
          ...normalized,
          ...(options?.interactiveStdinMode ? { interactiveStdinMode: true } : {}),
          ...(options?.eofClosed ? { eofClosed: true } : {}),
        });
      };

      const startPyodideRun = () => {
        if (settled) return;
        activePyTier = 'pyodide';
        clearPyIdle();

        if (supportsOpaqueSandbox()) {
          const wasWarm = warmPySandbox !== null;
          if (!warmPySandbox) {
            warmPySandbox = new PyodideSandboxClient();
          }
          arm(wasWarm ? 45000 : 90000);
          void warmPySandbox
            .run({
              requestId,
              sourceCode,
              stdin,
              ...normalized,
              ...(options?.interactiveStdinMode ? { interactiveStdinMode: true } : {}),
              ...(options?.eofClosed ? { eofClosed: true } : {}),
              onStatus: (st, msg) => {
                if (settled) return;
                if (st === 'loading_ds') arm(90000);
                if (st === 'ready') arm(45000);
                if (st === 'error') sawErrorStatus = true;
                onStatus?.(st, msg);
              },
            })
            .then((payload) => {
              if (settled) return;
              payload.opsProfileData = buildOpsProfile(payload);
              attachTraceZram(payload, { keepStepIndex: 0 });
              finish(payload, !sawErrorStatus);
            })
            .catch((err) => {
              if (settled) return;
              // Fail closed whenever the opaque-origin sandbox is supported:
              // never downgrade to the less-isolated same-origin worker.
              destroyPyTier2();
              if (err instanceof PyodideIntegrityError) {
                fail(err.message, 'PYODIDE_INTEGRITY_ERR');
                return;
              }
              fail(err instanceof Error ? err.message : String(err), 'PYODIDE_SANDBOX_ERR');
            });
          return;
        }

        startPyodideWorkerRun();
      };

      const startFastPythonRun = () => {
        if (settled) return;
        activePyTier = 'fast_ts';
        clearPyFastIdle();
        if (!warmPyFastWorker) {
          warmPyFastWorker = new Worker(new URL('./pyFastTrace.worker.ts', import.meta.url), {
            type: 'module',
          });
        }
        arm(15000);
        const retryAfterWorkerError = () => {
          // A queued error from a cancelled run must not terminate its successor.
          if (settled || activePyTier !== 'fast_ts') return;
          destroyPyFastWorker();
          startPyodideRun();
        };
        warmPyFastWorker.onerror = retryAfterWorkerError;
        warmPyFastWorker.onmessageerror = retryAfterWorkerError;
        warmPyFastWorker.onmessage = ({ data }: MessageEvent<PyFastWorkerResponse>) => {
          if (settled || activePyTier !== 'fast_ts') return;
          try {
            if (data.requestId !== requestId) return;
            if (data.type === 'FALLBACK_PYODIDE') {
              if (warmPyFastWorker) {
                warmPyFastWorker.onmessage = null;
                warmPyFastWorker.onerror = null;
                warmPyFastWorker.onmessageerror = null;
                schedulePyFastIdle();
              }
              startPyodideRun();
              return;
            }
            data.payload.opsProfileData = unpackOpsProfileBuffer(
              data.opsBuf,
              data.payload.steps.length
            );
            attachTraceZram(data.payload, { keepStepIndex: 0 });
            finish(data.payload, true);
          } catch {
            destroyPyFastWorker();
            startPyodideRun();
          }
        };
        warmPyFastWorker.postMessage({
          outputOnly: options?.outputOnly,
          interactiveStdin: Boolean(options?.interactiveStdinMode && !options?.eofClosed),
          requestId,
          sourceCode,
          stdin,
          ...normalized,
          ...(options?.interactiveStdinMode ? { interactiveStdinMode: true } : {}),
          ...(options?.eofClosed ? { eofClosed: true } : {}),
        });
      };

      try {
        if (python) {
          const route = classifyPythonEngine(sourceCode);
          if (route.tier === 'fast_ts') {
            startFastPythonRun();
          } else {
            startPyodideRun();
          }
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
            outputOnly: options?.outputOnly,
            interactiveStdin: Boolean(options?.interactiveStdinMode && !options?.eofClosed),
            requestId,
            sourceCode,
            stdin,
            ...normalized,
            ...(options?.strictIntOverflow ? { strictIntOverflow: true } : {}),
            ...(options?.interactiveStdinMode ? { interactiveStdinMode: true } : {}),
            ...(options?.eofClosed ? { eofClosed: true } : {}),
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
    releasePython: () => {
      if (activeLanguage === 'python') cancelActive?.();
      destroyPyFastWorker();
      destroyPyTier2();
    },
    reclaimIdleMemory: () => {
      if (cancelActive) return;
      destroyCppWorker();
      destroyPyFastWorker();
      destroyPyTier2();
    },
    dispose: () => {
      cancelActive?.();
      destroyCppWorker();
      destroyPyFastWorker();
      destroyPyTier2();
    },
  };
}

export const workbenchRunner = createTraceRunner();
