/**
 * Error types shared by the Tier 1 pure-TypeScript Python engine.
 *
 * `FastPythonFallbackError` is never visible to user code: it signals that the
 * program uses syntax, modules, or runtime features outside Tier 1 coverage so
 * the trace client transparently re-runs the exact same request on Tier 2
 * (Pyodide / real CPython). Because user programs are deterministic and have no
 * external side effects, a re-run is always semantically safe.
 */
export class FastPythonFallbackError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = 'FastPythonFallbackError';
  }
}

/** Raised by the lexer/parser. Tier 1 falls back to CPython for exact diagnostics. */
export class PySyntaxError extends Error {
  constructor(
    message: string,
    public readonly line: number,
    public readonly column: number
  ) {
    super(message);
    this.name = 'PySyntaxError';
  }
}

export function fallback(reason: string): never {
  throw new FastPythonFallbackError(reason);
}

export class StdinWaitError extends Error {
  constructor(
    public readonly line: number,
    public readonly prompt?: string
  ) {
    super('Waiting for stdin');
    this.name = 'StdinWaitError';
  }
}
