import type {
  AugOp,
  BinOp,
  CallArg,
  CmpOp,
  CompClause,
  DictEntry,
  ExceptHandler,
  Expr,
  FStringPart,
  ImportAlias,
  ModuleNode,
  Param,
  Stmt,
  WithItem,
} from './ast';
import { FastPythonFallbackError, PySyntaxError } from './errors';
import { decodeEscapes, tokenize, type Token, type TokType } from './lexer';

const AUG_OPS = new Set<string>([
  '+=',
  '-=',
  '*=',
  '/=',
  '//=',
  '%=',
  '**=',
  '&=',
  '|=',
  '^=',
  '<<=',
  '>>=',
  '@=',
]);

const RESERVED_KEYWORDS = new Set<string>([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
]);

function bodyContainsYield(stmts: readonly Stmt[]): boolean {
  const visitExpr = (e: Expr | null | undefined): boolean => {
    if (!e) return false;
    switch (e.kind) {
      case 'YieldExpr':
        return true;
      case 'LambdaExpr':
        return false;
      case 'UnaryExpr':
        return visitExpr(e.operand);
      case 'BinaryExpr':
        return visitExpr(e.left) || visitExpr(e.right);
      case 'BoolOpExpr':
        return e.values.some(visitExpr);
      case 'CompareExpr':
        return visitExpr(e.left) || e.comparators.some(visitExpr);
      case 'IfExpExpr':
        return visitExpr(e.test) || visitExpr(e.body) || visitExpr(e.orelse);
      case 'NamedExpr':
        return visitExpr(e.value);
      case 'CallExpr':
        return visitExpr(e.func) || e.args.some((a) => visitExpr(a.value));
      case 'AttrExpr':
        return visitExpr(e.value);
      case 'SubscriptExpr':
        return visitExpr(e.value) || visitExpr(e.slice);
      case 'SliceExpr':
        return visitExpr(e.lower) || visitExpr(e.upper) || visitExpr(e.step);
      case 'ListExpr':
      case 'TupleExpr':
      case 'SetExpr':
        return e.elts.some(visitExpr);
      case 'DictExpr':
        return e.entries.some((ent) => visitExpr(ent.key) || visitExpr(ent.value));
      case 'StarredExpr':
        return visitExpr(e.value);
      case 'JoinedStrExpr':
        return e.parts.some((p) => p.kind === 'fmt' && visitExpr(p.expr));
      case 'ListCompExpr':
      case 'SetCompExpr':
      case 'GenExpExpr':
        return visitExpr(e.elt) || e.clauses.some((c) => visitExpr(c.iter) || c.ifs.some(visitExpr));
      case 'DictCompExpr':
        return (
          visitExpr(e.key) ||
          visitExpr(e.value) ||
          e.clauses.some((c) => visitExpr(c.iter) || c.ifs.some(visitExpr))
        );
      default:
        return false;
    }
  };

  for (const s of stmts) {
    switch (s.kind) {
      case 'FunctionDefStmt':
      case 'ClassDefStmt':
        break;
      case 'ExprStmt':
        if (visitExpr(s.value)) return true;
        break;
      case 'AssignStmt':
        if (visitExpr(s.value)) return true;
        break;
      case 'AugAssignStmt':
        if (visitExpr(s.value)) return true;
        break;
      case 'AnnAssignStmt':
        if (visitExpr(s.value)) return true;
        break;
      case 'ReturnStmt':
        if (visitExpr(s.value)) return true;
        break;
      case 'AssertStmt':
        if (visitExpr(s.test) || visitExpr(s.msg)) return true;
        break;
      case 'RaiseStmt':
        if (visitExpr(s.exc) || visitExpr(s.cause)) return true;
        break;
      case 'IfStmt':
        if (visitExpr(s.test) || bodyContainsYield(s.body) || bodyContainsYield(s.orelse)) {
          return true;
        }
        break;
      case 'WhileStmt':
        if (visitExpr(s.test) || bodyContainsYield(s.body) || bodyContainsYield(s.orelse)) {
          return true;
        }
        break;
      case 'ForStmt':
        if (visitExpr(s.iter) || bodyContainsYield(s.body) || bodyContainsYield(s.orelse)) {
          return true;
        }
        break;
      case 'WithStmt':
        if (s.items.some((it) => visitExpr(it.contextExpr)) || bodyContainsYield(s.body)) {
          return true;
        }
        break;
      case 'TryStmt':
        if (
          bodyContainsYield(s.body) ||
          s.handlers.some((h) => bodyContainsYield(h.body)) ||
          bodyContainsYield(s.orelse) ||
          bodyContainsYield(s.finalbody)
        ) {
          return true;
        }
        break;
      default:
        break;
    }
  }
  return false;
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private prev(): Token {
    return this.tokens[Math.max(0, this.pos - 1)];
  }

  private advance(): Token {
    const t = this.peek();
    if (t.type !== 'EOF') this.pos++;
    return t;
  }

  private is(type: TokType, value?: string): boolean {
    const t = this.peek();
    return t.type === type && (value === undefined || t.value === value);
  }

  private isKw(kw: string): boolean {
    return this.is('NAME', kw);
  }

  private isOp(op: string): boolean {
    return this.is('OP', op);
  }

  private matchOp(op: string): boolean {
    if (this.isOp(op)) {
      this.advance();
      return true;
    }
    return false;
  }

  private matchKw(kw: string): boolean {
    if (this.isKw(kw)) {
      this.advance();
      return true;
    }
    return false;
  }

  private expectOp(op: string): Token {
    const t = this.peek();
    if (t.type !== 'OP' || t.value !== op) {
      throw new PySyntaxError(`expected '${op}'`, t.line, t.col);
    }
    return this.advance();
  }

  private expectKw(kw: string): Token {
    const t = this.peek();
    if (t.type !== 'NAME' || t.value !== kw) {
      throw new PySyntaxError(`expected '${kw}'`, t.line, t.col);
    }
    return this.advance();
  }

  private expectIdent(): Token {
    const t = this.peek();
    if (t.type !== 'NAME' || RESERVED_KEYWORDS.has(t.value)) {
      throw new PySyntaxError('invalid syntax', t.line, t.col);
    }
    return this.advance();
  }

  private skipNewlines(): void {
    while (this.is('NEWLINE')) this.advance();
  }

  private looksLikeMatchStmt(): boolean {
    if (!this.isKw('match')) return false;
    const next = this.peek(1);
    if (
      next.type === 'EOF' ||
      next.type === 'NEWLINE' ||
      (next.type === 'OP' &&
        (next.value === '=' ||
          next.value === ':' ||
          next.value === ',' ||
          next.value === ';' ||
          next.value === '.' ||
          next.value === '[' ||
          AUG_OPS.has(next.value)))
    ) {
      return false;
    }
    let idx = 1;
    let depth = 0;
    while (this.pos + idx < this.tokens.length) {
      const tk = this.peek(idx);
      if (tk.type === 'OP') {
        if (tk.value === '(' || tk.value === '[' || tk.value === '{') depth++;
        else if (tk.value === ')' || tk.value === ']' || tk.value === '}') depth = Math.max(0, depth - 1);
        else if (tk.value === ':' && depth === 0) {
          const after = this.peek(idx + 1);
          return after.type === 'NEWLINE' && this.peek(idx + 2).type === 'INDENT';
        }
      } else if (tk.type === 'NEWLINE' || tk.type === 'EOF') {
        return false;
      }
      idx++;
    }
    return false;
  }

  parseModule(): ModuleNode {
    const body: Stmt[] = [];
    this.skipNewlines();
    while (!this.is('EOF')) {
      body.push(...this.parseStmt());
      this.skipNewlines();
    }
    // Syntax restrictions apply even to unreachable suites.
    function validate(stmts: Stmt[], inFunction: boolean, inLoop: boolean) {
      for (const stmt of stmts) {
        if (stmt.kind === 'ReturnStmt' && !inFunction)
          throw new PySyntaxError("'return' outside function", stmt.line, 1);
        if (!inLoop && (stmt.kind === 'BreakStmt' || stmt.kind === 'ContinueStmt'))
          throw new PySyntaxError(stmt.kind === 'BreakStmt' ? "'break' outside loop" : "'continue' not properly in loop", stmt.line, 1);
        if (stmt.kind === 'FunctionDefStmt' || stmt.kind === 'ClassDefStmt') {
          validate(stmt.body, stmt.kind === 'FunctionDefStmt', false);
          continue;
        }
        if ('body' in stmt) validate(stmt.body, inFunction, inLoop || stmt.kind === 'ForStmt' || stmt.kind === 'WhileStmt');
        if ('orelse' in stmt) validate(stmt.orelse, inFunction, inLoop);
        if (stmt.kind === 'TryStmt') {
          for (const handler of stmt.handlers) validate(handler.body, inFunction, inLoop);
          validate(stmt.finalbody, inFunction, inLoop);
        }
      }
    }
    validate(body, false, false);
    return { kind: 'Module', body };
  }

  parseSingleExpr(): Expr {
    const expr = this.parseExpression();
    this.skipNewlines();
    if (!this.is('EOF')) {
      const t = this.peek();
      throw new PySyntaxError('invalid syntax', t.line, t.col);
    }
    return expr;
  }

  private parseStmt(): Stmt[] {
    if (this.isKw('async')) {
      throw new FastPythonFallbackError('async/await syntax');
    }
    if (this.looksLikeMatchStmt()) {
      throw new FastPythonFallbackError('match/case syntax');
    }
    if (this.isOp('@')) return [this.parseDecorated()];
    if (this.isKw('def')) return [this.parseFunctionDef([])];
    if (this.isKw('class')) return [this.parseClassDef([])];
    if (this.isKw('if')) return [this.parseIf()];
    if (this.isKw('while')) return [this.parseWhile()];
    if (this.isKw('for')) return [this.parseFor()];
    if (this.isKw('try')) return [this.parseTry()];
    if (this.isKw('with')) return [this.parseWith()];
    return this.parseSimpleStmts();
  }

  private parseSimpleStmts(): Stmt[] {
    const stmts: Stmt[] = [this.parseSmallStmt()];
    while (this.matchOp(';')) {
      if (this.is('NEWLINE') || this.is('EOF') || this.is('DEDENT')) break;
      stmts.push(this.parseSmallStmt());
    }
    if (this.is('NEWLINE')) this.advance();
    else if (!this.is('EOF') && !this.is('DEDENT')) {
      const t = this.peek();
      throw new PySyntaxError('invalid syntax', t.line, t.col);
    }
    return stmts;
  }

  private parseSmallStmt(): Stmt {
    const start = this.peek();
    if (this.matchKw('pass')) {
      return { kind: 'PassStmt', line: start.line, endLine: start.endLine };
    }
    if (this.matchKw('break')) {
      return { kind: 'BreakStmt', line: start.line, endLine: start.endLine };
    }
    if (this.matchKw('continue')) {
      return { kind: 'ContinueStmt', line: start.line, endLine: start.endLine };
    }
    if (this.matchKw('return')) {
      if (this.is('NEWLINE') || this.isOp(';') || this.is('EOF') || this.is('DEDENT')) {
        return { kind: 'ReturnStmt', value: null, line: start.line, endLine: start.endLine };
      }
      const value = this.parseStarExprList();
      return { kind: 'ReturnStmt', value, line: start.line, endLine: value.endLine };
    }
    if (this.matchKw('del')) {
      const targets = this.parseDeleteTargets();
      return { kind: 'DeleteStmt', targets, line: start.line, endLine: this.prev().endLine };
    }
    if (this.matchKw('global')) {
      const names = [this.expectIdent().value];
      while (this.matchOp(',')) names.push(this.expectIdent().value);
      return { kind: 'GlobalStmt', names, line: start.line, endLine: this.prev().endLine };
    }
    if (this.matchKw('nonlocal')) {
      const names = [this.expectIdent().value];
      while (this.matchOp(',')) names.push(this.expectIdent().value);
      return { kind: 'NonlocalStmt', names, line: start.line, endLine: this.prev().endLine };
    }
    if (this.matchKw('assert')) {
      const test = this.parseExpression();
      const msg = this.matchOp(',') ? this.parseExpression() : null;
      return { kind: 'AssertStmt', test, msg, line: start.line, endLine: this.prev().endLine };
    }
    if (this.matchKw('raise')) {
      if (this.is('NEWLINE') || this.isOp(';') || this.is('EOF') || this.is('DEDENT')) {
        return { kind: 'RaiseStmt', exc: null, cause: null, line: start.line, endLine: start.endLine };
      }
      const exc = this.parseExpression();
      const cause = this.matchKw('from') ? this.parseExpression() : null;
      return { kind: 'RaiseStmt', exc, cause, line: start.line, endLine: this.prev().endLine };
    }
    if (this.matchKw('import')) {
      const names: ImportAlias[] = [];
      do {
        const parts = [this.expectIdent().value];
        while (this.matchOp('.')) parts.push(this.expectIdent().value);
        const asName = this.matchKw('as') ? this.expectIdent().value : null;
        names.push({ name: parts.join('.'), asName });
      } while (this.matchOp(','));
      return { kind: 'ImportStmt', names, line: start.line, endLine: this.prev().endLine };
    }
    if (this.matchKw('from')) {
      if (this.isOp('.') || this.isOp('...')) {
        throw new FastPythonFallbackError('relative import');
      }
      const modParts = [this.expectIdent().value];
      while (this.matchOp('.')) modParts.push(this.expectIdent().value);
      this.expectKw('import');
      if (this.isOp('*')) {
        throw new FastPythonFallbackError('star import');
      }
      const parens = this.matchOp('(');
      const names: ImportAlias[] = [];
      while (!this.is('EOF')) {
        if (parens && this.isOp(')')) break;
        const name = this.expectIdent().value;
        const asName = this.matchKw('as') ? this.expectIdent().value : null;
        names.push({ name, asName });
        if (!this.matchOp(',')) break;
        if (parens && this.isOp(')')) break;
      }
      if (parens) this.expectOp(')');
      if (names.length === 0) {
        throw new PySyntaxError('invalid syntax', start.line, start.col);
      }
      return {
        kind: 'ImportFromStmt',
        module: modParts.join('.'),
        names,
        line: start.line,
        endLine: this.prev().endLine,
      };
    }

    if (this.isKw('yield')) {
      const y = this.parseYieldExpr();
      return { kind: 'ExprStmt', value: y, line: start.line, endLine: y.endLine };
    }

    const first = this.parseStarExprList();

    if (this.matchOp(':')) {
      this.validateSingleTarget(first);
      this.parseExpression();
      const value = this.matchOp('=')
        ? this.isKw('yield')
          ? this.parseYieldExpr()
          : this.parseStarExprList()
        : null;
      return {
        kind: 'AnnAssignStmt',
        target: first,
        value,
        line: start.line,
        endLine: this.prev().endLine,
      };
    }

    if (this.peek().type === 'OP' && AUG_OPS.has(this.peek().value)) {
      const op = this.advance().value as AugOp;
      this.validateSingleTarget(first);
      const value = this.isKw('yield') ? this.parseYieldExpr() : this.parseStarExprList();
      return {
        kind: 'AugAssignStmt',
        target: first,
        op,
        value,
        line: start.line,
        endLine: value.endLine,
      };
    }

    if (this.isOp('=')) {
      const targets: Expr[] = [first];
      let rhs: Expr = first;
      while (this.matchOp('=')) {
        rhs = this.isKw('yield') ? this.parseYieldExpr() : this.parseStarExprList();
        if (this.isOp('=')) {
          targets.push(rhs);
        }
      }
      for (const tgt of targets) this.validateAssignTarget(tgt);
      return {
        kind: 'AssignStmt',
        targets,
        value: rhs,
        line: start.line,
        endLine: rhs.endLine,
      };
    }

    if (first.kind === 'StarredExpr') {
      throw new PySyntaxError("can't use starred expression here", first.line, 1);
    }
    return { kind: 'ExprStmt', value: first, line: start.line, endLine: first.endLine };
  }

  private validateSingleTarget(expr: Expr): void {
    if (expr.kind !== 'NameExpr' && expr.kind !== 'AttrExpr' && expr.kind !== 'SubscriptExpr') {
      throw new PySyntaxError('illegal target for augmented or annotated assignment', expr.line, 1);
    }
  }

  private validateAssignTarget(expr: Expr): void {
    if (expr.kind === 'NameExpr' || expr.kind === 'AttrExpr' || expr.kind === 'SubscriptExpr') {
      return;
    }
    if (expr.kind === 'TupleExpr' || expr.kind === 'ListExpr') {
      let starCount = 0;
      for (const elt of expr.elts) {
        if (elt.kind === 'StarredExpr') {
          starCount++;
          if (starCount > 1) {
            throw new PySyntaxError('multiple starred expressions in assignment', elt.line, 1);
          }
          this.validateAssignTarget(elt.value);
        } else {
          this.validateAssignTarget(elt);
        }
      }
      return;
    }
    throw new PySyntaxError('cannot assign to expression here', expr.line, 1);
  }

  private parseDeleteTargets(): Expr[] {
    const targets: Expr[] = [];
    const first = this.parseTargetAtom();
    targets.push(first);
    while (this.matchOp(',')) {
      if (this.is('NEWLINE') || this.isOp(';') || this.is('EOF') || this.is('DEDENT')) break;
      targets.push(this.parseTargetAtom());
    }
    return targets;
  }

  private parseSuite(): Stmt[] {
    if (this.is('NEWLINE')) {
      this.skipNewlines();
      if (!this.is('INDENT')) {
        const t = this.peek();
        throw new PySyntaxError('expected an indented block', t.line, t.col);
      }
      this.advance();
      const body: Stmt[] = [];
      this.skipNewlines();
      while (!this.is('DEDENT') && !this.is('EOF')) {
        body.push(...this.parseStmt());
        this.skipNewlines();
      }
      if (this.is('DEDENT')) this.advance();
      return body;
    }
    return this.parseSimpleStmts();
  }

  private parseDecorated(): Stmt {
    const decorators: Expr[] = [];
    while (this.matchOp('@')) {
      decorators.push(this.parseExpression());
      if (this.is('NEWLINE')) this.skipNewlines();
    }
    if (this.isKw('async')) throw new FastPythonFallbackError('async def decorator');
    if (this.isKw('def')) return this.parseFunctionDef(decorators);
    if (this.isKw('class')) return this.parseClassDef(decorators);
    const t = this.peek();
    throw new PySyntaxError('expected def or class after decorator', t.line, t.col);
  }

  private parseFunctionDef(decorators: Expr[]): Stmt {
    const start = this.expectKw('def');
    const name = this.expectIdent().value;
    this.expectOp('(');
    const params = this.parseParamList(')');
    this.expectOp(')');
    if (this.matchOp('->')) {
      this.parseExpression();
    }
    this.expectOp(':');
    const body = this.parseSuite();
    const endLine = body.length > 0 ? body[body.length - 1].endLine : start.line;
    return {
      kind: 'FunctionDefStmt',
      name,
      params,
      body,
      decorators,
      isGenerator: bodyContainsYield(body),
      line: start.line,
      endLine,
    };
  }

  private parseParamList(endOp: ')' | ':'): Param[] {
    const params: Param[] = [];
    while (!this.isOp(endOp) && !this.is('EOF')) {
      if (this.matchOp('/')) {
        if (!this.matchOp(',')) break;
        continue;
      }
      if (this.matchOp('**')) {
        const pname = this.expectIdent().value;
        if (endOp === ')' && this.matchOp(':')) this.parseExpression();
        params.push({ name: pname, isKwStar: true });
      } else if (this.matchOp('*')) {
        if (this.isOp(',') || this.isOp(endOp)) {
          if (!this.matchOp(',')) break;
          continue;
        }
        const pname = this.expectIdent().value;
        if (endOp === ')' && this.matchOp(':')) this.parseExpression();
        params.push({ name: pname, isStar: true });
      } else {
        const pname = this.expectIdent().value;
        if (endOp === ')' && this.matchOp(':')) this.parseExpression();
        const defaultVal = this.matchOp('=') ? this.parseExpression() : undefined;
        params.push({ name: pname, defaultVal });
      }
      if (!this.matchOp(',')) break;
    }
    return params;
  }

  private parseClassDef(decorators: Expr[]): Stmt {
    const start = this.expectKw('class');
    const name = this.expectIdent().value;
    const bases: Expr[] = [];
    if (this.matchOp('(')) {
      while (!this.isOp(')') && !this.is('EOF')) {
        if (this.peek().type === 'NAME' && this.peek(1).type === 'OP' && this.peek(1).value === '=') {
          throw new FastPythonFallbackError('class keyword arguments (metaclass)');
        }
        bases.push(this.parseExpression());
        if (!this.matchOp(',')) break;
      }
      this.expectOp(')');
    }
    this.expectOp(':');
    const body = this.parseSuite();
    const endLine = body.length > 0 ? body[body.length - 1].endLine : start.line;
    return {
      kind: 'ClassDefStmt',
      name,
      bases,
      body,
      decorators,
      line: start.line,
      endLine,
    };
  }

  private parseIf(): Stmt {
    const start = this.expectKw('if');
    const test = this.parseExpression();
    this.expectOp(':');
    const body = this.parseSuite();
    let orelse: Stmt[] = [];
    this.skipNewlines();
    if (this.isKw('elif')) {
      orelse = [this.parseElif()];
    } else if (this.matchKw('else')) {
      this.expectOp(':');
      orelse = this.parseSuite();
    }
    const last = orelse[orelse.length - 1] ?? body[body.length - 1];
    return {
      kind: 'IfStmt',
      test,
      body,
      orelse,
      line: start.line,
      endLine: last ? last.endLine : start.line,
    };
  }

  private parseElif(): Stmt {
    const start = this.expectKw('elif');
    const test = this.parseExpression();
    this.expectOp(':');
    const body = this.parseSuite();
    let orelse: Stmt[] = [];
    this.skipNewlines();
    if (this.isKw('elif')) {
      orelse = [this.parseElif()];
    } else if (this.matchKw('else')) {
      this.expectOp(':');
      orelse = this.parseSuite();
    }
    const last = orelse[orelse.length - 1] ?? body[body.length - 1];
    return {
      kind: 'IfStmt',
      test,
      body,
      orelse,
      line: start.line,
      endLine: last ? last.endLine : start.line,
    };
  }

  private parseWhile(): Stmt {
    const start = this.expectKw('while');
    const test = this.parseExpression();
    this.expectOp(':');
    const body = this.parseSuite();
    let orelse: Stmt[] = [];
    this.skipNewlines();
    if (this.matchKw('else')) {
      this.expectOp(':');
      orelse = this.parseSuite();
    }
    const last = orelse[orelse.length - 1] ?? body[body.length - 1];
    return {
      kind: 'WhileStmt',
      test,
      body,
      orelse,
      line: start.line,
      endLine: last ? last.endLine : start.line,
    };
  }

  private parseFor(): Stmt {
    const start = this.expectKw('for');
    const target = this.parseForTarget();
    this.expectKw('in');
    const iter = this.parseStarExprList();
    this.expectOp(':');
    const body = this.parseSuite();
    let orelse: Stmt[] = [];
    this.skipNewlines();
    if (this.matchKw('else')) {
      this.expectOp(':');
      orelse = this.parseSuite();
    }
    const last = orelse[orelse.length - 1] ?? body[body.length - 1];
    return {
      kind: 'ForStmt',
      target,
      iter,
      body,
      orelse,
      line: start.line,
      endLine: last ? last.endLine : start.line,
    };
  }

  private parseForTarget(): Expr {
    const first = this.parseTargetAtom();
    if (!this.isOp(',')) {
      this.validateAssignTarget(first);
      return first;
    }
    const elts: Expr[] = [first];
    while (this.matchOp(',')) {
      if (this.isKw('in') || this.isOp(':') || this.isOp(')') || this.isOp(']')) break;
      elts.push(this.parseTargetAtom());
    }
    const tup: Expr = {
      kind: 'TupleExpr',
      elts,
      line: first.line,
      endLine: elts[elts.length - 1].endLine,
    };
    this.validateAssignTarget(tup);
    return tup;
  }

  private parseTargetAtom(): Expr {
    const start = this.peek();
    if (this.matchOp('*')) {
      const inner = this.parseTargetAtom();
      return { kind: 'StarredExpr', value: inner, line: start.line, endLine: inner.endLine };
    }
    let expr: Expr;
    if (this.matchOp('(')) {
      if (this.matchOp(')')) {
        expr = { kind: 'TupleExpr', elts: [], line: start.line, endLine: this.prev().endLine };
      } else {
        const inner = this.parseForTarget();
        this.expectOp(')');
        expr = inner;
      }
    } else if (this.matchOp('[')) {
      const elts: Expr[] = [];
      while (!this.isOp(']') && !this.is('EOF')) {
        elts.push(this.parseTargetAtom());
        if (!this.matchOp(',')) break;
      }
      const close = this.expectOp(']');
      expr = { kind: 'ListExpr', elts, line: start.line, endLine: close.endLine };
    } else {
      const id = this.expectIdent();
      expr = { kind: 'NameExpr', id: id.value, line: id.line, endLine: id.endLine };
    }

    for (;;) {
      if (this.matchOp('.')) {
        const attr = this.expectIdent();
        expr = { kind: 'AttrExpr', value: expr, attr: attr.value, line: expr.line, endLine: attr.endLine };
      } else if (this.matchOp('[')) {
        const slice = this.parseSubscriptSlice();
        const close = this.expectOp(']');
        expr = { kind: 'SubscriptExpr', value: expr, slice, line: expr.line, endLine: close.endLine };
      } else {
        break;
      }
    }
    return expr;
  }

  private parseTry(): Stmt {
    const start = this.expectKw('try');
    this.expectOp(':');
    const body = this.parseSuite();
    const handlers: ExceptHandler[] = [];
    this.skipNewlines();
    while (this.isKw('except')) {
      const hTok = this.advance();
      if (this.isOp('*')) {
        throw new FastPythonFallbackError('except* exception groups');
      }
      let type: Expr | null = null;
      let name: string | null = null;
      if (!this.isOp(':')) {
        type = this.parseExpression();
        if (this.matchKw('as')) {
          name = this.expectIdent().value;
        }
      }
      this.expectOp(':');
      const hBody = this.parseSuite();
      handlers.push({ type, name, body: hBody, line: hTok.line });
      this.skipNewlines();
    }
    let orelse: Stmt[] = [];
    if (this.matchKw('else')) {
      this.expectOp(':');
      orelse = this.parseSuite();
      this.skipNewlines();
    }
    let finalbody: Stmt[] = [];
    if (this.matchKw('finally')) {
      this.expectOp(':');
      finalbody = this.parseSuite();
    }
    if (handlers.length === 0 && finalbody.length === 0) {
      throw new PySyntaxError('expected except or finally block', start.line, start.col);
    }
    const endLine = this.prev().endLine;
    return {
      kind: 'TryStmt',
      body,
      handlers,
      orelse,
      finalbody,
      line: start.line,
      endLine,
    };
  }

  private parseWith(): Stmt {
    const start = this.expectKw('with');
    const items: WithItem[] = [];
    const parens = this.matchOp('(');
    do {
      if (parens && this.isOp(')')) break;
      const contextExpr = this.parseExpression();
      const optionalVar = this.matchKw('as') ? this.parseTargetAtom() : null;
      if (optionalVar) this.validateAssignTarget(optionalVar);
      items.push({ contextExpr, optionalVar });
    } while (this.matchOp(','));
    if (parens) this.expectOp(')');
    this.expectOp(':');
    const body = this.parseSuite();
    const last = body[body.length - 1];
    return {
      kind: 'WithStmt',
      items,
      body,
      line: start.line,
      endLine: last ? last.endLine : start.line,
    };
  }

  private parseYieldExpr(): Expr {
    const start = this.expectKw('yield');
    if (this.isKw('from')) {
      throw new FastPythonFallbackError('yield from');
    }
    if (
      this.is('NEWLINE') ||
      this.isOp(';') ||
      this.isOp(')') ||
      this.isOp(']') ||
      this.isOp(',') ||
      this.is('EOF') ||
      this.is('DEDENT')
    ) {
      return { kind: 'YieldExpr', value: null, line: start.line, endLine: start.endLine };
    }
    const value = this.parseStarExprList();
    return { kind: 'YieldExpr', value, line: start.line, endLine: value.endLine };
  }

  private parseStarExprList(): Expr {
    const first = this.parseStarOrNamedExpr();
    if (!this.isOp(',')) return first;
    const elts: Expr[] = [first];
    while (this.matchOp(',')) {
      if (
        this.is('NEWLINE') ||
        this.isOp(';') ||
        this.isOp('=') ||
        this.isOp(':') ||
        this.is('EOF') ||
        this.is('DEDENT') ||
        (this.peek().type === 'OP' && AUG_OPS.has(this.peek().value))
      ) {
        break;
      }
      elts.push(this.parseStarOrNamedExpr());
    }
    return {
      kind: 'TupleExpr',
      elts,
      line: first.line,
      endLine: elts[elts.length - 1].endLine,
    };
  }

  private parseStarOrNamedExpr(): Expr {
    if (this.isOp('*')) {
      const star = this.advance();
      const inner = this.parseBitOr();
      return { kind: 'StarredExpr', value: inner, line: star.line, endLine: inner.endLine };
    }
    return this.parseNamedExpr();
  }

  private parseNamedExpr(): Expr {
    if (
      this.peek().type === 'NAME' &&
      !RESERVED_KEYWORDS.has(this.peek().value) &&
      this.peek(1).type === 'OP' &&
      this.peek(1).value === ':='
    ) {
      const id = this.advance();
      this.advance();
      const value = this.parseExpression();
      return { kind: 'NamedExpr', target: id.value, value, line: id.line, endLine: value.endLine };
    }
    return this.parseExpression();
  }

  private parseExpression(): Expr {
    if (this.isKw('lambda')) return this.parseLambda();
    const expr = this.parseOr();
    if (this.matchKw('if')) {
      const test = this.parseOr();
      this.expectKw('else');
      const orelse = this.parseExpression();
      return {
        kind: 'IfExpExpr',
        test,
        body: expr,
        orelse,
        line: expr.line,
        endLine: orelse.endLine,
      };
    }
    return expr;
  }

  private parseLambda(): Expr {
    const start = this.expectKw('lambda');
    const params = this.parseParamList(':');
    this.expectOp(':');
    const body = this.parseExpression();
    return { kind: 'LambdaExpr', params, body, line: start.line, endLine: body.endLine };
  }

  private parseOr(): Expr {
    const first = this.parseAnd();
    if (!this.isKw('or')) return first;
    const values: Expr[] = [first];
    while (this.matchKw('or')) values.push(this.parseAnd());
    return {
      kind: 'BoolOpExpr',
      op: 'or',
      values,
      line: first.line,
      endLine: values[values.length - 1].endLine,
    };
  }

  private parseAnd(): Expr {
    const first = this.parseNot();
    if (!this.isKw('and')) return first;
    const values: Expr[] = [first];
    while (this.matchKw('and')) values.push(this.parseNot());
    return {
      kind: 'BoolOpExpr',
      op: 'and',
      values,
      line: first.line,
      endLine: values[values.length - 1].endLine,
    };
  }

  private parseNot(): Expr {
    if (this.isKw('not')) {
      const start = this.advance();
      const operand = this.parseNot();
      return { kind: 'UnaryExpr', op: 'not', operand, line: start.line, endLine: operand.endLine };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    const left = this.parseBitOr();
    const ops: CmpOp[] = [];
    const comparators: Expr[] = [];
    for (;;) {
      const op = this.matchCompareOp();
      if (!op) break;
      ops.push(op);
      comparators.push(this.parseBitOr());
    }
    if (ops.length === 0) return left;
    return {
      kind: 'CompareExpr',
      left,
      ops,
      comparators,
      line: left.line,
      endLine: comparators[comparators.length - 1].endLine,
    };
  }

  private matchCompareOp(): CmpOp | null {
    const t = this.peek();
    if (t.type === 'OP') {
      if (
        t.value === '==' ||
        t.value === '!=' ||
        t.value === '<' ||
        t.value === '<=' ||
        t.value === '>' ||
        t.value === '>='
      ) {
        this.advance();
        return t.value;
      }
      return null;
    }
    if (t.type === 'NAME') {
      if (t.value === 'in') {
        this.advance();
        return 'in';
      }
      if (t.value === 'not' && this.peek(1).type === 'NAME' && this.peek(1).value === 'in') {
        this.advance();
        this.advance();
        return 'not in';
      }
      if (t.value === 'is') {
        this.advance();
        if (this.matchKw('not')) return 'is not';
        return 'is';
      }
    }
    return null;
  }

  private parseBitOr(): Expr {
    let left = this.parseBitXor();
    while (this.matchOp('|')) {
      const right = this.parseBitXor();
      left = { kind: 'BinaryExpr', op: '|', left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parseBitXor(): Expr {
    let left = this.parseBitAnd();
    while (this.matchOp('^')) {
      const right = this.parseBitAnd();
      left = { kind: 'BinaryExpr', op: '^', left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parseBitAnd(): Expr {
    let left = this.parseShift();
    while (this.matchOp('&')) {
      const right = this.parseShift();
      left = { kind: 'BinaryExpr', op: '&', left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parseShift(): Expr {
    let left = this.parseAdd();
    while (this.isOp('<<') || this.isOp('>>')) {
      const op = this.advance().value as BinOp;
      const right = this.parseAdd();
      left = { kind: 'BinaryExpr', op, left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.isOp('+') || this.isOp('-')) {
      const op = this.advance().value as BinOp;
      const right = this.parseMul();
      left = { kind: 'BinaryExpr', op, left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parseFactor();
    while (
      this.isOp('*') ||
      this.isOp('/') ||
      this.isOp('//') ||
      this.isOp('%') ||
      this.isOp('@')
    ) {
      const op = this.advance().value as BinOp;
      const right = this.parseFactor();
      left = { kind: 'BinaryExpr', op, left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parseFactor(): Expr {
    if (this.isOp('+') || this.isOp('-') || this.isOp('~')) {
      const opTok = this.advance();
      const operand = this.parseFactor();
      return {
        kind: 'UnaryExpr',
        op: opTok.value as '+' | '-' | '~',
        operand,
        line: opTok.line,
        endLine: operand.endLine,
      };
    }
    return this.parsePower();
  }

  private parsePower(): Expr {
    const left = this.parsePrimary();
    if (this.matchOp('**')) {
      const right = this.parseFactor();
      return { kind: 'BinaryExpr', op: '**', left, right, line: left.line, endLine: right.endLine };
    }
    return left;
  }

  private parsePrimary(): Expr {
    if (this.isKw('await')) {
      throw new FastPythonFallbackError('await expression');
    }
    let expr = this.parseAtom();
    for (;;) {
      if (this.matchOp('.')) {
        const attr = this.expectIdent();
        expr = {
          kind: 'AttrExpr',
          value: expr,
          attr: attr.value,
          line: expr.line,
          endLine: attr.endLine,
        };
      } else if (this.matchOp('(')) {
        const args = this.parseCallArgs();
        const close = this.expectOp(')');
        expr = {
          kind: 'CallExpr',
          func: expr,
          args,
          line: expr.line,
          endLine: close.endLine,
        };
      } else if (this.matchOp('[')) {
        const slice = this.parseSubscriptSlice();
        const close = this.expectOp(']');
        expr = {
          kind: 'SubscriptExpr',
          value: expr,
          slice,
          line: expr.line,
          endLine: close.endLine,
        };
      } else {
        break;
      }
    }
    return expr;
  }

  private parseCallArgs(): CallArg[] {
    const args: CallArg[] = [];
    while (!this.isOp(')') && !this.is('EOF')) {
      if (this.matchOp('**')) {
        args.push({ kind: 'kwstar', value: this.parseExpression() });
      } else if (this.matchOp('*')) {
        args.push({ kind: 'star', value: this.parseExpression() });
      } else if (
        this.peek().type === 'NAME' &&
        !RESERVED_KEYWORDS.has(this.peek().value) &&
        this.peek(1).type === 'OP' &&
        this.peek(1).value === '='
      ) {
        const name = this.advance().value;
        this.advance();
        args.push({ kind: 'kw', name, value: this.parseExpression() });
      } else {
        const val = this.parseNamedExpr();
        if (this.isKw('for')) {
          const clauses = this.parseCompClauses();
          const gen: Expr = {
            kind: 'GenExpExpr',
            elt: val,
            clauses,
            line: val.line,
            endLine: this.prev().endLine,
          };
          args.push({ kind: 'pos', value: gen });
          break;
        }
        args.push({ kind: 'pos', value: val });
      }
      if (!this.matchOp(',')) break;
    }
    return args;
  }

  private parseSubscriptSlice(): Expr {
    const items: Expr[] = [this.parseSliceItem()];
    if (!this.isOp(',')) return items[0];
    while (this.matchOp(',')) {
      if (this.isOp(']')) break;
      items.push(this.parseSliceItem());
    }
    return {
      kind: 'TupleExpr',
      elts: items,
      line: items[0].line,
      endLine: items[items.length - 1].endLine,
    };
  }

  private parseSliceItem(): Expr {
    const start = this.peek();
    let lower: Expr | null = null;
    if (!this.isOp(':')) {
      lower = this.parseExpression();
      if (!this.isOp(':')) return lower;
    }
    this.expectOp(':');
    let upper: Expr | null = null;
    if (!this.isOp(':') && !this.isOp(',') && !this.isOp(']')) {
      upper = this.parseExpression();
    }
    let step: Expr | null = null;
    if (this.matchOp(':')) {
      if (!this.isOp(',') && !this.isOp(']')) {
        step = this.parseExpression();
      }
    }
    return {
      kind: 'SliceExpr',
      lower,
      upper,
      step,
      line: start.line,
      endLine: this.prev().endLine,
    };
  }

  private parseAtom(): Expr {
    const t = this.peek();

    if (t.type === 'NUMBER') {
      this.advance();
      return parseNumberToken(t);
    }

    if (t.type === 'STRING') {
      return this.parseStringConcat();
    }

    if (t.type === 'NAME') {
      if (t.value === 'True') {
        this.advance();
        return { kind: 'BoolLit', value: true, line: t.line, endLine: t.endLine };
      }
      if (t.value === 'False') {
        this.advance();
        return { kind: 'BoolLit', value: false, line: t.line, endLine: t.endLine };
      }
      if (t.value === 'None') {
        this.advance();
        return { kind: 'NoneLit', line: t.line, endLine: t.endLine };
      }
      if (!RESERVED_KEYWORDS.has(t.value)) {
        this.advance();
        return { kind: 'NameExpr', id: t.value, line: t.line, endLine: t.endLine };
      }
      throw new PySyntaxError(`invalid syntax near '${t.value}'`, t.line, t.col);
    }

    if (this.matchOp('...')) {
      return { kind: 'EllipsisLit', line: t.line, endLine: t.endLine };
    }

    if (this.matchOp('(')) {
      if (this.matchOp(')')) {
        return { kind: 'TupleExpr', elts: [], line: t.line, endLine: this.prev().endLine };
      }
      if (this.isKw('yield')) {
        const y = this.parseYieldExpr();
        this.expectOp(')');
        return y;
      }
      const first = this.parseStarOrNamedExpr();
      if (this.isKw('for')) {
        const clauses = this.parseCompClauses();
        const close = this.expectOp(')');
        return { kind: 'GenExpExpr', elt: first, clauses, line: t.line, endLine: close.endLine };
      }
      if (this.matchOp(',')) {
        const elts: Expr[] = [first];
        while (!this.isOp(')') && !this.is('EOF')) {
          elts.push(this.parseStarOrNamedExpr());
          if (!this.matchOp(',')) break;
        }
        const close = this.expectOp(')');
        return { kind: 'TupleExpr', elts, line: t.line, endLine: close.endLine };
      }
      this.expectOp(')');
      if (first.kind === 'StarredExpr') {
        throw new PySyntaxError("can't use starred expression here", first.line, 1);
      }
      return first;
    }

    if (this.matchOp('[')) {
      if (this.matchOp(']')) {
        return { kind: 'ListExpr', elts: [], line: t.line, endLine: this.prev().endLine };
      }
      const first = this.parseStarOrNamedExpr();
      if (this.isKw('for')) {
        const clauses = this.parseCompClauses();
        const close = this.expectOp(']');
        return { kind: 'ListCompExpr', elt: first, clauses, line: t.line, endLine: close.endLine };
      }
      const elts: Expr[] = [first];
      while (this.matchOp(',')) {
        if (this.isOp(']')) break;
        elts.push(this.parseStarOrNamedExpr());
      }
      const close = this.expectOp(']');
      return { kind: 'ListExpr', elts, line: t.line, endLine: close.endLine };
    }

    if (this.matchOp('{')) {
      if (this.matchOp('}')) {
        return { kind: 'DictExpr', entries: [], line: t.line, endLine: this.prev().endLine };
      }
      if (this.matchOp('**')) {
        const firstVal = this.parseExpression();
        const entries: DictEntry[] = [{ key: null, value: firstVal }];
        while (this.matchOp(',')) {
          if (this.isOp('}')) break;
          entries.push(this.parseDictEntry());
        }
        const close = this.expectOp('}');
        return { kind: 'DictExpr', entries, line: t.line, endLine: close.endLine };
      }

      const first = this.parseStarOrNamedExpr();
      if (this.matchOp(':')) {
        const firstVal = this.parseExpression();
        if (this.isKw('for')) {
          const clauses = this.parseCompClauses();
          const close = this.expectOp('}');
          return {
            kind: 'DictCompExpr',
            key: first,
            value: firstVal,
            clauses,
            line: t.line,
            endLine: close.endLine,
          };
        }
        const entries: DictEntry[] = [{ key: first, value: firstVal }];
        while (this.matchOp(',')) {
          if (this.isOp('}')) break;
          entries.push(this.parseDictEntry());
        }
        const close = this.expectOp('}');
        return { kind: 'DictExpr', entries, line: t.line, endLine: close.endLine };
      }

      if (this.isKw('for')) {
        const clauses = this.parseCompClauses();
        const close = this.expectOp('}');
        return { kind: 'SetCompExpr', elt: first, clauses, line: t.line, endLine: close.endLine };
      }
      const elts: Expr[] = [first];
      while (this.matchOp(',')) {
        if (this.isOp('}')) break;
        elts.push(this.parseStarOrNamedExpr());
      }
      const close = this.expectOp('}');
      return { kind: 'SetExpr', elts, line: t.line, endLine: close.endLine };
    }

    throw new PySyntaxError(`unexpected token '${t.value || t.type}'`, t.line, t.col);
  }

  private parseDictEntry(): DictEntry {
    if (this.matchOp('**')) {
      return { key: null, value: this.parseExpression() };
    }
    const key = this.parseExpression();
    this.expectOp(':');
    const value = this.parseExpression();
    return { key, value };
  }

  private parseCompClauses(): CompClause[] {
    const clauses: CompClause[] = [];
    while (this.matchKw('for')) {
      const target = this.parseForTarget();
      this.expectKw('in');
      const iter = this.parseOr();
      const ifs: Expr[] = [];
      while (this.matchKw('if')) {
        ifs.push(this.parseOr());
      }
      clauses.push({ target, iter, ifs });
    }
    return clauses;
  }

  private parseStringConcat(): Expr {
    const first = this.advance();
    const pieces: Token[] = [first];
    while (this.is('STRING')) {
      pieces.push(this.advance());
    }
    const last = pieces[pieces.length - 1];
    const hasFString = pieces.some((p) => p.fstring);
    if (!hasFString) {
      return {
        kind: 'StrLit',
        value: pieces.map((p) => p.value).join(''),
        line: first.line,
        endLine: last.endLine,
      };
    }

    const parts: FStringPart[] = [];
    for (const piece of pieces) {
      if (!piece.fstring) {
        if (piece.value) parts.push({ kind: 'text', value: piece.value });
      } else {
        parts.push(...parseFStringBody(piece));
      }
    }
    return { kind: 'JoinedStrExpr', parts, line: first.line, endLine: last.endLine };
  }
}

function parseNumberToken(t: Token): Expr {
  const clean = t.value.replace(/_/g, '');
  if (/^0[xXoObB]/.test(clean)) {
    try {
      return { kind: 'IntLit', value: BigInt(clean), line: t.line, endLine: t.endLine };
    } catch {
      throw new PySyntaxError('invalid numeric literal', t.line, t.col);
    }
  }
  if (clean.includes('.') || clean.includes('e') || clean.includes('E')) {
    const val = Number(clean);
    if (Number.isNaN(val)) throw new PySyntaxError('invalid float literal', t.line, t.col);
    return { kind: 'FloatLit', value: val, line: t.line, endLine: t.endLine };
  }
  if (clean.length > 1 && clean[0] === '0' && !/^0+$/.test(clean)) {
    throw new PySyntaxError(
      'leading zeros in decimal integer literals are not permitted',
      t.line,
      t.col
    );
  }
  return { kind: 'IntLit', value: BigInt(clean), line: t.line, endLine: t.endLine };
}

function parseFStringBody(tok: Token): FStringPart[] {
  const body = tok.value;
  const raw = Boolean(tok.raw);
  const baseLine = tok.bodyLine ?? tok.line;
  const baseCol = tok.bodyCol ?? tok.col;
  const parts: FStringPart[] = [];
  let textBuf = '';

  const flushText = () => {
    if (!textBuf) return;
    const decoded = raw ? textBuf : decodeEscapes(textBuf, baseLine, baseCol);
    parts.push({ kind: 'text', value: decoded });
    textBuf = '';
  };

  let i = 0;
  const n = body.length;
  while (i < n) {
    const ch = body[i];
    if (ch === '{') {
      if (body[i + 1] === '{') {
        textBuf += '{';
        i += 2;
        continue;
      }
      flushText();
      i++;
      const exprStart = i;
      let pDepth = 0;
      let colonIdx = -1;
      let closeIdx = -1;
      while (i < n) {
        const c = body[i];
        if (c === '"' || c === "'") {
          const q = c;
          const triple = body[i + 1] === q && body[i + 2] === q;
          const ql = triple ? 3 : 1;
          i += ql;
          while (i < n) {
            if (body[i] === '\\') {
              i += 2;
              continue;
            }
            if (body[i] === q && (!triple || (body[i + 1] === q && body[i + 2] === q))) {
              i += ql;
              break;
            }
            i++;
          }
          continue;
        }
        if (c === '(' || c === '[' || c === '{') {
          pDepth++;
        } else if (c === ')' || c === ']') {
          pDepth = Math.max(0, pDepth - 1);
        } else if (c === '}') {
          if (pDepth === 0) {
            closeIdx = i;
            break;
          }
          pDepth--;
        } else if (c === ':' && pDepth === 0 && colonIdx === -1 && body[i + 1] !== '=') {
          colonIdx = i;
        }
        i++;
      }
      if (closeIdx === -1) {
        throw new PySyntaxError("f-string: expecting '}'", baseLine, baseCol);
      }

      let exprSlice = colonIdx === -1 ? body.slice(exprStart, closeIdx) : body.slice(exprStart, colonIdx);
      const formatSpec = colonIdx === -1 ? undefined : body.slice(colonIdx + 1, closeIdx);
      if (formatSpec && (formatSpec.includes('{') || formatSpec.includes('}'))) {
        throw new FastPythonFallbackError('dynamic nested format spec in f-string');
      }

      let conversion: 'r' | 's' | 'a' | undefined;
      let debugPrefix: string | undefined;

      const convMatch = exprSlice.match(/^(.*?)!([rsa])\s*$/s);
      if (convMatch && !convMatch[1].endsWith('!')) {
        let bDepth = 0;
        let inQ: string | null = null;
        for (let k = 0; k < convMatch[1].length; k++) {
          const ck = convMatch[1][k];
          if (inQ) {
            if (ck === '\\') k++;
            else if (ck === inQ) inQ = null;
          } else if (ck === '"' || ck === "'") inQ = ck;
          else if (ck === '(' || ck === '[' || ck === '{') bDepth++;
          else if (ck === ')' || ck === ']' || ck === '}') bDepth--;
        }
        if (!inQ && bDepth === 0) {
          exprSlice = convMatch[1];
          conversion = convMatch[2] as 'r' | 's' | 'a';
        }
      }

      const dbgMatch = exprSlice.match(/^(.+?=)(\s*)$/s);
      if (
        dbgMatch &&
        !dbgMatch[1].endsWith('==') &&
        !dbgMatch[1].endsWith('!=') &&
        !dbgMatch[1].endsWith('<=') &&
        !dbgMatch[1].endsWith('>=') &&
        !dbgMatch[1].endsWith(':=')
      ) {
        debugPrefix = exprSlice;
        exprSlice = dbgMatch[1].slice(0, -1);
        if (!conversion && !formatSpec) conversion = 'r';
      }

      const trimmedExpr = exprSlice.trim();
      if (!trimmedExpr) {
        throw new PySyntaxError('f-string: empty expression not allowed', baseLine, baseCol);
      }
      const subTokens = tokenize(trimmedExpr);
      const subExpr = new Parser(subTokens).parseSingleExpr();
      parts.push({
        kind: 'fmt',
        expr: subExpr,
        conversion,
        formatSpec,
        debugPrefix,
      });
      i = closeIdx + 1;
      continue;
    }

    if (ch === '}') {
      if (body[i + 1] === '}') {
        textBuf += '}';
        i += 2;
        continue;
      }
      throw new PySyntaxError("f-string: single '}' is not allowed", baseLine, baseCol);
    }

    textBuf += ch;
    i++;
  }
  flushText();
  return parts;
}

export function parsePython(sourceCode: string): ModuleNode {
  const tokens = tokenize(sourceCode);
  return new Parser(tokens).parseModule();
}
