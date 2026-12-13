import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { resolveStepState } from '../src/types/traceHelpers';
import { analyzeRecursionState } from '../src/visualizers/structures/recursionAnalyzer';
import { analyzeDpTableState, analyzeUfdsState } from '../src/visualizers/structures/algorithmAnalyzers';
import { getBitmaskBigInt } from '../src/visualizers/BitmaskVisualizer';
import { sameHoveredEntity } from '../src/visualizers/lenses/HoverContext';
import { extractStructureCandidates, interpretCandidateView } from '../src/visualizers/structures/extractor';

test('B7: Recursion analyzer enforces causal returnedAtStep hiding, Call Stack, Flamegraph, and Safe DAG guard', () => {
  // 1. Pure Fibonacci: safe DAG enabled, causal return values hidden until returnedAtStep
  const pureFib = `#include <bits/stdc++.h>
using namespace std;
int fib(int n) {
    if (n <= 1) return n;
    return fib(n - 1) + fib(n - 2);
}
int main() {
    cout << fib(4);
}`;
  const tPure = executeCppTrace(pureFib, '');
  assert.equal(tPure.status, 'ok');
  assert.equal(tPure.fullStdout, '3');

  // Early step inside first fib(2) call: root fib(4) is in callStack with returnValue === null (no future leakage!)
  const midStep = Math.floor(tPure.steps.length / 3);
  const midAnalysis = analyzeRecursionState(tPure, midStep, 'fib');
  assert.ok(midAnalysis);
  const rootMid = midAnalysis.treeNodes.find((n) => n.parentFrameId === null);
  assert.ok(rootMid);
  assert.equal(rootMid.returnValue, null, 'Root return value must not leak before returnedAtStep');
  assert.ok(midAnalysis.callStackFrames.length >= 2);
  assert.ok(midAnalysis.flameBars.every((b) => b.endStep <= midStep));

  // End step before main exits: DAG grouping is safe for pure fib(4) and reduces 9 tree calls -> 5 unique DAG subproblems
  const liveEnd = tPure.steps.length - 3;
  const endAnalysis = analyzeRecursionState(tPure, liveEnd, 'fib');
  assert.ok(endAnalysis);
  assert.equal(endAnalysis.canGroupDag, true);
  assert.ok(endAnalysis.dagNodes.length < endAnalysis.treeNodes.length);

  // 2. Impure recursion mutating external array: MUST disable DAG grouping!
  const impureRec = `#include <bits/stdc++.h>
using namespace std;
vector<int> vis = {0, 0, 0};
int dfs(int x) {
    if (x == 0) return 0;
    vis[x]++;
    return dfs(x - 1) + vis[x];
}
int main() {
    int a = dfs(1);
    int b = dfs(1);
    cout << a << " " << b;
}`;
  const tImpure = executeCppTrace(impureRec, '');
  assert.equal(tImpure.status, 'ok');
  assert.equal(tImpure.fullStdout, '1 2');
  const impureEnd = analyzeRecursionState(tImpure, tImpure.steps.length - 2, 'dfs');
  assert.ok(impureEnd);
  assert.equal(impureEnd.canGroupDag, false);
});

test('B7: Recursion Memoization lens extracts memo table entries and Python @lru_cache elides self', () => {
  const pyMemo = `from functools import lru_cache
class Solver:
    @lru_cache(maxsize=None)
    def f(self, n):
        if n <= 1:
            return n
        return self.f(n - 1) + self.f(n - 2)
s = Solver()
print(s.f(5))
`;
  const tPy = executeFastPythonTrace(pyMemo, '');
  assert.equal(tPy.status, 'ok');
  assert.equal(tPy.fullStdout.trim(), '5');

  const analysis = analyzeRecursionState(tPy, tPy.steps.length - 1, 'f');
  assert.ok(analysis);
  assert.ok(analysis.treeNodes.some((n) => n.state === 'memo_hit'));
  assert.ok(analysis.treeNodes.every((n) => !n.compactArgs.includes('self=')));
});

test('B8: DP analyzer extracts causal reads -> write dependency arrows, ragged rows, and interval DP', () => {
  const dpCode = `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<vector<int>> dp = {{1, 1, 1}, {1, 0, 0}};
    dp[1][1] = dp[0][1] + dp[1][0];
    cout << dp[1][1];
}`;
  const tr = executeCppTrace(dpCode, '');
  assert.equal(tr.status, 'ok');
  assert.equal(tr.fullStdout, '2');

  const writeStep = tr.steps.findIndex((s) =>
    s.accesses?.some((a) => a.target === 'dp' && a.op === 'write' && a.indices?.[0] === 1 && a.indices?.[1] === 1)
  );
  assert.ok(writeStep > 0);
  const analysis = analyzeDpTableState(tr, writeStep, 'dp');
  assert.ok(analysis);
  assert.deepEqual(analysis.activeWrite, { r: 1, c: 1 });
  assert.ok(analysis.sourceReads.some((c) => c.r === 0 && c.c === 1));
  assert.ok(analysis.sourceReads.some((c) => c.r === 1 && c.c === 0));

  // Ragged rows & interval DP [l][r]
  const intervalCode = `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<vector<int>> dp(3);
    dp[0] = {1, 2};
    dp[1] = {3, 4, 5};
    dp[2] = {6, 7, 8};
    int l = 0, r = 1;
    dp[l][r] = dp[l + 1][r] + 1;
    cout << dp[0][1];
}`;
  const tRagged = executeCppTrace(intervalCode, '');
  assert.equal(tRagged.status, 'ok');
  const raggedEnd = analyzeDpTableState(tRagged, tRagged.steps.length - 2, 'dp');
  assert.ok(raggedEnd);
  assert.equal(raggedEnd.numRows, 3);
  assert.equal(raggedEnd.maxCols, 3);
  assert.equal(raggedEnd.isIntervalDp, true);
});

