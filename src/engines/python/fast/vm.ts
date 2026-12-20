import { MemoryLimit, type TraceBudget } from '../../limits';
import type {
  AugOp,
  BinOp,
  CallArg,
  CmpOp,
  CompClause,
  Expr,
  ModuleNode,
  Param,
  Stmt,
} from './ast';
import { FastPythonFallbackError } from './errors';
import {
  PY_FALSE,
  PY_NONE,
  PY_TRUE,
  PyRuntimeError,
  PySystemExit,
  StepLimitExceeded,
  TrackingStdin,
  TrackingStdout,
  allocObjId,
  asBigInt,
  asFloatNum,
  collectIterable,
  formatPyValue,
  getBuiltinAttr,
  isPyIntLike,
  isVmGen,
  makeIterator,
  normalizeSliceIndices,
  pyBool,
  pyCompare,
  pyContains,
  pyDict,
  pyDictGet,
  pyDictSet,
  pyEquals,
  pyFloat,
  pyFloorDivBig,
  pyHashKey,
  pyInt,
  pyLen,
  pyList,
  pyModBig,
  pyPowBig,
  pyRepr,
  pySet,
  pyStr,
  pyStrValue,
  pyTruthy,
  pyTuple,
  pyTypeName,
  rangeLength,
  sliceIndicesList,
  type PyClass,
  type PyDict,
  type PyFunction,
  type PyInstance,
  type PyIterator,
  type PyModule,
  type PySlice,
  type PyVal,
  type ScopeEnv,
  type VmCommand,
  type VmGen,
  type VmRuntimeCtx,
} from './runtime';
import {
  callBuiltinType,
  createBuiltinsMap,
  findClassAttr,
  isExceptionSubclass,
  loadStdlibModule,
} from './stdlib';

export interface VmFrame {
  readonly frameId: string;
  readonly functionName: string;
  readonly parentFrameId: string | null;
  readonly callSiteLine: number | null;
  readonly env: ScopeEnv;
  readonly argNames: string[];
  readonly isModule: boolean;
  readonly visible: boolean;
  currentLine: number;
  returnValue?: PyVal;
  postProcessReturn?: (ret: PyVal) => PyVal;
}

export interface VmHooks {
  onCall?(frame: VmFrame): void;
  onLine?(line: number, frame: VmFrame): void;
  onReturn?(frame: VmFrame, retVal: PyVal, line: number): void;
  onPopFrame?(frame: VmFrame): void;
  onMemoHit?(
    fnName: string,
    parentFrameId: string | null,
    callSiteLine: number,
    fnLine: number,
    args: Record<string, PyVal>,
    retVal: PyVal
  ): void;
  onHeapList?(objId: number): void;
}

type FlowResult =
  | { flow: 'normal' }
  | { flow: 'return'; value: PyVal; line: number }
  | { flow: 'break' }
  | { flow: 'continue' };

const FLOW_NORMAL: FlowResult = { flow: 'normal' };

function collectScopeDeclarations(stmts: readonly Stmt[]): {
  globals: Set<string>;
  nonlocals: Set<string>;
} {
  const globals = new Set<string>();
  const nonlocals = new Set<string>();
  const visit = (list: readonly Stmt[]) => {
    for (const s of list) {
      if (s.kind === 'GlobalStmt') {
        for (const n of s.names) globals.add(n);
      } else if (s.kind === 'NonlocalStmt') {
        for (const n of s.names) nonlocals.add(n);
      } else if (s.kind === 'IfStmt' || s.kind === 'WhileStmt' || s.kind === 'ForStmt') {
        visit(s.body);
        visit(s.orelse);
      } else if (s.kind === 'WithStmt') {
        visit(s.body);
      } else if (s.kind === 'TryStmt') {
        visit(s.body);
        for (const h of s.handlers) visit(h.body);
        visit(s.orelse);
        visit(s.finalbody);
      }
    }
  };
  visit(stmts);
  return { globals, nonlocals };
}

export class PythonFastVm {
  public readonly stdin: TrackingStdin;
  public readonly stdout: TrackingStdout;
  public readonly moduleEnv: ScopeEnv;
  public readonly builtins: Map<string, PyVal>;
  public readonly activeFrames: VmFrame[] = [];

  private readonly moduleCache = new Map<string, PyModule>();
  private readonly budget: TraceBudget;
  private readonly hooks: VmHooks;
  private readonly ctx: VmRuntimeCtx;
  private recursionLimit = 1000;
  private frameCounter = 0;
  private currentLine = 1;
  private activeException: PyRuntimeError | null = null;

  constructor(
    stdinText: string,
    budget: TraceBudget,
    hooks: VmHooks = {},
    stdinOpts?: { interactiveMode?: boolean; eofClosed?: boolean }
  ) {
    this.budget = budget;
    this.hooks = hooks;
    this.stdin = new TrackingStdin(stdinText, Boolean(stdinOpts?.interactiveMode && !stdinOpts?.eofClosed));
    this.stdout = new TrackingStdout(budget);

    this.ctx = {
      stdin: this.stdin,
      stdout: this.stdout,
      budget: this.budget,
      get recursionLimit() {
        return vmRef.recursionLimit;
      },
      setRecursionLimit: (n: number) => {
        this.recursionLimit = Math.min(2000, Math.max(64, n));
      },
      markHeapList: (objId: number) => {
        this.hooks.onHeapList?.(objId);
      },
      recordMemoHit: () => {
        // Handled directly inside VM call dispatch with full frame context
      },
      getCurrentLine: () => this.currentLine,
    };
    const vmRef = this;

    this.builtins = createBuiltinsMap(this.ctx);
    this.moduleEnv = {
      vars: new Map<string, PyVal>([['__name__', pyStr('__main__')]]),
      parent: null,
      isModule: true,
    };
  }

  run(mod: ModuleNode): void {
    const modFrame: VmFrame = {
      frameId: 'f_0',
      functionName: '<module>',
      parentFrameId: null,
      callSiteLine: null,
      env: this.moduleEnv,
      argNames: [],
      isModule: true,
      visible: false,
      currentLine: 1,
    };
    const gen = this.execModule(mod, modFrame);
    this.runTrampoline(modFrame, gen);
  }

  private *execModule(mod: ModuleNode, frame: VmFrame): VmGen<PyVal> {
    const res = yield* this.execStmts(mod.body, frame.env, false);
    if (res.flow === 'return') {
      throw new PyRuntimeError('SyntaxError', "'return' outside function", res.line);
    }
    return PY_NONE;
  }

  private nextFrameId(): string {
    return `f_${++this.frameCounter}`;
  }

