import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeCppTrace as run } from '../src/engines/cpp/tracer';
import { normalizeLimits } from '../src/engines/limits';
import { parseVizDirectives } from '../src/engines/directives';
import { CPP_PRESETS } from '../src/presets/cppPresets';
import { PYTHON_CP_PRESETS } from '../src/presets/pythonPresets';
import { clearStepCache, resolveStepState, getStdoutAtStep, parseTraceNumber } from '../src/types/traceHelpers';
import { buildOpsProfile } from '../src/analysis/opsProfiler';
import { detectCpTraps } from '../src/analysis/cpTraps';
import { evaluateWatchExpression } from '../src/analysis/watchEval';
import { escapeXml } from '../src/utils/exportVisualizer';
import type { TracePayload } from '../src/types/trace';

function replay(trace: TracePayload) {
  assert.equal(trace.status, 'ok', JSON.stringify(trace.runtimeError ?? trace.compileErrors));
  assert.ok(trace.steps.length);
  const forward = trace.steps.map((_, i) => resolveStepState(trace, i));
  clearStepCache();
  for (let i = forward.length - 1; i >= 0; i--) assert.deepEqual(resolveStepState(trace, i), forward[i]);
  assert.equal(getStdoutAtStep(trace, forward.length - 1), trace.fullStdout);
}

const PYTHON_BIN =
  [process.env.PYTHON, 'python3', 'python']
    .filter((c): c is string => Boolean(c))
    .find((cmd) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0) ?? 'python3';

for (const p of CPP_PRESETS) test('C++ ' + p.id, () => replay(run(p.code, p.stdin)));
for (const p of PYTHON_CP_PRESETS) test('Python ' + p.id, () => {
  const result = spawnSync(PYTHON_BIN, ['-B', '-X', 'utf8', 'tests/trace_bridge.py'], {
    input: JSON.stringify([p.code, p.stdin, 5000, JSON.stringify(parseVizDirectives(p.code))]),
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
  });
  assert.equal(result.status, 0, result.stderr || String(result.error ?? 'Python process failed'));
  replay(JSON.parse(result.stdout));
});

const cpp = (body: string, stdin = '') => run('int main(){' + body + '}', stdin);
for (const [body, expected] of [
  ['long long x=1;cout<<(x<<40);', '1099511627776'],
  ['long long x=9007199254740993;cout<<x;', '9007199254740993'],
  ['long long x=9007199254740993;x++;x+=2;cout<<x;', '9007199254740996'],
  ['cout<<true<<false;', '10'],
  ['cout<<boolalpha<<true<<noboolalpha<<false;', 'true0'],
  ['int x=0;{x=4;int x=2;}cout<<x;', '4'],
  ['cout<<(-5%2);', '-1'],
  ['cout<<__builtin_popcountll((1LL<<48)+1);', '2'],
  ['cout<<gcd(9007199254740993,3);', '3'],
  ['cout<<min(9007199254740993,9007199254740994);', '9007199254740993'],
  ['cout<<(1LL<<50);', '1125899906842624']
]) test(body, () => assert.equal(cpp(body).fullStdout, expected));
test('large stdin', () => assert.equal(cpp('long long x;cin>>x;cout<<x;', '9007199254740993').fullStdout, '9007199254740993'));
test('invalid expressions stop', () => {
  for (const body of ['int x=4;x%=0;', '{int x=3;}cout<<x;', 'for(int i=0;i<2;i++){}cout<<i;'])
    assert.equal(cpp(body).status, 'runtime_error', body);
});
test('limits preserve completed steps', () => {
  const a = run('int main(){while(true){}}', '', {maxSteps: 3});
  assert.equal(a.status, 'step_limit_exceeded');
  assert.equal(a.steps.length, 3);
  const b = run('int main(){int x=2;vector<int> v(2000000);}', '', {memoryMiB: 1});
  assert.equal(b.status, 'memory_limit_exceeded');
  assert.ok(b.steps.length);
  assert.equal(run('int main(){vector<int> v(100000);}', '', {memoryMiB: 64}).status, 'ok');
  assert.deepEqual(normalizeLimits({maxSteps: -1, memoryMiB: Infinity}), {maxSteps: 1, memoryMiB: 64});
});
test('ordinary calls are not recursive', () => {
  assert.equal(buildOpsProfile(run('int f(){return 3;} int main(){cout<<f();}')).recursiveCalls.at(-1), 0);
  assert.ok(buildOpsProfile(run(CPP_PRESETS[0].code, '5')).recursiveCalls.at(-1)! > 0);
});
test('directives and XML', () => {
  assert.equal(parseVizDirectives('# @viz graph(adj, directed=False)')[0].options.directed, false);
  assert.equal(parseVizDirectives('// @viz grid(maze, dist=dist)')[0].type, 'grid_maze');
  assert.equal(parseVizDirectives('// @viz tree(nodes)')[0].type, 'tree_list');
  assert.equal(parseVizDirectives('// @viz trie(trie, end=is_end)')[0].type, 'trie');
  assert.equal(escapeXml(`a<b & "c">'d'`), 'a&lt;b &amp; &quot;c&quot;&gt;&#39;d&#39;');
});

