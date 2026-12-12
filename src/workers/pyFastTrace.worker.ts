import { buildOpsProfile, packOpsProfileBuffer } from '../analysis/opsProfiler';
import type { TraceLimits } from '../engines/limits';
import { FastPythonFallbackError } from '../engines/python/fast/errors';
import { executeFastPythonTrace } from '../engines/python/fast/tracer';
import type { TracePayload } from '../types/trace';

export interface PyFastWorkerRequest extends TraceLimits {
  requestId: number;
  sourceCode: string;
  stdin: string;
  interactiveStdinMode?: boolean;
  outputOnly?: boolean;
  eofClosed?: boolean;
}

export type PyFastWorkerResponse =
  | {
      type: 'FAST_RESULT';
      requestId: number;
      payload: TracePayload;
      opsBuf: ArrayBuffer;
    }
  | {
      type: 'FALLBACK_PYODIDE';
      requestId: number;
      reason: string;
    };

self.onmessage = ({ data }: MessageEvent<PyFastWorkerRequest>) => {
  const { requestId, sourceCode, stdin, maxSteps, memoryMiB, interactiveStdinMode, eofClosed } = data;
  try {
    const payload = executeFastPythonTrace(
      sourceCode,
      stdin,
      { maxSteps, memoryMiB },
      { interactiveStdinMode, eofClosed, outputOnly: data.outputOnly }
    );
    const opsBuf = packOpsProfileBuffer(buildOpsProfile(payload));
    self.postMessage(
      { type: 'FAST_RESULT', requestId, payload, opsBuf } satisfies PyFastWorkerResponse,
      [opsBuf]
    );
  } catch (err) {
    if (err instanceof FastPythonFallbackError) {
      self.postMessage({
        type: 'FALLBACK_PYODIDE',
        requestId,
        reason: err.reason,
      } satisfies PyFastWorkerResponse);
      return;
    }
    throw err;
  }
};