  private currentVisibleParentId(stack: Array<{ frame: VmFrame }>): string | null {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].frame.visible) return stack[i].frame.frameId;
    }
    return null;
  }

  private runTrampoline(rootFrame: VmFrame, rootGen: VmGen<PyVal>): PyVal {
    const stack: Array<{ frame: VmFrame; gen: VmGen<PyVal> }> = [
      { frame: rootFrame, gen: rootGen },
    ];
    let pendingVal: PyVal = PY_NONE;
    let pendingErr: unknown = null;
    let hasPendingErr = false;

    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      this.currentLine = top.frame.currentLine;
      this.stdin.currentLine = top.frame.currentLine;

      let step: IteratorResult<VmCommand, PyVal>;
      try {
        if (hasPendingErr) {
          const errToThrow = pendingErr;
          pendingErr = null;
          hasPendingErr = false;
          step = top.gen.throw(errToThrow);
        } else {
          step = top.gen.next(pendingVal);
        }
      } catch (err) {
        stack.pop();
        if (top.frame.visible) {
          this.popVisibleFrame(top.frame);
          this.hooks.onPopFrame?.(top.frame);
        }
        if (
          err instanceof StepLimitExceeded ||
          err instanceof MemoryLimit ||
          err instanceof FastPythonFallbackError ||
          err instanceof PySystemExit
        ) {
          throw err;
        }
        if (err instanceof PyRuntimeError && err.line <= 1) {
          err.line = top.frame.currentLine;
        }
        if (stack.length === 0) throw err;
        pendingErr = err;
        hasPendingErr = true;
        continue;
      }

      if (step.done) {
        stack.pop();
        let retVal = step.value ?? PY_NONE;
        if (top.frame.visible) {
          top.frame.returnValue = retVal;
          this.hooks.onReturn?.(top.frame, retVal, top.frame.currentLine);
          this.popVisibleFrame(top.frame);
        } else if (top.frame.isModule) {
          this.hooks.onReturn?.(top.frame, retVal, top.frame.currentLine);
        }
        if (top.frame.postProcessReturn) {
          retVal = top.frame.postProcessReturn(retVal);
        }
        if (stack.length === 0) return retVal;
        pendingVal = retVal;
        hasPendingErr = false;
        continue;
      }

      const cmd = step.value;
      if (cmd.kind === 'class_body') {
        const frame: VmFrame = {
          frameId: this.nextFrameId(), functionName: cmd.name,
          parentFrameId: this.currentVisibleParentId(stack), callSiteLine: cmd.line,
          env: cmd.env, argNames: [], isModule: false, visible: true, currentLine: cmd.line,
        };
        stack.push({ frame, gen: cmd.gen });
        this.activeFrames.push(frame);
        this.hooks.onCall?.(frame);
        pendingVal = PY_NONE;
        continue;
      }

      if (cmd.kind === 'line') {
        top.frame.currentLine = cmd.line;
        this.currentLine = cmd.line;
        this.stdin.currentLine = cmd.line;
        if (top.frame.visible || top.frame.isModule) {
          this.hooks.onLine?.(cmd.line, top.frame);
        }
        pendingVal = PY_NONE;
        hasPendingErr = false;
        continue;
      }

      if (cmd.kind === 'yield_val') {
        throw new PyRuntimeError('SyntaxError', "'yield' outside function", top.frame.currentLine);
      }

      if (cmd.kind === 'call') {
        top.frame.currentLine = cmd.line;
        this.currentLine = cmd.line;
        this.stdin.currentLine = cmd.line;
        try {
          const outcome = this.prepareCall(cmd.callee, cmd.args, cmd.kwargs, cmd.line, stack);
          if (outcome.kind === 'value') {
            pendingVal = outcome.value;
            hasPendingErr = false;
          } else {
            stack.push({ frame: outcome.frame, gen: outcome.gen });
            if (outcome.frame.visible) {
              this.activeFrames.push(outcome.frame);
              this.hooks.onCall?.(outcome.frame);
            }
            pendingVal = PY_NONE;
            hasPendingErr = false;
          }
        } catch (err) {
          if (
            err instanceof StepLimitExceeded ||
            err instanceof MemoryLimit ||
            err instanceof FastPythonFallbackError ||
            err instanceof PySystemExit
          ) {
            throw err;
          }
          if (err instanceof PyRuntimeError && err.line <= 1) {
            err.line = cmd.line;
          }
          pendingErr = err;
          hasPendingErr = true;
        }
      }
    }

    return PY_NONE;
  }

  private popVisibleFrame(frame: VmFrame): void {
    const idx = this.activeFrames.lastIndexOf(frame);
    if (idx !== -1) this.activeFrames.splice(idx, 1);
  }

  private prepareCall(
    callee: PyVal,
    args: PyVal[],
    kwargs: Record<string, PyVal>,
    callLine: number,
    stack: Array<{ frame: VmFrame }>
  ): { kind: 'value'; value: PyVal } | { kind: 'push'; frame: VmFrame; gen: VmGen<PyVal> } {
    // Unwrap bound method
    if (callee.kind === 'bound_method') {
      return this.prepareCall(callee.func, [callee.self, ...args], kwargs, callLine, stack);
    }

    // Builtin function
    if (callee.kind === 'builtin') {
      const res = callee.fn(args, kwargs, this.ctx);
      if (isVmGen(res)) {
        const hiddenFrame: VmFrame = {
          frameId: `b_${++this.frameCounter}`,
          functionName: callee.name,
          parentFrameId: this.currentVisibleParentId(stack),
          callSiteLine: callLine,
          env: this.moduleEnv,
          argNames: [],
          isModule: false,
          visible: false,
          currentLine: callLine,
        };
        return { kind: 'push', frame: hiddenFrame, gen: res };
      }
      return { kind: 'value', value: res };
    }

    // Class instantiation
    if (callee.kind === 'class') {
      if (callee.builtinType) {
        const hiddenFrame: VmFrame = {
          frameId: `t_${++this.frameCounter}`,
          functionName: callee.name,
          parentFrameId: this.currentVisibleParentId(stack),
          callSiteLine: callLine,
          env: this.moduleEnv,
          argNames: [],
          isModule: false,
          visible: false,
          currentLine: callLine,
        };
        return { kind: 'push', frame: hiddenFrame, gen: callBuiltinType(callee, args, kwargs) };
      }

      const instance: PyInstance = {
        kind: 'instance',
        cls: callee,
        attrs: new Map(),
        objId: allocObjId(),
      };
      this.budget.charge(96);
      const initAttr = findClassAttr(callee, '__init__');
      if (!initAttr) {
        if (args.length > 0 || Object.keys(kwargs).length > 0) {
          throw new PyRuntimeError('TypeError', `${callee.name}() takes no arguments`, callLine);
        }
        return { kind: 'value', value: instance };
      }
      const initCall = this.prepareCall(initAttr, [instance, ...args], kwargs, callLine, stack);
      if (initCall.kind === 'value') {
        return { kind: 'value', value: instance };
      }
      initCall.frame.postProcessReturn = () => instance;
      return initCall;
    }

    // Callable instance (__call__)
    if (callee.kind === 'instance') {
      const callMethod = findClassAttr(callee.cls, '__call__');
      if (callMethod) {
        return this.prepareCall(callMethod, [callee, ...args], kwargs, callLine, stack);
      }
      throw new PyRuntimeError('TypeError', `'${callee.cls.name}' object is not callable`, callLine);
    }

    // User-defined function or lambda
    if (callee.kind === 'function') {
      const isLambda = callee.body === null;

      // Generator function: return a lazy PyIterator without executing body immediately
      if (callee.isGenerator && callee.body !== null) {
        const { boundEnv } = this.bindFunctionArgs(callee, args, kwargs, callLine);
        const bodyGen = this.execFunctionBody(callee, boundEnv);
        return { kind: 'value', value: this.wrapGeneratorAsIterator(bodyGen) };
      }

      // Check recursion depth
      if (this.activeFrames.length >= this.recursionLimit) {
        throw new PyRuntimeError('RecursionError', 'maximum recursion depth exceeded', callLine);
      }

      // @lru_cache / @cache lookup
      let cacheKey: string | null = null;
      if (callee.cacheMap) {
        const kwEntries = Object.entries(kwargs)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => `${k}=${pyHashKey(v)}`);
        cacheKey = args.map(pyHashKey).join('|') + '||' + kwEntries.join(',');
        if (callee.cacheMap.has(cacheKey)) {
          const cachedVal = callee.cacheMap.get(cacheKey)!;
          callee.cacheHits = (callee.cacheHits ?? 0) + 1;
          // Refresh LRU order
          callee.cacheMap.delete(cacheKey);
          callee.cacheMap.set(cacheKey, cachedVal);
          const { argMap } = this.bindFunctionArgs(callee, args, kwargs, callLine);
          this.hooks.onMemoHit?.(
            callee.name,
            this.currentVisibleParentId(stack),
            callLine,
            callee.line,
            argMap,
            cachedVal
          );
          return { kind: 'value', value: cachedVal };
        }
      }

      const { boundEnv, argNames } = this.bindFunctionArgs(callee, args, kwargs, callLine);
      const frame: VmFrame = {
        frameId: isLambda ? `l_${++this.frameCounter}` : this.nextFrameId(),
        functionName: callee.name,
        parentFrameId: this.currentVisibleParentId(stack),
        callSiteLine: callLine,
        env: boundEnv,
        argNames,
        isModule: false,
        visible: !isLambda,
        currentLine: callee.line,
      };

      if (callee.cacheMap && cacheKey !== null) {
        const cMap = callee.cacheMap;
        const maxSz = callee.cacheMaxSize ?? null;
        const keyStr = cacheKey;
        frame.postProcessReturn = (ret: PyVal) => {
          callee.cacheMisses = (callee.cacheMisses ?? 0) + 1;
          if (maxSz !== null && maxSz > 0 && cMap.size >= maxSz) {
            const oldest = cMap.keys().next().value;
            if (oldest !== undefined) cMap.delete(oldest);
          }
          if (maxSz === null || maxSz > 0) cMap.set(keyStr, ret);
          return ret;
        };
      }

      const gen = isLambda
        ? this.evalExpr(callee.exprBody!, boundEnv)
        : this.execFunctionBody(callee, boundEnv);

      return { kind: 'push', frame, gen };
    }

    throw new PyRuntimeError('TypeError', `'${pyTypeName(callee)}' object is not callable`, callLine);
  }

  private bindFunctionArgs(
    fn: PyFunction,
    args: PyVal[],
    kwargs: Record<string, PyVal>,
    callLine: number
  ): { boundEnv: ScopeEnv; argNames: string[]; argMap: Record<string, PyVal> } {
    const vars = new Map<string, PyVal>();
    const argNames: string[] = [];
    const argMap: Record<string, PyVal> = {};
    const remainingKw: Record<string, PyVal> = { ...kwargs };

    const decls = fn.body ? collectScopeDeclarations(fn.body) : { globals: new Set<string>(), nonlocals: new Set<string>() };

    let posIdx = 0;
    let starParam: Param | null = null;
    let kwStarParam: Param | null = null;
    const regularParams: Param[] = [];

    for (const p of fn.params) {
      if (p.isStar) starParam = p;
      else if (p.isKwStar) kwStarParam = p;
      else regularParams.push(p);
    }

    for (const p of regularParams) {
      argNames.push(p.name);
      if (posIdx < args.length) {
        if (p.name in remainingKw) {
          throw new PyRuntimeError(
            'TypeError',
            `${fn.name}() got multiple values for argument '${p.name}'`,
            callLine
          );
        }
        const v = args[posIdx++];
        vars.set(p.name, v);
        argMap[p.name] = v;
      } else if (p.name in remainingKw) {
        const v = remainingKw[p.name];
        delete remainingKw[p.name];
        vars.set(p.name, v);
        argMap[p.name] = v;
      } else if (fn.defaults.has(p.name)) {
        const v = fn.defaults.get(p.name)!;
        vars.set(p.name, v);
        argMap[p.name] = v;
      } else {
        throw new PyRuntimeError(
          'TypeError',
          `${fn.name}() missing 1 required positional argument: '${p.name}'`,
          callLine
        );
      }
    }

    if (starParam) {
      argNames.push(starParam.name);
      const rest = pyTuple(args.slice(posIdx));
      vars.set(starParam.name, rest);
      argMap[starParam.name] = rest;
      posIdx = args.length;
    } else if (posIdx < args.length) {
      throw new PyRuntimeError(
        'TypeError',
        `${fn.name}() takes ${regularParams.length} positional arguments but ${args.length} were given`,
        callLine
      );
    }

    if (kwStarParam) {
      argNames.push(kwStarParam.name);
      const kd = pyDict();
      for (const [k, v] of Object.entries(remainingKw)) {
        pyDictSet(kd, pyStr(k), v);
      }
      vars.set(kwStarParam.name, kd);
      argMap[kwStarParam.name] = kd;
    } else {
      const extraKeys = Object.keys(remainingKw);
      if (extraKeys.length > 0) {
        throw new PyRuntimeError(
          'TypeError',
          `${fn.name}() got an unexpected keyword argument '${extraKeys[0]}'`,
          callLine
        );
      }
    }

    const boundEnv: ScopeEnv = {
      vars,
      parent: fn.closure,
      globalNames: decls.globals,
      nonlocalNames: decls.nonlocals,
    };
    return { boundEnv, argNames, argMap };
  }

  private *execFunctionBody(fn: PyFunction, env: ScopeEnv): VmGen<PyVal> {
    const res = yield* this.execStmts(fn.body!, env, false);
    if (res.flow === 'return') return res.value;
    return PY_NONE;
  }

  private wrapGeneratorAsIterator(innerGen: VmGen<PyVal>): PyIterator {
    let finished = false;
    return {
      kind: 'iterator',
      objId: allocObjId(),
      nextItem: function* (): VmGen<PyVal | null> {
        if (finished) return null;
        let sendVal: PyVal = PY_NONE;
        let sendErr: unknown = null;
        let hasErr = false;
        for (;;) {
          let step: IteratorResult<VmCommand, PyVal>;
          try {
            step = hasErr ? innerGen.throw(sendErr) : innerGen.next(sendVal);
            hasErr = false;
            sendErr = null;
          } catch (err) {
            finished = true;
            if (err instanceof PyRuntimeError && err.exc.excType === 'StopIteration') {
              return null;
            }
            throw err;
          }
          if (step.done) {
            finished = true;
            return null;
          }
          const cmd: VmCommand = step.value;
          if (cmd.kind === 'yield_val') {
            return cmd.value;
          }
          try {
            sendVal = yield cmd;
          } catch (err) {
            sendErr = err;
            hasErr = true;
          }
        }
      },
    };
  }

  // ---- Scope helpers ----

  private lookupName(name: string, env: ScopeEnv, line: number): PyVal {
    if (env.globalNames?.has(name)) {
      const gv = this.moduleEnv.vars.get(name);
      if (gv !== undefined) return gv;
      const bv = this.builtins.get(name);
      if (bv !== undefined) return bv;
      throw new PyRuntimeError('NameError', `name '${name}' is not defined`, line);
    }
    let cur: ScopeEnv | null = env;
    while (cur !== null) {
      if (cur.vars.has(name)) return cur.vars.get(name)!;
      cur = cur.parent;
    }
    const bv = this.builtins.get(name);
    if (bv !== undefined) return bv;
    throw new PyRuntimeError('NameError', `name '${name}' is not defined`, line);
  }

  private assignName(name: string, val: PyVal, env: ScopeEnv, line: number): void {
    if (env.globalNames?.has(name)) {
      this.moduleEnv.vars.set(name, val);
      return;
    }
    if (env.nonlocalNames?.has(name)) {
      let cur = env.parent;
      while (cur !== null && !cur.isModule) {
        if (cur.vars.has(name)) {
          cur.vars.set(name, val);
          return;
        }
        cur = cur.parent;
      }
      throw new PyRuntimeError('UnboundLocalError', `no binding for nonlocal '${name}' found`, line);
    }
    env.vars.set(name, val);
  }

  private deleteName(name: string, env: ScopeEnv, line: number): void {
    if (env.globalNames?.has(name)) {
      if (!this.moduleEnv.vars.delete(name)) {
        throw new PyRuntimeError('NameError', `name '${name}' is not defined`, line);
      }
      return;
    }
    if (env.nonlocalNames?.has(name)) {
      let cur = env.parent;
      while (cur !== null && !cur.isModule) {
        if (cur.vars.delete(name)) return;
        cur = cur.parent;
      }
      throw new PyRuntimeError('NameError', `name '${name}' is not defined`, line);
    }
    if (!env.vars.delete(name)) {
      throw new PyRuntimeError('UnboundLocalError', `local variable '${name}' referenced before assignment`, line);
    }
  }

  // ---- Statements ----

  private *execStmts(stmts: readonly Stmt[], env: ScopeEnv, inLoop: boolean): VmGen<FlowResult> {
    for (const stmt of stmts) {
      const res = yield* this.execStmt(stmt, env, inLoop);
      if (res.flow !== 'normal') return res;
    }
    return FLOW_NORMAL;
  }

  private *execStmt(stmt: Stmt, env: ScopeEnv, inLoop: boolean): VmGen<FlowResult> {
    // A multiline list starting with a call first executes on the element's line.
    // The list evaluator emits the assignment line once all elements are ready.
    const first = stmt.kind === 'AssignStmt' && stmt.value.kind === 'ListExpr'
      ? stmt.value.elts[0] : undefined;
    if (first?.kind !== 'CallExpr' || first.line === stmt.line) {
      yield { kind: 'line', line: stmt.line };
    }

    switch (stmt.kind) {
      case 'PassStmt':
      case 'GlobalStmt':
      case 'NonlocalStmt':
        return FLOW_NORMAL;

      case 'BreakStmt':
        if (!inLoop) throw new PyRuntimeError('SyntaxError', "'break' outside loop", stmt.line);
        return { flow: 'break' };

      case 'ContinueStmt':
        if (!inLoop) throw new PyRuntimeError('SyntaxError', "'continue' not properly in loop", stmt.line);
        return { flow: 'continue' };

      case 'ReturnStmt': {
        const val = stmt.value ? yield* this.evalExpr(stmt.value, env) : PY_NONE;
        return { flow: 'return', value: val, line: stmt.line };
      }

      case 'ExprStmt':
        yield* this.evalExpr(stmt.value, env);
        return FLOW_NORMAL;

      case 'AssignStmt': {
        const val = yield* this.evalExpr(stmt.value, env);
        for (const tgt of stmt.targets) {
          yield* this.assignTarget(tgt, val, env, stmt.line);
        }
        return FLOW_NORMAL;
      }

      case 'AnnAssignStmt': {
        if (stmt.value !== null) {
          const val = yield* this.evalExpr(stmt.value, env);
          yield* this.assignTarget(stmt.target, val, env, stmt.line);
        }
        return FLOW_NORMAL;
      }

      case 'AugAssignStmt': {
        yield* this.execAugAssign(stmt.target, stmt.op, stmt.value, env, stmt.line);
        return FLOW_NORMAL;
      }

      case 'DeleteStmt': {
        for (const tgt of stmt.targets) {
          yield* this.execDeleteTarget(tgt, env, stmt.line);
        }
        return FLOW_NORMAL;
      }

      case 'AssertStmt': {
        const cond = yield* this.evalExpr(stmt.test, env);
        if (!pyTruthy(cond)) {
          const msgVal = stmt.msg ? yield* this.evalExpr(stmt.msg, env) : null;
          throw new PyRuntimeError('AssertionError', msgVal ? pyStrValue(msgVal) : '', stmt.line);
        }
        return FLOW_NORMAL;
      }

      case 'RaiseStmt': {
        if (stmt.exc === null) {
          if (this.activeException) throw this.activeException;
          throw new PyRuntimeError('RuntimeError', 'No active exception to reraise', stmt.line);
        }
        const excVal = yield* this.evalExpr(stmt.exc, env);
        if (excVal.kind === 'exception') {
          throw new PyRuntimeError(excVal.excType, excVal.message, stmt.line, excVal.args);
        }
        if (excVal.kind === 'class' && excVal.builtinType === 'exception') {
          throw new PyRuntimeError(excVal.name, '', stmt.line);
        }
        throw new PyRuntimeError('TypeError', 'exceptions must derive from BaseException', stmt.line);
      }

      case 'ImportStmt': {
        for (const alias of stmt.names) {
          const mod = this.getOrLoadModule(alias.name);
          const bindName = alias.asName ?? alias.name.split('.')[0];
          this.assignName(bindName, mod, env, stmt.line);
        }
        return FLOW_NORMAL;
      }

      case 'ImportFromStmt': {
        const mod = this.getOrLoadModule(stmt.module);
        for (const alias of stmt.names) {
          const val = mod.attrs.get(alias.name);
          if (val === undefined) {
            throw new PyRuntimeError(
              'ImportError',
              `cannot import name '${alias.name}' from '${stmt.module}'`,
              stmt.line
            );
          }
          this.assignName(alias.asName ?? alias.name, val, env, stmt.line);
        }
        return FLOW_NORMAL;
      }

      case 'IfStmt': {
        const cond = yield* this.evalExpr(stmt.test, env);
        if (pyTruthy(cond)) {
          return yield* this.execStmts(stmt.body, env, inLoop);
        }
        return yield* this.execStmts(stmt.orelse, env, inLoop);
      }

      case 'WhileStmt': {
        let broke = false;
        for (;;) {
          const cond = yield* this.evalExpr(stmt.test, env);
          if (!pyTruthy(cond)) break;
          const res = yield* this.execStmts(stmt.body, env, true);
          if (res.flow === 'break') {
            broke = true;
            break;
          }
          if (res.flow === 'return') return res;
          yield { kind: 'line', line: stmt.line };
        }
        if (!broke && stmt.orelse.length > 0) {
          return yield* this.execStmts(stmt.orelse, env, inLoop);
        }
        return FLOW_NORMAL;
      }

      case 'ForStmt': {
        const iterObj = yield* this.evalExpr(stmt.iter, env);
        const it = makeIterator(iterObj);
        let broke = false;
        let firstIter = true;
        for (;;) {
          if (!firstIter) yield { kind: 'line', line: stmt.line };
          firstIter = false;
          const nextRes = it.nextItem();
          const item = isVmGen(nextRes) ? yield* nextRes : nextRes;
          if (item === null) break;
          yield* this.assignTarget(stmt.target, item, env, stmt.line);
          const res = yield* this.execStmts(stmt.body, env, true);
          if (res.flow === 'break') {
            broke = true;
            break;
          }
          if (res.flow === 'return') return res;
        }
        if (!broke && stmt.orelse.length > 0) {
          return yield* this.execStmts(stmt.orelse, env, inLoop);
        }
        return FLOW_NORMAL;
      }

      case 'TryStmt': {
        let flow: FlowResult = FLOW_NORMAL;
        let uncaughtErr: unknown = null;
        let hasUncaught = false;
        let handled = false;
        const prevActiveExc = this.activeException;

        try {
          flow = yield* this.execStmts(stmt.body, env, inLoop);
        } catch (err) {
          if (err instanceof PyRuntimeError) {
            let matched = false;
            for (const h of stmt.handlers) {
              const ok = yield* this.matchesExceptHandler(err, h.type, env);
              if (ok) {
                matched = true;
                handled = true;
                this.activeException = err;
                if (h.name) this.assignName(h.name, err.exc, env, h.line);
                try {
                  flow = yield* this.execStmts(h.body, env, inLoop);
                } catch (innerErr) {
                  uncaughtErr = innerErr;
                  hasUncaught = true;
                } finally {
                  if (h.name) env.vars.delete(h.name);
                  this.activeException = prevActiveExc;
                }
                break;
              }
            }
            if (!matched) {
              uncaughtErr = err;
              hasUncaught = true;
            }
          } else {
            uncaughtErr = err;
            hasUncaught = true;
          }
        }

        if (!hasUncaught && !handled && flow.flow === 'normal' && stmt.orelse.length > 0) {
          try {
            flow = yield* this.execStmts(stmt.orelse, env, inLoop);
          } catch (elseErr) {
            uncaughtErr = elseErr;
            hasUncaught = true;
          }
        }

        if (stmt.finalbody.length > 0) {
          const finFlow = yield* this.execStmts(stmt.finalbody, env, inLoop);
          if (finFlow.flow !== 'normal') return finFlow;
        }

        if (hasUncaught) throw uncaughtErr;
        return flow;
      }

      case 'WithStmt': {
        const entered: Array<{ cm: PyVal; exitFn: PyVal | null }> = [];
        let flow: FlowResult = FLOW_NORMAL;
        let pendingErr: unknown = null;
        let hasErr = false;

        try {
          for (const item of stmt.items) {
            const cm = yield* this.evalExpr(item.contextExpr, env);
            const enterFn = this.getAttrOptional(cm, '__enter__');
            const exitFn = this.getAttrOptional(cm, '__exit__');
            if (!enterFn || !exitFn) {
              throw new FastPythonFallbackError('context manager without __enter__/__exit__');
            }
            const enteredVal = yield {
              kind: 'call',
              callee: enterFn,
              args: [],
              kwargs: {},
              line: stmt.line,
            };
            entered.push({ cm, exitFn });
            if (item.optionalVar) {
              yield* this.assignTarget(item.optionalVar, enteredVal, env, stmt.line);
            }
          }
          flow = yield* this.execStmts(stmt.body, env, inLoop);
        } catch (err) {
          pendingErr = err;
          hasErr = true;
        }

        let suppressed = false;
        for (let i = entered.length - 1; i >= 0; i--) {
          const { exitFn } = entered[i];
          if (!exitFn) continue;
          const exitArgs: PyVal[] =
            hasErr && pendingErr instanceof PyRuntimeError
              ? [this.builtins.get(pendingErr.exc.excType) ?? PY_NONE, pendingErr.exc, PY_NONE]
              : [PY_NONE, PY_NONE, PY_NONE];
          const res = yield {
            kind: 'call',
            callee: exitFn,
            args: exitArgs,
            kwargs: {},
            line: stmt.line,
          };
          if (hasErr && pyTruthy(res)) {
            suppressed = true;
            hasErr = false;
            pendingErr = null;
          }
        }
        if (hasErr && !suppressed) throw pendingErr;
        return flow;
      }

      case 'FunctionDefStmt': {
        const defaults = new Map<string, PyVal>();
        for (const p of stmt.params) {
          if (p.defaultVal) {
            defaults.set(p.name, yield* this.evalExpr(p.defaultVal, env));
          }
        }
        let fnVal: PyVal = {
          kind: 'function',
          name: stmt.name,
          params: stmt.params,
          defaults,
          body: stmt.body,
          closure: env,
          isGenerator: stmt.isGenerator,
          line: stmt.line,
          endLine: stmt.endLine,
          objId: allocObjId(),
        };
        for (let i = stmt.decorators.length - 1; i >= 0; i--) {
          const dec = yield* this.evalExpr(stmt.decorators[i], env);
          fnVal = yield {
            kind: 'call',
            callee: dec,
            args: [fnVal],
            kwargs: {},
            line: stmt.decorators[i].line,
          };
        }
        this.assignName(stmt.name, fnVal, env, stmt.line);
        return FLOW_NORMAL;
      }

      case 'ClassDefStmt': {
        const bases: PyClass[] = [];
        for (const baseExpr of stmt.bases) {
          const bv = yield* this.evalExpr(baseExpr, env);
          if (bv.kind !== 'class') {
            throw new FastPythonFallbackError('non-class base in class definition');
          }
          bases.push(bv);
        }
        const classEnv: ScopeEnv = { vars: new Map(), parent: env };
        // CPython executes a class suite in its own frame, keeping the enclosing
        // assignment pending until the class has been constructed.
        const vm = this;
        function* classBody(): VmGen {
          yield { kind: 'line', line: definition.line };
          const result = yield* vm.execStmts(definition.body, classEnv, false);
          if (result.flow !== 'normal') throw new PyRuntimeError('SyntaxError', 'invalid control flow in class body', definition.line);
          return PY_NONE;
        }
        const definition = stmt;
        yield { kind: 'class_body', name: stmt.name, env: classEnv, line: stmt.line, gen: classBody() };
        // Methods defined inside a class bind closure to the enclosing non-class scope
        for (const [k, v] of classEnv.vars) {
          if (v.kind === 'function' && v.closure === classEnv) {
            classEnv.vars.set(k, { ...v, closure: env });
          }
        }
        let clsVal: PyVal = {
          kind: 'class',
          name: stmt.name,
          bases,
          attrs: classEnv.vars,
          objId: allocObjId(),
        };
        for (let i = stmt.decorators.length - 1; i >= 0; i--) {
          const dec = yield* this.evalExpr(stmt.decorators[i], env);
          clsVal = yield {
            kind: 'call',
            callee: dec,
            args: [clsVal],
            kwargs: {},
            line: stmt.decorators[i].line,
          };
        }
        this.assignName(stmt.name, clsVal, env, stmt.line);
        return FLOW_NORMAL;
      }
    }
  }

  private *matchesExceptHandler(
    err: PyRuntimeError,
    typeExpr: Expr | null,
    env: ScopeEnv
  ): VmGen<boolean> {
    if (typeExpr === null) return true;
    const tVal = yield* this.evalExpr(typeExpr, env);
    const check = (candidate: PyVal): boolean => {
      if (candidate.kind === 'tuple') return candidate.items.some(check);
      if (candidate.kind === 'class' && candidate.builtinType === 'exception') {
        return isExceptionSubclass(err.exc.excType, candidate.name);
      }
      return false;
    };
    return check(tVal);
  }

  private getOrLoadModule(name: string): PyModule {
    const cached = this.moduleCache.get(name);
    if (cached) return cached;
    const mod = loadStdlibModule(name, this.ctx);
    this.moduleCache.set(name, mod);
    return mod;
  }

  // ---- Assignment, Augmented Assignment & Deletion ----

  private *assignTarget(target: Expr, val: PyVal, env: ScopeEnv, line: number): VmGen<void> {
    if (target.kind === 'NameExpr') {
      this.assignName(target.id, val, env, line);
      return;
    }
    if (target.kind === 'AttrExpr') {
      const obj = yield* this.evalExpr(target.value, env);
      if (obj.kind === 'instance' || obj.kind === 'class' || obj.kind === 'module') {
        obj.attrs.set(target.attr, val);
        return;
      }
      throw new PyRuntimeError(
        'AttributeError',
        `'${pyTypeName(obj)}' object has no attribute '${target.attr}'`,
        line
      );
    }
    if (target.kind === 'SubscriptExpr') {
      const obj = yield* this.evalExpr(target.value, env);
      const key = yield* this.evalExpr(target.slice, env);
      yield* this.setSubscript(obj, key, val, line);
      return;
    }
    if (target.kind === 'TupleExpr' || target.kind === 'ListExpr') {
      const items = yield* collectIterable(val);
      const starIdx = target.elts.findIndex((e) => e.kind === 'StarredExpr');
      if (starIdx === -1) {
        if (items.length !== target.elts.length) {
          throw new PyRuntimeError(
            'ValueError',
            `not enough or too many values to unpack (expected ${target.elts.length}, got ${items.length})`,
            line
          );
        }
        for (let i = 0; i < target.elts.length; i++) {
          yield* this.assignTarget(target.elts[i], items[i], env, line);
        }
        return;
      }
      const beforeCount = starIdx;
      const afterCount = target.elts.length - starIdx - 1;
      if (items.length < beforeCount + afterCount) {
        throw new PyRuntimeError(
          'ValueError',
          `not enough values to unpack (expected at least ${beforeCount + afterCount}, got ${items.length})`,
          line
        );
      }
      for (let i = 0; i < beforeCount; i++) {
        yield* this.assignTarget(target.elts[i], items[i], env, line);
      }
      const midSlice = items.slice(beforeCount, items.length - afterCount);
      const starTarget = (target.elts[starIdx] as Extract<Expr, { kind: 'StarredExpr' }>).value;
      yield* this.assignTarget(starTarget, pyList(midSlice), env, line);
      for (let i = 0; i < afterCount; i++) {
        yield* this.assignTarget(
          target.elts[starIdx + 1 + i],
          items[items.length - afterCount + i],
          env,
          line
        );
      }
      return;
    }
    throw new PyRuntimeError('SyntaxError', 'cannot assign to expression', line);
  }

  private *execAugAssign(
    target: Expr,
    op: AugOp,
    valueExpr: Expr,
    env: ScopeEnv,
    line: number
  ): VmGen<void> {
    const binOp = op.slice(0, -1) as BinOp;
    if (target.kind === 'NameExpr') {
      const cur = this.lookupName(target.id, env, line);
      const rhs = yield* this.evalExpr(valueExpr, env);
      const next = yield* this.applyAugOp(cur, binOp, rhs, line);
      this.assignName(target.id, next, env, line);
      return;
    }
    if (target.kind === 'AttrExpr') {
      const obj = yield* this.evalExpr(target.value, env);
      const cur = this.getAttr(obj, target.attr, line);
      const rhs = yield* this.evalExpr(valueExpr, env);
      const next = yield* this.applyAugOp(cur, binOp, rhs, line);
      if (obj.kind === 'instance' || obj.kind === 'class' || obj.kind === 'module') {
        obj.attrs.set(target.attr, next);
        return;
      }
      throw new PyRuntimeError('AttributeError', `cannot set attribute '${target.attr}'`, line);
    }
    if (target.kind === 'SubscriptExpr') {
      const obj = yield* this.evalExpr(target.value, env);
      const key = yield* this.evalExpr(target.slice, env);
      const cur = yield* this.getSubscript(obj, key, line);
      const rhs = yield* this.evalExpr(valueExpr, env);
      const next = yield* this.applyAugOp(cur, binOp, rhs, line);
      yield* this.setSubscript(obj, key, next, line);
      return;
    }
    throw new PyRuntimeError('SyntaxError', 'illegal target for augmented assignment', line);
  }

  private *applyAugOp(cur: PyVal, op: BinOp, rhs: PyVal, line: number): VmGen<PyVal> {
    if (op === '+' && cur.kind === 'list') {
      const extra = yield* collectIterable(rhs);
      this.budget.charge(extra.length * 8);
      cur.items.push(...extra);
      return cur;
    }
    if (op === '*' && cur.kind === 'list') {
      const n = Number(asBigInt(rhs));
      if (n <= 0) {
        cur.items.length = 0;
        return cur;
      }
      const orig = [...cur.items];
      this.budget.charge(orig.length * n * 8);
      for (let i = 1; i < n; i++) cur.items.push(...orig);
      return cur;
    }
    if (cur.kind === 'set' && !cur.frozen && rhs.kind === 'set') {
      if (op === '|') {
        for (const [k, v] of rhs.entries) if (!cur.entries.has(k)) cur.entries.set(k, v);
        return cur;
      }
      if (op === '&') {
        for (const k of Array.from(cur.entries.keys())) {
          if (!rhs.entries.has(k)) cur.entries.delete(k);
        }
        return cur;
      }
      if (op === '-') {
        for (const k of rhs.entries.keys()) cur.entries.delete(k);
        return cur;
      }
      if (op === '^') {
        for (const [k, v] of rhs.entries) {
          if (cur.entries.has(k)) cur.entries.delete(k);
          else cur.entries.set(k, v);
        }
        return cur;
      }
    }
    return this.evalBinaryOp(op, cur, rhs, line);
  }

  private *execDeleteTarget(target: Expr, env: ScopeEnv, line: number): VmGen<void> {
    if (target.kind === 'NameExpr') {
      this.deleteName(target.id, env, line);
      return;
    }
    if (target.kind === 'AttrExpr') {
      const obj = yield* this.evalExpr(target.value, env);
      if (obj.kind === 'instance' || obj.kind === 'class') {
        if (!obj.attrs.delete(target.attr)) {
          throw new PyRuntimeError('AttributeError', `'${pyTypeName(obj)}' object has no attribute '${target.attr}'`, line);
        }
        return;
      }
      throw new PyRuntimeError('AttributeError', `cannot delete attribute '${target.attr}'`, line);
    }
    if (target.kind === 'SubscriptExpr') {
      const obj = yield* this.evalExpr(target.value, env);
      const key = yield* this.evalExpr(target.slice, env);
      if (obj.kind === 'dict') {
        const hk = pyHashKey(key);
        if (!obj.entries.delete(hk)) {
          throw new PyRuntimeError('KeyError', pyRepr(key), line);
        }
        return;
      }
      if (obj.kind === 'list') {
        if (key.kind === 'slice') {
          const indices = new Set(sliceIndicesList(key, obj.items.length));
          obj.items = obj.items.filter((_, idx) => !indices.has(idx));
          return;
        }
        let idx = Number(asBigInt(key));
        if (idx < 0) idx += obj.items.length;
        if (idx < 0 || idx >= obj.items.length) {
          throw new PyRuntimeError('IndexError', 'list assignment index out of range', line);
        }
        obj.items.splice(idx, 1);
        return;
      }
      throw new PyRuntimeError('TypeError', `'${pyTypeName(obj)}' object does not support item deletion`, line);
    }
    if (target.kind === 'TupleExpr' || target.kind === 'ListExpr') {
      for (const el of target.elts) yield* this.execDeleteTarget(el, env, line);
      return;
    }
    throw new PyRuntimeError('SyntaxError', 'cannot delete expression', line);
  }

  // ---- Expressions ----

  private *evalExpr(expr: Expr, env: ScopeEnv): VmGen<PyVal> {
    switch (expr.kind) {
      case 'IntLit':
        return pyInt(expr.value);
      case 'FloatLit':
        return pyFloat(expr.value);
      case 'StrLit':
        return pyStr(expr.value);
      case 'BoolLit':
        return pyBool(expr.value);
      case 'NoneLit':
      case 'EllipsisLit':
        return PY_NONE;

      case 'NameExpr':
        return this.lookupName(expr.id, env, expr.line);

      case 'JoinedStrExpr': {
        let out = '';
        for (const p of expr.parts) {
          if (p.kind === 'text') {
            out += p.value;
          } else {
            if (p.debugPrefix) out += p.debugPrefix;
            let v = yield* this.evalExpr(p.expr, env);
            if (p.conversion === 'r' || p.conversion === 'a') {
              v = pyStr(pyRepr(v));
            } else if (p.conversion === 's') {
              v = pyStr(pyStrValue(v));
            }
            out += p.formatSpec ? formatPyValue(v, p.formatSpec) : pyStrValue(v);
          }
        }
        return pyStr(out);
      }

      case 'UnaryExpr': {
        const operand = yield* this.evalExpr(expr.operand, env);
        if (expr.op === 'not') return pyBool(!pyTruthy(operand));
        if (expr.op === '+') {
          if (operand.kind === 'float') return operand;
          return pyInt(asBigInt(operand));
        }
        if (expr.op === '-') {
          if (operand.kind === 'float') return pyFloat(-operand.value);
          return pyInt(-asBigInt(operand));
        }
        if (expr.op === '~') {
          return pyInt(~asBigInt(operand));
        }
        return PY_NONE;
      }

      case 'BinaryExpr': {
        const left = yield* this.evalExpr(expr.left, env);
        const right = yield* this.evalExpr(expr.right, env);
        return this.evalBinaryOp(expr.op, left, right, expr.line);
      }

      case 'BoolOpExpr': {
        if (expr.op === 'and') {
          let last: PyVal = PY_TRUE;
          for (const vExpr of expr.values) {
            last = yield* this.evalExpr(vExpr, env);
            if (!pyTruthy(last)) return last;
          }
          return last;
        }
        let last: PyVal = PY_FALSE;
        for (const vExpr of expr.values) {
          last = yield* this.evalExpr(vExpr, env);
          if (pyTruthy(last)) return last;
        }
        return last;
      }

      case 'CompareExpr': {
        let left = yield* this.evalExpr(expr.left, env);
        for (let i = 0; i < expr.ops.length; i++) {
          const right = yield* this.evalExpr(expr.comparators[i], env);
          const ok = this.evalCompareOp(expr.ops[i], left, right, expr.line);
          if (!ok) return PY_FALSE;
          left = right;
        }
        return PY_TRUE;
      }

      case 'IfExpExpr': {
        const cond = yield* this.evalExpr(expr.test, env);
        return pyTruthy(cond)
          ? yield* this.evalExpr(expr.body, env)
          : yield* this.evalExpr(expr.orelse, env);
      }

      case 'NamedExpr': {
        const val = yield* this.evalExpr(expr.value, env);
        this.assignName(expr.target, val, env, expr.line);
        return val;
      }

      case 'LambdaExpr': {
        const defaults = new Map<string, PyVal>();
        for (const p of expr.params) {
          if (p.defaultVal) defaults.set(p.name, yield* this.evalExpr(p.defaultVal, env));
        }
        return {
          kind: 'function',
          name: '<lambda>',
          params: expr.params,
          defaults,
          body: null,
          exprBody: expr.body,
          closure: env,
          isGenerator: false,
          line: expr.line,
          endLine: expr.endLine,
          objId: allocObjId(),
        };
      }

      case 'CallExpr': {
        const callee = yield* this.evalExpr(expr.func, env);
        const posArgs: PyVal[] = [];
        const kwargs: Record<string, PyVal> = {};
        for (const arg of expr.args) {
          yield* this.evalCallArg(arg, env, posArgs, kwargs, expr.line);
        }
        return yield { kind: 'call', callee, args: posArgs, kwargs, line: expr.line };
      }

      case 'AttrExpr': {
        const obj = yield* this.evalExpr(expr.value, env);
        return this.getAttr(obj, expr.attr, expr.line);
      }

      case 'SubscriptExpr': {
        const obj = yield* this.evalExpr(expr.value, env);
        const key = yield* this.evalExpr(expr.slice, env);
        return yield* this.getSubscript(obj, key, expr.line);
      }

      case 'SliceExpr': {
        const lower = expr.lower ? yield* this.evalExpr(expr.lower, env) : PY_NONE;
        const upper = expr.upper ? yield* this.evalExpr(expr.upper, env) : PY_NONE;
        const step = expr.step ? yield* this.evalExpr(expr.step, env) : PY_NONE;
        const toOptBig = (v: PyVal): bigint | null => (v.kind === 'none' ? null : asBigInt(v));
        const sl: PySlice = {
          kind: 'slice',
          start: toOptBig(lower),
          stop: toOptBig(upper),
          step: toOptBig(step),
        };
        return sl;
      }

      case 'ListExpr': {
        const items: PyVal[] = [];
        let lastLine = expr.line;
        for (const e of expr.elts) {
          if (e.kind === 'CallExpr' && e.line !== lastLine) {
            yield { kind: 'line', line: e.line };
            lastLine = e.line;
          }
          if (e.kind === 'StarredExpr') {
            const sub = yield* this.evalExpr(e.value, env);
            items.push(...(yield* collectIterable(sub)));
          } else {
            items.push(yield* this.evalExpr(e, env));
          }
        }
        if (lastLine !== expr.line) yield { kind: 'line', line: expr.line };
        this.budget.charge(32 + items.length * 8);
        return pyList(items);
      }

      case 'TupleExpr': {
        const items: PyVal[] = [];
        for (const e of expr.elts) {
          if (e.kind === 'StarredExpr') {
            const sub = yield* this.evalExpr(e.value, env);
            items.push(...(yield* collectIterable(sub)));
          } else {
            items.push(yield* this.evalExpr(e, env));
          }
        }
        this.budget.charge(32 + items.length * 8);
        return pyTuple(items);
      }

      case 'SetExpr': {
        const items: PyVal[] = [];
        for (const e of expr.elts) {
          if (e.kind === 'StarredExpr') {
            const sub = yield* this.evalExpr(e.value, env);
            items.push(...(yield* collectIterable(sub)));
          } else {
            items.push(yield* this.evalExpr(e, env));
          }
        }
        this.budget.charge(48 + items.length * 16);
        return pySet(items);
      }

      case 'DictExpr': {
        const d = pyDict();
        for (const ent of expr.entries) {
          if (ent.key === null) {
            const mapVal = yield* this.evalExpr(ent.value, env);
            if (mapVal.kind !== 'dict') {
              throw new PyRuntimeError('TypeError', `'${pyTypeName(mapVal)}' object is not a mapping`, expr.line);
            }
            for (const sub of mapVal.entries.values()) pyDictSet(d, sub.key, sub.value);
          } else {
            const k = yield* this.evalExpr(ent.key, env);
            const v = yield* this.evalExpr(ent.value, env);
            pyDictSet(d, k, v);
          }
        }
        this.budget.charge(48 + d.entries.size * 24);
        return d;
      }

      case 'ListCompExpr': {
        const items: PyVal[] = [];
        const compEnv: ScopeEnv = { vars: new Map(), parent: env };
        yield* this.execCompClauses(expr.clauses, 0, compEnv, expr.line, function* (vm, cEnv) {
          // Keep the destination unassigned until the comprehension finishes.
          yield { kind: 'line', line: expr.line };
          items.push(yield* vm.evalExpr(expr.elt, cEnv));
        });
        this.budget.charge(32 + items.length * 8);
        return pyList(items);
      }

      case 'SetCompExpr': {
        const s = pySet();
        const compEnv: ScopeEnv = { vars: new Map(), parent: env };
        yield* this.execCompClauses(expr.clauses, 0, compEnv, expr.line, function* (vm, cEnv) {
          const val = yield* vm.evalExpr(expr.elt, cEnv);
          const hk = pyHashKey(val);
          if (!s.entries.has(hk)) s.entries.set(hk, val);
        });
        this.budget.charge(48 + s.entries.size * 16);
        return s;
      }

      case 'DictCompExpr': {
        const d = pyDict();
        const compEnv: ScopeEnv = { vars: new Map(), parent: env };
        yield* this.execCompClauses(expr.clauses, 0, compEnv, expr.line, function* (vm, cEnv) {
          const k = yield* vm.evalExpr(expr.key, cEnv);
          const v = yield* vm.evalExpr(expr.value, cEnv);
          pyDictSet(d, k, v);
        });
        this.budget.charge(48 + d.entries.size * 24);
        return d;
      }

      case 'GenExpExpr': {
        // Evaluate outermost iterable immediately per Python semantics
        const firstIterObj = yield* this.evalExpr(expr.clauses[0].iter, env);
        const firstIter = makeIterator(firstIterObj);
        const compEnv: ScopeEnv = { vars: new Map(), parent: env };
        const vm = this;
        const innerGen: VmGen<PyVal> = (function* () {
          const firstClause = expr.clauses[0];
          for (;;) {
            const nextRes = firstIter.nextItem();
            const item = isVmGen(nextRes) ? yield* nextRes : nextRes;
            if (item === null) break;
            yield* vm.assignTarget(firstClause.target, item, compEnv, expr.line);
            let passed = true;
            for (const condExpr of firstClause.ifs) {
              if (!pyTruthy(yield* vm.evalExpr(condExpr, compEnv))) {
                passed = false;
                break;
              }
            }
            if (!passed) continue;
            if (expr.clauses.length === 1) {
              const val = yield* vm.evalExpr(expr.elt, compEnv);
              yield { kind: 'yield_val', value: val };
            } else {
              yield* vm.execCompClauses(
                expr.clauses,
                1,
                compEnv,
                expr.line,
                function* (selfVm, cEnv) {
                  const val = yield* selfVm.evalExpr(expr.elt, cEnv);
                  yield { kind: 'yield_val', value: val };
                }
              );
            }
          }
          return PY_NONE;
        })();
        return this.wrapGeneratorAsIterator(innerGen);
      }

      case 'YieldExpr': {
        const val = expr.value ? yield* this.evalExpr(expr.value, env) : PY_NONE;
        yield { kind: 'yield_val', value: val };
        return PY_NONE;
      }

      case 'StarredExpr':
        throw new PyRuntimeError('SyntaxError', "can't use starred expression here", expr.line);
    }
  }

  private *execCompClauses(
    clauses: readonly CompClause[],
    idx: number,
    env: ScopeEnv,
    line: number,
    onLeaf: (vm: PythonFastVm, cEnv: ScopeEnv) => VmGen<void>
  ): VmGen<void> {
    if (idx >= clauses.length) {
      yield* onLeaf(this, env);
      return;
    }
    const clause = clauses[idx];
    const iterVal = yield* this.evalExpr(clause.iter, idx === 0 ? env.parent ?? env : env);
    const it = makeIterator(iterVal);
    for (;;) {
      const nextRes = it.nextItem();
      const item = isVmGen(nextRes) ? yield* nextRes : nextRes;
      if (item === null) break;
      yield* this.assignTarget(clause.target, item, env, line);
      let ok = true;
      for (const cond of clause.ifs) {
        if (!pyTruthy(yield* this.evalExpr(cond, env))) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      yield* this.execCompClauses(clauses, idx + 1, env, line, onLeaf);
    }
  }

  private *evalCallArg(
    arg: CallArg,
    env: ScopeEnv,
    posArgs: PyVal[],
    kwargs: Record<string, PyVal>,
    line: number
  ): VmGen<void> {
    if (arg.kind === 'pos') {
      posArgs.push(yield* this.evalExpr(arg.value, env));
    } else if (arg.kind === 'star') {
      const sub = yield* this.evalExpr(arg.value, env);
      posArgs.push(...(yield* collectIterable(sub)));
    } else if (arg.kind === 'kw') {
      kwargs[arg.name] = yield* this.evalExpr(arg.value, env);
    } else {
      const mapping = yield* this.evalExpr(arg.value, env);
      if (mapping.kind !== 'dict') {
        throw new PyRuntimeError('TypeError', `argument after ** must be a mapping, not ${pyTypeName(mapping)}`, line);
      }
      for (const ent of mapping.entries.values()) {
        if (ent.key.kind !== 'str') {
          throw new PyRuntimeError('TypeError', 'keywords must be strings', line);
        }
        kwargs[ent.key.value] = ent.value;
      }
    }
  }

  private evalBinaryOp(op: BinOp, a: PyVal, b: PyVal, line: number): PyVal {
    if (op === '@') {
      throw new FastPythonFallbackError('matrix multiplication operator @');
    }

    // String operations
    if (op === '+' && a.kind === 'str' && b.kind === 'str') {
      const out = a.value + b.value;
      this.budget.charge(out.length * 2);
      return pyStr(out);
    }
    if (op === '*' && ((a.kind === 'str' && isPyIntLike(b)) || (isPyIntLike(a) && b.kind === 'str'))) {
      const s = a.kind === 'str' ? a.value : (b as Extract<PyVal, { kind: 'str' }>).value;
      const n = Number(asBigInt(a.kind === 'str' ? b : a));
      if (n <= 0 || s.length === 0) return pyStr('');
      this.budget.charge(s.length * n * 2);
      return pyStr(s.repeat(n));
    }
    if (op === '%' && a.kind === 'str') {
      throw new FastPythonFallbackError('printf-style string % formatting');
    }

    // List & tuple concatenation / repetition
    if (op === '+' && a.kind === 'list' && b.kind === 'list') {
      const out = [...a.items, ...b.items];
      this.budget.charge(32 + out.length * 8);
      return pyList(out);
    }
    if (op === '+' && a.kind === 'tuple' && b.kind === 'tuple') {
      const out = [...a.items, ...b.items];
      this.budget.charge(32 + out.length * 8);
      return pyTuple(out);
    }
    if (op === '*' && ((a.kind === 'list' && isPyIntLike(b)) || (isPyIntLike(a) && b.kind === 'list'))) {
      const list = a.kind === 'list' ? a : (b as Extract<PyVal, { kind: 'list' }>);
      const n = Number(asBigInt(a.kind === 'list' ? b : a));
      if (n <= 0 || list.items.length === 0) return pyList([]);
      const total = list.items.length * n;
      this.budget.charge(32 + total * 8);
      const out: PyVal[] = new Array(total);
      for (let i = 0; i < total; i++) out[i] = list.items[i % list.items.length];
      return pyList(out);
    }
    if (op === '*' && ((a.kind === 'tuple' && isPyIntLike(b)) || (isPyIntLike(a) && b.kind === 'tuple'))) {
      const tup = a.kind === 'tuple' ? a : (b as Extract<PyVal, { kind: 'tuple' }>);
      const n = Number(asBigInt(a.kind === 'tuple' ? b : a));
      if (n <= 0 || tup.items.length === 0) return pyTuple([]);
      const total = tup.items.length * n;
      this.budget.charge(32 + total * 8);
      const out: PyVal[] = new Array(total);
      for (let i = 0; i < total; i++) out[i] = tup.items[i % tup.items.length];
      return pyTuple(out);
    }

    // Set algebra (|, &, -, ^)
    if (a.kind === 'set' && b.kind === 'set') {
      if (op === '|') {
        const res = pySet(a.entries.values(), a.frozen);
        for (const [k, v] of b.entries) if (!res.entries.has(k)) res.entries.set(k, v);
        return res;
      }
      if (op === '&') {
        const res = pySet([], a.frozen);
        for (const [k, v] of a.entries) if (b.entries.has(k)) res.entries.set(k, v);
        return res;
      }
      if (op === '-') {
        const res = pySet([], a.frozen);
        for (const [k, v] of a.entries) if (!b.entries.has(k)) res.entries.set(k, v);
        return res;
      }
      if (op === '^') {
        const res = pySet([], a.frozen);
        for (const [k, v] of a.entries) if (!b.entries.has(k)) res.entries.set(k, v);
        for (const [k, v] of b.entries) if (!a.entries.has(k)) res.entries.set(k, v);
        return res;
      }
    }

    // Dict union operator (PEP 584: d1 | d2)
    if (op === '|' && a.kind === 'dict' && b.kind === 'dict') {
      const res = pyDict();
      for (const ent of a.entries.values()) pyDictSet(res, ent.key, ent.value);
      for (const ent of b.entries.values()) pyDictSet(res, ent.key, ent.value);
      return res;
    }

    // Numeric operations
    if (
      (a.kind === 'int' || a.kind === 'bool' || a.kind === 'float') &&
      (b.kind === 'int' || b.kind === 'bool' || b.kind === 'float')
    ) {
      if (op === '/') {
        const fa = asFloatNum(a);
        const fb = asFloatNum(b);
        if (fb === 0) throw new PyRuntimeError('ZeroDivisionError', 'division by zero', line);
        return pyFloat(fa / fb);
      }

      if (a.kind !== 'float' && b.kind !== 'float') {
        const ia = asBigInt(a);
        const ib = asBigInt(b);
        switch (op) {
          case '+':
            return pyInt(ia + ib);
          case '-':
            return pyInt(ia - ib);
          case '*':
            return pyInt(ia * ib);
          case '//':
            return pyInt(pyFloorDivBig(ia, ib));
          case '%':
            return pyInt(pyModBig(ia, ib));
          case '**':
            if (ib < 0n) return pyFloat(Math.pow(Number(ia), Number(ib)));
            return pyInt(pyPowBig(ia, ib));
          case '<<':
            if (ib < 0n) throw new PyRuntimeError('ValueError', 'negative shift count', line);
            if (ib > 100_000n) throw new MemoryLimit();
            return pyInt(ia << ib);
          case '>>':
            if (ib < 0n) throw new PyRuntimeError('ValueError', 'negative shift count', line);
            return pyInt(ia >> ib);
          case '&':
            return pyInt(ia & ib);
          case '|':
            return pyInt(ia | ib);
          case '^':
            return pyInt(ia ^ ib);
        }
      } else {
        const fa = asFloatNum(a);
        const fb = asFloatNum(b);
        switch (op) {
          case '+':
            return pyFloat(fa + fb);
          case '-':
            return pyFloat(fa - fb);
          case '*':
            return pyFloat(fa * fb);
          case '//':
            if (fb === 0) throw new PyRuntimeError('ZeroDivisionError', 'float floor division by zero', line);
            return pyFloat(Math.floor(fa / fb));
          case '%':
            if (fb === 0) throw new PyRuntimeError('ZeroDivisionError', 'float modulo', line);
            return pyFloat(fa - Math.floor(fa / fb) * fb);
          case '**':
            return pyFloat(Math.pow(fa, fb));
          default:
            throw new PyRuntimeError(
              'TypeError',
              `unsupported operand type(s) for ${op}: '${pyTypeName(a)}' and '${pyTypeName(b)}'`,
              line
            );
        }
      }
    }

    if (a.kind === 'instance' || b.kind === 'instance') {
      throw new FastPythonFallbackError(`custom operator '${op}' on instance`);
    }

    throw new PyRuntimeError(
      'TypeError',
      `unsupported operand type(s) for ${op}: '${pyTypeName(a)}' and '${pyTypeName(b)}'`,
      line
    );
  }

  private evalCompareOp(op: CmpOp, a: PyVal, b: PyVal, line: number): boolean {
    switch (op) {
      case '==':
        return pyEquals(a, b);
      case '!=':
        return !pyEquals(a, b);
      case '<':
        return pyCompare(a, b) < 0;
      case '<=':
        return pyCompare(a, b) <= 0;
      case '>':
        return pyCompare(a, b) > 0;
      case '>=':
        return pyCompare(a, b) >= 0;
      case 'in':
        return pyContains(b, a);
      case 'not in':
        return !pyContains(b, a);
      case 'is':
        return this.pyIs(a, b);
      case 'is not':
        return !this.pyIs(a, b);
    }
    void line;
    return false;
  }

  private pyIs(a: PyVal, b: PyVal): boolean {
    if (a === b) return true;
    if (a.kind !== b.kind) return false;
    if (a.kind === 'none') return true;
    if (a.kind === 'bool') return a.value === (b as Extract<PyVal, { kind: 'bool' }>).value;
    if (a.kind === 'int') {
      const av = a.value;
      const bv = (b as Extract<PyVal, { kind: 'int' }>).value;
      return av === bv && av >= -5n && av <= 256n;
    }
    if ('objId' in a && 'objId' in b) return a.objId === b.objId;
    return false;
  }

  private getAttrOptional(obj: PyVal, attr: string): PyVal | undefined {
    if (obj.kind === 'module') {
      if (attr === '__name__') return pyStr(obj.name);
      return obj.attrs.get(attr);
    }
    if (obj.kind === 'function' || obj.kind === 'builtin') {
      if (attr === '__name__') return pyStr(obj.name);
    }
    if (obj.kind === 'instance') {
      if (obj.attrs.has(attr)) return obj.attrs.get(attr);
      const clsAttr = findClassAttr(obj.cls, attr);
      if (!clsAttr) return undefined;
      if (clsAttr.kind === 'staticmethod') return clsAttr.func;
      if (clsAttr.kind === 'classmethod') {
        return { kind: 'bound_method', self: obj.cls, func: clsAttr.func };
      }
      if (clsAttr.kind === 'function' || clsAttr.kind === 'builtin') {
        return { kind: 'bound_method', self: obj, func: clsAttr };
      }
      return clsAttr;
    }
    if (obj.kind === 'class') {
      if (attr === '__name__') return pyStr(obj.name);
      if (attr === '__qualname__') return pyStr(obj.name);
      const clsAttr = findClassAttr(obj, attr);
      if (!clsAttr) return undefined;
      if (clsAttr.kind === 'staticmethod') return clsAttr.func;
      if (clsAttr.kind === 'classmethod') {
        return { kind: 'bound_method', self: obj, func: clsAttr.func };
      }
      return clsAttr;
    }
    return getBuiltinAttr(obj, attr, this.ctx);
  }

  private getAttr(obj: PyVal, attr: string, line: number): PyVal {
    const val = this.getAttrOptional(obj, attr);
    if (val !== undefined) return val;
    throw new PyRuntimeError(
      'AttributeError',
      `'${pyTypeName(obj)}' object has no attribute '${attr}'`,
      line
    );
  }

  private *getSubscript(obj: PyVal, key: PyVal, line: number): VmGen<PyVal> {
    if (obj.kind === 'list' || obj.kind === 'tuple') {
      if (key.kind === 'slice') {
        const idxs = sliceIndicesList(key, obj.items.length);
        const sliced = idxs.map((i) => obj.items[i]);
        this.budget.charge(32 + sliced.length * 8);
        return obj.kind === 'list' ? pyList(sliced) : pyTuple(sliced);
      }
      let idx = Number(asBigInt(key));
      if (idx < 0) idx += obj.items.length;
      if (idx < 0 || idx >= obj.items.length) {
        throw new PyRuntimeError('IndexError', `${obj.kind} index out of range`, line);
      }
      return obj.items[idx];
    }

    if (obj.kind === 'deque') {
      let idx = Number(asBigInt(key));
      if (idx < 0) idx += obj.items.length;
      if (idx < 0 || idx >= obj.items.length) {
        throw new PyRuntimeError('IndexError', 'deque index out of range', line);
      }
      return obj.items[idx];
    }

    if (obj.kind === 'str') {
      if (key.kind === 'slice') {
        const idxs = sliceIndicesList(key, obj.value.length);
        let out = '';
        for (const i of idxs) out += obj.value[i];
        return pyStr(out);
      }
      let idx = Number(asBigInt(key));
      if (idx < 0) idx += obj.value.length;
      if (idx < 0 || idx >= obj.value.length) {
        throw new PyRuntimeError('IndexError', 'string index out of range', line);
      }
      return pyStr(obj.value[idx]);
    }

    if (obj.kind === 'range') {
      const len = rangeLength(obj);
      let idx = asBigInt(key);
      if (idx < 0n) idx += len;
      if (idx < 0n || idx >= len) {
        throw new PyRuntimeError('IndexError', 'range object index out of range', line);
      }
      return pyInt(obj.start + idx * obj.step);
    }

    if (obj.kind === 'dict') {
      const found = pyDictGet(obj, key);
      if (found !== undefined) return found;
      if (obj.subtype === 'Counter') return pyInt(0n);
      if (obj.subtype === 'defaultdict' && obj.defaultFactory) {
        const defVal = yield {
          kind: 'call',
          callee: obj.defaultFactory,
          args: [],
          kwargs: {},
          line,
        };
        pyDictSet(obj, key, defVal);
        return defVal;
      }
      throw new PyRuntimeError('KeyError', pyRepr(key), line);
    }

    if (obj.kind === 'class') {
      // Allow typing generics like list[int], dict[str, int]
      return obj;
    }

    if (obj.kind === 'instance') {
      const gi = findClassAttr(obj.cls, '__getitem__');
      if (gi) {
        return yield { kind: 'call', callee: gi, args: [obj, key], kwargs: {}, line };
      }
    }

    throw new PyRuntimeError('TypeError', `'${pyTypeName(obj)}' object is not subscriptable`, line);
  }

  private *setSubscript(obj: PyVal, key: PyVal, val: PyVal, line: number): VmGen<void> {
    if (obj.kind === 'list') {
      if (key.kind === 'slice') {
        const rep = yield* collectIterable(val);
        const { start, stop, step } = normalizeSliceIndices(key, obj.items.length);
        if (step === 1) {
          const delCount = Math.max(0, stop - start);
          obj.items.splice(start, delCount, ...rep);
        } else {
          const idxs = sliceIndicesList(key, obj.items.length);
          if (rep.length !== idxs.length) {
            throw new PyRuntimeError(
              'ValueError',
              `attempt to assign sequence of size ${rep.length} to extended slice of size ${idxs.length}`,
              line
            );
          }
          for (let i = 0; i < idxs.length; i++) obj.items[idxs[i]] = rep[i];
        }
        return;
      }
      let idx = Number(asBigInt(key));
      if (idx < 0) idx += obj.items.length;
      if (idx < 0 || idx >= obj.items.length) {
        throw new PyRuntimeError('IndexError', 'list assignment index out of range', line);
      }
      obj.items[idx] = val;
      return;
    }

    if (obj.kind === 'deque') {
      let idx = Number(asBigInt(key));
      if (idx < 0) idx += obj.items.length;
      if (idx < 0 || idx >= obj.items.length) {
        throw new PyRuntimeError('IndexError', 'deque index out of range', line);
      }
      obj.items[idx] = val;
      return;
    }

    if (obj.kind === 'dict') {
      pyDictSet(obj as PyDict, key, val);
      return;
    }

    if (obj.kind === 'instance') {
      const si = findClassAttr(obj.cls, '__setitem__');
      if (si) {
        yield { kind: 'call', callee: si, args: [obj, key, val], kwargs: {}, line };
        return;
      }
    }

    throw new PyRuntimeError(
      'TypeError',
      `'${pyTypeName(obj)}' object does not support item assignment`,
      line
    );
  }
}

export { pyLen };
