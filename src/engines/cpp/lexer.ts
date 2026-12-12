import { exact } from './integers';
export type TokenType =
  | 'STRING'
  | 'CHAR'
  | 'NUMBER'
  | 'KEYWORD'
  | 'IDENT'
  | 'OP'
  | 'PUNC'
  | 'EOF';

export interface CppToken {
  type: TokenType;
  value: string | number;
  isFloat?: boolean;
  wide?: boolean;
  unsigned?: boolean;
  line: number;
  col: number;
}

export const CPP_KEYWORDS = new Set([
  'int', 'long', 'short', 'double', 'float', 'bool', 'char', 'string', 'void', 'auto',
  'size_t', 'int32_t', 'int64_t', 'uint32_t', 'uint64_t', 'ptrdiff_t',
  'const', 'unsigned', 'signed', 'typedef', 'struct', 'class', 'public', 'private', 'protected',
  'static', 'inline', 'explicit', 'operator', 'this',
  'if', 'else', 'for', 'while', 'do',
  'return', 'break', 'continue', 'true', 'false', 'using', 'namespace', 'vector', 'stack',
  'queue', 'deque', 'priority_queue', 'set', 'multiset', 'map', 'unordered_map',
  'unordered_set', 'pair', 'bitset', 'greater',
  'stringstream', 'istringstream', 'ostringstream',
  'random_device', 'mt19937', 'mt19937_64', 'uniform_int_distribution', 'uniform_real_distribution',
]);

export const BASE_TYPE_TOKENS = new Set([
  'int', 'long', 'short', 'double', 'float', 'bool', 'char', 'string', 'void', 'auto',
  'size_t', 'int32_t', 'int64_t', 'uint32_t', 'uint64_t', 'ptrdiff_t',
  'const', 'unsigned', 'signed', 'vector', 'stack', 'queue', 'deque', 'priority_queue',
  'set', 'multiset', 'map', 'unordered_map', 'unordered_set', 'pair', 'bitset',
  'stringstream', 'istringstream', 'ostringstream',
  'random_device', 'mt19937', 'mt19937_64', 'uniform_int_distribution', 'uniform_real_distribution',
]);

