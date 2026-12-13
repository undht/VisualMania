import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { analyzeSegTreeState } from '../src/visualizers/structures/segTreeAnalyzer';

test('B6: C++ recursive 1-indexed Segment Tree (both *2 and <<1) and query states work name-independently', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;

int n = 4;
vector<int> a = {3, 7, 11, 15};
vector<int> sg(16, 0);

void build(int v, int tl, int tr) {
    if (tl == tr) {
        sg[v] = a[tl];
    } else {
        int tm = (tl + tr) / 2;
        build(v << 1, tl, tm);
        build(v << 1 | 1, tm + 1, tr);
        sg[v] = sg[v << 1] + sg[v << 1 | 1];
    }
}

int query(int v, int tl, int tr, int ql, int qr) {
    if (ql > tr || qr < tl) return 0;
    if (ql <= tl && tr <= qr) return sg[v];
    int tm = (tl + tr) / 2;
    return query(v * 2, tl, tm, ql, qr) + query(v * 2 + 1, tm + 1, tr, ql, qr);
}

int main() {
    build(1, 0, n - 1);
    cout << query(1, 0, n - 1, 1, 2);
}`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(trace.fullStdout, '18');

  // During build, activeQueryRange must be null; after root build finishes (last line 15 step), sg[1] == 36
  const buildSteps = trace.steps.filter((s) => s.line === 15);
  assert.ok(buildSteps.length >= 3);
  const firstBuildAnalysis = analyzeSegTreeState(trace, buildSteps[0].stepIndex, 'sg');
  assert.ok(firstBuildAnalysis);
  assert.equal(firstBuildAnalysis.variant, 'recursive_1idx');
  assert.equal(firstBuildAnalysis.n, 4);
  assert.equal(firstBuildAnalysis.activeQueryRange, null);

  const lastBuildAnalysis = analyzeSegTreeState(trace, buildSteps[buildSteps.length - 1].stepIndex, 'sg');
  assert.ok(lastBuildAnalysis);
  assert.equal(lastBuildAnalysis.nodes.find((nd) => nd.nodeIdx === 1)?.value, '36');

  // During query(1, 0, 3, 1, 2), activeQueryRange is [1, 2]
  const qStep = trace.steps.findIndex((s) => s.line === 21);
  assert.ok(qStep > buildSteps[0].stepIndex);
  const qAnalysis = analyzeSegTreeState(trace, qStep, 'sg');
  assert.ok(qAnalysis);
  assert.deepEqual(qAnalysis.activeQueryRange, [1, 2]);
});

test('B6: C++ recursive 0-indexed Segment Tree (2*v+1 / 2*v+2) roots at 0 with exact ranges', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;

void build(vector<int> &arr, const vector<int> &src, int v, int tl, int tr) {
    if (tl == tr) { arr[v] = src[tl]; return; }
    int mid = (tl + tr) / 2;
    build(arr, src, 2 * v + 1, tl, mid);
    build(arr, src, 2 * v + 2, mid + 1, tr);
    arr[v] = arr[2 * v + 1] + arr[2 * v + 2];
}

int main() {
    int n = 4;
    vector<int> src = {2, 4, 6, 8};
    vector<int> arr(4 * n, 0);
    build(arr, src, 0, 0, n - 1);
    cout << arr[0] << " " << arr[1] << " " << arr[2];
}`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(trace.fullStdout, '20 6 14');

  const endAnalysis = analyzeSegTreeState(trace, trace.steps.length - 2, 'arr');
  assert.ok(endAnalysis);
  assert.equal(endAnalysis.variant, 'recursive_0idx');
  const root = endAnalysis.nodes.find((nd) => nd.nodeIdx === 0);
  const c1 = endAnalysis.nodes.find((nd) => nd.nodeIdx === 1);
  const c2 = endAnalysis.nodes.find((nd) => nd.nodeIdx === 2);
  assert.ok(root && c1 && c2);
  assert.equal(root.value, '20');
  assert.deepEqual([root.l, root.r], [0, 3]);
  assert.deepEqual([c1.l, c1.r], [0, 1]);
  assert.deepEqual([c2.l, c2.r], [2, 3]);
});

