import type {
  BlockStmt,
  CppProgramAst,
  DeclaratorItem,
  EnumDecl,
  ExprNode,
  FunctionDecl,
  FunctionProto,
  InitListExpr,
  ParamDecl,
  StmtNode,
  StructDecl,
  StructFieldDecl,
  StructMethodDecl,
  SwitchStmt,
  TypeSpec,
  VarDeclStmt,
} from './ast';
import { BASE_TYPE_TOKENS, type CppToken } from './lexer';

export class CppParser {
  private readonly tokens: CppToken[];
  private pos = 0;
  private readonly typeAliases = new Map<string, TypeSpec>();
  private readonly structTypes = new Map<string, StructFieldDecl[]>();
  private readonly localStructs: StructDecl[] = [];

  constructor(tokens: CppToken[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): CppToken {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private consume(expectedValue: string | null = null): CppToken {
    const tok = this.peek();
    if (expectedValue !== null && tok.value !== expectedValue) {
      throw {
        line: tok.line,
        column: tok.col,
        message: `Expected '${expectedValue}' but found '${String(tok.value) || 'EOF'}'`,
      };
    }
    this.pos++;
    return tok;
  }

  private match(val: string): boolean {
    if (this.peek().value === val) {
      this.pos++;
      return true;
    }
    return false;
  }

  private consumeClosingAngle(): void {
    const tok = this.peek();
    if (tok.value === '>') {
      this.pos++;
      return;
    }
    if (tok.value === '>>') {
      this.tokens.splice(this.pos, 1, { ...tok, value: '>' }, { ...tok, value: '>' });
      this.pos++;
      return;
    }
    throw {
      line: tok.line,
      column: tok.col,
      message: `Expected '>' in template type but found '${String(tok.value)}'`,
    };
  }

  private isTypeStart(offset = 0): boolean {
    const tok = this.peek(offset);
    if (tok.type !== 'KEYWORD' && tok.type !== 'IDENT') return false;
    const val = String(tok.value);
    if (
      BASE_TYPE_TOKENS.has(val) ||
      this.typeAliases.has(val) ||
      this.structTypes.has(val)
    ) {
      return true;
    }
    // Qualified nested struct name: Outer::Inner
    if (this.peek(offset + 1).value === '::') {
      const qual = `${val}::${String(this.peek(offset + 2).value)}`;
      return this.structTypes.has(qual) || this.typeAliases.has(qual);
    }
    return false;
  }

  private formatType(base: string, args: TypeSpec[], sizeArg?: number): string {
    if (sizeArg !== undefined) return `${base}<${sizeArg}>`;
    if (!args || args.length === 0) return base;
    return `${base}<${args.map((a) => a.cppType).join(', ')}>`;
  }

  private parseType(): TypeSpec {
    let isConst = false;
    let sign = '';
    while (['const', 'constexpr', 'inline', 'unsigned', 'signed'].includes(String(this.peek().value))) {
      if (this.peek().value === 'const' || this.peek().value === 'constexpr') isConst = true;
      else if (this.peek().value === 'unsigned' || this.peek().value === 'signed') sign = String(this.peek().value);
      this.pos++;
    }

    const nextStr = String(this.peek().value);
    const nextIsAlias = this.typeAliases.has(nextStr);
    const implicitInt =
      Boolean(sign) &&
      !['int', 'long', 'short', 'char'].includes(nextStr) &&
      !nextIsAlias;
    let baseName = implicitInt ? 'int' : String(this.consume().value);

    // Qualified nested type e.g. Outer::Inner
    while (this.peek().value === '::') {
      this.consume('::');
      baseName = `${baseName}::${String(this.consume().value)}`;
    }

    if (this.typeAliases.has(baseName)) {
      const aliased = this.typeAliases.get(baseName)!;
      let resolvedBase = aliased.base;
      let resolvedCpp = aliased.cppType;
      if (sign === 'unsigned' && !resolvedBase.startsWith('unsigned ')) {
        resolvedBase = `unsigned ${resolvedBase}`;
        resolvedCpp = resolvedBase;
      }
      while (this.match('const')) isConst = true;
      let isRef = false;
      if (this.peek().value === '&' || this.peek().value === '&&') {
        this.pos++;
        isRef = true;
      }
      return {
        ...aliased,
        base: resolvedBase,
        cppType: resolvedCpp,
        isRef,
        isConst: isConst || aliased.isConst,
      };
    }

    let base = baseName;
    if (base === 'long' && this.peek().value === 'long') {
      this.pos++;
      base = 'long long';
      if (this.peek().value === 'int') this.pos++;
    } else if (base === 'long' && this.peek().value === 'double') {
      this.pos++;
      base = 'double';
    } else if (base === 'long' && this.peek().value === 'int') {
      this.pos++;
    } else if (base === 'short' && this.peek().value === 'int') {
      this.pos++;
    }

    if (sign === 'unsigned' && base !== 'char') base = 'unsigned ' + base;

    const args: TypeSpec[] = [];
    let sizeArg: number | undefined;
    if (this.peek().value === '<') {
      this.consume('<');
      while (this.peek().value !== '>' && this.peek().value !== '>>' && this.peek().type !== 'EOF') {
        if (this.peek().type === 'NUMBER') {
          sizeArg = Number(this.consume().value);
        } else {
          args.push(this.parseType());
        }
        if (!this.match(',')) break;
      }
      this.consumeClosingAngle();
    }

    // East-const e.g. string const &s
    while (this.match('const')) isConst = true;

    let isRef = false;
    if (this.peek().value === '&' || this.peek().value === '&&') {
      this.pos++;
      isRef = true;
    }

    return {
      base,
      args,
      sizeArg,
      isRef,
      isConst,
      cppType: this.formatType(base, args, sizeArg),
    };
  }

  private parseEnumDecl(): EnumDecl {
    const line = this.peek().line;
    this.consume('enum');
    let isClass = false;
    if (this.peek().value === 'class' || this.peek().value === 'struct') {
      isClass = true;
      this.pos++;
    }
    let name = '';
    if (this.peek().type === 'IDENT') {
      name = String(this.consume().value);
    }
    if (this.match(':')) {
      // Optional underlying type e.g. enum Color : int { ... }
      this.parseType();
    }
    this.consume('{');
    const items: Array<{ name: string; value: ExprNode | null }> = [];
    while (this.peek().value !== '}' && this.peek().type !== 'EOF') {
      const itemName = String(this.consume().value);
      let val: ExprNode | null = null;
      if (this.match('=')) {
        val = this.parseExpression();
      }
      items.push({ name: itemName, value: val });
      if (!this.match(',')) break;
    }
    this.consume('}');
    if (name) {
      this.typeAliases.set(name, {
        base: 'int',
        args: [],
        isRef: false,
        isConst: false,
        cppType: 'int',
      });
    }
    this.match(';');
    return { kind: 'EnumDecl', name, isClass, items, line };
  }

  private parseTemplateHeader(): Array<{ name: string; prev: TypeSpec | undefined }> {
    const saved: Array<{ name: string; prev: TypeSpec | undefined }> = [];
    this.consume('template');
    this.consume('<');
    while (this.peek().value !== '>' && this.peek().value !== '>>' && this.peek().type !== 'EOF') {
      if (this.peek().value === 'typename' || this.peek().value === 'class') {
        this.pos++;
        if (this.peek().type === 'IDENT') {
          const tName = String(this.consume().value);
          saved.push({ name: tName, prev: this.typeAliases.get(tName) });
          this.typeAliases.set(tName, {
            base: 'auto',
            args: [],
            isRef: false,
            isConst: false,
            cppType: 'auto',
          });
        }
        if (this.match('=')) {
          this.parseType();
        }
      } else {
        // Non-type template param e.g. int N
        while (
          this.peek().value !== ',' &&
          this.peek().value !== '>' &&
          this.peek().value !== '>>' &&
          this.peek().type !== 'EOF'
        ) {
          this.pos++;
        }
      }
      if (!this.match(',')) break;
    }
    this.consumeClosingAngle();
    return saved;
  }

  private restoreTemplateParams(saved: Array<{ name: string; prev: TypeSpec | undefined }>): void {
    for (const { name, prev } of saved) {
      if (prev) this.typeAliases.set(name, prev);
      else this.typeAliases.delete(name);
    }
  }

  parseProgram(): CppProgramAst {
    const structs: StructDecl[] = [];
    const enums: EnumDecl[] = [];
    const globals: VarDeclStmt[] = [];
    const functions: Array<FunctionDecl | FunctionProto> = [];
    this.localStructs.length = 0;

    while (this.peek().type !== 'EOF') {
      if (this.peek().value === 'using') {
        this.consume('using');
        if (this.peek().value === 'namespace') {
          while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
          this.match(';');
        } else {
          const aliasName = String(this.consume().value);
          if (this.match('=')) {
            const targetType = this.parseType();
            this.typeAliases.set(aliasName, targetType);
          }
          while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
          this.match(';');
        }
        continue;
      }

      if (this.peek().value === 'typedef') {
        this.consume('typedef');
        const targetType = this.parseType();
        const aliasName = String(this.consume().value);
        this.typeAliases.set(aliasName, targetType);
        this.match(';');
        continue;
      }

      if (this.peek().value === 'enum') {
        enums.push(this.parseEnumDecl());
        continue;
      }

      let templateSaved: Array<{ name: string; prev: TypeSpec | undefined }> | null = null;
      if (this.peek().value === 'template') {
        templateSaved = this.parseTemplateHeader();
      }

      while (['static', 'inline', 'extern'].includes(String(this.peek().value))) {
        this.pos++;
      }

      if (this.peek().value === 'struct' || this.peek().value === 'class') {
        try {
          const sDecl = this.parseStructDecl();
          structs.push(sDecl);
          if (this.peek().value !== ';' && this.peek().type === 'IDENT') {
            const tSpec: TypeSpec = {
              base: sDecl.name,
              args: [],
              isRef: false,
              isConst: false,
              cppType: sDecl.name,
            };
            const firstVar = String(this.consume().value);
            globals.push(this.parseVarDeclRest(tSpec, firstVar, sDecl.line, true));
          } else {
            this.match(';');
          }
        } finally {
          if (templateSaved) this.restoreTemplateParams(templateSaved);
        }
        continue;
      }

      if (this.isTypeStart()) {
        try {
          const startLine = this.peek().line;
          const typeSpec = this.parseType();
          const nameTok = this.consume();
          const name = String(nameTok.value);
          if (this.peek().value === '(' && this.isFunctionDeclarationAhead()) {
            functions.push(this.parseFunctionRest(typeSpec, name, startLine));
          } else {
            const decl = this.parseVarDeclRest(typeSpec, name, startLine);
            globals.push(decl);
          }
        } finally {
          if (templateSaved) this.restoreTemplateParams(templateSaved);
        }
        continue;
      }

      if (templateSaved) this.restoreTemplateParams(templateSaved);
      if (this.match(';')) continue;

      const bad = this.peek();
      throw {
        line: bad.line,
        column: bad.col,
        message: `Unexpected token '${String(bad.value)}' at top level`,
      };
    }

    return { structs: [...structs, ...this.localStructs], enums, globals, functions };
  }

  private parseParamList(): ParamDecl[] {
    this.consume('(');
    const params: ParamDecl[] = [];
    let idx = 0;
    while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
      if (this.peek().value === 'void' && this.peek(1).value === ')') {
        this.consume('void');
        break;
      }
      const pType = this.parseType();
      let pName = `_arg${idx}`;
      if (this.peek().value !== ',' && this.peek().value !== ')' && this.peek().value !== '=') {
        pName = String(this.consume().value);
      }
      let defaultExpr: ExprNode | undefined;
      if (this.match('=')) {
        defaultExpr = this.parseExpression();
      }
      params.push({ typeSpec: pType, name: pName, ...(defaultExpr ? { defaultExpr } : {}) });
      idx++;
      if (!this.match(',')) break;
    }
    this.consume(')');
    return params;
  }

  private parseStructDecl(outerPrefix?: string): StructDecl {
    const line = this.peek().line;
    this.consume(); // 'struct' or 'class'
    const rawName = String(this.consume().value);
    const name = outerPrefix ? `${outerPrefix}::${rawName}` : rawName;
    if (this.peek().value === ';') {
      this.consume(';');
      if (!this.structTypes.has(name)) {
        this.structTypes.set(name, []);
      }
      return { kind: 'StructDecl', name, fields: [], methods: [], line };
    }

    const fields: StructFieldDecl[] = [];
    const methods: StructMethodDecl[] = [];
    // Register early so self-referential method parameters (e.g. const Node &o) recognize the struct type.
    this.structTypes.set(name, fields);
    if (outerPrefix && !this.structTypes.has(rawName)) {
      this.structTypes.set(rawName, fields);
    }

    this.consume('{');
    while (this.peek().value !== '}' && this.peek().type !== 'EOF') {
      if (this.match(';')) continue;

      if (
        ['public', 'private', 'protected'].includes(String(this.peek().value)) &&
        this.peek(1).value === ':'
      ) {
        this.pos += 2;
        continue;
      }

      while (['static', 'inline', 'explicit'].includes(String(this.peek().value))) {
        this.pos++;
      }

      const memberLine = this.peek().line;

      if (this.peek().value === 'using') {
        this.consume('using');
        const aliasName = String(this.consume().value);
        if (this.match('=')) {
          const targetType = this.parseType();
          this.typeAliases.set(aliasName, targetType);
        }
        while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
        this.match(';');
        continue;
      }

      if (this.peek().value === 'typedef') {
        this.consume('typedef');
        const targetType = this.parseType();
        const aliasName = String(this.consume().value);
        this.typeAliases.set(aliasName, targetType);
        this.match(';');
        continue;
      }

      if (this.peek().value === 'struct' || this.peek().value === 'class') {
        const nested = this.parseStructDecl(name);
        this.localStructs.push(nested);
        if (this.peek().value !== ';' && this.peek().type === 'IDENT') {
          const nestedType: TypeSpec = {
            base: nested.name,
            args: [],
            isRef: false,
            isConst: false,
            cppType: nested.name,
          };
          const fName = String(this.consume().value);
          const arraySizes: Array<ExprNode | null> = [];
          while (this.match('[')) {
            const sz = this.peek().value === ']' ? null : this.parseExpression();
            this.consume(']');
            arraySizes.push(sz);
          }
          fields.push({
            typeSpec: nestedType,
            name: fName,
            defaultExpr: null,
            ...(arraySizes.length > 0 ? { arraySizes } : {}),
          });
          while (this.match(',')) {
            const nextField = String(this.consume().value);
            const nextArr: Array<ExprNode | null> = [];
            while (this.match('[')) {
              const sz = this.peek().value === ']' ? null : this.parseExpression();
              this.consume(']');
              nextArr.push(sz);
            }
            fields.push({
              typeSpec: nestedType,
              name: nextField,
              defaultExpr: null,
              ...(nextArr.length > 0 ? { arraySizes: nextArr } : {}),
            });
          }
          this.consume(';');
        } else {
          this.match(';');
        }
        continue;
      }

      // Constructor: Node(...) [: field(expr, ...), ...] { ... }
      if ((String(this.peek().value) === rawName || String(this.peek().value) === name) && this.peek(1).value === '(') {
        this.consume();
        const params = this.parseParamList();
        const ctorInits: Array<{ field: string; args: ExprNode[] }> = [];
        if (this.match(':')) {
          do {
            const fName = String(this.consume().value);
            if (this.match('(')) {
              const args: ExprNode[] = [];
              while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
                args.push(this.parseCallArg());
                if (!this.match(',')) break;
              }
              this.consume(')');
              ctorInits.push({ field: fName, args });
            } else if (this.match('{')) {
              const args: ExprNode[] = [];
              while (this.peek().value !== '}' && this.peek().type !== 'EOF') {
                args.push(this.parseCallArg());
                if (!this.match(',')) break;
              }
              this.consume('}');
              ctorInits.push({ field: fName, args });
            }
          } while (this.match(','));
        }
        const ctorRet: TypeSpec = {
          base: name,
          args: [],
          isRef: false,
          isConst: false,
          cppType: name,
        };
        if (this.match('=')) {
          const spec = String(this.consume().value);
          this.consume(';');
          if (spec === 'default') {
            methods.push({
              name,
              returnType: ctorRet,
              params,
              body: { kind: 'Block', statements: [], line: memberLine, endLine: memberLine },
              isCtor: true,
              ctorInits,
              line: memberLine,
              endLine: memberLine,
            });
          }
          continue;
        }
        if (this.match(';')) continue;
        const body = this.parseBlock();
        methods.push({
          name,
          returnType: ctorRet,
          params,
          body,
          isCtor: true,
          ctorInits,
          line: memberLine,
          endLine: body.endLine,
        });
        continue;
      }

      const fType = this.parseType();

      // Operator overload: bool operator() (...), bool operator<(...) const { ... }
      if (String(this.peek().value) === 'operator') {
        this.consume('operator');
        let opName = 'operator';
        if (this.match('(')) {
          this.consume(')');
          opName = 'operator()';
        } else if (this.match('[')) {
          this.consume(']');
          opName = 'operator[]';
        } else if (this.peek().type === 'OP') {
          opName += String(this.consume().value);
        } else {
          const bad = this.peek();
          throw {
            line: bad.line,
            column: bad.col,
            message: `Unsupported operator overload 'operator${String(bad.value)}'`,
          };
        }
        const params = this.parseParamList();
        const isConst = this.match('const');
        if (this.match(';')) continue;
        if (this.match('=')) {
          this.consume();
          this.consume(';');
          continue;
        }
        const body = this.parseBlock();
        methods.push({
          name: opName,
          returnType: fType,
          params,
          body,
          isConst,
          line: memberLine,
          endLine: body.endLine,
        });
        continue;
      }

      const firstMember = String(this.consume().value);
      if (this.peek().value === '(') {
        const params = this.parseParamList();
        const isConst = this.match('const');
        if (this.match(';')) continue;
        const body = this.parseBlock();
        methods.push({
          name: firstMember,
          returnType: fType,
          params,
          body,
          isConst,
          line: memberLine,
          endLine: body.endLine,
        });
        continue;
      }

      const parseFieldOne = (fieldName: string) => {
        const arraySizes: Array<ExprNode | null> = [];
        while (this.match('[')) {
          const sz = this.peek().value === ']' ? null : this.parseExpression();
          this.consume(']');
          arraySizes.push(sz);
        }
        let defExpr: ExprNode | InitListExpr | null = null;
        if (this.match('=')) {
          defExpr = this.peek().value === '{' ? this.parseInitList() : this.parseExpression();
        } else if (this.peek().value === '{') {
          defExpr = this.parseInitList();
        }
        fields.push({
          typeSpec: fType,
          name: fieldName,
          defaultExpr: defExpr,
          ...(arraySizes.length > 0 ? { arraySizes } : {}),
        });
      };

      parseFieldOne(firstMember);
      while (this.match(',')) {
        const nextField = String(this.consume().value);
        parseFieldOne(nextField);
      }
      this.consume(';');
    }
    this.consume('}');
    if (!outerPrefix) {
      // Top-level or block callers handle optional ';' or trailing declarators.
    }
    return { kind: 'StructDecl', name, fields, methods, line };
  }

