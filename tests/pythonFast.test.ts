import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { parseVizDirectives } from '../src/engines/directives';
import { FastPythonFallbackError } from '../src/engines/python/fast/errors';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { classifyPythonEngine } from '../src/engines/python/router';
import { PYTHON_CP_PRESETS, PYTHON_DS_PRESETS } from '../src/presets/pythonPresets';
import type { TracePayload } from '../src/types/trace';
import { resolveStepState } from '../src/types/traceHelpers';

const EXPECTED_PRESET_OUTPUTS: Record<string, string> = {
  fib_memo: 'fib(5) = 5\n',
  sliding_window: 'Max Length = 3\n',
  binary_search: 'Lower bound index: 4\n',
  monotonic_stack: '6 6 8 8 -1 -1\n',
  stl_showcase: 'Min=2 First=5\n',
  dijkstra_graph: 'dist[4]=6\n',
  kruskal_ufds: 'MST=8\n',
  dp_knapsack: 'Best=8\n',
  segtree_lazy: 'Sum[1..3]=35\n',
  fenwick_bit: 'Pref[1..5]=15\n',
  bitmask_subsets: 'Best=18\n',
  interactive_guess: '? 32\n? 48\n? 40\n? 36\n? 38\n? 37\n! 37\n',
  sieve_primes: 'Primes=8\n',
  grid_bfs: 'Dist=7\n',
  binary_tree: '2 5 7 10 15 20\n',
  trie_words: 'Nodes=8\n',
};

function findPythonBinary(): string | null {
  for (const cand of [process.env.PYTHON, 'python3', 'python'].filter(Boolean) as string[]) {
    const res = spawnSync(cand, ['--version'], { stdio: 'ignore' });
    if (res.status === 0) return cand;
  }
  return null;
}

const PYTHON_BIN = findPythonBinary();

function runNativeCPythonTrace(code: string, stdin: string, maxSteps = 5000): TracePayload {
  const dirs = JSON.stringify(parseVizDirectives(code));
  const script = `
import json, sys
sys.path.insert(0, 'tests')
from trace_bridge import _visualmania_run_trace
src = sys.stdin.read()
print(_visualmania_run_trace(src, ${JSON.stringify(stdin)}, ${maxSteps}, ${JSON.stringify(dirs)}, 64))
`;
  const res = spawnSync(PYTHON_BIN!, ['-B', '-c', script], {
    input: code,
    encoding: 'utf-8',
  });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout) as TracePayload;
}