test('B6: C++ struct-encapsulated Segment Tree with Lazy Propagation resolves fields and push()', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;

struct SegTree {
    int n;
    vector<long long> tr;
    vector<long long> lazy;
    void init(int sz) {
        n = sz;
        tr.assign(4 * n, 0);
        lazy.assign(4 * n, 0);
    }
    void push(int v, int tl, int trR) {
        if (lazy[v] == 0) return;
        int tm = (tl + trR) / 2;
        tr[2 * v] += lazy[v] * (tm - tl + 1);
        lazy[2 * v] += lazy[v];
        tr[2 * v + 1] += lazy[v] * (trR - tm);
        lazy[2 * v + 1] += lazy[v];
        lazy[v] = 0;
    }
    void add(int v, int tl, int trR, int ql, int qr, long long val) {
        if (ql > trR || qr < tl) return;
        if (ql <= tl && trR <= qr) {
            tr[v] += val * (trR - tl + 1);
            lazy[v] += val;
            return;
        }
        push(v, tl, trR);
        int tm = (tl + trR) / 2;
        add(2 * v, tl, tm, ql, qr, val);
        add(2 * v + 1, tm + 1, trR, ql, qr, val);
        tr[v] = tr[2 * v] + tr[2 * v + 1];
    }
    long long qry(int v, int tl, int trR, int ql, int qr) {
        if (ql > trR || qr < tl) return 0;
        if (ql <= tl && trR <= qr) return tr[v];
        push(v, tl, trR);
        int tm = (tl + trR) / 2;
        return qry(2 * v, tl, tm, ql, qr) + qry(2 * v + 1, tm + 1, trR, ql, qr);
    }
};

int main() {
    SegTree st;
    st.init(4);
    st.add(1, 0, 3, 0, 3, 5);
    cout << st.qry(1, 0, 3, 1, 2);
}`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(trace.fullStdout, '10');

  // Inside push step, lazy array and push detection must be visible on st.tr
  const pushStep = trace.steps.findIndex((s) => s.line === 16);
  assert.ok(pushStep >= 0);
  const analysis = analyzeSegTreeState(trace, pushStep, 'st.tr');
  assert.ok(analysis);
  assert.equal(analysis.lazyPath, 'st.lazy');
  assert.equal(analysis.activePushFromIdx, 1);
  assert.equal(analysis.nodes.find((nd) => nd.nodeIdx === 1)?.hasPendingLazy, true);
});

test('B6: Iterative 2*n Segment Tree handles pow2 and non-pow2 n=5 with exact non-contiguous node leaf sets', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n = 5;
    vector<int> seg(2 * n, 0);
    for (int i = 0; i < n; i++) seg[n + i] = i + 1;
    for (int i = n - 1; i > 0; --i) seg[i] = seg[i << 1] + seg[i << 1 | 1];
    int ql = 1, qr = 4, res = 0;
    for (int l = ql + n, r = qr + n; l < r; l >>= 1, r >>= 1) {
        if (l & 1) res += seg[l++];
        if (r & 1) res += seg[--r];
    }
    cout << seg[1] << " " << res;
}`;
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(trace.fullStdout, '15 9');

  const analysis = analyzeSegTreeState(trace, trace.steps.length - 2, 'seg');
  assert.ok(analysis);
  assert.equal(analysis.variant, 'iterative');
  assert.equal(analysis.n, 5);
  // For n=5: node 2 combines leaf 4 (slot 4 -> idx 0? wait: slots 5..9 are leaves 0..4.
  // node 4 covers [8,9] -> leaves 3,4; node 2 combines 4 ([3,4]) and 5 (leaf 0) -> non-contiguous {0, 3, 4}!)
  const node2 = analysis.nodes.find((nd) => nd.nodeIdx === 2);
  assert.ok(node2);
  assert.equal(node2.isContiguous, false);
  assert.deepEqual(node2.coveredLeaves, [0, 3, 4]);
  assert.deepEqual(node2.segments, [
    [0, 0],
    [3, 4],
  ]);
});

test('B6: Python recursive, closure, class, and iterative Segment Tree variants execute and analyze cleanly', () => {
  // 1. Python class + recursive
  const pyClass = `class SegTree:
    def __init__(self, a):
        self.n = len(a)
        self.tree = [0] * (4 * self.n)
        self.build(a, 1, 0, self.n - 1)
    def build(self, a, v, tl, tr):
        if tl == tr:
            self.tree[v] = a[tl]
        else:
            tm = (tl + tr) // 2
            self.build(a, v * 2, tl, tm)
            self.build(a, v * 2 + 1, tm + 1, tr)
            self.tree[v] = self.tree[v * 2] + self.tree[v * 2 + 1]

st = SegTree([1, 3, 5, 7])
print(st.tree[1])
`;
  const tClass = executeFastPythonTrace(pyClass, '');
  assert.equal(tClass.status, 'ok', JSON.stringify(tClass.runtimeError));
  assert.equal(tClass.fullStdout.trim(), '16');

  // 2. Python closure recursive
  const pyClosure = `def run():
    a = [2, 4, 6, 8]
    n = len(a)
    tree = [0] * (4 * n)
    def build(v, tl, tr):
        if tl == tr:
            tree[v] = a[tl]
        else:
            tm = (tl + tr) // 2
            build(v * 2, tl, tm)
            build(v * 2 + 1, tm + 1, tr)
            tree[v] = tree[v * 2] + tree[v * 2 + 1]
    build(1, 0, n - 1)
    print(tree[1])
run()
`;
  const tClosure = executeFastPythonTrace(pyClosure, '');
  assert.equal(tClosure.status, 'ok', JSON.stringify(tClosure.runtimeError));
  assert.equal(tClosure.fullStdout.trim(), '20');

  // 3. Python iterative 2N non-pow2
  const pyIter = `n = 5
seg = [0] * (2 * n)
for i in range(n):
    seg[n + i] = i + 1
for i in range(n - 1, 0, -1):
    seg[i] = seg[i << 1] + seg[i << 1 | 1]
print(seg[1])
`;
  const tIter = executeFastPythonTrace(pyIter, '');
  assert.equal(tIter.status, 'ok', JSON.stringify(tIter.runtimeError));
  assert.equal(tIter.fullStdout.trim(), '15');
  const iterAnalysis = analyzeSegTreeState(tIter, tIter.steps.length - 1, 'seg');
  assert.ok(iterAnalysis);
  assert.equal(iterAnalysis.variant, 'iterative');
  assert.deepEqual(iterAnalysis.nodes.find((x) => x.nodeIdx === 2)?.coveredLeaves, [0, 3, 4]);
});
