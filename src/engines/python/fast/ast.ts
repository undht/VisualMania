export type AugOp =
  | '+='
  | '-='
  | '*='
  | '/='
  | '//='
  | '%='
  | '**='
  | '&='
  | '|='
  | '^='
  | '<<='
  | '>>='
  | '@=';

export type BinOp =
  | '+'
  | '-'
  | '*'
  | '/'
  | '//'
  | '%'
  | '**'
  | '<<'
  | '>>'
  | '&'
  | '|'
  | '^'
  | '@';

export type UnaryOp = '+' | '-' | '~' | 'not';

export type CmpOp =
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'in'
  | 'not in'
  | 'is'
  | 'is not';

export interface Param {
  name: string;
  defaultVal?: Expr;
  isStar?: boolean;
  isKwStar?: boolean;
}

export interface ImportAlias {
  name: string;
  asName: string | null;
}

export interface ExceptHandler {
  type: Expr | null;
  name: string | null;
  body: Stmt[];
  line: number;
}

export interface WithItem {
  contextExpr: Expr;
  optionalVar: Expr | null;
}

export interface CompClause {
  target: Expr;
  iter: Expr;
  ifs: Expr[];
}

export type FStringPart =
  | { kind: 'text'; value: string }
  | {
      kind: 'fmt';
      expr: Expr;
      conversion?: 'r' | 's' | 'a';
      formatSpec?: string;
      debugPrefix?: string;
    };

export type CallArg =
  | { kind: 'pos'; value: Expr }
  | { kind: 'star'; value: Expr }
  | { kind: 'kw'; name: string; value: Expr }
  | { kind: 'kwstar'; value: Expr };

export interface DictEntry {
  /** `null` represents `**mapping` unpacking inside a dict literal. */
  key: Expr | null;
  value: Expr;
}

export interface ModuleNode {
  kind: 'Module';
  body: Stmt[];
}

export type Stmt =
  | { kind: 'ExprStmt'; value: Expr; line: number; endLine: number }
  | { kind: 'AssignStmt'; targets: Expr[]; value: Expr; line: number; endLine: number }
  | { kind: 'AugAssignStmt'; target: Expr; op: AugOp; value: Expr; line: number; endLine: number }
  | { kind: 'AnnAssignStmt'; target: Expr; value: Expr | null; line: number; endLine: number }
  | { kind: 'ReturnStmt'; value: Expr | null; line: number; endLine: number }
  | { kind: 'DeleteStmt'; targets: Expr[]; line: number; endLine: number }
  | { kind: 'PassStmt'; line: number; endLine: number }
  | { kind: 'BreakStmt'; line: number; endLine: number }
  | { kind: 'ContinueStmt'; line: number; endLine: number }
  | { kind: 'GlobalStmt'; names: string[]; line: number; endLine: number }
  | { kind: 'NonlocalStmt'; names: string[]; line: number; endLine: number }
  | { kind: 'AssertStmt'; test: Expr; msg: Expr | null; line: number; endLine: number }
  | { kind: 'RaiseStmt'; exc: Expr | null; cause: Expr | null; line: number; endLine: number }
  | { kind: 'ImportStmt'; names: ImportAlias[]; line: number; endLine: number }
  | { kind: 'ImportFromStmt'; module: string; names: ImportAlias[]; line: number; endLine: number }
  | { kind: 'IfStmt'; test: Expr; body: Stmt[]; orelse: Stmt[]; line: number; endLine: number }
  | { kind: 'WhileStmt'; test: Expr; body: Stmt[]; orelse: Stmt[]; line: number; endLine: number }
  | {
      kind: 'ForStmt';
      target: Expr;
      iter: Expr;
      body: Stmt[];
      orelse: Stmt[];
      line: number;
      endLine: number;
    }
  | { kind: 'WithStmt'; items: WithItem[]; body: Stmt[]; line: number; endLine: number }
  | {
      kind: 'TryStmt';
      body: Stmt[];
      handlers: ExceptHandler[];
      orelse: Stmt[];
      finalbody: Stmt[];
      line: number;
      endLine: number;
    }
  | {
      kind: 'FunctionDefStmt';
      name: string;
      params: Param[];
      body: Stmt[];
      decorators: Expr[];
      isGenerator: boolean;
      line: number;
      endLine: number;
    }
  | {
      kind: 'ClassDefStmt';
      name: string;
      bases: Expr[];
      body: Stmt[];
      decorators: Expr[];
      line: number;
      endLine: number;
    };

export type Expr =
  | { kind: 'IntLit'; value: bigint; line: number; endLine: number }
  | { kind: 'FloatLit'; value: number; line: number; endLine: number }
  | { kind: 'StrLit'; value: string; line: number; endLine: number }
  | { kind: 'BoolLit'; value: boolean; line: number; endLine: number }
  | { kind: 'NoneLit'; line: number; endLine: number }
  | { kind: 'EllipsisLit'; line: number; endLine: number }
  | { kind: 'NameExpr'; id: string; line: number; endLine: number }
  | { kind: 'JoinedStrExpr'; parts: FStringPart[]; line: number; endLine: number }
  | { kind: 'UnaryExpr'; op: UnaryOp; operand: Expr; line: number; endLine: number }
  | { kind: 'BinaryExpr'; op: BinOp; left: Expr; right: Expr; line: number; endLine: number }
  | { kind: 'BoolOpExpr'; op: 'and' | 'or'; values: Expr[]; line: number; endLine: number }
  | {
      kind: 'CompareExpr';
      left: Expr;
      ops: CmpOp[];
      comparators: Expr[];
      line: number;
      endLine: number;
    }
  | { kind: 'IfExpExpr'; test: Expr; body: Expr; orelse: Expr; line: number; endLine: number }
  | { kind: 'NamedExpr'; target: string; value: Expr; line: number; endLine: number }
  | { kind: 'LambdaExpr'; params: Param[]; body: Expr; line: number; endLine: number }
  | { kind: 'CallExpr'; func: Expr; args: CallArg[]; line: number; endLine: number }
  | { kind: 'AttrExpr'; value: Expr; attr: string; line: number; endLine: number }
  | { kind: 'SubscriptExpr'; value: Expr; slice: Expr; line: number; endLine: number }
  | {
      kind: 'SliceExpr';
      lower: Expr | null;
      upper: Expr | null;
      step: Expr | null;
      line: number;
      endLine: number;
    }
  | { kind: 'ListExpr'; elts: Expr[]; line: number; endLine: number }
  | { kind: 'TupleExpr'; elts: Expr[]; line: number; endLine: number }
  | { kind: 'SetExpr'; elts: Expr[]; line: number; endLine: number }
  | { kind: 'DictExpr'; entries: DictEntry[]; line: number; endLine: number }
  | { kind: 'StarredExpr'; value: Expr; line: number; endLine: number }
  | { kind: 'ListCompExpr'; elt: Expr; clauses: CompClause[]; line: number; endLine: number }
  | { kind: 'SetCompExpr'; elt: Expr; clauses: CompClause[]; line: number; endLine: number }
  | { kind: 'GenExpExpr'; elt: Expr; clauses: CompClause[]; line: number; endLine: number }
  | {
      kind: 'DictCompExpr';
      key: Expr;
      value: Expr;
      clauses: CompClause[];
      line: number;
      endLine: number;
    }
  | { kind: 'YieldExpr'; value: Expr | null; line: number; endLine: number };