describe('Tier 1 Pure-TS Python Engine (Fast Path)', () => {
  it('routes all 16 built-in Python presets to fast_ts and executes them cleanly', () => {
    for (const preset of PYTHON_CP_PRESETS) {
      const route = classifyPythonEngine(preset.code);
      assert.equal(route.tier, 'fast_ts', `Preset ${preset.id} should route to fast_ts`);

      const trace = executeFastPythonTrace(preset.code, preset.stdin);
      assert.equal(
        trace.status,
        'ok',
        `Preset ${preset.id} failed: ${trace.runtimeError?.message ?? trace.compileErrors?.[0]?.message}`
      );
      assert.equal(
        trace.fullStdout,
        EXPECTED_PRESET_OUTPUTS[preset.id],
        `Stdout mismatch on preset ${preset.id}`
      );
      assert.ok(trace.steps.length > 0, `Preset ${preset.id} should record steps`);

      const finalState = resolveStepState(trace, trace.steps.length - 1);
      assert.ok(finalState !== null, `Final state should resolve for ${preset.id}`);
    }
  });

  if (PYTHON_BIN) {
    it('matches real CPython tracer stdout and detectedViews across all 16 presets', () => {
      for (const preset of PYTHON_CP_PRESETS) {
        const fast = executeFastPythonTrace(preset.code, preset.stdin);
        const cpy = runNativeCPythonTrace(preset.code, preset.stdin);

        assert.equal(fast.status, cpy.status, `Status mismatch on ${preset.id}`);
        assert.equal(fast.fullStdout, cpy.fullStdout, `Stdout parity mismatch on ${preset.id}`);

        const fastViews = fast.detectedViews.map((v) => `${v.type}:${v.primaryVars.join(',')}`).sort();
        const cpyViews = cpy.detectedViews.map((v) => `${v.type}:${v.primaryVars.join(',')}`).sort();
        assert.deepEqual(fastViews, cpyViews, `Detected views mismatch on ${preset.id}`);
      }
    });
  }

  it('supports arbitrary-precision BigInt, negative floor div/mod, and chained comparisons', () => {
    const code = `
big = (1 << 100) + 7
neg_div = (-5) // 2
neg_mod = (-5) % 2
r, c, R, C = 2, 3, 4, 5
inside = 0 <= r < R and 0 <= c < C
print(big, neg_div, neg_mod, inside)
`;
    const trace = executeFastPythonTrace(code, '');
    assert.equal(trace.status, 'ok');
    assert.equal(trace.fullStdout, '1267650600228229401496703205383 -3 1 True\n');
    assert.ok(
      trace.valuePool.some(
        (v) => v.kind === 'primitive' && v.value === '1267650600228229401496703205383'
      )
    );
  });

  it('supports starred unpacking, extended slicing, comprehensions, and collections', () => {
    const code = `
from collections import deque, defaultdict, Counter

a, *mid, b = [10, 20, 30, 40, 50]
rev = mid[::-1]
sq = [x * x for x in range(5) if x % 2 == 1]
mp = {k: len(k) for k in ["cat", "lion"]}
st = {x % 3 for x in [1, 4, 7, 2]}
dq = deque([1, 2])
dq.appendleft(0)
dd = defaultdict(list)
dd["g"].append(a)
cnt = Counter("banana")
print(a, rev, b, sq, mp["lion"], len(st), list(dq), dd["g"], cnt["a"])
`;
    const trace = executeFastPythonTrace(code, '');
    assert.equal(trace.status, 'ok');
    assert.equal(trace.fullStdout, "10 [40, 30, 20] 50 [1, 9] 4 2 [0, 1, 2] [10] 3\n");
  });

  it('supports functools.lru_cache and records memo_hit call graph nodes', () => {
    const code = `
from functools import lru_cache

@lru_cache(maxsize=None)
def f(n):
    if n <= 1:
        return n
    return f(n - 1) + f(n - 2)

print(f(5))
`;
    const trace = executeFastPythonTrace(code, '');
    assert.equal(trace.status, 'ok');
    assert.equal(trace.fullStdout, '5\n');
    const nodes = Object.values(trace.callGraphNodes);
    assert.ok(nodes.some((n) => n.outcome === 'memo_hit'), 'Expected at least one memo_hit node');
    assert.ok(
      trace.detectedViews.some((v) => v.type === 'recursion_tree' && v.primaryVars[0] === 'f')
    );
  });

  it('supports classes, methods, try/except/finally, and del statements', () => {
    const code = `
class Box:
    def __init__(self, v):
        self.v = v
    def inc(self, d=1):
        self.v += d
        return self.v

b = Box(4)
res = b.inc(3)
caught = False
try:
    x = 1 // 0
except ZeroDivisionError:
    caught = True
finally:
    res += 1
temp = 99
del temp
print(res, caught)
`;
    const trace = executeFastPythonTrace(code, '');
    assert.equal(trace.status, 'ok');
    assert.equal(trace.fullStdout, '8 True\n');
    assert.ok(trace.steps.some((s) => s.diff.removedGlobals?.includes('temp')));
  });

  it('enforces step limits, memory limits, and sandbox restrictions cleanly', () => {
    const loopTrace = executeFastPythonTrace('while True:\n    pass', '', { maxSteps: 5 });
    assert.equal(loopTrace.status, 'step_limit_exceeded');
    assert.equal(loopTrace.steps.length, 5);

    const memTrace = executeFastPythonTrace("s = 'x' * 700000\nprint(len(s))", '', {
      memoryMiB: 1,
    });
    assert.equal(memTrace.status, 'memory_limit_exceeded');
    assert.equal(memTrace.metadata.truncated, true);

    for (const blocked of ['import os', 'import js', "open('secret.txt')"]) {
      const sb = executeFastPythonTrace(blocked, '');
      assert.equal(sb.status, 'runtime_error', `Expected sandbox error for: ${blocked}`);
    }
  });

  it('routes all 6 Data Science presets to pyodide tier', () => {
    assert.equal(PYTHON_DS_PRESETS.length, 6);
    for (const preset of PYTHON_DS_PRESETS) {
      assert.equal(classifyPythonEngine(preset.code).tier, 'pyodide', `DS preset ${preset.id} should route to pyodide`);
    }
  });

  it('routes external DS libraries and unsupported syntax to pyodide tier', () => {
    assert.equal(classifyPythonEngine('import numpy as np\na = np.array([1, 2])').tier, 'pyodide');
    assert.equal(classifyPythonEngine('import pandas as pd').tier, 'pyodide');
    assert.equal(classifyPythonEngine('async def main():\n    pass').tier, 'pyodide');
    assert.equal(classifyPythonEngine('match x:\n    case 1:\n        pass').tier, 'pyodide');

    assert.throws(
      () => executeFastPythonTrace('z = 1 + 2j', ''),
      FastPythonFallbackError
    );
  });
});
