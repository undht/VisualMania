import { buildOpsProfile, unpackOpsProfileBuffer } from '../analysis/opsProfiler';
import { normalizeLimits, type TraceLimits } from '../engines/limits';
import type { Language, TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL, clearStepCache } from '../types/traceHelpers';
import type { WorkerTraceResponse } from './cppTrace.worker';
import type { PythonWorkerResponse } from './pythonTrace.worker';

export type PyodideStatus = 'idle' | 'loading' | 'ready' | 'error';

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

// Each workbench owns its cancellation slot. A fresh worker also isolates Python modules.
export function createTraceRunner() {
  let cancel: (() => void) | undefined;
  let counter = 0;
  function run(language: Language, sourceCode: string, stdin: string, limits: TraceLimits,
    onStatus?: (status: PyodideStatus, message?: string) => void): Promise<TracePayload> {
    cancel?.();
    const requestId = ++counter;
    const python = language === 'python';
    return new Promise(resolve => {
      let worker: Worker | undefined;
      let timer: ReturnType<typeof setTimeout>;
      let settled = false;
      const empty = () => buildAbortedPayload(sourceCode, stdin, language);
      const finish = (payload: TracePayload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker?.terminate();
        cancel = undefined;
        clearStepCache();
        onStatus?.('idle');
        resolve(payload);
      };
      const fail = (message: string) => finish({ ...empty(), status: 'runtime_error',
        runtimeError: { stepIndex: 0, line: 1, signal: 'WORKER_ERR', message } });
      const arm = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ ...empty(), status: 'timeout' }), ms);
      };
      cancel = () => finish(empty());
      try {
        worker = python
          ? new Worker(new URL('./pythonTrace.worker.ts', import.meta.url), { type: 'module' })
          : new Worker(new URL('./cppTrace.worker.ts', import.meta.url), { type: 'module' });
        arm(python ? 45000 : 15000);
        worker.onerror = event => fail(event.message || 'Worker error');
        worker.onmessageerror = () => fail('Invalid worker message');
        worker.onmessage = ({ data }: MessageEvent<WorkerTraceResponse | PythonWorkerResponse>) => {
          if (settled) return;
          try {
            if ('type' in data && data.type === 'PYODIDE_STATUS') {
              if (data.status === 'ready') arm(15000);
              onStatus?.(data.status, data.message);
              return;
            }
            if (data.requestId !== requestId) return;
            if ('opsBuf' in data) {
              data.payload.opsProfileData = unpackOpsProfileBuffer(data.opsBuf, data.payload.steps.length);
              finish(data.payload);
            } else {
              const payload: TracePayload = data.payloadBuffer
                ? JSON.parse(new TextDecoder().decode(data.payloadBuffer)) : data.payload ?? empty();
              payload.opsProfileData = buildOpsProfile(payload);
              finish(payload);
            }
          } catch (error) { fail(String(error)); }
        };
        worker.postMessage({ requestId, sourceCode, stdin, ...normalizeLimits(limits) });
      } catch (error) { fail(String(error)); }
    });
  }
  return { run, cancel: () => cancel?.() };
}

export const workbenchRunner = createTraceRunner();
