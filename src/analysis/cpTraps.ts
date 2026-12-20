import type { Language, TracePayload } from '../types/trace';
import { getStepLine, parseTraceBigInt } from '../types/traceHelpers';

export interface CpTrap {
  id: string;
  key: string;
  severity: 'error' | 'warn';
  line: number;
  params?: Record<string, string | number>;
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

function* conditions(line: string) {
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
      yield { text: line.slice(start, i - 1), start };
    }
  }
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

function stripPythonCommentsPreservingLines(src: string): string {
  return src
    .split('\n')
    .map((line) => {
      let inQuote: string | null = null;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQuote) {
          if (ch === '\\') i++;
          else if (ch === inQuote) inQuote = null;
        } else if (ch === '"' || ch === "'") {
          inQuote = ch;
        } else if (ch === '#') {
          return line.slice(0, i) + ' '.repeat(line.length - i);
        }
      }
      return line;
    })
    .join('\n');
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

  const cleanedCpp = language === 'cpp' ? stripCppPreservingLines(sourceCode) : '';
  if (language === 'cpp') {
    // Keep source offsets so multiline conditions point at the assignment.
    for (const { text, start } of conditions(cleanedCpp)) {
      const offset = text.lastIndexOf(';') + 1; // C++17 if (init; condition)
      const cond = text.slice(offset);
      const assignment = /(?<![=!<>+\-*/%&|^])=(?!=)/.exec(cond);
      if (!assignment || /\bcin\s*>>|\bgetline\s*\(/.test(cond)) continue;
      const line = lineOfIndex(cleanedCpp, start + offset + assignment.index);
      traps.push({
        id: 'assign_cond_' + (start + offset + assignment.index),
        key: 'traps.assignInCond',
        severity: 'warn',
        line,
        params: { line },
      });
    }

    // 2. Uninitialized scalar read before assignment/cin (including self-reads like x = x + 1)
    const uninitVars = new Map<string, number>();
    for (const statement of cleanedCpp.matchAll(/[^;{}]+;?/g)) {
      const clean = statement[0];
      const start = statement.index!;

      const declMatch = clean.match(
        /^\s*(?:int|long\s+long|double|float|char|bool)\s+([a-zA-Z_]\w*)\s*;\s*$/
      );
      if (declMatch) {
        uninitVars.set(declMatch[1], lineOfIndex(cleanedCpp, start + clean.search(/\S/)));
        continue;
      }
      for (const [vName, declLine] of Array.from(uninitVars.entries())) {
        const re = new RegExp(`\\b${vName}\\b`);
        const use = clean.search(re);
        if (use < 0) continue;
        const isCin = new RegExp(`\\bcin\\s*(?:>>\\s*[^;]*\\b${vName}\\b)`).test(clean);
        const assignMatch = clean.match(new RegExp(`\\b${vName}\\b\\s*=([^=][\\s\\S]*)$`));
        const isSelfRead = assignMatch ? new RegExp(`\\b${vName}\\b`).test(assignMatch[1]) : false;
        const isAssignLhs = Boolean(assignMatch) && !isSelfRead;
        if (isCin || isAssignLhs) {
          uninitVars.delete(vName);
        } else {
          traps.push({
            id: `uninit_${vName}_${declLine}`,
            key: 'traps.uninitialized',
            severity: 'warn',
            line: lineOfIndex(cleanedCpp, start + use),
            params: { var: vName, line: declLine },
          });
          uninitVars.delete(vName);
        }
      }
    }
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
    // A long run alone is inconclusive. Look for repeated successful checks
    // at the same line without intervening writes or input near the limit.
    if (trace?.status === 'step_limit_exceeded' && !traps.some(t => t.id === 'infinite_loop')) {
      const counts = new Map<number, number>();
      for (let i = trace.steps.length - 1; i >= Math.max(0, trace.steps.length - 128); i--) {
        const step = trace.steps[i];
        if (!step || step.mutations?.length || step.eventType === 'io_read') break;
        if (step.narration.key !== 'narr.whileTrue') continue;
        const line = getStepLine(trace, i);
        const count = (counts.get(line) ?? 0) + 1;
        if (count >= 3) {
          traps.push({ id: 'infinite_loop', key: 'traps.stalledLoop', severity: 'warn', line });
          break;
        }
        counts.set(line, count);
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

  const seenIds = new Set<string>(traps.map((tr) => tr.id));
  const pushTrap = (trap: CpTrap) => {
    if (seenIds.has(trap.id)) return;
    seenIds.add(trap.id);
    traps.push(trap);
  };

  if (language === 'cpp') {
    // 6. Static heuristic: likely 32-bit int overflow in multiplications.
    for (const m of cleanedCpp.matchAll(/\bint\s+([A-Za-z_]\w*)\s*=\s*([^;]+);/g)) {
      const rhs = m[2];
      if (!rhs.includes('*')) continue;
      if (/\b(?:long\s+long|LL|ll)\b|static_cast\s*<\s*long\s+long|\(\s*long\s+long\s*\)|1LL/i.test(rhs)) {
        continue;
      }
      const expr = rhs.replace(/\b\w+\s*\([^)]*\)/g, '');
      const operands = expr.split('*').map((s) => s.trim());
      const idCount = operands.filter((s) => /^[a-zA-Z_]\w*$/.test(s)).length;
      const bigLit = operands.some((s) => /^\d{3,}$/.test(s));
      const hasMultiply = operands.length >= 2;
      if (hasMultiply && (idCount >= 2 || (idCount >= 1 && bigLit))) {
        const line = lineOfIndex(cleanedCpp, m.index ?? 0);
        pushTrap({
          id: `int_mul_overflow_${line}`,
          key: 'traps.intMulOverflow',
          severity: 'warn',
          line,
          params: { line, var: m[1] },
        });
      }
    }

    // 6b. Static heuristic: int prefix-sum / accumulator overflow.
    for (const m of cleanedCpp.matchAll(/\bint\s+([A-Za-z_]\w*)\s*=\s*0\s*;/g)) {
      const name = m[1];
      if (!/(?:sum|pref|prefix|acc|total)/i.test(name)) continue;
      const rest = cleanedCpp.slice((m.index ?? 0) + m[0].length);
      if (new RegExp(`\\b${name}\\s*\\+=`).test(rest)) {
        const line = lineOfIndex(cleanedCpp, m.index ?? 0);
        pushTrap({
          id: `prefix_int_${name}_${line}`,
          key: 'traps.prefixSumInt',
          severity: 'warn',
          line,
          params: { line, var: name },
        });
      }
    }
    for (const m of cleanedCpp.matchAll(/\bint\s+([A-Za-z_]\w*)\s*\[[^\]]*\]\s*;/g)) {
      const name = m[1];
      if (!/(?:pref|prefix|sum|ps)/i.test(name)) continue;
      const line = lineOfIndex(cleanedCpp, m.index ?? 0);
      const re = new RegExp(`\\b${name}\\s*\\[[^\\]]*\\]\\s*=[^;]*\\+`);
      if (re.test(cleanedCpp)) {
        pushTrap({
          id: `prefix_arr_${name}_${line}`,
          key: 'traps.prefixSumInt',
          severity: 'warn',
          line,
          params: { line, var: name },
        });
      }
    }

    // 7. Quadratic nested loops and erase-inside-loop warnings.
    const loopWarned = new Set<number>();
    for (const m of cleanedCpp.matchAll(/\bfor\s*\(\s*(?:[A-Za-z_][\w:<>]*\s+)?([A-Za-z_]\w*)\s*=\s*[^;]*;\s*\1\s*<=?\s*([^;]+);[^)]*\)/g)) {
      const loopLine = lineOfIndex(cleanedCpp, m.index ?? 0);
      const body = findCppLoopBody(cleanedCpp, (m.index ?? 0) + m[0].length);
      if (/\.\s*erase\s*\(/.test(body)) {
        pushTrap({
          id: `erase_in_loop_${loopLine}`,
          key: 'traps.eraseInLoop',
          severity: 'warn',
          line: loopLine,
        });
      }
      const outerBound = m[2].trim();
      if (
        !loopWarned.has(loopLine) &&
        !(/^\d+$/.test(outerBound) && Number(outerBound) <= 128) &&
        /\b(?:for|while)\s*\(/.test(body)
      ) {
        const innerMatch = body.match(/\bfor\s*\([^)]*;\s*\w+\s*<=?\s*([^;]+);/);
        const innerBound = innerMatch?.[1]?.trim() ?? '';
        const innerConst = /^\d+$/.test(innerBound) && Number(innerBound) <= 128;
        if (!innerConst) {
          loopWarned.add(loopLine);
          pushTrap({
            id: `quadratic_loop_${loopLine}`,
            key: 'traps.quadraticLoop',
            severity: 'warn',
            line: loopLine,
            params: { line: loopLine },
          });
        }
      }
    }

    // 8. Off-by-one: `for (i = 0; i <= n; i++)` while indexing a container with [i].
    for (const m of cleanedCpp.matchAll(/\bfor\s*\(\s*(?:int\s+|size_t\s+)?([A-Za-z_]\w*)\s*=\s*0\s*;\s*\1\s*<=\s*([A-Za-z_]\w*)\s*;[^)]*\)/g)) {
      const idx = m[1];
      const bound = m[2];
      const body = findCppLoopBody(cleanedCpp, (m.index ?? 0) + m[0].length);
      if (new RegExp(`\\b[A-Za-z_]\\w*\\s*\\[\\s*${idx}\\s*\\]`).test(body)) {
        const line = lineOfIndex(cleanedCpp, m.index ?? 0);
        pushTrap({
          id: `off_by_one_${idx}_${line}`,
          key: 'traps.offByOne',
          severity: 'warn',
          line,
          params: { line, var: idx, bound },
        });
      }
    }

    // 9. Visited/seen check without ever marking nodes as visited.
    for (const m of cleanedCpp.matchAll(/\b(visited|vis|seen|used|visto|marked|mark)\b/g)) {
      const name = m[1];
      if (seenIds.has(`missing_visited_${name}`)) continue;
      const checkedRe = new RegExp(`\\bif\\s*\\([^)]*\\b${name}\\b`);
      if (!checkedRe.test(cleanedCpp)) continue;
      const markRe = new RegExp(
        `\\b${name}\\s*(?:\\[[^\\]]*\\])?\\s*=\\s*(?:true|1)\\b|\\b${name}\\s*\\.\\s*(?:insert|add|push_back)\\s*\\(`
      );
      if (!markRe.test(cleanedCpp)) {
        const firstCheck = cleanedCpp.search(checkedRe);
        const line = lineOfIndex(cleanedCpp, Math.max(0, firstCheck));
        pushTrap({
          id: `missing_visited_${name}`,
          key: 'traps.missingVisited',
          severity: 'warn',
          line,
          params: { line, var: name },
        });
      }
    }

    // 10. Mixing `cin >>` and `getline` without `cin.ignore()`.
    const hasCinRead = /\bcin\s*>>/.test(cleanedCpp);
    const getlineMatch = cleanedCpp.match(/\bgetline\s*\(\s*cin\b/);
    if (hasCinRead && getlineMatch && !/\bcin\s*\.\s*ignore\s*\(/.test(cleanedCpp)) {
      const line = lineOfIndex(cleanedCpp, getlineMatch.index ?? 0);
      pushTrap({
        id: `cin_getline_${line}`,
        key: 'traps.cinGetlineMix',
        severity: 'warn',
        line,
        params: { line },
      });
    }

    // 11. Swapped n/m bounds when indexing a matrix declared with (rows, cols).
    for (const decl of cleanedCpp.matchAll(
      /\bvector\s*<\s*vector\s*<[^>]+>\s*>\s+([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*,\s*vector\s*<[^>]+>\s*\(\s*([A-Za-z_]\w*)/g
    )) {
      const matrix = decl[1];
      const rowsVar = decl[2];
      const colsVar = decl[3];
      if (rowsVar === colsVar) continue;
      const loops = Array.from(
        cleanedCpp.matchAll(
          /\bfor\s*\(\s*(?:int\s+)?([A-Za-z_]\w*)\s*=\s*0\s*;\s*\1\s*<\s*([A-Za-z_]\w*)\s*;[^)]*\)/g
        )
      );
      for (let i = 0; i + 1 < loops.length; i++) {
        const outer = loops[i];
        const inner = loops[i + 1];
        if ((inner.index ?? 0) < (outer.index ?? 0) + outer[0].length) continue;
        const bodyOuter = findCppLoopBody(cleanedCpp, (outer.index ?? 0) + outer[0].length);
        if ((inner.index ?? 0) > (outer.index ?? 0) + outer[0].length + bodyOuter.length) continue;
        const iVar = outer[1];
        const oBound = outer[2];
        const jVar = inner[1];
        const iBound = inner[2];
        if (
          oBound === colsVar &&
          iBound === rowsVar &&
          new RegExp(`\\b${matrix}\\s*\\[\\s*${iVar}\\s*\\]\\s*\\[\\s*${jVar}\\s*\\]`).test(bodyOuter)
        ) {
          const line = lineOfIndex(cleanedCpp, outer.index ?? 0);
          pushTrap({
            id: `swapped_bounds_${matrix}_${line}`,
            key: 'traps.swappedBounds',
            severity: 'warn',
            line,
            params: { line, matrix, rows: rowsVar, cols: colsVar },
          });
          break;
        }
      }
    }
  } else if (language === 'python') {
    // Python off-by-one: `for i in range(n + 1):` indexing `a[i]`.
    for (let i = 0; i < lines.length; i++) {
      const stripped = lines[i].replace(/#.*$/, '');
      const m = stripped.match(/^(\s*)for\s+([A-Za-z_]\w*)\s+in\s+range\s*\(\s*([A-Za-z_]\w*)\s*\+\s*1\s*\)\s*:/);
      if (!m) continue;
      const baseIndent = m[1].length;
      const idx = m[2];
      const bound = m[3];
      const body: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const sub = lines[j].replace(/#.*$/, '');
        if (!sub.trim()) continue;
        if ((sub.match(/^(\s*)/)?.[1].length ?? 0) <= baseIndent) break;
        body.push(sub);
      }
      if (new RegExp(`\\b[A-Za-z_]\\w*\\s*\\[\\s*${idx}\\s*\\]`).test(body.join('\n'))) {
        pushTrap({
          id: `py_off_by_one_${idx}_${i + 1}`,
          key: 'traps.offByOne',
          severity: 'warn',
          line: i + 1,
          params: { line: i + 1, var: idx, bound },
        });
      }
    }

    // Python visited check without a mark (including set.add).
    const pySource = stripPythonCommentsPreservingLines(sourceCode);
    for (const name of ['visited', 'vis', 'seen', 'used', 'visto']) {
      const checkedRe = new RegExp(`\\bif\\b[^\\n]*\\b${name}\\b`);
      if (!checkedRe.test(pySource)) continue;
      const markRe = new RegExp(`\\b${name}\\s*(?:\\[[^\\]]*\\])?\\s*=\\s*True\\b|\\b${name}\\s*\\.\\s*(?:add|append|insert)\\s*\\(`);
      if (!markRe.test(pySource)) {
        const lineIdx = pySource.search(checkedRe);
        const line = lineOfIndex(pySource, Math.max(0, lineIdx));
        pushTrap({
          id: `py_missing_visited_${name}`,
          key: 'traps.missingVisited',
          severity: 'warn',
          line,
          params: { line, var: name },
        });
      }
    }
  }

  return traps;
}
