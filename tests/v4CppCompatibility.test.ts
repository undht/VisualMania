import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { clearStepCache, readArrayElements, resolveStepState } from '../src/types/traceHelpers';
import type { TracePayload } from '../src/types/trace';

const HAS_GPP = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;

function compareWithGpp(code: string, stdin = ''): TracePayload {
  const trace = executeCppTrace(code, stdin);
  assert.equal(trace.status, 'ok', JSON.stringify(trace.compileErrors ?? trace.runtimeError));

  // Verify forward & backward replay invariance
  const forward = trace.steps.map((_, i) => resolveStepState(trace, i));
  clearStepCache();
  for (let i = forward.length - 1; i >= 0; i--) {
    assert.deepEqual(resolveStepState(trace, i), forward[i]);
  }

  if (HAS_GPP) {
    const dir = mkdtempSync(join(tmpdir(), 'vm-v4-cpp-'));
    try {
      const src = join(dir, 'sol.cpp');
      const exe = join(dir, process.platform === 'win32' ? 'sol.exe' : 'sol');
      writeFileSync(src, code, 'utf8');
      execFileSync('g++', ['-std=c++17', src, '-o', exe], { timeout: 60000 });
      const nativeOut = execFileSync(exe, { input: stdin, encoding: 'utf8', timeout: 5000 }).replaceAll('\r\n', '\n');
      assert.equal(trace.fullStdout.replaceAll('\r\n', '\n'), nativeOut);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return trace;
}

test('Javi exact Sparse Table produces exact output, 6x3 matrix, lg array, and distinct st.st vs st.lg', () => {
  const javiCode = `#include <bits/stdc++.h>
using namespace std;

struct SparseTable {
    int n;
    int maxlog;
    vector<vector<int>> st;
    vector<int> lg;
    void build(const string &s) {
        n = s.size();
        lg.assign(n + 1, 0);
        lg[1] = 0;
        for (int i = 2; i <= n; i++) lg[i] = lg[i / 2] + 1;
        maxlog = lg[n] + 1;
        st.assign(n, vector<int>(maxlog, 0));
        for (int i = 0; i < n; i++) st[i][0] = (1 << (s[i] - 'a'));
        for (int j = 1; j < maxlog; j++) {
            for (int i = 0; i + (1 << j) <= n; i++) {
                st[i][j] = st[i][j - 1] | st[i + (1 << (j - 1))][j - 1];
            }
        }
    }
    int q(int l, int r) {
        int len = r - l + 1;
        int k = lg[len];
        return __builtin_popcount(st[l][k] | st[r - (1 << k) + 1][k]);
    }
};

int main() {
    string s = "patata";
    SparseTable st;
    st.build(s);
    int l = 2, r = 4;
    cout << "Entre las posiciones " << l << " y " << r << " hay " << st.q(l-1, r-1) << " carácteres diferentes";
}`;

  const trace = compareWithGpp(javiCode);
  assert.equal(
    trace.fullStdout,
    'Entre las posiciones 2 y 4 hay 2 carácteres diferentes'
  );

  // Inspect main's st struct right before return 0 (step length - 2)
  const ioStepIdx = trace.steps.findIndex((s) => s.eventType === 'io_write');
  assert.ok(ioStepIdx > 0);
  const stateAtPrint = resolveStepState(trace, ioStepIdx)!;
  const stVid = stateAtPrint.activeVarVids.st;
  assert.ok(stVid !== undefined);
  const stStruct = trace.valuePool[stVid];
  assert.equal(stStruct.kind, 'struct');
  assert.equal(stStruct.typeName, 'SparseTable');

  const nVal = trace.valuePool[stStruct.fields.n];
  assert.equal(nVal.kind, 'primitive');
  assert.equal(nVal.value, 6);

  const maxlogVal = trace.valuePool[stStruct.fields.maxlog];
  assert.equal(maxlogVal.kind, 'primitive');
  assert.equal(maxlogVal.value, 3);

  const lgArr = trace.valuePool[stStruct.fields.lg];
  assert.equal(lgArr.kind, 'array');
  const lgNums = readArrayElements(lgArr).map((v) => (trace.valuePool[v] as { value: number }).value);
  assert.deepEqual(lgNums, [0, 0, 1, 1, 2, 2, 2]);

  const stMat = trace.valuePool[stStruct.fields.st];
  assert.equal(stMat.kind, 'array');
  const matrix = readArrayElements(stMat).map((rowVid) => {
    const rowVal = trace.valuePool[rowVid];
    assert.equal(rowVal.kind, 'array');
    return readArrayElements(rowVal).map((cv) => (trace.valuePool[cv] as { value: number }).value);
  });
  assert.deepEqual(matrix, [
    [32768, 32769, 557057],
    [1, 524289, 524289],
    [524288, 524289, 524289],
    [1, 524289, 0],
    [524288, 524289, 0],
    [1, 0, 0],
  ]);
});

test('vector::assign 1D/2D, row independence, resize(n) on nested containers, and std::fill/iota/accumulate', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
  vector<int> a;
  a.assign(4, 5);
  a.resize(6);
  fill(a.begin() + 4, a.end(), 9);
  vector<int> b(3);
  iota(b.begin(), b.end(), 10);
  int sumB = accumulate(b.begin(), b.end(), 0);

  vector<vector<int>> mat(3, vector<int>(4, 0));
  mat[0][0] = 10;
  vector<vector<int>> dp;
  dp.assign(2, vector<int>(3, 7));
  dp[1][2] = 99;

  vector<vector<int>> adj;
  adj.resize(3);
  adj[1].push_back(2);

  cout << a[0] << "," << a[4] << "," << sumB << "|";
  cout << mat[0][0] << "," << mat[1][0] << "," << mat[2][0] << "|";
  cout << dp[0][2] << "," << dp[1][2] << "|" << adj[0].size() << "," << adj[1][0];
}`;
  const trace = compareWithGpp(code);
  assert.equal(trace.fullStdout, '5,9,33|10,0,0|7,99|0,2');
});

test('GCC built-ins, 64-bit masks with char/bool promotion, and stoll', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
  unsigned int a = 12;
  unsigned long long b = (1ULL << 40) + 8;
  bool flag = true;
  long long m = (1LL << 45) | flag;
  long long big = stoll("9007199254740993");
  cout << __builtin_popcount(a) << "," << __builtin_popcountll(b) << ",";
  cout << __builtin_clz(a) << "," << __builtin_clzll(b) << ",";
  cout << __builtin_ctz(a) << "," << __builtin_ctzll(b) << ",";
  cout << __lg(a) << "," << __lg(b) << "," << m << "," << big;
}`;
  const trace = compareWithGpp(code);
  assert.equal(trace.fullStdout, '2,2,28,23,2,3,3,40,35184372088833,9007199254740993');
});