  private isFunctionDeclarationAhead(): boolean {
    let idx = this.pos;
    let depth = 0;
    while (idx < this.tokens.length) {
      const val = this.tokens[idx].value;
      if (val === '(') depth++;
      else if (val === ')') {
        depth--;
        if (depth === 0) {
          const nextVal = this.tokens[idx + 1]?.value;
          if (nextVal === '{') return true;
          if (nextVal === ';') {
            const firstInside = this.tokens[this.pos + 1];
            if (!firstInside) return false;
            if (firstInside.value === ')') return true;
            const fVal = String(firstInside.value);
            return (
              BASE_TYPE_TOKENS.has(fVal) ||
              this.typeAliases.has(fVal) ||
              this.structTypes.has(fVal)
            );
          }
          return false;
        }
      }
      idx++;
    }
    return false;
  }

  private parseFunctionRest(
    returnType: TypeSpec,
    name: string,
    line: number
  ): FunctionDecl | FunctionProto {
    const params = this.parseParamList();
    if (this.match(';')) {
      return { kind: 'FunctionProto', name, returnType, params, line };
    }
    const body = this.parseBlock();
    return { kind: 'FunctionDecl', name, returnType, params, body, line, endLine: body.endLine };
  }

  private parseVarDeclRest(
    typeSpec: TypeSpec,
    firstName: string,
    line: number,
    consumeSemicolon = true
  ): VarDeclStmt {
    const declarators: DeclaratorItem[] = [];

    const parseOneDeclarator = (varName: string) => {
      let init: ExprNode | InitListExpr | null = null;
      let ctorArgs: ExprNode[] | null = null;
      const arraySizes: Array<ExprNode | null> = [];

      while (this.match('[')) {
        let dimSize: ExprNode | null = null;
        if (this.peek().value !== ']') dimSize = this.parseExpression();
        this.consume(']');
        arraySizes.push(dimSize);
      }

      if (this.match('=')) {
        init = this.peek().value === '{' ? this.parseInitList() : this.parseExpression();
      } else if (this.peek().value === '(') {
        this.consume('(');
        ctorArgs = [];
        while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
          ctorArgs.push(this.parseExpression());
          if (!this.match(',')) break;
        }
        this.consume(')');
      } else if (this.peek().value === '{') {
        init = this.parseInitList();
      }

      declarators.push({
        name: varName,
        init,
        ctorArgs,
        arraySize: arraySizes[0] ?? null,
        arraySizes: arraySizes.length > 0 ? arraySizes : undefined,
      });
    };

