import { FastPythonFallbackError, PySyntaxError } from './fast/errors';
import { tokenize } from './fast/lexer';

export type PythonEngineTier = 'fast_ts' | 'pyodide';

export interface PythonEngineClassification {
  tier: PythonEngineTier;
  reason?: string;
}

/** Standard library modules implemented natively by the Tier 1 pure-TS VM. */
export const TIER1_STDLIB_MODULES = new Set<string>([
  'sys',
  'math',
  'heapq',
  'bisect',
  'collections',
  'itertools',
  'functools',
  'random',
  'string',
  'copy',
  'io',
  'operator',
  'typing',
]);

/**
 * Modules blocked by the VisualMania sandbox. Keeping them on Tier 1 lets Tier 1
 * reject them immediately with the same sandbox ImportError without downloading Pyodide.
 */
const SANDBOX_BLOCKED_MODULES = new Set<string>([
  'os',
  'js',
  'subprocess',
  'socket',
  'http',
  'urllib',
  'ctypes',
  'shutil',
  'pathlib',
  'multiprocessing',
  'threading',
  'pyodide',
  'pyodide_http',
  'importlib',
]);

/**
 * Classifies whether a Python 3 source program can execute on the instant
 * Tier 1 pure-TS VM or should go directly to Tier 2 (Pyodide / real CPython).
 */
export function classifyPythonEngine(sourceCode: string): PythonEngineClassification {
  let tokens;
  try {
    tokens = tokenize(sourceCode);
  } catch (err) {
    if (err instanceof FastPythonFallbackError) {
      return { tier: 'pyodide', reason: err.reason };
    }
    if (err instanceof PySyntaxError) {
      return { tier: 'fast_ts' };
    }
    return { tier: 'pyodide', reason: 'tokenizer error' };
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type !== 'NAME') continue;

    if (tok.value === 'async' || tok.value === 'await') {
      return { tier: 'pyodide', reason: `'${tok.value}' syntax` };
    }

    if (
      (tok.value === 'eval' || tok.value === 'exec' || tok.value === 'compile') &&
      tokens[i + 1]?.type === 'OP' &&
      tokens[i + 1]?.value === '('
    ) {
      return { tier: 'pyodide', reason: `builtin '${tok.value}'` };
    }

    if (tok.value === 'yield' && tokens[i + 1]?.type === 'NAME' && tokens[i + 1]?.value === 'from') {
      return { tier: 'pyodide', reason: 'yield from' };
    }

    if (tok.value === 'match') {
      const prev = tokens[i - 1];
      const atStmtStart =
        !prev || prev.type === 'NEWLINE' || prev.type === 'INDENT' || prev.type === 'DEDENT';
      const next = tokens[i + 1];
      if (
        atStmtStart &&
        next &&
        !(
          next.type === 'OP' &&
          (next.value === '=' || next.value === '(' || next.value === '.' || next.value === '[')
        )
      ) {
        let depth = 0;
        for (let j = i + 1; j < tokens.length; j++) {
          const tk = tokens[j];
          if (tk.type === 'OP') {
            if (tk.value === '(' || tk.value === '[' || tk.value === '{') depth++;
            else if (tk.value === ')' || tk.value === ']' || tk.value === '}') depth = Math.max(0, depth - 1);
            else if (tk.value === ':' && depth === 0) {
              if (tokens[j + 1]?.type === 'NEWLINE' && tokens[j + 2]?.type === 'INDENT') {
                return { tier: 'pyodide', reason: 'match/case statement' };
              }
              break;
            }
          } else if (tk.type === 'NEWLINE' || tk.type === 'EOF') {
            break;
          }
        }
      }
    }

    if (tok.value === 'import') {
      const prev = tokens[i - 1];
      const atStmtStart =
        !prev ||
        prev.type === 'NEWLINE' ||
        prev.type === 'INDENT' ||
        prev.type === 'DEDENT' ||
        (prev.type === 'OP' && prev.value === ';');
      if (!atStmtStart) continue;
      let j = i + 1;
      while (j < tokens.length && tokens[j].type !== 'NEWLINE' && tokens[j].type !== 'EOF') {
        if (tokens[j].type === 'OP' && tokens[j].value === ';') break;
        if (tokens[j].type === 'NAME') {
          const topMod = tokens[j].value;
          if (!TIER1_STDLIB_MODULES.has(topMod) && !SANDBOX_BLOCKED_MODULES.has(topMod)) {
            return { tier: 'pyodide', reason: `module '${topMod}'` };
          }
          j++;
          while (tokens[j]?.type === 'OP' && tokens[j]?.value === '.') {
            j += 2;
          }
          if (tokens[j]?.type === 'NAME' && tokens[j]?.value === 'as') {
            j += 2;
          }
          if (tokens[j]?.type === 'OP' && tokens[j]?.value === ',') {
            j++;
            continue;
          }
          break;
        }
        j++;
      }
    }

    if (tok.value === 'from') {
      const prev = tokens[i - 1];
      const atStmtStart =
        !prev ||
        prev.type === 'NEWLINE' ||
        prev.type === 'INDENT' ||
        prev.type === 'DEDENT' ||
        (prev.type === 'OP' && prev.value === ';');
      if (atStmtStart) {
        const next = tokens[i + 1];
        if (next?.type === 'OP' && (next.value === '.' || next.value === '...')) {
          return { tier: 'pyodide', reason: 'relative import' };
        }
        if (next?.type === 'NAME') {
          const topMod = next.value;
          if (!TIER1_STDLIB_MODULES.has(topMod) && !SANDBOX_BLOCKED_MODULES.has(topMod)) {
            return { tier: 'pyodide', reason: `module '${topMod}'` };
          }
        }
      }
    }
  }

  return { tier: 'fast_ts' };
}
