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
}

self.onmessage = (event: MessageEvent<WorkerTraceRequest>) => {
  const { requestId, sourceCode, stdin, maxSteps } = event.data;
  const payload = executeCppTrace(sourceCode, stdin, { maxSteps });
  const response: WorkerTraceResponse = { requestId, payload };
  self.postMessage(response);
};