test('CP idioms: function-like macros, using/typedef, east-const, ternary assign, char arithmetic, and refs', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
using ll = long long;
typedef vector<int> vi;
#define pb push_back
#define all(x) x.begin(), x.end()
#define sz(x) ((int)(x).size())

void mutateVec(vi &v, int const &delta) {
  for (int i = 0; i < sz(v); i++) v[i] += delta;
}

int main() {
  vi v;
  v.pb(30); v.pb(10); v.pb(20);
  sort(all(v));
  mutateVec(v, 5);
  int x = 0, y = 0;
  bool cond = true;
  cond ? x = 7 : y = 9;
  string s = "patata";
  swap(s[0], s[5]);
  int diff = s[1] - 'a';
  ll mask = 1LL << 40;
  cout << v[0] << "," << v[2] << "," << x << "," << y << "," << s << "," << diff << "," << mask;
}`;
  const trace = compareWithGpp(code);
  assert.equal(trace.fullStdout, '15,35,7,0,aatatp,0,1099511627776');
});

test('Structs: shadowing, this->, implicit sibling recursion, nested structs, vectors of structs, multi-arg ctor init', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;

struct Box {
  int x = 1;
  vector<int> data;
  Box(int n, int v = 4) : data(n, v) {
    int x = 99;
    this->x = n + 10;
    if (x == 99) {
      int y = 2;
      this->x += y;
    }
  }
  int sumRec(int idx) {
    if (idx >= (int)data.size()) return 0;
    return data[idx] + sumRec(idx + 1);
  }
};

struct Outer {
  struct Inner {
    int a, b;
    Inner(int a = 1, int b = 2) : a(a), b(b) {}
  };
  Inner in;
  int tag = 5;
};

int add(int a, int b) { return a + b; }
int add(int a, int b, int c) { return a + b + c; }

int main() {
  Box b(3);
  vector<Outer> vec;
  vec.push_back(Outer{Outer::Inner(7, 8), 42});
  vec.back().in.a = 10;
  cout << b.x << "," << b.sumRec(0) << "," << vec[0].in.a << "," << vec[0].tag << "," << add(1, 2) << "," << add(1, 2, 3);
}`;
  const trace = compareWithGpp(code);
  assert.equal(trace.fullStdout, '15,12,10,42,3,6');
});

test('STL containers: map::insert, multiset::erase, iterators, deque indexing, vector comparisons', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
  map<int, string> mp;
  mp.insert({2, "two"});
  mp.insert({1, "one"});
  auto it = mp.find(2);
  string f = (it != mp.end()) ? it->second : "none";

  multiset<int> ms = {1, 2, 2, 3};
  ms.erase(ms.find(2));
  int c1 = ms.count(2);
  ms.erase(2);
  int c2 = ms.count(2);

  deque<int> dq = {10, 20, 30};
  dq[1] = 99;

  vector<int> v1 = {1, 2}, v2 = {1, 3};
  cout << f << "," << c1 << "," << c2 << "," << dq[1] << "," << (v1 < v2) << "," << (v1 == v2);
}`;
  const trace = compareWithGpp(code);
  assert.equal(trace.fullStdout, 'two,1,0,99,1,0');
});
