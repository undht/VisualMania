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

function stripCppPreservingLines(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < src.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += ' ';
      i++;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < src.length) {
          out += src[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
        } else {
          out += src[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      if (i < src.length) {
        out += ' ';
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function extractBalancedParenContents(line: string): string[] {
  const results: string[] = [];
  const re = /\b(?:if|while)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < line.length && depth > 0) {
      if (line[i] === '(') depth++;
      else if (line[i] === ')') depth--;
      i++;
    }
    if (depth === 0) {
      results.push(line.slice(start, i - 1));
    }
  }
  return results;
}

function findCppLoopBody(cleaned: string, startPos: number): string {
  let i = startPos;
  while (i < cleaned.length && /\s/.test(cleaned[i])) i++;
  if (i >= cleaned.length) return '';
  if (cleaned[i] === '{') {
    let depth = 1;
    const start = i + 1;
    i++;
    while (i < cleaned.length && depth > 0) {
      if (cleaned[i] === '{') depth++;
      else if (cleaned[i] === '}') depth--;
      i++;
    }
    return cleaned.slice(start, Math.max(start, i - 1));
  }
  const semi = cleaned.indexOf(';', i);
  return semi >= 0 ? cleaned.slice(i, semi) : cleaned.slice(i);
}

function lineOfIndex(src: string, idx: number): number {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i++) {
    if (src[i] === '\n') line++;
  }
  return line;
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
    // Handles nested parens and C++17 if (init; cond) statements.
    lines.forEach((raw, idx) => {
      const clean = stripStringsAndComments(raw);
      for (const fullCond of extractBalancedParenContents(clean)) {
        const condParts = fullCond.split(';');
        const cond = condParts[condParts.length - 1];
        if (
          !/\bcin\s*>>/.test(cond) &&
          !/\bgetline\s*\(/.test(cond) &&
          /(?:^|[^=!<>+\-*/%&|^])=[^=]/.test(cond) &&
          !/\b([a-zA-Z_]\w*)\s*=[^=]*\b\1\b/.test(cond)
        ) {
          traps.push({
            id: `assign_cond_${idx + 1}`,
            key: 'traps.assignInCond',
            severity: 'error',
            line: idx + 1,
            params: { line: idx + 1 },
          });
          break;
        }
      }
    });

    // 2. Uninitialized scalar read before assignment/cin (including self-reads like x = x + 1)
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
        const assignMatch = clean.match(new RegExp(`\\b${vName}\\b\\s*=([^=].*)$`));
        const isSelfRead = assignMatch ? new RegExp(`\\b${vName}\\b`).test(assignMatch[1]) : false;
        const isAssignLhs = Boolean(assignMatch) && !isSelfRead;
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
          const needle = big.toString();
          let overflowLine = 1;
          for (let sIdx = 0; sIdx < trace.steps.length; sIdx++) {
            const st = trace.steps[sIdx];
            if (!st) continue;
            if (st.mutations?.some((m) => m.newSummary === needle || m.newSummary.includes(needle))) {
              overflowLine = getStepLine(trace, sIdx);
              break;
            }
          }
          traps.push({
            id: `overflow_${needle}`,
            key: 'traps.int32Overflow',
            severity: 'error',
            line: overflowLine,
            params: { value: needle },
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

  // 5. Infinite loop without exit inside the loop body
  if (language === 'cpp') {
    const cleanedCpp = stripCppPreservingLines(sourceCode);
    const loopRe = /\bwhile\s*\(\s*(?:true|1)\s*\)|\bfor\s*\(\s*;\s*;\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = loopRe.exec(cleanedCpp)) !== null) {
      const body = findCppLoopBody(cleanedCpp, m.index + m[0].length);
      if (!/\b(?:break|return|exit|goto|throw)\b/.test(body)) {
        traps.push({
          id: 'infinite_loop',
          key: 'traps.infiniteOrBase',
          severity: 'error',
          line: lineOfIndex(cleanedCpp, m.index),
        });
        break;
      }
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      const stripped = lines[i].replace(/#.*$/, '');
      const m = stripped.match(/^(\s*)while\s+(?:True|1)\s*:(.*)$/);
      if (!m) continue;
      const baseIndent = m[1].length;
      const bodyParts = [m[2]];
      for (let j = i + 1; j < lines.length; j++) {
        const sub = lines[j].replace(/#.*$/, '');
        if (!sub.trim()) continue;
        const subIndent = sub.match(/^(\s*)/)?.[1].length ?? 0;
        if (subIndent <= baseIndent) break;
        bodyParts.push(sub);
      }
      if (!/\b(?:break|return|raise|exit)\b/.test(bodyParts.join('\n'))) {
        traps.push({
          id: 'infinite_loop',
          key: 'traps.infiniteOrBase',
          severity: 'error',
          line: i + 1,
        });
        break;
      }
    }
  }

  return traps;
}