test('C++ scientific literals, digit separators, macros, casts, and lambdas', () => {
  assert.equal(cpp('const int MOD = 1e9 + 7; int x = 1\'000\'000; cout << MOD << "," << x;').fullStdout, '1000000007,1000000');
  assert.equal(cpp('long long INF = 1e18; cout << INF;').fullStdout, '1000000000000000000');
  assert.equal(cpp('int x = 0x; cout << x;').fullStdout, '0');
  const macroCode = `#define ll long long
#define pb push_back
#define MOD 1000000007
#include <bits/stdc++.h>
using namespace std;
int main() {
  using vi = vector<int>;
  vi a;
  a.pb(5); a.pb(2); a.pb(9);
  auto cmp = [&](int x, int y) -> bool { return x > y; };
  sort(a.begin(), a.end(), cmp);
  int sum = 0;
  auto acc = [&](int v) -> void { sum += v; };
  for (int i = 0; i < (int)a.size(); i++) acc(a[i]);
  auto fact = [&](auto&& self, int n) -> ll {
    if (n <= 1) return 1;
    return n * self(self, n - 1);
  };
  cout << a[0] << "," << sum << "," << fact(fact, 5) << "," << MOD;
  return 0;
}`;
  const res = run(macroCode);
  assert.equal(res.status, 'ok', JSON.stringify(res.compileErrors ?? res.runtimeError));
  assert.equal(res.fullStdout, '9,16,120,1000000007');
});

test('C++ strict overflow wrap, 256-bit guard, BigInt trap & visualizer parsing', () => {
  const wrapped = run('int main(){ int x = 2147483647; x++; cout << x; }', '', { strictIntOverflow: true });
  assert.equal(wrapped.status, 'ok');
  assert.equal(wrapped.fullStdout, '-2147483648');

  const bounded = run('int main(){ long long x = 2; for (int i = 0; i < 40; i++) x = x * x; cout << x; }');
  assert.equal(bounded.status, 'runtime_error');

  const bigOverflow = cpp('int a = 1000000000; int b = a * a; cout << b;');
  const traps = detectCpTraps('int a = 1000000000; int b = a * a;', 'cpp', bigOverflow);
  assert.ok(traps.some((tr) => tr.key === 'traps.int32Overflow'));
  assert.equal(parseTraceNumber({ kind: 'primitive', typeName: 'long long', value: '1000000000000000000', role: 'general' }), 1e18);
});

test('watch expression evaluator & multi-trace WeakMap cache', () => {
  const t1 = cpp('vector<int> a = {3, 7, 11}; int i = 1; int s = a[i] + 4; cout << s;');
  const t2 = cpp('int x = 42; cout << x;');
  const s1 = t1.steps.findIndex((st) => st.eventType === 'io_write');
  const s2 = t2.steps.findIndex((st) => st.eventType === 'io_write');
  const st1 = resolveStepState(t1, s1);
  const st2 = resolveStepState(t2, s2);
  for (const expr of ['constructor', '__proto__', 'toString', '1+'.repeat(2048) + '1']) {
    assert.equal(evaluateWatchExpression(expr, t1, st1).ok, false);
  }
  assert.equal(evaluateWatchExpression('a[i] + 4', t1, st1).display, '11');
  assert.equal(evaluateWatchExpression('a.size() == 3 && s == 11', t1, st1).truthy, true);
  assert.equal(evaluateWatchExpression('len(a) == 3 and s > 20', t1, st1).truthy, false);
  assert.equal(evaluateWatchExpression('x == 42', t2, st2).truthy, true);
  // Resolving t1 again should still match cleanly with WeakMap cache
  assert.deepEqual(resolveStepState(t1, s1), st1);
});

