import type { Language, TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL } from '../types/traceHelpers';
import type { WorkerTraceRequest, WorkerTraceResponse } from './cppTrace.worker';
import type {
  PythonWorkerRequest,
  PythonWorkerResponse,
} from './pythonTrace.worker';

const CPP_TIMEOUT_MS = 6000;
const PYODIDE_COLD_LOAD_TIMEOUT_MS = 45000;
const PYTHON_EXEC_TIMEOUT_MS = 8000;
const PYODIDE_IDLE_RELEASE_MS = 180000;

export type PyodideStatus = 'idle' | 'loading' | 'ready' | 'error';

let cppWorker: Worker | null = null;
let pythonWorker: Worker | null = null;
let pythonReady = false;
let pyodideIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeMode: Language | null = null;
let activeTimer: ReturnType<typeof setTimeout> | null = null;
let activeReject: (() => void) | null = null;
let requestCounter = 0;

function clearTimer(): void {
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
}

function clearPyodideIdleTimer(): void {
  if (pyodideIdleTimer !== null) {
    clearTimeout(pyodideIdleTimer);
    pyodideIdleTimer = null;
  }
}

function schedulePyodideIdleRelease(): void {
  clearPyodideIdleTimer();
  if (!pythonWorker) return;
  pyodideIdleTimer = setTimeout(() => {
    pyodideIdleTimer = null;
    if (activeMode !== 'python' && pythonWorker) {
      pythonWorker.terminate();
      pythonWorker = null;
      pythonReady = false;
    }
  }, PYODIDE_IDLE_RELEASE_MS);
}

function terminateCppWorker(): void {
  clearTimer();
  if (cppWorker) {
    cppWorker.terminate();
    cppWorker = null;
  }
  if (activeMode === 'cpp') activeMode = null;
  activeReject = null;
}

function terminatePythonWorker(): void {
  clearTimer();
  clearPyodideIdleTimer();
  if (pythonWorker) {
    pythonWorker.terminate();
    pythonWorker = null;
  }
  pythonReady = false;
  if (activeMode === 'python') activeMode = null;
  activeReject = null;
}

export function cancelActiveTrace(): void {
  if (activeReject) {
    activeReject();
  }
  if (activeMode === 'cpp') {
    terminateCppWorker();
  } else if (activeMode === 'python') {
    terminatePythonWorker();
  } else {
    clearTimer();
    activeReject = null;
  }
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

export function runCppTraceInWorker(
  sourceCode: string,
  stdin: string,
  maxSteps = 2500
): Promise<TracePayload> {
  cancelActiveTrace();
  schedulePyodideIdleRelease();

  const requestId = ++requestCounter;
  activeMode = 'cpp';

  return new Promise<TracePayload>((resolve) => {
    if (!cppWorker) {
      cppWorker = new Worker(new URL('./cppTrace.worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    const worker = cppWorker;
    let settled = false;

    const finishAborted = () => {
      if (settled) return;
      settled = true;
      terminateCppWorker();
      resolve(buildAbortedPayload(sourceCode, stdin, 'cpp'));
    };

    activeReject = finishAborted;
    activeTimer = setTimeout(finishAborted, CPP_TIMEOUT_MS);

    worker.onmessage = (event: MessageEvent<WorkerTraceResponse>) => {
      if (event.data.requestId !== requestId) return;
      if (settled) return;
      settled = true;
      clearTimer();
      activeMode = null;
      activeReject = null;
      resolve(event.data.payload);
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      terminateCppWorker();
      resolve({
        schemaVersion: '2.0.0',
        language: 'cpp',
        status: 'runtime_error',
        sourceCode,
        stdin,
        fullStdout: '',
        runtimeError: {
          stepIndex: 0,
          line: 1,
          signal: 'WORKER_ERR',
          message: err?.message || 'Web Worker execution error',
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
    };

    const req: WorkerTraceRequest = { requestId, sourceCode, stdin, maxSteps };
    worker.postMessage(req);
  });
}

export function runPythonTraceInWorker(
  sourceCode: string,
  stdin: string,
  maxSteps = 2500,
  onStatus?: (status: PyodideStatus, message?: string) => void
): Promise<TracePayload> {
  cancelActiveTrace();
  clearPyodideIdleTimer();

  const requestId = ++requestCounter;
  activeMode = 'python';

  return new Promise<TracePayload>((resolve) => {
    // Spawn the Python/Pyodide worker strictly on-demand
    if (!pythonWorker) {
      pythonWorker = new Worker(
        new URL('./pythonTrace.worker.ts', import.meta.url),
        { type: 'module' }
      );
      pythonReady = false;
    }

    const worker = pythonWorker;
    let settled = false;

    const finishAborted = () => {
      if (settled) return;
      settled = true;
      terminatePythonWorker();
      onStatus?.('idle');
      resolve(buildAbortedPayload(sourceCode, stdin, 'python'));
    };

    activeReject = finishAborted;

    const armTimeout = (ms: number) => {
      clearTimer();
      activeTimer = setTimeout(finishAborted, ms);
    };

    armTimeout(pythonReady ? PYTHON_EXEC_TIMEOUT_MS : PYODIDE_COLD_LOAD_TIMEOUT_MS);

    worker.onmessage = (event: MessageEvent<PythonWorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'PYODIDE_STATUS') {
        if (msg.status === 'ready') {
          pythonReady = true;
          armTimeout(PYTHON_EXEC_TIMEOUT_MS);
        } else if (msg.status === 'error') {
          pythonReady = false;
        }
        onStatus?.(msg.status, msg.message);
        return;
      }

      if (msg.type === 'TRACE_RESULT' && msg.requestId === requestId) {
        if (settled) return;
        settled = true;
        clearTimer();
        activeMode = null;
        activeReject = null;
        resolve(msg.payload);
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      terminatePythonWorker();
      const message = err?.message || 'Python Web Worker error';
      onStatus?.('error', message);
      resolve({
        schemaVersion: '2.0.0',
        language: 'python',
        status: 'runtime_error',
        sourceCode,
        stdin,
        fullStdout: '',
        runtimeError: {
          stepIndex: 0,
          line: 1,
          signal: 'WORKER_ERR',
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
    };

    const req: PythonWorkerRequest = { requestId, sourceCode, stdin, maxSteps };
    worker.postMessage(req);
  });
}
