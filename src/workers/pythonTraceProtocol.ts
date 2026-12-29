import type { TraceLimits } from '../engines/limits';
import type { TracePayload } from '../types/trace';
import { KEYFRAME_INTERVAL } from '../types/traceHelpers';

type ExpectedRun = TraceLimits & { sourceCode: string; stdin: string };
const statuses = new Set(['ok', 'runtime_error', 'compile_error', 'step_limit_exceeded', 'memory_limit_exceeded', 'waiting_for_input']);
const isRecord = (obj: unknown) => obj !== null && typeof obj === 'object' && !Array.isArray(obj);

export function validPythonStatus(status: unknown, message: unknown): boolean {
  return (status === 'loading' || status === 'loading_ds' || status === 'ready' || status === 'error') &&
    (message === undefined || typeof message === 'string');
}

/** Both Python transports must agree with the originating run before profiling or paging. */
export function readPythonTrace(input: unknown, run: ExpectedRun): TracePayload {
  if (input instanceof ArrayBuffer) {
    // JSON can escape a UTF-16 code unit as six ASCII bytes. Source and input
    // are echoed outside the retained trace budget.
    const echo = 6 * (run.sourceCode.length + run.stdin.length);
    if (input.byteLength > echo + (3 * run.memoryMiB + 1) * 1048576) {
      throw new Error('Python trace exceeds transfer budget');
    }
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input));
  }
  const trace = input as TracePayload;
  if (trace?.schemaVersion !== '2.0.0' || trace.language !== 'python' ||
      !statuses.has(trace.status) || trace.sourceCode !== run.sourceCode || trace.stdin !== run.stdin ||
      typeof trace.fullStdout !== 'string' || !Array.isArray(trace.steps) ||
      trace.steps.length > run.maxSteps || trace.metadata?.totalSteps !== trace.steps.length ||
      trace.keyframeInterval !== KEYFRAME_INTERVAL || !isRecord(trace.keyframes) ||
      !isRecord(trace.callGraphNodes) || !isRecord(trace.functionRanges) ||
      !Array.isArray(trace.directives) || !Array.isArray(trace.detectedViews) ||
      !Array.isArray(trace.valuePool) || trace.zram !== undefined) {
    throw new Error('Invalid Python trace envelope');
  }
  let stdout = 0;
  for (let i = 0; i < trace.steps.length; i++) {
    const step = trace.steps[i];
    if (step?.stepIndex !== i || !Number.isSafeInteger(step.line) ||
        !Array.isArray(step.mutations) || !Number.isSafeInteger(step.io?.stdoutLen) ||
        step.io.stdoutLen < stdout || step.io.stdoutLen > trace.fullStdout.length) {
      throw new Error('Invalid Python trace step');
    }
    stdout = step.io.stdoutLen;
    if (i % KEYFRAME_INTERVAL === 0) {
      const snap = trace.keyframes[i];
      if (snap?.stepIndex !== i || !Array.isArray(snap.callStack) || !isRecord(snap.globals)) {
        throw new Error('Invalid Python trace keyframe');
      }
    }
  }
  return trace;
}