test('2D character grids stored as vector<string> or vector<vector<char>> auto-detect as grid_maze', () => {
  const forest = run(
    `#include <bits/stdc++.h>
using namespace std;
int main() {
  int n, m; cin >> n >> m;
  vector<string> tablero(n);
  for (int i = 0; i < n; i++) cin >> tablero[i];
  tablero[0][2] = 'F';
  return 0;
}`,
    '3 4\nTFTT\nTTTT\nTEET\n'
  );
  assert.equal(forest.status, 'ok');
  assert.equal(forest.detectedViews.find((v) => v.primaryVars[0] === 'tablero')?.type, 'grid_maze');

  // Generic variable name with grid alphabet still auto-detects as grid_maze
  const genericGrid = cpp('vector<string> s = {"TFTT", "TTTT", "TEET"}; s[0][2] = \'F\';');
  assert.equal(genericGrid.detectedViews.find((v) => v.primaryVars[0] === 's')?.type, 'grid_maze');

  // 2D char matrix auto-detects as grid_maze
  const charMatrix = cpp('vector<vector<char>> b = {{\'T\', \'F\'}, {\'E\', \'T\'}};');
  assert.equal(charMatrix.detectedViews.find((v) => v.primaryVars[0] === 'b')?.type, 'grid_maze');

  // Ordinary word lists remain array_pointers, not grids
  const words = cpp('vector<string> words = {"cat", "car", "dog"};');
  assert.equal(words.detectedViews.find((v) => v.primaryVars[0] === 'words')?.type, 'array_pointers');

  // Numeric 2D grid keeps dp_table
  const numGrid = cpp('vector<vector<int>> grid = {{1, 2}, {3, 4}};');
  assert.equal(numGrid.detectedViews.find((v) => v.primaryVars[0] === 'grid')?.type, 'dp_table');
});

