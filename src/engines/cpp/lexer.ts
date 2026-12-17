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
  'size_t', 'ssize_t', 'streamsize', 'int8_t', 'uint8_t', 'int16_t', 'uint16_t',
  'int32_t', 'int64_t', 'uint32_t', 'uint64_t', 'ptrdiff_t',
  'const', 'constexpr', 'unsigned', 'signed', 'typedef', 'struct', 'class', 'enum',
  'public', 'private', 'protected', 'template', 'typename',
  'static', 'inline', 'explicit', 'operator', 'this', 'sizeof',
  'static_cast', 'dynamic_cast', 'reinterpret_cast', 'const_cast',
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default',
  'return', 'break', 'continue', 'true', 'false', 'using', 'namespace',
  'vector', 'array', 'stack', 'queue', 'deque', 'priority_queue', 'set', 'multiset',
  'map', 'unordered_map', 'unordered_set', 'pair', 'bitset', 'greater',
  'stringstream', 'istringstream', 'ostringstream',
  'random_device', 'mt19937', 'mt19937_64', 'uniform_int_distribution', 'uniform_real_distribution',
]);

export const BASE_TYPE_TOKENS = new Set([
  'int', 'long', 'short', 'double', 'float', 'bool', 'char', 'string', 'void', 'auto',
  'size_t', 'ssize_t', 'streamsize', 'int8_t', 'uint8_t', 'int16_t', 'uint16_t',
  'int32_t', 'int64_t', 'uint32_t', 'uint64_t', 'ptrdiff_t',
  'const', 'constexpr', 'unsigned', 'signed',
  'vector', 'array', 'stack', 'queue', 'deque', 'priority_queue',
  'set', 'multiset', 'map', 'unordered_map', 'unordered_set', 'pair', 'bitset',
  'stringstream', 'istringstream', 'ostringstream',
  'random_device', 'mt19937', 'mt19937_64', 'uniform_int_distribution', 'uniform_real_distribution',
]);

interface FnMacroDef {
  params: string[];
  body: CppToken[];
}

function decodeEscape(esc: string): string {
  switch (esc) {
    case 'n': return '\n';
    case 't': return '\t';
    case 'r': return '\r';
    case '0': return '\0';
    case '\\': return '\\';
    case "'": return "'";
    case '"': return '"';
    default: return esc;
  }
}