    parseOneDeclarator(firstName);
    while (this.match(',')) {
      const nextName = String(this.consume().value);
      parseOneDeclarator(nextName);
    }

    if (consumeSemicolon) this.consume(';');
    return { kind: 'VarDecl', typeSpec, declarators, line };
  }

  private parseInitList(): InitListExpr {
    const line = this.peek().line;
    this.consume('{');
    const items: ExprNode[] = [];
    while (this.peek().value !== '}' && this.peek().type !== 'EOF') {
      items.push(this.peek().value === '{' ? this.parseInitList() : this.parseExpression());
      if (!this.match(',')) break;
    }
    this.consume('}');
    return { kind: 'InitList', items, line };
  }

  private parseBlock(): BlockStmt {
    const line = this.peek().line;
    this.consume('{');
    const statements: StmtNode[] = [];
    while (this.peek().value !== '}' && this.peek().type !== 'EOF') {
      statements.push(this.parseStatement());
    }
    const endLine = this.peek().line;
    this.consume('}');
    return { kind: 'Block', statements, line, endLine };
  }

  private parseStatement(): StmtNode {
    const tok = this.peek();

    if (tok.value === '{') return this.parseBlock();

    if (tok.value === 'using') {
      this.consume('using');
      if (this.peek().value === 'namespace') {
        while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
      } else {
        const aliasName = String(this.consume().value);
        if (this.match('=')) {
          const targetType = this.parseType();
          this.typeAliases.set(aliasName, targetType);
        }
        while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
      }
      this.match(';');
      return { kind: 'EmptyStmt', line: tok.line };
    }

    if (tok.value === 'typedef') {
      this.consume('typedef');
      const targetType = this.parseType();
      const aliasName = String(this.consume().value);
      this.typeAliases.set(aliasName, targetType);
      this.match(';');
      return { kind: 'EmptyStmt', line: tok.line };
    }

    if (tok.value === 'struct' || tok.value === 'class') {
      const sDecl = this.parseStructDecl();
      this.localStructs.push(sDecl);
      if (this.peek().value !== ';' && this.peek().type === 'IDENT') {
        const tSpec: TypeSpec = {
          base: sDecl.name,
          args: [],
          isRef: false,
          isConst: false,
          cppType: sDecl.name,
        };
        const firstVar = String(this.consume().value);
        return this.parseVarDeclRest(tSpec, firstVar, sDecl.line, true);
      }
      this.match(';');
      return { kind: 'EmptyStmt', line: tok.line };
    }

    // Fast I/O no-ops: ios_base::sync_with_stdio(0); / ios::sync_with_stdio(false); / cin.tie(0);
    if ((tok.value === 'ios_base' || tok.value === 'ios') && this.peek(1).value === '::') {
      while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
      this.match(';');
      return { kind: 'EmptyStmt', line: tok.line, isFastIO: true };
    }
    if (tok.value === 'cin' && this.peek(1).value === '.' && this.peek(2).value === 'tie') {
      while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
      this.match(';');
      return { kind: 'EmptyStmt', line: tok.line, isFastIO: true };
    }
    if (tok.value === 'cout' && this.peek(1).value === '.' && this.peek(2).value === 'flush') {
      while (this.peek().value !== ';' && this.peek().type !== 'EOF') this.pos++;
      this.match(';');
      return { kind: 'EmptyStmt', line: tok.line, isFlush: true };
    }

    if (tok.value === 'if') {
      this.consume('if');
      this.consume('(');
      const cond = this.parseCommaExpression();
      this.consume(')');
      const thenBranch = this.parseStatement();
      let elseBranch: StmtNode | null = null;
      if (this.match('else')) elseBranch = this.parseStatement();
      return { kind: 'IfStmt', cond, thenBranch, elseBranch, line: tok.line };
    }

    if (tok.value === 'while') {
      this.consume('while');
      this.consume('(');
      const cond = this.parseCommaExpression();
      this.consume(')');
      const body = this.parseStatement();
      return { kind: 'WhileStmt', cond, body, line: tok.line };
    }

    if (tok.value === 'do') {
      this.consume('do');
      const body = this.parseStatement();
      this.consume('while');
      this.consume('(');
      const cond = this.parseCommaExpression();
      this.consume(')');
      this.consume(';');
      return { kind: 'DoWhileStmt', body, cond, line: tok.line };
    }

    if (tok.value === 'for') {
      this.consume('for');
      this.consume('(');

      if (this.isRangeForAhead()) {
        const typeSpec = this.parseType();
        if (this.match('[')) {
          const bindings: string[] = [];
          while (this.peek().value !== ']' && this.peek().type !== 'EOF') {
            bindings.push(String(this.consume().value));
            if (!this.match(',')) break;
          }
          this.consume(']');
          this.consume(':');
          const iterable = this.parseExpression();
          this.consume(')');
          const body = this.parseStatement();
          return {
            kind: 'RangeForStmt',
            typeSpec,
            varName: bindings[0] || '_item',
            bindings,
            iterable,
            body,
            line: tok.line,
          };
        }

        const varName = String(this.consume().value);
        this.consume(':');
        const iterable = this.parseExpression();
        this.consume(')');
        const body = this.parseStatement();
        return { kind: 'RangeForStmt', typeSpec, varName, iterable, body, line: tok.line };
      }

      let init: VarDeclStmt | { kind: 'ExprStmt'; expr: ExprNode; line: number } | null = null;
      if (this.peek().value !== ';') {
        if (this.isTypeStart()) {
          const t = this.parseType();
          const n = String(this.consume().value);
          init = this.parseVarDeclRest(t, n, tok.line, false);
        } else {
          init = { kind: 'ExprStmt', expr: this.parseCommaExpression(), line: tok.line };
        }
      }
      this.consume(';');

      let cond: ExprNode | null = null;
      if (this.peek().value !== ';') cond = this.parseCommaExpression();
      this.consume(';');

      let update: ExprNode | null = null;
      if (this.peek().value !== ')') update = this.parseCommaExpression();
      this.consume(')');
      const body = this.parseStatement();
      return { kind: 'ForStmt', init, cond, update, body, line: tok.line };
    }

    if (tok.value === 'return') {
      this.consume('return');
      let value: ExprNode | null = null;
      if (this.peek().value !== ';') value = this.parseCommaExpression();
      this.consume(';');
      return { kind: 'ReturnStmt', value, line: tok.line };
    }

    if (tok.value === 'break') {
      this.consume('break');
      this.consume(';');
      return { kind: 'BreakStmt', line: tok.line };
    }

    if (tok.value === 'continue') {
      this.consume('continue');
      this.consume(';');
      return { kind: 'ContinueStmt', line: tok.line };
    }

    if (tok.value === 'enum') {
      return this.parseEnumDecl();
    }

    if (tok.value === 'switch') {
      this.consume('switch');
      this.consume('(');
      const expr = this.parseCommaExpression();
      this.consume(')');
      this.consume('{');
      const cases: SwitchStmt['cases'] = [];
      while (this.peek().value !== '}' && this.peek().type !== 'EOF') {
        if (this.peek().value === 'case') {
          const cLine = this.peek().line;
          this.consume('case');
          const val = this.parseExpression();
          this.consume(':');
          const body: StmtNode[] = [];
          while (
            this.peek().value !== 'case' &&
            this.peek().value !== 'default' &&
            this.peek().value !== '}' &&
            this.peek().type !== 'EOF'
          ) {
            body.push(this.parseStatement());
          }
          cases.push({ value: val, body, line: cLine });
        } else if (this.peek().value === 'default') {
          const dLine = this.peek().line;
          this.consume('default');
          this.consume(':');
          const body: StmtNode[] = [];
          while (
            this.peek().value !== 'case' &&
            this.peek().value !== 'default' &&
            this.peek().value !== '}' &&
            this.peek().type !== 'EOF'
          ) {
            body.push(this.parseStatement());
          }
          cases.push({ value: null, body, line: dLine });
        } else {
          this.parseStatement();
        }
      }
      this.consume('}');
      return { kind: 'SwitchStmt', expr, cases, line: tok.line };
    }

    if (tok.value === 'static' && this.isTypeStart(1)) {
      this.consume('static');
      const typeSpec = this.parseType();
      const firstName = String(this.consume().value);
      const decl = this.parseVarDeclRest(typeSpec, firstName, tok.line, true);
      decl.isStatic = true;
      return decl;
    }

    if (this.isTypeStart()) {
      const typeSpec = this.parseType();
      if (typeSpec.base === 'auto' && this.match('[')) {
        const bindings: string[] = [];
        while (this.peek().value !== ']' && this.peek().type !== 'EOF') {
          bindings.push(String(this.consume().value));
          if (!this.match(',')) break;
        }
        this.consume(']');
        this.consume('=');
        const init = this.parseExpression();
        this.consume(';');
        return { kind: 'StructuredBindingStmt', bindings, init, line: tok.line };
      }
      const firstName = String(this.consume().value);
      return this.parseVarDeclRest(typeSpec, firstName, tok.line, true);
    }

    if (tok.value === 'cin' && this.peek(1).value === '>>') {
      this.consume('cin');
      const targets: ExprNode[] = [];
      while (this.match('>>')) targets.push(this.parsePostfix());
      this.consume(';');
      return { kind: 'CinStmt', targets, line: tok.line };
    }

    if ((tok.value === 'cout' || tok.value === 'cerr' || tok.value === 'clog') && this.peek(1).value === '<<') {
      const streamName = String(this.consume().value) as 'cout' | 'cerr' | 'clog';
      const items: ExprNode[] = [];
      while (this.match('<<')) items.push(this.parseAdditive());
      this.consume(';');
      return { kind: 'CoutStmt', items, streamName, line: tok.line };
    }

    if (this.match(';')) return { kind: 'EmptyStmt', line: tok.line };

    const expr = this.parseCommaExpression();
    this.consume(';');
    return { kind: 'ExprStmt', expr, line: tok.line };
  }

  private isRangeForAhead(): boolean {
    let idx = this.pos;
    let parenDepth = 0;
    while (idx < this.tokens.length) {
      const val = this.tokens[idx].value;
      if (val === '(') parenDepth++;
      else if (val === ')') {
        if (parenDepth === 0) return false;
        parenDepth--;
      } else if (val === ';' && parenDepth === 0) {
        return false;
      } else if (val === ':' && parenDepth === 0) {
        return true;
      }
      idx++;
    }
    return false;
  }

  private parseCommaExpression(): ExprNode {
    let left = this.parseExpression();
    while (this.peek().type === 'PUNC' && this.match(',')) {
      const right = this.parseExpression();
      left = { kind: 'BinaryExpr', op: ',', left, right, line: left.line };
    }
    return left;
  }

  private parseExpression(): ExprNode {
    return this.parseAssignment();
  }

  private parseAssignment(): ExprNode {
    const left = this.parseTernary();
    const tok = this.peek();
    const op = String(tok.value);
    if (
      tok.type === 'OP' &&
      ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(op)
    ) {
      const line = tok.line;
      this.pos++;
      const right = this.parseAssignment();
      return { kind: 'AssignExpr', op, left, right, line };
    }
    return left;
  }

  private parseTernary(): ExprNode {
    const cond = this.parseLogicalOr();
    if (this.peek().type === 'OP' && this.match('?')) {
      const thenExpr = this.parseCommaExpression();
      this.consume(':');
      const elseExpr = this.parseAssignment();
      return { kind: 'TernaryExpr', cond, thenExpr, elseExpr, line: cond.line };
    }
    return cond;
  }

  private parseLogicalOr(): ExprNode {
    let left = this.parseLogicalAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseLogicalAnd(), line: left.line };
    }
    return left;
  }

  private parseLogicalAnd(): ExprNode {
    let left = this.parseBitwiseOr();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseBitwiseOr(), line: left.line };
    }
    return left;
  }

  private parseBitwiseOr(): ExprNode {
    let left = this.parseBitwiseXor();
    while (this.peek().type === 'OP' && this.peek().value === '|') {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseBitwiseXor(), line: left.line };
    }
    return left;
  }

  private parseBitwiseXor(): ExprNode {
    let left = this.parseBitwiseAnd();
    while (this.peek().type === 'OP' && this.peek().value === '^') {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseBitwiseAnd(), line: left.line };
    }
    return left;
  }

  private parseBitwiseAnd(): ExprNode {
    let left = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&') {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseEquality(), line: left.line };
    }
    return left;
  }

  private parseEquality(): ExprNode {
    let left = this.parseRelational();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseRelational(), line: left.line };
    }
    return left;
  }

  private parseRelational(): ExprNode {
    let left = this.parseShift();
    while (
      this.peek().type === 'OP' &&
      ['<', '<=', '>', '>='].includes(String(this.peek().value))
    ) {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseShift(), line: left.line };
    }
    return left;
  }

  private parseShift(): ExprNode {
    let left = this.parseAdditive();
    if (
      left.kind === 'Ident' &&
      left.name === 'cin' &&
      this.peek().type === 'OP' &&
      this.peek().value === '>>'
    ) {
      const targets: ExprNode[] = [];
      while (this.peek().type === 'OP' && this.match('>>')) {
        targets.push(this.parsePostfix());
      }
      return { kind: 'CinExpr', targets, line: left.line };
    }
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '<<' || this.peek().value === '>>')
    ) {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseAdditive(), line: left.line };
    }
    return left;
  }

  private parseAdditive(): ExprNode {
    let left = this.parseMultiplicative();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseMultiplicative(), line: left.line };
    }
    return left;
  }

  private parseMultiplicative(): ExprNode {
    let left = this.parseUnary();
    while (
      this.peek().type === 'OP' &&
      ['*', '/', '%'].includes(String(this.peek().value))
    ) {
      const op = String(this.consume().value);
      left = { kind: 'BinaryExpr', op, left, right: this.parseUnary(), line: left.line };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const tok = this.peek();
    if (tok.value === '(' && this.isTypeStart(1)) {
      const saved = this.pos;
      try {
        this.pos++;
        const targetType = this.parseType();
        if (this.peek().value === ')') {
          this.pos++;
          const operand = this.parseUnary();
          return { kind: 'TypeCtorExpr', typeSpec: targetType, args: [operand], initList: null, line: tok.line };
        }
      } catch {
        // fall through to normal parenthesized expression
      }
      this.pos = saved;
    }
    if (
      tok.type === 'OP' &&
      ['!', '-', '+', '~', '*', '++', '--'].includes(String(tok.value))
    ) {
      this.pos++;
      const operand = this.parseUnary();
      return { kind: 'UnaryExpr', op: String(tok.value), operand, prefix: true, line: tok.line };
    }
    return this.parsePostfix();
  }

  private parseCallArg(): ExprNode {
    if (this.peek().type === 'PUNC' && this.peek().value === '{') {
      return this.parseInitList();
    }
    return this.parseExpression();
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'PUNC' && tok.value === '[') {
        this.consume('[');
        const index = this.parseExpression();
        this.consume(']');
        expr = { kind: 'IndexExpr', object: expr, index, line: tok.line };
      } else if ((tok.type === 'PUNC' && tok.value === '.') || (tok.type === 'OP' && tok.value === '->')) {
        this.pos++;
        const member = String(this.consume().value);
        if (this.peek().type === 'PUNC' && this.peek().value === '(') {
          this.consume('(');
          const args: ExprNode[] = [];
          while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
            args.push(this.parseCallArg());
            if (!this.match(',')) break;
          }
          this.consume(')');
          expr = { kind: 'MethodCallExpr', object: expr, method: member, args, line: tok.line };
        } else {
          expr = { kind: 'MemberExpr', object: expr, member, line: tok.line };
        }
      } else if (tok.type === 'PUNC' && tok.value === '(' && expr.kind === 'Ident') {
        this.consume('(');
        const args: ExprNode[] = [];
        while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
          args.push(this.parseCallArg());
          if (!this.match(',')) break;
        }
        this.consume(')');
        expr = { kind: 'CallExpr', callee: expr.name, args, line: tok.line };
      } else if (tok.type === 'OP' && (tok.value === '++' || tok.value === '--')) {
        this.pos++;
        expr = { kind: 'UnaryExpr', op: String(tok.value), operand: expr, prefix: false, line: tok.line };
      } else {
        break;
      }
    }
    return expr;
  }

  private parsePrimary(): ExprNode {
    const tok = this.peek();
    if (tok.type === 'NUMBER') {
      this.pos++;
      return {
        kind: 'Literal',
        value: tok.value,
        cppType: tok.isFloat ? 'double' : tok.unsigned
          ? tok.wide || Number(tok.value) > 4294967295 ? 'unsigned long long' : 'unsigned int'
          : tok.wide || Number(tok.value) > 2147483647 ? 'long long' : 'int',
        line: tok.line,
      };
    }
    if (tok.type === 'STRING') {
      this.pos++;
      return { kind: 'Literal', value: String(tok.value), cppType: 'string', line: tok.line };
    }
    if (tok.type === 'CHAR') {
      this.pos++;
      return { kind: 'Literal', value: String(tok.value), cppType: 'char', line: tok.line };
    }
    if (tok.type === 'KEYWORD' && (tok.value === 'true' || tok.value === 'false')) {
      this.pos++;
      return { kind: 'Literal', value: tok.value === 'true', cppType: 'bool', line: tok.line };
    }
    if (tok.value === '{') {
      return this.parseInitList();
    }
    // Lambda expression: [&](const T& a, const T& b) { ... }
    if (tok.value === '[') {
      this.consume('[');
      while (this.peek().value !== ']' && this.peek().type !== 'EOF') this.pos++;
      this.consume(']');
      const params: ParamDecl[] = [];
      if (this.match('(')) {
        while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
          const pType = this.parseType();
          const pName = String(this.consume().value);
          params.push({ typeSpec: pType, name: pName });
          if (!this.match(',')) break;
        }
        this.consume(')');
      }
      if (this.peek().value === '->') {
        this.pos++;
        this.parseType();
      } else if (this.peek().value === '-' && this.peek(1).value === '>') {
        this.pos += 2;
        this.parseType();
      }
      const body = this.parseBlock();
      return { kind: 'LambdaExpr', params, body, line: tok.line };
    }
    // greater<int>() comparator literal
    if (tok.value === 'greater') {
      this.consume('greater');
      if (this.peek().value === '<') {
        this.consume('<');
        while (this.peek().value !== '>' && this.peek().value !== '>>' && this.peek().type !== 'EOF') {
          this.pos++;
        }
        this.consumeClosingAngle();
      }
      if (this.match('(')) this.consume(')');
      return { kind: 'Ident', name: '__greater_cmp__', line: tok.line };
    }
    // C++ named casts: static_cast<T>(expr), reinterpret_cast<T>(expr), etc.
    if (
      tok.type === 'KEYWORD' &&
      ['static_cast', 'dynamic_cast', 'reinterpret_cast', 'const_cast'].includes(String(tok.value)) &&
      this.peek(1).value === '<'
    ) {
      this.pos++;
      this.consume('<');
      const typeSpec = this.parseType();
      this.consumeClosingAngle();
      this.consume('(');
      const operand = this.parseCommaExpression();
      this.consume(')');
      return { kind: 'TypeCtorExpr', typeSpec, args: [operand], initList: null, line: tok.line };
    }
    // sizeof(Type) or sizeof(expr)
    if (tok.type === 'KEYWORD' && tok.value === 'sizeof') {
      this.consume('sizeof');
      if (this.match('(')) {
        if (this.isTypeStart()) {
          const savedPos = this.pos;
          try {
            const targetType = this.parseType();
            if (this.match(')')) {
              return { kind: 'SizeofExpr', targetType, line: tok.line };
            }
          } catch {
            // fall through to expression sizeof
          }
          this.pos = savedPos;
        }
        const targetExpr = this.parseCommaExpression();
        this.consume(')');
        return { kind: 'SizeofExpr', targetExpr, line: tok.line };
      }
      const targetExpr = this.parseUnary();
      return { kind: 'SizeofExpr', targetExpr, line: tok.line };
    }
    // string::npos constant
    if (tok.value === 'string' && this.peek(1).value === '::' && this.peek(2).value === 'npos') {
      this.pos += 3;
      return { kind: 'Literal', value: -1, cppType: 'int', line: tok.line };
    }
    // numeric_limits<T>::max() / min() / lowest()
    if (tok.value === 'numeric_limits' && this.peek(1).value === '<') {
      this.pos++;
      this.consume('<');
      const innerType = this.parseType();
      this.consumeClosingAngle();
      this.consume('::');
      const fn = String(this.consume().value);
      this.consume('(');
      this.consume(')');
      const b = innerType.base;
      if (b === 'double' || b === 'float') {
        const v = fn === 'max' ? Number.MAX_VALUE : fn === 'lowest' ? -Number.MAX_VALUE : Number.MIN_VALUE;
        return { kind: 'Literal', value: v, cppType: b, line: tok.line };
      }
      if (b === 'long long' || b === 'long' || b === 'int64_t' || b === 'streamsize' || b === 'ptrdiff_t') {
        const v = fn === 'max' ? '9223372036854775807' : '-9223372036854775808';
        return { kind: 'Literal', value: v, cppType: 'long long', line: tok.line };
      }
      if (b === 'unsigned long long' || b === 'unsigned long' || b === 'uint64_t' || b === 'size_t') {
        const v = fn === 'max' ? '18446744073709551615' : 0;
        return { kind: 'Literal', value: v, cppType: 'unsigned long long', line: tok.line };
      }
      if (b === 'unsigned int' || b === 'uint32_t') {
        const v = fn === 'max' ? 4294967295 : 0;
        return { kind: 'Literal', value: v, cppType: 'unsigned int', line: tok.line };
      }
      const v = fn === 'max' ? 2147483647 : -2147483648;
      return { kind: 'Literal', value: v, cppType: 'int', line: tok.line };
    }
    // Type constructor expression: vector<int>(m, 0), pair<int, int>(a, b), Node{1, 2}
    if (
      this.isTypeStart() &&
      ['(', '<', '{', '::'].includes(String(this.peek(1).value))
    ) {
      // Check qualified enum member e.g. Color::RED
      if (this.peek(1).value === '::' && this.peek(2).type === 'IDENT' && !['(', '<', '{'].includes(String(this.peek(3).value))) {
        const qName = `${String(this.consume().value)}::${String((this.consume('::'), this.consume().value))}`;
        return { kind: 'Ident', name: qName, line: tok.line };
      }
      const typeSpec = this.parseType();
      let args: ExprNode[] | null = null;
      let initList: InitListExpr | null = null;
      if (this.peek().value === '(') {
        this.consume('(');
        args = [];
        while (this.peek().value !== ')' && this.peek().type !== 'EOF') {
          args.push(this.parseCallArg());
          if (!this.match(',')) break;
        }
        this.consume(')');
      } else if (this.peek().value === '{') {
        initList = this.parseInitList();
      }
      return { kind: 'TypeCtorExpr', typeSpec, args, initList, line: tok.line };
    }
    if (tok.value === '(') {
      this.consume('(');
      const inner = this.parseCommaExpression();
      this.consume(')');
      return inner;
    }
    if (tok.type === 'IDENT' || tok.type === 'KEYWORD') {
      this.pos++;
      let name = String(tok.value);
      while (this.peek().value === '::' && (this.peek(1).type === 'IDENT' || this.peek(1).type === 'KEYWORD')) {
        this.consume('::');
        name += `::${String(this.consume().value)}`;
      }
      return { kind: 'Ident', name, line: tok.line };
    }
    throw {
      line: tok.line,
      column: tok.col,
      message: `Unexpected token '${String(tok.value) || 'EOF'}' in expression`,
    };
  }
}
