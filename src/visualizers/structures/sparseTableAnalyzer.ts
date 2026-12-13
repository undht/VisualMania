import type { TracePayload, TraceValue } from '../../types/trace';
import {
  formatTraceValueShort,
  getArrayElementAt,
  getArrayLength,
  readArrayElements,
  resolveStepState,
} from '../../types/traceHelpers';
import { getLineFirstSeenMaps, getTraceSourceLines } from '../../utils/traceStepIndex';
import { resolveStructureVid } from './extractor';

export type BitmaskDisplayFormat = 'dec' | 'bin' | 'bits' | 'alpha';

export interface SparseTableBlockInfo {
  row: number;
  col: number;
  range: [number, number];
  valueStr: string;
  bigValue: bigint | null;
}

export interface SparseTableQueryInfo {
  l: number;
  r: number;
  len: number;
  k: number;
  block1: SparseTableBlockInfo;
  block2: SparseTableBlockInfo;
  overlapRange: [number, number] | null;
  combineOp: 'or' | 'and' | 'min' | 'max' | 'gcd' | 'unknown';
  combinedBigInt: bigint | null;
  combinedDisplay: string;
  alphaLetters?: string[];
  popcountResult?: number;
}

export interface SparseTableAnalysis {
  varPath: string;
  rows: number;
  cols: number;
  rawMatrix: string[][];
  bigMatrix: Array<Array<bigint | null>>;
  computedMask: boolean[][];
  activeReads: Array<[number, number]>;
  activeWrite: [number, number] | null;
  sequenceLabels: string[] | null;
  sequenceVarPath: string | null;
  logArray: number[] | null;
  logVarPath: string | null;
  isBitmaskLike: boolean;
  supportsAlpha: boolean;
  alphaUpper: boolean;
  query: SparseTableQueryInfo | null;
}

