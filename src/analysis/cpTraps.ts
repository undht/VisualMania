import type { Language, TracePayload } from '../types/trace';
import { getStepLine, parseTraceBigInt } from '../types/traceHelpers';

export interface CpTrap {
  id: string;
  key: string;
  severity: 'error' | 'warn';
  line: number;
  params?: Record<string, string | number>;
}

function stripStringsAndComments(line: string): string {
  return line
    .replace(/\/\/.*$/, '')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

export function detectCpTraps(
  sourceCode: string,
  language: Language,
  trace: TracePayload | null
): CpTrap[] {
  const traps: CpTrap[] = [];
  const lines = sourceCode.split('\n');

  if (language === 'cpp') {
    // 1. Accidental assignment in if/while condition: if (x = 'N') instead of ==
    lines.forEach((raw, idx) => {
      const clean = stripStringsAndComments(raw);
      const condMatch = clean.match(/\b(?:if|while)\s*\(([^)]+)\)/);
      if (condMatch) {
        const cond = condMatch[1];
        if (!/\bcin\s*>>/.test(cond) && /(?:^|[^=!<>+\-*/%&|^])=[^=]/.test(cond)) {
          traps.push({
            id: `assign_cond_${idx + 1}`,
            key: 'traps.assignInCond',
            severity: 'error',
            line: idx + 1,
            params: { line: idx + 1 },
          });
        }
      }
    });

    // 2. Uninitialized scalar read before assignment/cin
    const uninitVars = new Map<string, number>();
    lines.forEach((raw, idx) => {
      const clean = stripStringsAndComments(raw);
      const declMatch = clean.match(
        /^\s*(?:int|long\s+long|double|float|char|bool)\s+([a-zA-Z_]\w*)\s*;\s*$/
      );
      if (declMatch) {
        uninitVars.set(declMatch[1], idx + 1);
        return;
      }
      for (const [vName, declLine] of Array.from(uninitVars.entries())) {
        const re = new RegExp(`\\b${vName}\\b`);
        if (!re.test(clean)) continue;
        const isCin = new RegExp(`\\bcin\\s*(?:>>\\s*[^;]*\\b${vName}\\b)`).test(clean);
        const isAssignLhs = new RegExp(`\\b${vName}\\b\\s*=[^=]`).test(clean);
        if (isCin || isAssignLhs) {
          uninitVars.delete(vName);
        } else {
          traps.push({
            id: `uninit_${vName}_${declLine}`,
            key: 'traps.uninitialized',
            severity: 'warn',
            line: idx + 1,
            params: { var: vName, line: declLine },
          });
          uninitVars.delete(vName);
        }
      }
    });
  }

  // 3. 32-bit int overflow in C++ trace (handles both safe numbers and BigInt decimal strings)
  if (trace && trace.language === 'cpp') {
    for (const val of trace.valuePool) {
      if (val.kind === 'primitive' && (val.typeName === 'int' || val.typeName === 'int32_t')) {
        const big = parseTraceBigInt(val);
        if (big !== null && (big > 2147483647n || big < -2147483648n)) {
          traps.push({
            id: `overflow_${big.toString()}`,
            key: 'traps.int32Overflow',
            severity: 'error',
            line: 1,
            params: { value: big.toString() },
          });
          break;
        }
      }
    }
  }

  // 4. Out-of-bounds / index runtime error
  if (
    trace?.runtimeError &&
    /out of bounds|out of range|IndexError|KeyError/i.test(trace.runtimeError.message)
  ) {
    traps.push({
      id: `oob_${trace.runtimeError.line}`,
      key: 'traps.outOfBounds',
      severity: 'error',
      line: trace.runtimeError.line,
      params: { line: trace.runtimeError.line },
    });
  }

  // 5. Infinite loop or missing recursion base case
  const hasLoopBreak = /\b(break|return)\b/.test(sourceCode);
  const hasInfiniteLoopSyntax =
    /\bwhile\s*\(\s*(?:true|1)\s*\)/.test(sourceCode) || /\bwhile\s+True\s*:/.test(sourceCode);

  if (
    hasInfiniteLoopSyntax && !hasLoopBreak
  ) {
    traps.push({
      id: 'infinite_loop',
      key: 'traps.infiniteOrBase',
      severity: 'error',
      line: trace && trace.steps.length > 0 ? getStepLine(trace, trace.steps.length - 1) : 1,
    });
  }

  return traps;
}