test('C++ struct methods, operator overloads, custom priority_queue comparator, and comma expressions', () => {
  const dijkstraCode = `#include <bits/stdc++.h>

using namespace std;

typedef long long ll;

struct Node {
  ll v, w;
};

struct Comparator {
  bool operator() (const Node &a, const Node &b) {
    return a.w > b.w;
  }
};

int main() {
  ios::sync_with_stdio(0);
  cin.tie(0);
  int t=1;
  while (t--) {
    int n, m; cin >> n >> m;

    vector<vector<Node>> adj(n);
    vector<ll> dist(n, INT_MAX);

    for (int i = 0; i < m; i++) {
      int u, v; cin >> u >> v;
      ll w; cin >> w;
      u--, v--;
      adj[u].push_back({v, w});
      adj[v].push_back({u, w});
    }

    priority_queue<Node, vector<Node>, Comparator> pq;

    dist[0] = 0LL;
    pq.push({0,0LL});

    while(!pq.empty()) {
      Node currNode = pq.top();
      int u = currNode.v;
      ll currDist = currNode.w;
      pq.pop();

      if (currDist > dist[u]) continue;

      for (const Node & vv : adj[u]) {
        int v = vv.v;
        ll newDist = vv.w;
        if (dist[v] > currDist + newDist) {
          dist[v] = currDist + newDist;
          pq.push({v, currDist + newDist});
        }
      }
    }

    cout << dist[n-1] << '\\n';
  }

  return 0;
}`;
  const dijkstraInput = '4 5\n1 4 100\n1 2 2\n2 4 10\n2 3 3\n3 4 1\n';
  const dijkstraTrace = run(dijkstraCode, dijkstraInput);
  replay(dijkstraTrace);
  assert.equal(dijkstraTrace.fullStdout, '6\n');
  assert.equal(dijkstraTrace.detectedViews.find((v) => v.primaryVars[0] === 'adj')?.type, 'graph');
  assert.equal(dijkstraTrace.detectedViews.find((v) => v.primaryVars[0] === 'pq')?.type, 'stl_container');

  // Differential check against native g++ when available
  if (spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0) {
    const dir = mkdtempSync(join(tmpdir(), 'visualmania-dijkstra-'));
    try {
      const srcPath = join(dir, 'dijkstra.cpp');
      const exePath = join(dir, process.platform === 'win32' ? 'dijkstra.exe' : 'dijkstra');
      writeFileSync(srcPath, dijkstraCode);
      execFileSync('g++', ['-std=c++17', srcPath, '-o', exePath], { timeout: 60000 });
      const nativeStdout = execFileSync(exePath, { input: dijkstraInput, encoding: 'utf8', timeout: 5000 }).replaceAll('\r\n', '\n');
      assert.equal(dijkstraTrace.fullStdout, nativeStdout);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  // Struct operator< inside priority_queue<Edge> and sort(edges.begin(), edges.end())
  const opLtCode = `#include <bits/stdc++.h>
using namespace std;
struct Edge {
  int u, w;
  bool operator<(const Edge &o) const {
    return w > o.w;
  }
};
int main() {
  priority_queue<Edge> pq;
  pq.push({1, 30});
  pq.push({2, 10});
  pq.push({3, 20});
  cout << pq.top().u << ",";
  pq.pop();
  cout << pq.top().u << "|";
  vector<Edge> edges = {{1, 30}, {2, 10}, {3, 20}};
  sort(edges.begin(), edges.end());
  for (const auto &e : edges) cout << e.u;
  return 0;
}`;
  const opLtTrace = run(opLtCode);
  replay(opLtTrace);
  assert.equal(opLtTrace.fullStdout, '2,3|132');

  // Struct constructors, member methods, this->field, Comparator() functor in sort(), and comma expressions
  const methodCommaCode = `#include <bits/stdc++.h>
using namespace std;
struct Item {
  int v, w;
  Item(int v, int w) : v(v), w(w) {}
  int cost() const { return this->v + this->w; }
  void bump(int w) { this->w += w; }
};
struct Cmp {
  bool operator()(const Item &a, const Item &b) const {
    return a.cost() < b.cost();
  }
};
int main() {
  Item x(2, 5);
  x.bump(3);
  vector<Item> items = {x, Item(1, 2)};
  sort(items.begin(), items.end(), Cmp());
  int u = 3, v = 5;
  u--, v--;
  int s = 0;
  for (int l = 0, r = 4; l < r; l++, r--) s += l + r;
  cout << items[0].cost() << "," << items[1].cost() << "," << u << "," << v << "," << s;
  return 0;
}`;
  const methodCommaTrace = run(methodCommaCode);
  replay(methodCommaTrace);
  assert.equal(methodCommaTrace.fullStdout, '3,10,2,4,8');
});

test('C++ stringstream supports TypeCtorExpr reassignment, copy-init, ref params, and recursive parsing', () => {
  const userParseCode = `#include <iostream>
#include <bits/stdc++.h>
using namespace std;
typedef long long ll;
stringstream ss;

ll parse(ll prof, ll sum){
  ll num;
  ss>>num;
  if(num==0){
      if(prof <=0){
          return 1;
      }
      return 0;
  }
  else{
      ll tempsum = sum;
      for(ll i = 0; i<num; ++i){
      sum += parse(prof-1, tempsum);}
  }
  return sum;
}
int main() {
    ll prof;
  while(cin>>prof){
    cin.ignore();
    string input;
    getline(cin, input);
    ss = stringstream(input);
    cout<<parse(prof, 0)<<"\\n";
  }
}`;
  const tr = run(userParseCode, '1\n2 0 1 0\n0\n0\n');
  replay(tr);
  assert.equal(tr.fullStdout, '2\n1\n');
  assert.ok(Object.keys(tr.callGraphNodes).length >= 5);

  const streamVariantsCode = `#include <bits/stdc++.h>
using namespace std;
int readNext(stringstream& s) {
  int v = -1;
  s >> v;
  return v;
}
int main() {
  stringstream a = stringstream("10 20");
  int x = readNext(a);
  int y = readNext(a);
  istringstream b("30 40");
  b = istringstream("50 60");
  int p = 0, q = 0;
  b >> p >> q;
  ostringstream out;
  out << x << "," << y << "," << p << "," << q;
  cout << out.str();
  return 0;
}`;
  const tr2 = run(streamVariantsCode);
  replay(tr2);
  assert.equal(tr2.fullStdout, '10,20,50,60');
});