export function tokenizeCpp(code: string, _macroDepth = 0): CppToken[] {
  const tokens: CppToken[] = [];
  const macros = new Map<string, CppToken[]>();
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (): string => {
    const ch = code[i++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  while (i < code.length) {
    const ch = code[i];

    if (/\s/.test(ch)) {
      advance();
      continue;
    }

    // Handle preprocessor directives safely (#include, #define object-like macros, etc.)
    if (ch === '#') {
      advance();
      while (i < code.length && (code[i] === ' ' || code[i] === '\t')) advance();
      let dirWord = '';
      while (i < code.length && /[a-zA-Z_]/.test(code[i])) dirWord += advance();
      if (dirWord === 'include') {
        while (i < code.length && (code[i] === ' ' || code[i] === '\t')) advance();
        if (code[i] === '<') {
          while (i < code.length && code[i] !== '>' && code[i] !== '\n') advance();
          if (code[i] === '>') advance();
        } else if (code[i] === '"') {
          advance();
          while (i < code.length && code[i] !== '"' && code[i] !== '\n') advance();
          if (code[i] === '"') advance();
        }
      } else if (dirWord === 'define' && _macroDepth < 4) {
        while (i < code.length && (code[i] === ' ' || code[i] === '\t')) advance();
        let macroName = '';
        while (i < code.length && /[a-zA-Z0-9_]/.test(code[i])) macroName += advance();
        // Only capture object-like macros (skip function-like `#define F(x) ...` to avoid unsafe expansion)
        if (macroName && code[i] !== '(') {
          let rest = '';
          while (i < code.length && code[i] !== '\n') rest += advance();
          const body = rest.replace(/\/\/.*$/, '').trim();
          if (body.length > 0 && body.length <= 256) {
            const bodyTokens = tokenizeCpp(body, _macroDepth + 1).filter((t) => t.type !== 'EOF');
            if (bodyTokens.length > 0 && !bodyTokens.some((t) => t.value === macroName)) {
              macros.set(macroName, bodyTokens);
            }
          }
        } else {
          while (i < code.length && code[i] !== '\n') advance();
        }
      } else {
        while (i < code.length && code[i] !== '\n') advance();
      }
      continue;
    }

    // Single-line comment
    if (ch === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') advance();
      continue;
    }

    // Multi-line comment
    if (ch === '/' && code[i + 1] === '*') {
      advance();
      advance();
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) advance();
      if (i < code.length) {
        advance();
        advance();
      }
      continue;
    }

    const startLine = line;
    const startCol = col;

    // String literal
    if (ch === '"') {
      advance();
      let str = '';
      while (i < code.length && code[i] !== '"') {
        if (code[i] === '\\' && i + 1 < code.length) {
          advance();
          const esc = advance();
          if (esc === 'n') str += '\n';
          else if (esc === 't') str += '\t';
          else str += esc;
        } else {
          str += advance();
        }
      }
      if (code[i] === '"') advance();
      tokens.push({ type: 'STRING', value: str, line: startLine, col: startCol });
      continue;
    }

    // Char literal
    if (ch === "'") {
      advance();
      let c = '';
      if (code[i] === '\\' && i + 1 < code.length) {
        advance();
        const esc = advance();
        c = esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
      } else if (i < code.length) {
        c = advance();
      }
      if (code[i] === "'") advance();
      tokens.push({ type: 'CHAR', value: c, line: startLine, col: startCol });
      continue;
    }

    // Numeric literal (decimal, hex 0x, binary 0b, scientific notation, C++14 digit separators)
    if (/\d/.test(ch)) {
      if (ch === '0' && (code[i + 1] === 'x' || code[i + 1] === 'X')) {
        advance();
        advance();
        let hexDigits = '';
        while (i < code.length && (/[0-9a-fA-F]/.test(code[i]) || (code[i] === "'" && /[0-9a-fA-F]/.test(code[i + 1] ?? '')))) {
          const c = advance();
          if (c !== "'") hexDigits += c;
        }
        const suffix = code.slice(i, i + 3).match(/^[uUlL]+/)?.[0] ?? '';
        while (i < code.length && /[lLuU]/.test(code[i])) advance();
        tokens.push({
          type: 'NUMBER',
          value: exact(BigInt('0x' + (hexDigits || '0'))),
          wide: /l/i.test(suffix),
          unsigned: /u/i.test(suffix),
          line: startLine,
          col: startCol,
        });
        continue;
      }
      if (ch === '0' && (code[i + 1] === 'b' || code[i + 1] === 'B')) {
        advance();
        advance();
        let bin = '';
        while (i < code.length && (code[i] === '0' || code[i] === '1' || (code[i] === "'" && (code[i + 1] === '0' || code[i + 1] === '1')))) {
          const c = advance();
          if (c !== "'") bin += c;
        }
        const suffix = code.slice(i, i + 3).match(/^[uUlL]+/)?.[0] ?? '';
        while (i < code.length && /[lLuU]/.test(code[i])) advance();
        tokens.push({
          type: 'NUMBER',
          value: exact(BigInt('0b' + (bin || '0'))),
          wide: /l/i.test(suffix),
          unsigned: /u/i.test(suffix),
          line: startLine,
          col: startCol,
        });
        continue;
      }

      let numStr = '';
      let isFloat = false;
      while (
        i < code.length &&
        (/\d/.test(code[i]) ||
          (code[i] === '.' && !isFloat) ||
          (code[i] === "'" && /\d/.test(code[i + 1] ?? '')))
      ) {
        if (code[i] === '.') isFloat = true;
        const c = advance();
        if (c !== "'") numStr += c;
      }
      // Scientific notation: e.g. 1e9, 1e18, 2.5e-4, 1E+6
      if (
        (code[i] === 'e' || code[i] === 'E') &&
        (/\d/.test(code[i + 1] ?? '') ||
          ((code[i + 1] === '+' || code[i + 1] === '-') && /\d/.test(code[i + 2] ?? '')))
      ) {
        isFloat = true;
        numStr += advance(); // e/E
        if (code[i] === '+' || code[i] === '-') numStr += advance();
        while (i < code.length && (/\d/.test(code[i]) || (code[i] === "'" && /\d/.test(code[i + 1] ?? '')))) {
          const c = advance();
          if (c !== "'") numStr += c;
        }
      }
      const suffix = code.slice(i, i + 3).match(/^[uUlL]+/)?.[0] ?? '';
      while (i < code.length && /[lLuUfF]/.test(code[i])) advance();
      tokens.push({
        type: 'NUMBER',
        value: isFloat ? Number(numStr) : exact(BigInt(numStr || '0')),
        wide: /l/i.test(suffix),
        unsigned: /u/i.test(suffix),
        isFloat,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Identifier / Keyword
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < code.length && /[a-zA-Z0-9_]/.test(code[i])) {
        ident += advance();
      }
      if (ident === 'std' && code[i] === ':' && code[i + 1] === ':') {
        advance();
        advance();
        continue;
      }
      const expanded = macros.get(ident);
      if (expanded) {
        for (const mt of expanded) {
          tokens.push({ ...mt, line: startLine, col: startCol });
        }
        continue;
      }
      tokens.push({
        type: CPP_KEYWORDS.has(ident) ? 'KEYWORD' : 'IDENT',
        value: ident,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Three-character operators
    const three = code.slice(i, i + 3);
    if (three === '<<=' || three === '>>=') {
      advance();
      advance();
      advance();
      tokens.push({ type: 'OP', value: three, line: startLine, col: startCol });
      continue;
    }

    // Two-character operators
    const two = code.slice(i, i + 2);
    if (
      [
        '<<', '>>', '<=', '>=', '==', '!=', '&&', '||',
        '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
        '++', '--', '::', '->',
      ].includes(two)
    ) {
      advance();
      advance();
      tokens.push({ type: 'OP', value: two, line: startLine, col: startCol });
      continue;
    }

    const single = advance();
    if ('(){}[];:,.'.includes(single)) {
      tokens.push({ type: 'PUNC', value: single, line: startLine, col: startCol });
    } else {
      tokens.push({ type: 'OP', value: single, line: startLine, col: startCol });
    }
  }

  tokens.push({ type: 'EOF', value: '', line, col });
  return tokens;
}