test('B8: Bitmask 64-bit parsing preserves upper bits without 32-bit truncation', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
    long long mask = (1LL << 50) | 13LL;
    cout << mask;
}`;
  const tr = executeCppTrace(code, '');
  assert.equal(tr.status, 'ok');
  assert.equal(tr.fullStdout, '1125899906842637');

  const stepIdx = tr.steps.length - 2;
  const maskVid = resolveStepState(tr, stepIdx)?.activeVarVids.mask;
  assert.ok(maskVid !== undefined);
  const parsed = getBitmaskBigInt(tr.valuePool[maskVid]);
  assert.equal(parsed, (1n << 50n) | 13n);
  assert.equal(((parsed ?? 0n) >> 50n) & 1n, 1n);
});

test('B8: UFDS analyzer handles negative-size roots, detached cycles, and Python self elision', () => {
  const negRootCode = `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<int> p = {-3, 0, 0};
    cout << p[0];
}`;
  const tNeg = executeCppTrace(negRootCode, '');
  const uNeg = analyzeUfdsState(tNeg, tNeg.steps.length - 2, 'p');
  assert.ok(uNeg);
  assert.equal(uNeg.rootCount, 1);
  const rootNode = uNeg.nodes.find((nd) => nd.id === 0);
  assert.ok(rootNode);
  assert.equal(rootNode.isRoot, true);
  assert.equal(rootNode.badge, 'sz=3');

  const cycleCode = `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<int> p = {1, 0, 2};
    cout << p[2];
}`;
  const tCycle = executeCppTrace(cycleCode, '');
  const uCycle = analyzeUfdsState(tCycle, tCycle.steps.length - 2, 'p');
  assert.ok(uCycle);
  assert.equal(uCycle.hasCycle, true);
  assert.equal(uCycle.nodes.length, 3);

  const pyDsu = `class DSU:
    def __init__(self, n):
        self.parent = list(range(n))
    def find(self, x):
        if self.parent[x] != x:
            self.parent[x] = self.find(self.parent[x])
        return self.parent[x]
d = DSU(3)
d.parent[1] = 0
print(d.find(1))
`;
  const tPy = executeFastPythonTrace(pyDsu, '');
  assert.equal(tPy.status, 'ok');
  const findStep = tPy.steps.findIndex((_, idx) => {
    const a = analyzeUfdsState(tPy, idx, 'd.parent');
    return a?.inFindCall && a.findActiveNodes.has(1);
  });
  assert.ok(findStep >= 0, 'UFDS find() call should highlight numeric x even when first Python arg is self');
});

test('B8/B9: Cross-lens HoveredEntity matching and manual interpretation views work cleanly', () => {
  assert.equal(
    sameHoveredEntity(
      { structureId: 'st.st', indices: [1, 2], range: [1, 3] },
      { structureId: 'st.st', indices: [1, 2], range: [1, 3] }
    ),
    true
  );
  assert.equal(
    sameHoveredEntity(
      { structureId: 'st.st', indices: [1, 2] },
      { structureId: 'st.st', indices: [1, 3] }
    ),
    false
  );
  assert.equal(sameHoveredEntity({ nodeId: 5 }, { nodeId: '5' }), false);
  assert.equal(sameHoveredEntity(null, null), true);

  const matCode = `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<vector<int>> a(2, vector<int>(3, 0));
    a[0][1] = 7;
    cout << a[0][1];
}`;
  const tr = executeCppTrace(matCode, '');
  const cands = extractStructureCandidates(tr, tr.steps.length - 2);
  const cand = cands.find((c) => c.varPath === 'a');
  assert.ok(cand);
  assert.equal(interpretCandidateView(cand, 'sparse_table').type, 'sparse_table');
  assert.equal(interpretCandidateView(cand, 'dp_heatmap').options?.mode, 'heatmap');
  assert.equal(interpretCandidateView(cand, 'graph_matrix').type, 'graph');
  assert.equal(interpretCandidateView(cand, 'graph_matrix').options?.mode, 'adj_matrix');
  assert.equal(interpretCandidateView(cand, 'graph_adj').options?.mode, 'adj_list');
  assert.equal(interpretCandidateView(cand, 'auto').type, cand.view.type);
});
