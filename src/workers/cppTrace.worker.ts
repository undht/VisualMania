import { buildOpsProfile, packOpsProfileBuffer } from '../analysis/opsProfiler';
import { executeCppTrace } from '../engines/cpp';
import type { TraceLimits } from '../engines/limits';
import type { TracePayload } from '../types/trace';

export interface WorkerTraceRequest extends TraceLimits {
  requestId: number;
  sourceCode: string;
  stdin: string;
  strictIntOverflow?: boolean;
  outputOnly?: boolean;
  interactiveStdin?: boolean;
  interactiveStdinMode?: boolean;
  eofClosed?: boolean;
}

export interface WorkerTraceResponse {
  requestId: number;
  payload: TracePayload;
  opsBuf: ArrayBuffer;
}

self.onmessage = ({ data }: MessageEvent<WorkerTraceRequest>) => {
  const { requestId, sourceCode, stdin } = data;
  const payload = executeCppTrace(sourceCode, stdin, {
    ...data,
    interactiveStdin: Boolean(data.interactiveStdin ?? (data.interactiveStdinMode && !data.eofClosed)),
  });
  const opsBuf = packOpsProfileBuffer(buildOpsProfile(payload));
  self.postMessage({ requestId, payload, opsBuf } satisfies WorkerTraceResponse, [opsBuf]);
};