function toBigIntSafe(val: TraceValue | undefined): bigint | null {
  if (!val || val.kind !== 'primitive') return null;
  if (typeof val.value === 'boolean') return val.value ? 1n : 0n;
  if (typeof val.value === 'number') {
    return Number.isFinite(val.value) ? BigInt(Math.trunc(val.value)) : null;
  }
  if (typeof val.value === 'string' && /^-?\d+$/.test(val.value.trim())) {
    try {
      return BigInt(val.value.trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function extractSetBitIndices(v: bigint, maxBits = 64): number[] {
  const res: number[] = [];
  if (v === 0n) return res;
  const unsigned = v < 0n ? BigInt.asUintN(64, v) : v;
  for (let b = 0; b < maxBits; b++) {
    if (((unsigned >> BigInt(b)) & 1n) !== 0n) res.push(b);
  }
  return res;
}

export function formatBitmaskCell(
  bigVal: bigint | null,
  rawStr: string,
  format: BitmaskDisplayFormat,
  alphaUpper = false
): string {
  if (bigVal === null) return rawStr;
  if (format === 'dec') return bigVal.toString(10);
  if (format === 'bin') {
    const unsigned = bigVal < 0n ? BigInt.asUintN(32, bigVal) : bigVal;
    return unsigned.toString(2);
  }
  const bits = extractSetBitIndices(bigVal);
  if (format === 'bits') {
    return bits.length === 0 ? '{}' : `{${bits.join(', ')}}`;
  }
  if (format === 'alpha') {
    if (bits.length === 0) return '{}';
    const baseCode = alphaUpper ? 65 : 97;
    const tokens = bits.map((b) =>
      b >= 0 && b < 26 ? String.fromCharCode(baseCode + b) : String(b)
    );
    return `{${tokens.join(', ')}}`;
  }
  return rawStr;
}

function getExecutedCodeUpTo(trace: TracePayload, stepIndex: number): string {
  const lines = getTraceSourceLines(trace);
  const { any } = getLineFirstSeenMaps(trace);
  const parts: string[] = [];
  for (let ln = 1; ln <= lines.length; ln++) {
    const fs = any.get(ln);
    if (fs !== undefined && fs <= stepIndex) parts.push(lines[ln - 1]);
  }
  return parts.join('\n');
}

export function analyzeSparseTableState(
  trace: TracePayload,
  stepIndex: number,
  varPath: string,
  options?: Record<string, unknown>
): SparseTableAnalysis | null {
  const clamped = Math.max(0, Math.min(stepIndex, Math.max(0, trace.steps.length - 1)));
  const resolved = resolveStepState(trace, clamped);
  if (!resolved) return null;

  const ownerFrameId =
    typeof options?.ownerFrameId === 'string' ? options.ownerFrameId : undefined;
  const arrVid = resolveStructureVid(trace, resolved, varPath, ownerFrameId);
  if (arrVid === undefined) return null;

  const arrVal = trace.valuePool[arrVid];
  if (!arrVal || arrVal.kind !== 'array') return null;

  const rowVids = readArrayElements(arrVal);
  const rows = rowVids.length;
  let cols = 0;
  const rawMatrix: string[][] = [];
  const bigMatrix: Array<Array<bigint | null>> = [];

  for (let r = 0; r < rows; r++) {
    const rv = trace.valuePool[rowVids[r]];
    if (!rv || rv.kind !== 'array') {
      rawMatrix.push([]);
      bigMatrix.push([]);
      continue;
    }
    const cLen = getArrayLength(rv);
    if (cLen > cols) cols = cLen;
    const rawRow: string[] = [];
    const bigRow: Array<bigint | null> = [];
    for (let c = 0; c < cLen; c++) {
      const cVid = getArrayElementAt(rv, c)!;
      rawRow.push(formatTraceValueShort(trace.valuePool, cVid));
      bigRow.push(toBigIntSafe(trace.valuePool[cVid]));
    }
    rawMatrix.push(rawRow);
    bigMatrix.push(bigRow);
  }

  // Determine cell computation mask strictly causally up to stepIndex
  const computedMask: boolean[][] = Array.from({ length: rows }, () =>
    Array<boolean>(cols).fill(false)
  );
  let sawAnyExplicitWrite = false;
  let matrixInitStep = -1;

  for (let t = 0; t <= clamped; t++) {
    const st = trace.steps[t];
    if (!st) continue;
    for (const ev of st.accesses ?? []) {
      if (ev.target !== varPath && !ev.target.endsWith(`.${varPath}`)) continue;
      if (ownerFrameId && ev.frameId && ev.frameId !== ownerFrameId) continue;
      if (ev.op === 'write') {
        if (ev.indices && ev.indices.length === 2) {
          const [r, c] = ev.indices;
          if (r >= 0 && r < rows && c >= 0 && c < cols) {
            computedMask[r][c] = true;
            sawAnyExplicitWrite = true;
          }
        } else {
          // Whole-matrix assign/resize clears earlier individual cell writes
          matrixInitStep = t;
          for (let r = 0; r < rows; r++) computedMask[r].fill(false);
          sawAnyExplicitWrite = false;
        }
      }
    }
    for (const mut of st.mutations ?? []) {
      if (mut.variableName !== varPath && !mut.variableName.endsWith(`.${varPath}`)) continue;
      if (mut.indices.length === 2) {
        const [r, c] = mut.indices;
        if (r >= 0 && r < rows && c >= 0 && c < cols) {
          computedMask[r][c] = true;
          sawAnyExplicitWrite = true;
        }
      } else if (mut.action === 'init' || mut.action === 'update') {
        matrixInitStep = t;
      }
    }
  }
  if (!sawAnyExplicitWrite && matrixInitStep === -1 && cols > 0) {
    // Only mark pre-populated if initialized statically without assign/resize/init steps
    const anyNonZero = bigMatrix.some((row) => row.some((v) => v !== null && v !== 0n));
    if (anyNonZero) {
      for (let r = 0; r < rows; r++) computedMask[r].fill(true);
    }
  }

  // Active reads & writes at stepIndex
  const activeReads: Array<[number, number]> = [];
  let activeWrite: [number, number] | null = null;
  const curStep = trace.steps[clamped];
  if (curStep) {
    for (const ev of curStep.accesses ?? []) {
      if (ev.target !== varPath && !ev.target.endsWith(`.${varPath}`)) continue;
      if (ownerFrameId && ev.frameId && ev.frameId !== ownerFrameId) continue;
      if (ev.indices && ev.indices.length === 2) {
        const [r, c] = ev.indices;
        if (ev.op === 'write') activeWrite = [r, c];
        else activeReads.push([r, c]);
      }
    }
  }

  // Resolve companion sequence string / array & log array
  let sequenceLabels: string[] | null = null;
  let sequenceVarPath: string | null = null;
  let logArray: number[] | null = null;
  let logVarPath: string | null = null;

  const prefixDot = varPath.includes('.') ? varPath.slice(0, varPath.lastIndexOf('.') + 1) : '';
  const candidateSeqNames = [
    ...(typeof options?.textVar === 'string' ? [options.textVar] : []),
    `${prefixDot}s`,
    's',
    'str',
    'text',
    'a',
    'arr',
    'v',
  ];
  for (const name of candidateSeqNames) {
    if (name === varPath) continue;
    const svid = resolveStructureVid(trace, resolved, name, ownerFrameId);
    if (svid === undefined) continue;
    const sval = trace.valuePool[svid];
    if (sval?.kind === 'primitive' && sval.typeName === 'string') {
      const str = String(sval.value ?? '');
      if (str.length === rows || (rows > 0 && str.length > 0)) {
        sequenceLabels = str.split('');
        sequenceVarPath = name;
        break;
      }
    } else if (sval?.kind === 'array' && !sval.is2D && getArrayLength(sval) === rows) {
      sequenceLabels = readArrayElements(sval).map((ev) => formatTraceValueShort(trace.valuePool, ev));
      sequenceVarPath = name;
      break;
    }
  }

  const candidateLogNames = [
    ...(typeof options?.logVar === 'string' ? [options.logVar] : []),
    `${prefixDot}lg`,
    `${prefixDot}log`,
    'lg',
    'log2',
  ];
  for (const name of candidateLogNames) {
    const lvid = resolveStructureVid(trace, resolved, name, ownerFrameId);
    if (lvid === undefined) continue;
    const lval = trace.valuePool[lvid];
    if (lval?.kind === 'array' && !lval.is2D && getArrayLength(lval) >= 3) {
      logArray = readArrayElements(lval).map((ev) => Number(formatTraceValueShort(trace.valuePool, ev)));
      logVarPath = name;
      break;
    }
  }

  // Causal semantic format checks from executed lines <= stepIndex (exclude index-stride `1 << j` / `1 << (j - 1)` and cout/cerr `<<`)
  const executedCode = getExecutedCodeUpTo(trace, clamped);
  const codeWithoutStrideShifts = executedCode
    .replace(/\b(?:std::)?(?:cout|cerr|clog)\b[^;\n]*/g, '')
    .replace(
      /\b(?:1|1U|1LL|1ULL)\s*<<\s*(?:\(\s*)?[a-zA-Z_]\w*(?:\s*-\s*1\s*)?\)?/g,
      'POW2'
    );
  const hasBitOps =
    /(?:^|[^|])\|(?:[^|]|$)/.test(codeWithoutStrideShifts) ||
    /<<|\b__builtin_popcount(?:ll)?\b/.test(codeWithoutStrideShifts);
  const alphaLower = /-\s*'a'/.test(executedCode);
  const alphaUpper = /-\s*'A'/.test(executedCode);
  const isBitmaskLike = hasBitOps;
  const supportsAlpha = (alphaLower || alphaUpper) && hasBitOps;

  // Detect combine op
  const combineOp: SparseTableQueryInfo['combineOp'] =
    /\b__builtin_popcount|(?:^|[^|])\|(?:[^|]|$)/.test(codeWithoutStrideShifts)
      ? 'or'
      : /\bmin\s*\(/.test(executedCode)
      ? 'min'
      : /\bmax\s*\(/.test(executedCode)
      ? 'max'
      : /\bgcd\s*\(/.test(executedCode)
      ? 'gcd'
      : /(?:^|[^&])&(?:[^&]|$)/.test(executedCode)
      ? 'and'
      : 'unknown';

  // Extract active query q(l, r) if inside a query step or read/return on two equal-column intervals
  let query: SparseTableQueryInfo | null = null;
  if (activeReads.length >= 2 && cols > 0) {
    const rA = activeReads[0];
    const rB = activeReads[1];
    // Query pair typically has same col k and non-write return/read without activeWrite on [wi, wj]
    const isBuildCombine = activeWrite !== null && rA[1] === activeWrite[1] - 1 && rB[1] === activeWrite[1] - 1;
    if (!isBuildCombine && rA[1] === rB[1] && rA[0] < rows && rB[0] < rows && rA[1] >= 0 && rA[1] < cols) {
      const k = rA[1];
      const topFrame = resolved.callStack[resolved.callStack.length - 1];
      const lFromFrame = topFrame?.args.l !== undefined ? Number(formatTraceValueShort(trace.valuePool, topFrame.args.l)) : undefined;
      const rFromFrame = topFrame?.args.r !== undefined ? Number(formatTraceValueShort(trace.valuePool, topFrame.args.r)) : undefined;

      const span = 1 << k;
      const row1 = Math.min(rA[0], rB[0]);
      const row2 = Math.max(rA[0], rB[0]);
      const end2 = Math.min(rows - 1, row2 + span - 1);
      const l = lFromFrame !== undefined && Number.isInteger(lFromFrame) ? lFromFrame : row1;
      const r = rFromFrame !== undefined && Number.isInteger(rFromFrame) ? rFromFrame : end2;
      const len = Math.max(1, r - l + 1);

      const v1 = bigMatrix[row1]?.[k] ?? null;
      const v2 = bigMatrix[row2]?.[k] ?? null;
      const s1 = rawMatrix[row1]?.[k] ?? '?';
      const s2 = rawMatrix[row2]?.[k] ?? '?';

      let combinedBig: bigint | null = null;
      if (v1 !== null && v2 !== null) {
        if (combineOp === 'or') combinedBig = v1 | v2;
        else if (combineOp === 'and') combinedBig = v1 & v2;
        else if (combineOp === 'min') combinedBig = v1 < v2 ? v1 : v2;
        else if (combineOp === 'max') combinedBig = v1 > v2 ? v1 : v2;
      }
      const b1End = Math.min(rows - 1, row1 + span - 1);
      const b2End = Math.min(rows - 1, row2 + span - 1);
      const overlapStart = Math.max(row1, row2);
      const overlapEnd = Math.min(b1End, b2End);
      const overlapRange: [number, number] | null =
        overlapStart <= overlapEnd ? [overlapStart, overlapEnd] : null;

      let alphaLetters: string[] | undefined;
      let popcountResult: number | undefined;
      if (combinedBig !== null && combineOp === 'or') {
        const setBits = extractSetBitIndices(combinedBig);
        popcountResult = setBits.length;
        if (supportsAlpha) {
          const base = alphaUpper ? 65 : 97;
          alphaLetters = setBits
            .filter((b) => b >= 0 && b < 26)
            .map((b) => String.fromCharCode(base + b));
        }
      }

      query = {
        l,
        r,
        len,
        k,
        block1: { row: row1, col: k, range: [row1, b1End], valueStr: s1, bigValue: v1 },
        block2: { row: row2, col: k, range: [row2, b2End], valueStr: s2, bigValue: v2 },
        overlapRange,
        combineOp,
        combinedBigInt: combinedBig,
        combinedDisplay: combinedBig !== null ? combinedBig.toString(10) : `${s1}, ${s2}`,
        alphaLetters,
        popcountResult,
      };
    }
  }

  return {
    varPath,
    rows,
    cols,
    rawMatrix,
    bigMatrix,
    computedMask,
    activeReads,
    activeWrite,
    sequenceLabels,
    sequenceVarPath,
    logArray,
    logVarPath,
    isBitmaskLike,
    supportsAlpha,
    alphaUpper,
    query,
  };
}
