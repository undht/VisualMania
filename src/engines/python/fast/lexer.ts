import { FastPythonFallbackError, PySyntaxError } from './errors';

export type TokType =
  | 'NAME'
  | 'NUMBER'
  | 'STRING'
  | 'OP'
  | 'NEWLINE'
  | 'INDENT'
  | 'DEDENT'
  | 'EOF';

export interface Token {
  type: TokType;
  /** NAME/OP text, NUMBER literal text, decoded STRING contents. */
  value: string;
  line: number;
  col: number;
  endLine: number;
  /** STRING only: f-string raw body (undecoded) for later expression parsing. */
  fstring?: boolean;
  raw?: boolean;
  /** STRING only: line/col where the body starts (for f-string sub-expressions). */
  bodyLine?: number;
  bodyCol?: number;
}

const OPERATORS = [
  '**=', '//=', '>>=', '<<=', '...', '->', ':=',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '@=',
  '==', '!=', '<=', '>=', '**', '//', '<<', '>>',
  '+', '-', '*', '/', '%', '&', '|', '^', '~', '<', '>', '(', ')', '[', ']', '{', '}',
  ',', ':', '.', ';', '@', '=',
];

const isIdStart = (c: string) =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c > '\x7f';
const isIdChar = (c: string) => isIdStart(c) || (c >= '0' && c <= '9');
const isDigit = (c: string) => c >= '0' && c <= '9';

export function decodeEscapes(body: string, line: number, col: number): string {
  if (body.indexOf('\\') < 0) return body;
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = body[++i];
    switch (n) {
      case undefined:
        out += '\\';
        break;
      case '\n':
        break;
      case '\\': out += '\\'; break;
      case "'": out += "'"; break;
      case '"': out += '"'; break;
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case 'a': out += '\x07'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case 'v': out += '\v'; break;
      case 'x': {
        const hex = body.slice(i + 1, i + 3);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
          throw new PySyntaxError("(unicode error) 'unicodeescape' codec can't decode bytes: truncated \\xXX escape", line, col);
        }
        out += String.fromCharCode(parseInt(hex, 16));
        i += 2;
        break;
      }
      case 'u':
      case 'U': {
        const len = n === 'u' ? 4 : 8;
        const hex = body.slice(i + 1, i + 1 + len);
        if (hex.length !== len || !/^[0-9a-fA-F]+$/.test(hex)) {
          throw new PySyntaxError("(unicode error) 'unicodeescape' codec can't decode bytes: truncated escape", line, col);
        }
        const cp = parseInt(hex, 16);
        if (cp > 0xffff) throw new FastPythonFallbackError('non-BMP string literal');
        out += String.fromCharCode(cp);
        i += len;
        break;
      }
      case 'N':
        throw new FastPythonFallbackError('\\N{...} escapes');
      default:
        if (n >= '0' && n <= '7') {
          let oct = n;
          while (oct.length < 3 && body[i + 1] >= '0' && body[i + 1] <= '7') oct += body[++i];
          out += String.fromCharCode(parseInt(oct, 8));
        } else {
          out += '\\' + n;
        }
    }
  }
  return out;
}

/**
 * Python 3 tokenizer with an explicit indentation stack, implicit line joining
 * inside brackets, backslash continuations, raw/triple-quoted/f-string literals,
 * and exact line/column tracking.
 */
