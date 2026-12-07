import {
  buildOpsProfile,
  buildStepMeta,
  packOpsProfileBuffer,
} from '../analysis/opsProfiler';
import { executeCppTrace } from '../engines/cpp';
import type { TracePayload } from '../types/trace';

export interface WorkerTraceRequest {
  requestId: number;
  sourceCode: string;
  stdin: string;
  maxSteps?: number;
}

export interface WorkerTraceResponse {
  requestId: number;
  payload: TracePayload;
  opsBuf: ArrayBuffer;
  opsComplexity: string;
  stepCount: number;
  stepMetaBuf: ArrayBuffer;
}

self.onmessage = (event: MessageEvent<WorkerTraceRequest>) => {
  const { requestId, sourceCode, stdin, maxSteps } = event.data;
  let payload: TracePayload | null = executeCppTrace(sourceCode, stdin, { maxSteps });
  const stepCount = payload.steps.length;
  const opsProfile = buildOpsProfile(payload);
  const opsBuf = packOpsProfileBuffer(opsProfile);
  const stepMetaBuf = buildStepMeta(payload).buffer as ArrayBuffer;

  const response: WorkerTraceResponse = {
    requestId,
    payload,
    opsBuf,
    opsComplexity: opsProfile.estimatedComplexity,
    stepCount,
    stepMetaBuf,
  };
  self.postMessage(response, [opsBuf, stepMetaBuf]);
  payload = null;
};