function lexRawFragment(code: string, initialLine = 1): CppToken[] {
  const tokens: CppToken[] = [];
  let i = 0;
  let line = initialLine;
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

    if (ch === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') advance();
      continue;
    }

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

    if (ch === '"') {
      advance();
      let str = '';
      while (i < code.length && code[i] !== '"') {
        if (code[i] === '\\' && i + 1 < code.length) {
          advance();
          str += decodeEscape(advance());
        } else {
          str += advance();
        }
      }
      if (code[i] === '"') advance();
      tokens.push({ type: 'STRING', value: str, line: startLine, col: startCol });
      continue;
    }

    if (ch === "'") {
      advance();
      let c = '';
      if (code[i] === '\\' && i + 1 < code.length) {
        advance();
        c = decodeEscape(advance());
      } else if (i < code.length) {
        c = advance();
      }
      if (code[i] === "'") advance();
      tokens.push({ type: 'CHAR', value: c, line: startLine, col: startCol });
      continue;
    }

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
      if (
        (code[i] === 'e' || code[i] === 'E') &&
        (/\d/.test(code[i + 1] ?? '') ||
          ((code[i + 1] === '+' || code[i + 1] === '-') && /\d/.test(code[i + 2] ?? '')))
      ) {
        isFloat = true;
        numStr += advance();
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
      tokens.push({
        type: CPP_KEYWORDS.has(ident) ? 'KEYWORD' : 'IDENT',
        value: ident,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    const three = code.slice(i, i + 3);
    if (three === '<<=' || three === '>>=') {
      advance();
      advance();
      advance();
      tokens.push({ type: 'OP', value: three, line: startLine, col: startCol });
      continue;
    }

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
  return tokens;
}

export function tokenizeCpp(code: string): CppToken[] {
  const MAX_EXPANDED_TOKENS = 120_000;
  const MAX_MACRO_DEPTH = 8;

  const objectMacros = new Map<string, CppToken[]>();
  const fnMacros = new Map<string, FnMacroDef>();
  const rawTokens: CppToken[] = [];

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

  const readLogicalLine = (): string => {
    let acc = '';
    while (i < code.length && code[i] !== '\n') {
      if (code[i] === '\\' && code[i + 1] === '\r' && code[i + 2] === '\n') {
        advance(); advance(); advance();
        acc += ' ';
        continue;
      }
      if (code[i] === '\\' && code[i + 1] === '\n') {
        advance(); advance();
        acc += ' ';
        continue;
      }
      acc += advance();
    }
    return acc;
  };

  const expandSlice = (
    input: CppToken[],
    disabled: Set<string>,
    depth: number,
    invokeLine: number,
    invokeCol: number,
    out: CppToken[]
  ): void => {
    if (depth > MAX_MACRO_DEPTH) {
      throw { line: invokeLine, column: invokeCol, message: 'Macro expansion depth limit exceeded' };
    }
    let idx = 0;
    while (idx < input.length) {
      if (out.length >= MAX_EXPANDED_TOKENS) {
        throw { line: invokeLine, column: invokeCol, message: 'Macro expansion token limit exceeded' };
      }
      const tok = input[idx];
      if ((tok.type === 'IDENT' || tok.type === 'KEYWORD') && typeof tok.value === 'string') {
        const name = tok.value;
        if (!disabled.has(name)) {
          const fnDef = fnMacros.get(name);
          if (fnDef && input[idx + 1]?.type === 'PUNC' && input[idx + 1]?.value === '(') {
            let cur = idx + 2;
            let pDepth = 1;
            let bDepth = 0;
            let sDepth = 0;
            const args: CppToken[][] = [];
            let currentArg: CppToken[] = [];
            let closed = false;
            while (cur < input.length) {
              const atok = input[cur];
              if (atok.type === 'PUNC' && atok.value === '(') {
                pDepth++;
                currentArg.push(atok);
              } else if (atok.type === 'PUNC' && atok.value === ')') {
                pDepth--;
                if (pDepth === 0) {
                  if (currentArg.length > 0 || args.length > 0) args.push(currentArg);
                  closed = true;
                  cur++;
                  break;
                }
                currentArg.push(atok);
              } else if (atok.type === 'PUNC' && atok.value === '{') {
                bDepth++;
                currentArg.push(atok);
              } else if (atok.type === 'PUNC' && atok.value === '}') {
                if (bDepth > 0) bDepth--;
                currentArg.push(atok);
              } else if (atok.type === 'PUNC' && atok.value === '[') {
                sDepth++;
                currentArg.push(atok);
              } else if (atok.type === 'PUNC' && atok.value === ']') {
                if (sDepth > 0) sDepth--;
                currentArg.push(atok);
              } else if (
                atok.type === 'PUNC' &&
                atok.value === ',' &&
                pDepth === 1 &&
                bDepth === 0 &&
                sDepth === 0
              ) {
                args.push(currentArg);
                currentArg = [];
              } else {
                currentArg.push(atok);
              }
              cur++;
            }
            if (closed && (args.length === fnDef.params.length || (fnDef.params.length === 0 && args.length === 0))) {
              const expandedArgs = args.map((argToks) => {
                const res: CppToken[] = [];
                expandSlice(argToks, disabled, depth + 1, tok.line, tok.col, res);
                return res;
              });
              const paramMap = new Map<string, CppToken[]>();
              fnDef.params.forEach((p, pIdx) => {
                paramMap.set(p, expandedArgs[pIdx] ?? []);
              });
              const substituted: CppToken[] = [];
              for (const bt of fnDef.body) {
                if ((bt.type === 'IDENT' || bt.type === 'KEYWORD') && typeof bt.value === 'string') {
                  const rep = paramMap.get(bt.value);
                  if (rep) {
                    for (const rt of rep) {
                      substituted.push({ ...rt, line: tok.line, col: tok.col });
                    }
                    continue;
                  }
                }
                substituted.push({ ...bt, line: tok.line, col: tok.col });
              }
              const nextDisabled = new Set(disabled);
              nextDisabled.add(name);
              expandSlice(substituted, nextDisabled, depth + 1, tok.line, tok.col, out);
              idx = cur;
              continue;
            }
          }

          const objBody = objectMacros.get(name);
          if (objBody) {
            const stamped = objBody.map((bt) => ({ ...bt, line: tok.line, col: tok.col }));
            const nextDisabled = new Set(disabled);
            nextDisabled.add(name);
            expandSlice(stamped, nextDisabled, depth + 1, tok.line, tok.col, out);
            idx++;
            continue;
          }
        }
      }
      out.push(tok);
      idx++;
    }
  };

  const flushRawThroughMacros = () => {
    if (rawTokens.length === 0) return;
    // Defer flush only if a trailing function-like macro invocation might span across a chunk;
    // since directives flush before redefining, flushing at directives / EOF works cleanly.
  };

  // Segment-aware pass: record directives in source order while lexing code segments cleanly
  // so macro definitions apply strictly to code following them and can span multi-line calls.
  const segments: Array<
    | { kind: 'tokens'; tokens: CppToken[] }
    | { kind: 'define_obj'; name: string; body: CppToken[] }
    | { kind: 'define_fn'; name: string; def: FnMacroDef }
    | { kind: 'undef'; name: string }
  > = [];
  let textBufStart = 0;
  let textBufLine = 1;

  while (i < code.length) {
    const ch = code[i];
    if (ch === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') advance();
      continue;
    }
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
    if (ch === '"') {
      advance();
      while (i < code.length && code[i] !== '"') {
        if (code[i] === '\\' && i + 1 < code.length) advance();
        advance();
      }
      if (code[i] === '"') advance();
      continue;
    }
    if (ch === "'") {
      advance();
      if (code[i] === '\\' && i + 1 < code.length) advance();
      if (i < code.length) advance();
      if (code[i] === "'") advance();
      continue;
    }

    if (ch === '#') {
      const segSlice = code.slice(textBufStart, i);
      if (segSlice.length > 0) {
        segments.push({ kind: 'tokens', tokens: lexRawFragment(segSlice, textBufLine) });
      }
      const dirLine = line;
      advance();
      while (i < code.length && (code[i] === ' ' || code[i] === '\t')) advance();
      let dirWord = '';
      while (i < code.length && /[a-zA-Z_]/.test(code[i])) dirWord += advance();

      if (dirWord === 'define') {
        while (i < code.length && (code[i] === ' ' || code[i] === '\t')) advance();
        let macroName = '';
        while (i < code.length && /[a-zA-Z0-9_]/.test(code[i])) macroName += advance();
        if (macroName && code[i] === '(') {
          advance();
          const params: string[] = [];
          let curParam = '';
          let validParams = true;
          while (i < code.length && code[i] !== ')' && code[i] !== '\n') {
            const pc = advance();
            if (pc === ',') {
              const trimmed = curParam.trim();
              if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)) validParams = false;
              params.push(trimmed);
              curParam = '';
            } else {
              curParam += pc;
            }
          }
          if (code[i] === ')') {
            advance();
            if (curParam.trim()) {
              const trimmed = curParam.trim();
              if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)) validParams = false;
              params.push(trimmed);
            }
            const rest = readLogicalLine();
            if (validParams && rest.length <= 512) {
              const bodyTokens = lexRawFragment(rest, dirLine);
              segments.push({ kind: 'define_fn', name: macroName, def: { params, body: bodyTokens } });
            }
          } else {
            readLogicalLine();
          }
        } else if (macroName) {
          const rest = readLogicalLine();
          if (rest.trim().length > 0 && rest.length <= 512) {
            const bodyTokens = lexRawFragment(rest, dirLine);
            if (bodyTokens.length > 0) {
              segments.push({ kind: 'define_obj', name: macroName, body: bodyTokens });
            }
          }
        } else {
          readLogicalLine();
        }
      } else if (dirWord === 'undef') {
        while (i < code.length && (code[i] === ' ' || code[i] === '\t')) advance();
        let macroName = '';
        while (i < code.length && /[a-zA-Z0-9_]/.test(code[i])) macroName += advance();
        readLogicalLine();
        if (macroName) segments.push({ kind: 'undef', name: macroName });
      } else {
        readLogicalLine();
      }
      textBufStart = i;
      textBufLine = line;
      continue;
    }

    advance();
  }

  if (textBufStart < code.length) {
    segments.push({ kind: 'tokens', tokens: lexRawFragment(code.slice(textBufStart), textBufLine) });
  }
  void flushRawThroughMacros;

  const outTokens: CppToken[] = [];
  for (const seg of segments) {
    if (seg.kind === 'define_obj') {
      fnMacros.delete(seg.name);
      objectMacros.set(seg.name, seg.body);
    } else if (seg.kind === 'define_fn') {
      objectMacros.delete(seg.name);
      fnMacros.set(seg.name, seg.def);
    } else if (seg.kind === 'undef') {
      objectMacros.delete(seg.name);
      fnMacros.delete(seg.name);
    } else {
      expandSlice(seg.tokens, new Set<string>(), 0, seg.tokens[0]?.line ?? 1, seg.tokens[0]?.col ?? 1, outTokens);
    }
  }
  void rawTokens;

  outTokens.push({ type: 'EOF', value: '', line, col });
  return outTokens;
}