export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  const indents = [0];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  let depth = 0;
  let atLineStart = true;
  const n = src.length;

  const err = (msg: string, l = line, c = i - lineStart + 1): never => {
    throw new PySyntaxError(msg, l, c);
  };

  while (i <= n) {
    if (atLineStart) {
      // Measure indentation.
      let width = 0;
      let j = i;
      while (j < n && (src[j] === ' ' || src[j] === '\t' || src[j] === '\f')) {
        if (src[j] === '\t') width = (Math.floor(width / 8) + 1) * 8;
        else if (src[j] === ' ') width++;
        else width = 0;
        j++;
      }
      // Blank line / comment-only line / EOF: no indentation tokens.
      if (j >= n) {
        i = j;
        break;
      }
      if (src[j] === '#' || src[j] === '\n' || src[j] === '\r') {
        while (j < n && src[j] !== '\n') j++;
        i = j + 1;
        line++;
        lineStart = i;
        continue;
      }
      if (src[j] === '\\' && (src[j + 1] === '\n' || (src[j + 1] === '\r' && src[j + 2] === '\n'))) {
        // Continuation at start of line: treat as part of the indentation-less logical line.
        i = j;
        atLineStart = false;
        continue;
      }
      i = j;
      atLineStart = false;
      const col = i - lineStart + 1;
      const top = indents[indents.length - 1];
      if (width > top) {
        if (tokens.length === 0 || tokens[tokens.length - 1].type !== 'NEWLINE') {
          err('unexpected indent', line, col);
        }
        indents.push(width);
        tokens.push({ type: 'INDENT', value: '', line, col, endLine: line });
      } else if (width < top) {
        while (indents[indents.length - 1] > width) {
          indents.pop();
          tokens.push({ type: 'DEDENT', value: '', line, col, endLine: line });
        }
        if (indents[indents.length - 1] !== width) {
          err('unindent does not match any outer indentation level', line, col);
        }
      } else if (tokens.length && tokens[tokens.length - 1].type !== 'NEWLINE') {
        // continuation
      }
      continue;
    }

    if (i >= n) break;
    const c = src[i];

    if (c === ' ' || c === '\t' || c === '\f') {
      i++;
      continue;
    }
    if (c === '\r') {
      i++;
      continue;
    }
    if (c === '#') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '\\') {
      let j = i + 1;
      if (src[j] === '\r') j++;
      if (src[j] === '\n') {
        i = j + 1;
        line++;
        lineStart = i;
        if (i >= n) err('unexpected EOF while parsing');
        continue;
      }
      err('unexpected character after line continuation character');
    }
    if (c === '\n') {
      if (depth === 0) {
        const last = tokens[tokens.length - 1];
        if (last && last.type !== 'NEWLINE' && last.type !== 'INDENT' && last.type !== 'DEDENT') {
          tokens.push({ type: 'NEWLINE', value: '', line, col: i - lineStart + 1, endLine: line });
        }
        atLineStart = true;
      }
      i++;
      line++;
      lineStart = i;
      continue;
    }

    const startLine = line;
    const startCol = i - lineStart + 1;

    // Strings (with optional prefixes)
    let isStringStart = false;
    let prefixLen = 0;
    if (c === '"' || c === "'") {
      isStringStart = true;
    } else if (isIdStart(c)) {
      let j = i;
      while (j < n && j - i < 3 && /[rRbBuUfF]/.test(src[j])) j++;
      if (j > i && (src[j] === '"' || src[j] === "'")) {
        const pfx = src.slice(i, j).toLowerCase();
        if (/^(r|u|f|b|br|rb|fr|rf)$/.test(pfx)) {
          isStringStart = true;
          prefixLen = j - i;
        }
      }
    }
    if (isStringStart) {
      const prefix = src.slice(i, i + prefixLen).toLowerCase();
      if (prefix.includes('b')) throw new FastPythonFallbackError('bytes literals');
      const raw = prefix.includes('r');
      const isF = prefix.includes('f');
      i += prefixLen;
      const q = src[i];
      const triple = src[i + 1] === q && src[i + 2] === q;
      const qlen = triple ? 3 : 1;
      i += qlen;
      const bodyStart = i;
      const bodyLine = line;
      const bodyCol = i - lineStart + 1;
      let braceDepth = 0;
      for (;;) {
        if (i >= n) {
          if (triple) err('unterminated triple-quoted string literal (detected at line ' + line + ')', startLine, startCol);
          err('unterminated string literal (detected at line ' + startLine + ')', startLine, startCol);
        }
        const ch = src[i];
        if (ch === '\\' && !(isF && braceDepth > 0)) {
          if (src[i + 1] === '\n') {
            line++;
            lineStart = i + 2;
          }
          i += 2;
          continue;
        }
        if (ch === '\n') {
          if (!triple && braceDepth === 0) {
            err('unterminated string literal (detected at line ' + startLine + ')', startLine, startCol);
          }
          line++;
          lineStart = i + 1;
          i++;
          continue;
        }
        if (isF) {
          if (ch === '{') {
            if (braceDepth === 0 && src[i + 1] === '{') {
              i += 2;
              continue;
            }
            braceDepth++;
            i++;
            continue;
          }
          if (ch === '}') {
            if (braceDepth === 0 && src[i + 1] === '}') {
              i += 2;
              continue;
            }
            if (braceDepth > 0) braceDepth--;
            i++;
            continue;
          }
          if (braceDepth > 0 && (ch === '"' || ch === "'")) {
            // Nested string inside replacement field (PEP 701 allows quote reuse).
            const nq = ch;
            const ntriple = src[i + 1] === nq && src[i + 2] === nq;
            if (!ntriple && nq === q && !triple) {
              // Same quote char ends a single-quoted f-string in <3.12 semantics; 3.12 allows reuse.
            }
            const nl = ntriple ? 3 : 1;
            i += nl;
            for (;;) {
              if (i >= n) err('unterminated string literal', startLine, startCol);
              if (src[i] === '\\') {
                i += 2;
                continue;
              }
              if (src[i] === '\n') {
                line++;
                lineStart = i + 1;
              }
              if (src[i] === nq && (!ntriple || (src[i + 1] === nq && src[i + 2] === nq))) {
                i += nl;
                break;
              }
              i++;
            }
            continue;
          }
        }
        if (ch === q && braceDepth === 0 && (!triple || (src[i + 1] === q && src[i + 2] === q))) {
          break;
        }
        i++;
      }
      const body = src.slice(bodyStart, i);
      i += qlen;
      const value = isF ? body : raw ? body : decodeEscapes(body, startLine, startCol);
      tokens.push({
        type: 'STRING',
        value,
        line: startLine,
        col: startCol,
        endLine: line,
        fstring: isF,
        raw,
        bodyLine,
        bodyCol,
      });
      continue;
    }

    if (isIdStart(c)) {
      let j = i + 1;
      while (j < n && isIdChar(src[j])) j++;
      const word = src.slice(i, j);
      for (let k = 0; k < word.length; k++) {
        if (word.charCodeAt(k) > 0x7f) throw new FastPythonFallbackError('non-ASCII identifiers');
      }
      tokens.push({ type: 'NAME', value: word, line, col: startCol, endLine: line });
      i = j;
      continue;
    }

    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] ?? ''))) {
      let j = i;
      if (c === '0' && /[xXoObB]/.test(src[i + 1] ?? '')) {
        j += 2;
        while (j < n && /[0-9a-fA-F_]/.test(src[j])) j++;
      } else {
        while (j < n && (isDigit(src[j]) || src[j] === '_')) j++;
        if (src[j] === '.') {
          j++;
          while (j < n && (isDigit(src[j]) || src[j] === '_')) j++;
        }
        if (src[j] === 'e' || src[j] === 'E') {
          let k = j + 1;
          if (src[k] === '+' || src[k] === '-') k++;
          if (isDigit(src[k] ?? '')) {
            j = k;
            while (j < n && (isDigit(src[j]) || src[j] === '_')) j++;
          }
        }
        if (src[j] === 'j' || src[j] === 'J') throw new FastPythonFallbackError('complex literals');
      }
      if (j < n && isIdStart(src[j])) err('invalid decimal literal', line, j - lineStart + 1);
      tokens.push({ type: 'NUMBER', value: src.slice(i, j), line, col: startCol, endLine: line });
      i = j;
      continue;
    }

    let matched = '';
    for (const op of OPERATORS) {
      if (src.startsWith(op, i)) {
        matched = op;
        break;
      }
    }
    if (!matched) {
      if (c === '!' ) err("invalid syntax");
      if (c === '$' || c === '?' || c === '`') err('invalid syntax');
      if (c.charCodeAt(0) > 0x7f) throw new FastPythonFallbackError('non-ASCII source character');
      err(`invalid character '${c}' (U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')})`);
    }
    if (matched === '(' || matched === '[' || matched === '{') depth++;
    else if (matched === ')' || matched === ']' || matched === '}') {
      if (depth === 0) err(`unmatched '${matched}'`);
      depth--;
    }
    tokens.push({ type: 'OP', value: matched, line, col: startCol, endLine: line });
    i += matched.length;
  }

  if (depth > 0) {
    // Find the last unclosed bracket for a CPython-like diagnostic.
    const stack: Token[] = [];
    for (const t of tokens) {
      if (t.type !== 'OP') continue;
      if (t.value === '(' || t.value === '[' || t.value === '{') stack.push(t);
      else if (t.value === ')' || t.value === ']' || t.value === '}') stack.pop();
    }
    const open = stack[stack.length - 1];
    throw new PySyntaxError(`'${open?.value ?? '('}' was never closed`, open?.line ?? line, open?.col ?? 1);
  }
  const last = tokens[tokens.length - 1];
  if (last && last.type !== 'NEWLINE' && last.type !== 'DEDENT') {
    tokens.push({ type: 'NEWLINE', value: '', line, col: i - lineStart + 1, endLine: line });
  }
  while (indents.length > 1) {
    indents.pop();
    tokens.push({ type: 'DEDENT', value: '', line, col: 1, endLine: line });
  }
  tokens.push({ type: 'EOF', value: '', line, col: 1, endLine: line });
  return tokens;
}
