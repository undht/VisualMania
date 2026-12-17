export interface TypeSpec {
  base: string;
  args: TypeSpec[];
  sizeArg?: number;
  isRef: boolean;
  isConst: boolean;
  cppType: string;
}

export interface ParamDecl {
  typeSpec: TypeSpec;
  name: string;
  defaultExpr?: ExprNode;
}

export interface StructFieldDecl {
  typeSpec: TypeSpec;
  name: string;
  defaultExpr: ExprNode | InitListExpr | null;
  arraySizes?: Array<ExprNode | null>;
}

export interface StructMethodDecl {
  name: string; // e.g. 'operator()', 'operator<', 'operator>', 'operator==', method name, or ctor name
  returnType: TypeSpec;
  params: ParamDecl[];
  body: BlockStmt;
  isConst?: boolean;
  isCtor?: boolean;
  ctorInits?: Array<{ field: string; args: ExprNode[] }>;
  line: number;
  endLine: number;
}

export interface StructDecl {
  kind: 'StructDecl';
  name: string;
  fields: StructFieldDecl[];
  methods: StructMethodDecl[];
  line: number;
}

export interface FunctionProto {
  kind: 'FunctionProto';
  name: string;
  returnType: TypeSpec;
  params: ParamDecl[];
  line: number;
}

export interface FunctionDecl {
  kind: 'FunctionDecl';
  name: string;
  returnType: TypeSpec;
  params: ParamDecl[];
  body: BlockStmt;
  line: number;
  endLine: number;
}

export interface DeclaratorItem {
  name: string;
  init: ExprNode | InitListExpr | null;
  ctorArgs: ExprNode[] | null;
  arraySize: ExprNode | null;
  arraySizes?: Array<ExprNode | null>;
}

export interface VarDeclStmt {
  kind: 'VarDecl';
  typeSpec: TypeSpec;
  declarators: DeclaratorItem[];
  isStatic?: boolean;
  line: number;
}

export interface EnumDecl {
  kind: 'EnumDecl';
  name: string;
  isClass: boolean;
  items: Array<{ name: string; value: ExprNode | null }>;
  line: number;
}

export interface SwitchStmt {
  kind: 'SwitchStmt';
  expr: ExprNode;
  cases: Array<{ value: ExprNode | null; body: StmtNode[]; line: number }>;
  line: number;
}

export interface BlockStmt {
  kind: 'Block';
  statements: StmtNode[];
  line: number;
  endLine: number;
}

export interface EmptyStmt {
  kind: 'EmptyStmt';
  line: number;
  isFastIO?: boolean;
  isFlush?: boolean;
}

export interface IfStmt {
  kind: 'IfStmt';
  cond: ExprNode;
  thenBranch: StmtNode;
  elseBranch: StmtNode | null;
  line: number;
}

export interface WhileStmt {
  kind: 'WhileStmt';
  cond: ExprNode;
  body: StmtNode;
  line: number;
}

export interface DoWhileStmt {
  kind: 'DoWhileStmt';
  body: StmtNode;
  cond: ExprNode;
  line: number;
}

export interface ForStmt {
  kind: 'ForStmt';
  init: VarDeclStmt | ExprStmt | null;
  cond: ExprNode | null;
  update: ExprNode | null;
  body: StmtNode;
  line: number;
}

export interface RangeForStmt {
  kind: 'RangeForStmt';
  typeSpec: TypeSpec;
  varName: string;
  bindings?: string[];
  iterable: ExprNode;
  body: StmtNode;
  line: number;
}

export interface StructuredBindingStmt {
  kind: 'StructuredBindingStmt';
  bindings: string[];
  init: ExprNode;
  line: number;
}

export interface ReturnStmt {
  kind: 'ReturnStmt';
  value: ExprNode | null;
  line: number;
}

export interface BreakStmt {
  kind: 'BreakStmt';
  line: number;
}

export interface ContinueStmt {
  kind: 'ContinueStmt';
  line: number;
}

export interface CinStmt {
  kind: 'CinStmt';
  targets: ExprNode[];
  line: number;
}

export interface CoutStmt {
  kind: 'CoutStmt';
  items: ExprNode[];
  streamName?: 'cout' | 'cerr' | 'clog';
  line: number;
}

export interface ExprStmt {
  kind: 'ExprStmt';
  expr: ExprNode;
  line: number;
}

export type StmtNode =
  | BlockStmt
  | EmptyStmt
  | VarDeclStmt
  | EnumDecl
  | SwitchStmt
  | IfStmt
  | WhileStmt
  | DoWhileStmt
  | ForStmt
  | RangeForStmt
  | StructuredBindingStmt
  | ReturnStmt
  | BreakStmt
  | ContinueStmt
  | CinStmt
  | CoutStmt
  | ExprStmt;

export interface InitListExpr {
  kind: 'InitList';
  items: ExprNode[];
  line: number;
}

export interface LiteralExpr {
  kind: 'Literal';
  value: number | string | boolean;
  cppType: string;
  line: number;
}

export interface IdentExpr {
  kind: 'Ident';
  name: string;
  line: number;
}

export interface CinExpr {
  kind: 'CinExpr';
  targets: ExprNode[];
  line: number;
}

export interface IndexExpr {
  kind: 'IndexExpr';
  object: ExprNode;
  index: ExprNode;
  line: number;
}

export interface MemberExpr {
  kind: 'MemberExpr';
  object: ExprNode;
  member: string;
  line: number;
}

export interface MethodCallExpr {
  kind: 'MethodCallExpr';
  object: ExprNode;
  method: string;
  args: ExprNode[];
  line: number;
}

export interface CallExpr {
  kind: 'CallExpr';
  callee: string;
  args: ExprNode[];
  line: number;
}

export interface TypeCtorExpr {
  kind: 'TypeCtorExpr';
  typeSpec: TypeSpec;
  args: ExprNode[] | null;
  initList: InitListExpr | null;
  line: number;
}

export interface LambdaExpr {
  kind: 'LambdaExpr';
  params: ParamDecl[];
  body: BlockStmt;
  line: number;
}

export interface UnaryExpr {
  kind: 'UnaryExpr';
  op: string;
  operand: ExprNode;
  prefix: boolean;
  line: number;
}

export interface BinaryExpr {
  kind: 'BinaryExpr';
  op: string;
  left: ExprNode;
  right: ExprNode;
  line: number;
}

export interface TernaryExpr {
  kind: 'TernaryExpr';
  cond: ExprNode;
  thenExpr: ExprNode;
  elseExpr: ExprNode;
  line: number;
}

export interface AssignExpr {
  kind: 'AssignExpr';
  op: string;
  left: ExprNode;
  right: ExprNode;
  line: number;
}

export interface SizeofExpr {
  kind: 'SizeofExpr';
  targetType?: TypeSpec;
  targetExpr?: ExprNode;
  line: number;
}

export type ExprNode =
  | LiteralExpr
  | IdentExpr
  | CinExpr
  | IndexExpr
  | MemberExpr
  | MethodCallExpr
  | CallExpr
  | TypeCtorExpr
  | SizeofExpr
  | LambdaExpr
  | InitListExpr
  | UnaryExpr
  | BinaryExpr
  | TernaryExpr
  | AssignExpr;

export interface CppProgramAst {
  structs: StructDecl[];
  enums?: EnumDecl[];
  globals: VarDeclStmt[];
  functions: Array<FunctionDecl | FunctionProto>;
}
