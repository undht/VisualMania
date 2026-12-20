import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { resolveStepState } from '../src/types/traceHelpers';

function hasTool(tool: string, args: string[]): boolean {
  return spawnSync(tool, args, { stdio: 'ignore' }).status === 0;
}

const HAS_GPP = hasTool('g++', ['--version']);
const PYTHON_BIN =
  [process.env.PYTHON, 'python3', 'python']
    .filter(Boolean)
    .find((c) => hasTool(c as string, ['--version'])) ?? null;

interface CppCase {
  name: string;
  code: string;
  stdin?: string;
  strict?: boolean;
}

const CPP_CASES: CppCase[] = [
  {
    name: 'signed_wrap_and_64bit',
    strict: true,
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  int a = 2147483647; a++; cout << a << "\\n";
  int b = 100000; cout << b * b << "\\n";
  int c = INT_MIN; c--; cout << c << "\\n";
  long long d = 1LL << 62; d *= 4; cout << d << "\\n";
  long long mix = 2147483647 + 1LL; cout << mix << "\\n";
  return 0;
}`,
  },
  {
    name: 'unsigned_wrap_and_div',
    strict: true,
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  unsigned int a = 0; a--; cout << a << "\\n";
  unsigned long long b = 0; b--; cout << b << "\\n";
  unsigned int c = 4000000000u; c += 1000000000u; cout << c << "\\n";
  unsigned int big = -1; cout << big / 10 << " " << big % 10 << "\\n";
  cout << (0u - 1u) / 7u << "\\n";
  return 0;
}`,
  },
  {
    name: 'negative_division_and_modulo',
    strict: true,
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  int a = -7, b = 3, c = -3;
  cout << a / b << " " << a % b << " " << 7 / c << " " << 7 % c << " " << a % c << "\\n";
  long long x = -1000000000007LL, y = 1000003LL;
  cout << x / y << " " << x % y << "\\n";
  return 0;
}`,
  },
  {
    name: 'recursion_depth',
    code: `#include <bits/stdc++.h>
using namespace std;
int sum(int n){ return n == 0 ? 0 : n + sum(n - 1); }
int main(){ cout << sum(40) << "\\n"; return 0; }`,
  },
  {
    name: 'block_and_loop_shadowing',
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  int x = 1;
  { int x = 2; { x += 3; } cout << x << " "; }
  cout << x << "\\n";
  for (int i = 0; i < 2; i++) { int x = i * 10; cout << x << " "; }
  cout << x << "\\n";
  int y = 5;
  if (y > 0) { int y = 9; cout << y << " "; }
  cout << y << "\\n";
  return 0;
}`,
  },
  {
    name: 'custom_sort_comparators',
    code: `#include <bits/stdc++.h>
using namespace std;
struct ByAbs { bool operator()(int a, int b) const { return abs(a) < abs(b); } };
struct Node { int x, y; };
bool cmpNode(const Node &a, const Node &b){ return a.x > b.x || (a.x == b.x && a.y < b.y); }
int main(){
  vector<int> v = {-5, 3, -1, 4, -2};
  sort(v.begin(), v.end(), ByAbs());
  for (int x : v) cout << x << " "; cout << "\\n";
  vector<int> w = {3, 1, 4, 1, 5, 9, 2, 6};
  sort(w.begin(), w.end(), greater<int>());
  for (int x : w) cout << x; cout << "\\n";
  vector<Node> ns = {{2, 5}, {2, 1}, {3, 0}, {1, 9}};
  sort(ns.begin(), ns.end(), cmpNode);
  for (auto &n : ns) cout << n.x << ":" << n.y << " "; cout << "\\n";
  vector<int> lambda = {5, 1, 4, 2, 3};
  sort(lambda.begin(), lambda.end(), [](int a, int b){
    return (a % 2) != (b % 2) ? (a % 2) > (b % 2) : a < b;
  });
  for (int x : lambda) cout << x << " "; cout << "\\n";
  stable_sort(v.begin(), v.end(), ByAbs());
  for (int x : v) cout << x << " "; cout << "\\n";
  return 0;
}`,
  },
  {
    name: 'stringstream_edges',
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  stringstream ss("10 20\\n30 40\\n50");
  int a, b, c, d, e; ss >> a >> b >> c >> d >> e;
  cout << a << "," << b << "," << c << "," << d << "," << e
       << " eof=" << ss.eof() << " fail=" << ss.fail() << "\\n";
  stringstream words("hello world foo");
  string w; int cnt = 0; while (words >> w) cnt++;
  cout << cnt << "\\n";
  stringstream neg("-12 +34 -5"); int x, y, z; neg >> x >> y >> z;
  cout << x << " " << y << " " << z << "\\n";
  stringstream fl("3.5 2.25"); double p, q; fl >> p >> q;
  cout << p << " " << q << "\\n";
  ostringstream os; os << fixed << setprecision(3) << 1.23456;
  cout << os.str() << "\\n";
  return 0;
}`,
  },
  {
    name: 'getline_after_cin_with_ignore',
    stdin: '3\nhello world\nsecond line\n',
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  int n; cin >> n;
  cin.ignore(numeric_limits<streamsize>::max(), '\\n');
  string line; getline(cin, line); cout << n << "[" << line << "]\\n";
  getline(cin, line); cout << "[" << line << "]\\n";
  return 0;
}`,
  },
  {
    name: 'getline_after_cin_without_ignore',
    stdin: '3\nhello\n',
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  int n; cin >> n;
  string line; getline(cin, line); cout << n << "[" << line << "]\\n";
  return 0;
}`,
  },
  {
    name: 'stl_container_edges',
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  vector<int> v; cout << v.size() << " " << v.empty() << "\\n";
  v = {3, 1, 2}; v.erase(v.begin());
  for (int x : v) cout << x; cout << "\\n";
  v.insert(v.begin(), 9); v.push_back(7); sort(v.begin(), v.end());
  v.erase(unique(v.begin(), v.end()), v.end());
  for (int x : v) cout << x << " "; cout << "\\n";
  vector<int> u = {1, 2, 2, 3, 3, 3, 4};
  u.erase(remove(u.begin(), u.end(), 3), u.end());
  for (int x : u) cout << x; cout << "\\n";
  deque<int> dq = {1, 2, 3}; dq.push_front(0); dq.push_back(4);
  dq.pop_front(); dq.pop_back();
  for (int x : dq) cout << x; cout << "\\n";
  stack<int> st; st.push(1); st.push(2); cout << st.top(); st.pop();
  cout << st.top() << " " << st.size() << "\\n";
  queue<int> q; q.push(4); q.push(5); cout << q.front() << q.back() << q.size();
  q.pop(); cout << q.front() << "\\n";
  priority_queue<int> pq; for (int x : {4, 1, 7, 3}) pq.push(x);
  while (!pq.empty()) { cout << pq.top(); pq.pop(); } cout << "\\n";
  set<int> s = {5, 1, 3, 1, 2}; s.erase(3);
  cout << s.count(1) << s.count(3) << s.size() << " first=" << *s.begin() << "\\n";
  map<string, int> mp; mp["b"] = 2; mp["a"] = 1;
  cout << mp["z"] << " sz=" << mp.size() << "\\n";
  vector<int> r = {1, 2, 3, 4, 5}; reverse(r.begin(), r.end());
  for (int x : r) cout << x; cout << "\\n";
  return 0;
}`,
  },
  {
    name: 'pair_tuple_bitset',
    code: `#include <bits/stdc++.h>
using namespace std;
int main(){
  pair<int, string> p = {3, "ab"}; auto [a, b] = p; cout << a << b << "\\n";
  vector<pair<int, int>> vp = {{2, 1}, {1, 2}, {2, 0}};
  sort(vp.begin(), vp.end());
  for (auto &q : vp) cout << q.first << q.second << " "; cout << "\\n";
  bitset<4> bs(string("1010")); cout << bs[1] << bs[2] << bs.count() << "\\n";
  return 0;
}`,
  },
];

function buildCppFuzzProgram(): string {
  // Deterministic linear congruential sequence: no randomness across CI runs.
  let seed = 0x1234567;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const smallVals = [0, 1, -1, 2, -2, 3, -3, 7, -7, 10, -10, 100000, -100000];
  const lines: string[] = [];
  for (let i = 0; i < 160; i++) {
    const a = smallVals[next() % smallVals.length];
    const b = smallVals[next() % smallVals.length];
    const op = ['+', '-', '*'][next() % 3];
    const isLL = (next() & 1) === 0;
    const type = isLL ? 'long long' : 'int';
    const la = isLL ? `${a}LL` : `${a}`;
    const lb = isLL ? `${b}LL` : `${b}`;
    lines.push(`{ ${type} a = ${la}, b = ${lb}; ${type} r = a ${op} b; cout << r << "\\n"; }`);
  }
  for (let i = 0; i < 60; i++) {
    const a = smallVals[next() % smallVals.length];
    const b = smallVals[next() % smallVals.length] || 3;
    const op = next() & 1 ? '/' : '%';
    lines.push(`{ int a = ${a}, b = ${b}; cout << (a ${op} b) << "\\n"; }`);
  }
  for (let i = 0; i < 40; i++) {
    const a = next() % 1000000;
    const b = next() % 1000 + 1;
    lines.push(`{ unsigned long long a = ${a}ULL, b = ${b}ULL; cout << a / b << " " << a % b << "\\n"; }`);
  }
  return `#include <bits/stdc++.h>
using namespace std;
int main(){
${lines.join('\n')}
return 0;
}`;
}

function buildPythonFuzzProgram(): string {
  let seed = 0x7654321;
  const next = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed;
  };
  const vals = [0, 1, -1, 2, -2, 3, -3, 7, -7, 13, -13, 100, -100];
  const lines: string[] = [];
  for (let i = 0; i < 120; i++) {
    const a = vals[next() % vals.length];
    const b = (vals[next() % vals.length] || 5);
    const op = ['//', '%', '+', '-', '*'][next() % 5];
    lines.push(`print((${a}) ${op} (${b}))`);
  }
  for (let i = 0; i < 40; i++) {
    const shift = next() % 90;
    const a = next() % 1000 - 500;
    lines.push(`print((${a} << ${shift}) + (${a} >> ${next() % 8}))`);
  }
  for (let i = 0; i < 40; i++) {
    const a = vals[next() % vals.length];
    const b = vals[next() % vals.length];
    lines.push(`print((${a} < ${b}, ${a} == ${b}, abs(${a}), min(${a}, ${b}), max(${a}, ${b})))`);
  }
  const words = ['banana', 'abcabc', 'racecar', 'hello', 'aaaa', 'xyzzy'];
  for (let i = 0; i < 30; i++) {
    const w = words[next() % words.length];
    const s = next() % (w.length + 1);
    const e = next() % (w.length + 2);
    const step = (next() % 3) + 1;
    lines.push(`print(${JSON.stringify(w)}[${s}:${e}:${step}].upper())`);
  }
  return lines.join('\n') + '\n';
}

function runNativeCpp(code: string, stdin: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'vm-diff-'));
  try {
    const file = join(dir, 'main.cpp');
    const exe = join(dir, 'main');
    writeFileSync(file, code);
    execFileSync('g++', ['-std=c++17', '-O0', file, '-o', exe], { timeout: 60000 });
    return execFileSync(exe, { input: stdin, encoding: 'utf8', timeout: 10000 }).replaceAll(
      '\r\n',
      '\n'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Differential parity with native g++ and python3', () => {
  if (HAS_GPP) {
    for (const c of CPP_CASES) {
      it(`C++ engine matches g++: ${c.name}`, () => {
        const expected = runNativeCpp(c.code, c.stdin ?? '');
        const result = executeCppTrace(c.code, c.stdin ?? '', c.strict ? { strictIntOverflow: true } : {});
        assert.equal(
          result.status,
          'ok',
          `${c.name} failed: ${result.runtimeError?.message ?? result.compileErrors?.[0]?.message ?? ''}`
        );
        assert.equal(result.fullStdout, expected, `stdout mismatch on ${c.name}`);
        if (result.steps.length > 0) {
          assert.ok(resolveStepState(result, result.steps.length - 1), `final state resolves on ${c.name}`);
        }
      });
    }

    it('C++ engine matches g++ on deterministic generated arithmetic fuzz', () => {
      const code = buildCppFuzzProgram();
      const expected = runNativeCpp(code, '');
      const result = executeCppTrace(code, '', { strictIntOverflow: true, maxSteps: 50000 });
      assert.equal(result.status, 'ok', result.runtimeError?.message);
      assert.equal(result.fullStdout, expected);
      assert.equal(result.fullStdout.split('\n').length, 260 + 1);
    });

    it('C++ engine reports deep recursion as a normal runtime error', () => {
      const code = `#include <bits/stdc++.h>
using namespace std;
int sum(int n){ return n == 0 ? 0 : n + sum(n - 1); }
int main(){ cout << sum(100000) << "\\n"; return 0; }`;
      const result = executeCppTrace(code, '');
      // The tracer must never throw an uncaught host error or crash.
      assert.ok(result.status === 'ok' || result.status === 'runtime_error');
      if (result.status === 'runtime_error') {
        assert.match(result.runtimeError?.message ?? '', /ecursion|call stack/i);
      }
    });

    it('C++ trace preserves block-scoping final state and custom sort ordering', () => {
      const shadow = CPP_CASES.find((c) => c.name === 'block_and_loop_shadowing')!;
      const trace = executeCppTrace(shadow.code, '');
      const finalState = resolveStepState(trace, trace.steps.length - 1);
      assert.equal(trace.fullStdout, '5 1\n0 10 1\n9 5\n');
      const xVid = finalState?.callStack[0]?.locals['x'] ?? finalState?.globals['x'];
      assert.ok(xVid !== undefined);
      const xVal = trace.valuePool[xVid];
      assert.ok(xVal?.kind === 'primitive' && xVal.value === 1, 'outer x must be restored to 1');
      const sorted = CPP_CASES.find((c) => c.name === 'custom_sort_comparators')!;
      const sortTrace = executeCppTrace(sorted.code, '');
      assert.equal(sortTrace.status, 'ok');
      assert.equal(
        sortTrace.fullStdout,
        '-1 -2 3 4 -5 \n96543211\n3:0 2:1 2:5 1:9 \n1 3 5 2 4 \n-1 -2 3 4 -5 \n'
      );
    });
  }

  if (PYTHON_BIN) {
    const PY_CASES: { name: string; code: string; stdin?: string }[] = [
      {
        name: 'negative_mod_and_bigint',
        code: `print((-7) % 3, 7 % (-3), (-7) // 3, 7 // (-3))
print(2 ** 100, (2 ** 100) % 97)
print((1 << 200) + (-(1 << 200)), (5 ** 30) % 1000000007)
`,
      },
      {
        name: 'lru_cache_memo_hits_and_cache_info',
        code: `from functools import lru_cache
@lru_cache(None)
def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)
print(fib(10), fib.cache_info())
print(fib.cache_info().hits, fib.cache_info().misses)
`,
      },
      {
        name: 'list_and_dict_aliasing',
        code: `a = [1, 2, 3]
b = a
b.append(4)
c = a[:]
c[0] = 99
d = {'x': [1]}
e = d
f = dict(d)
e['x'].append(2)
f['x'] = [5]
print(a, b, c, a is b, a is c)
print(d, f, e is d)
s = [[0] * 2] * 2
s[0].append(9)
print(s)
`,
      },
      {
        name: 'shadowing_and_builtins',
        code: `x = 1
def f(x):
    return x * 2
print(f(5), x)
for i in range(3):
    x = i
print(x, i)
def g():
    y = 1
    def h():
        nonlocal y
        y += 10
        return y
    return h()
print(g())
`,
      },
      {
        name: 'custom_sort_keys',
        code: `from functools import cmp_to_key
v = [5, 1, 4, 2, 3]
v.sort(key=lambda x: (x % 2 == 0, x))
a = [(2, 5), (2, 1), (3, 0), (1, 9)]
a.sort(key=lambda p: (-p[0], p[1]))
w = [3, 1, 4, 1, 5]
w.sort(key=cmp_to_key(lambda x, y: y - x))
print(v, a, w)
print(sorted("banana"), sorted([3, 1, 2], reverse=True))
`,
      },
      {
        name: 'input_and_lines',
        stdin: '2\nhello world\nsecond\n',
        code: `n = int(input())
print(n)
for _ in range(n):
    line = input()
    print(len(line), line)
`,
      },
      {
        name: 'stringio_getline',
        code: `import io
s = io.StringIO("10 20\\n30 40\\n")
print(s.readline().strip())
print(list(map(int, s.readline().split())))
`,
      },
      {
        name: 'recursion_depth',
        code: `import sys
sys.setrecursionlimit(5000)
def s(n):
    if n == 0:
        return 0
    return n + s(n - 1)
print(s(150))
`,
      },
      {
        name: 'dict_default_counter_deque',
        code: `from collections import defaultdict, Counter, deque
c = Counter("abracadabra")
d = defaultdict(int)
d['a'] += 5
dq = deque([1, 2, 3], maxlen=3)
dq.append(4)
dq.appendleft(9)
print(c.most_common(2), c['z'], dict(d), list(dq))
`,
      },
      {
        name: 'exceptions_finally_type_name',
        code: `try:
    x = 10 // 0
except ZeroDivisionError as e:
    print("caught", type(e).__name__, str(e))
finally:
    print("done")
try:
    d = {}
    d["k"]
except KeyError:
    print("key", KeyError.__name__, int.__name__)
`,
      },
      {
        name: 'string_ops_and_math',
        code: `import math, heapq, bisect
s = "hello world"
print(s[::-1], s.upper(), s.replace("world", "py"), s.find("o"), s.rfind("o"), s.count("l"))
print("-".join(sorted(set("banana"))), "a,b,c".split(","), "  x ".strip())
print(math.gcd(48, 18), math.isqrt(50), math.floor(-2.5), math.ceil(-2.5))
h = [5, 1, 8, 3]
heapq.heapify(h)
heapq.heappush(h, 2)
print([heapq.heappop(h) for _ in range(3)])
arr = [1, 3, 5, 7]
print(bisect.bisect_left(arr, 4), bisect.bisect_right(arr, 5))
`,
      },
    ];

    for (const c of PY_CASES) {
      it(`Python engine matches python3: ${c.name}`, () => {
        const expected = execFileSync(PYTHON_BIN!, ['-c', c.code], {
          input: c.stdin ?? '',
          encoding: 'utf8',
          timeout: 10000,
        }).replaceAll('\r\n', '\n');
        const result = executeFastPythonTrace(c.code, c.stdin ?? '', { maxSteps: 20000 });
        assert.equal(
          result.status,
          'ok',
          `${c.name} failed: ${result.runtimeError?.message ?? result.compileErrors?.[0]?.message ?? ''}`
        );
        assert.equal(result.fullStdout, expected, `stdout mismatch on ${c.name}`);
        assert.ok(resolveStepState(result, result.steps.length - 1), `final state resolves on ${c.name}`);
      });
    }

    it('Python engine matches python3 on deterministic generated arithmetic fuzz', () => {
      const code = buildPythonFuzzProgram();
      const expected = execFileSync(PYTHON_BIN!, ['-c', code], { encoding: 'utf8', timeout: 10000 }).replaceAll(
        '\r\n',
        '\n'
      );
      const result = executeFastPythonTrace(code, '', { maxSteps: 50000 });
      assert.equal(result.status, 'ok', result.runtimeError?.message);
      assert.equal(result.fullStdout, expected);
    });

    it('Python @lru_cache records memo hits and final aliased list state', () => {
      const memo = `from functools import lru_cache
@lru_cache(maxsize=None)
def f(n):
    if n <= 1:
        return n
    return f(n - 1) + f(n - 2)
print(f(6))
`;
      const trace = executeFastPythonTrace(memo, '');
      assert.equal(trace.fullStdout, '8\n');
      assert.ok(
        Object.values(trace.callGraphNodes).some((node) => node.outcome === 'memo_hit'),
        'Expected memo_hit nodes in the recursion call graph'
      );
      const alias = `a = [1, 2, 3]
b = a
b.append(4)
print(a)
`;
      const aliasTrace = executeFastPythonTrace(alias, '');
      assert.equal(aliasTrace.status, 'ok');
      assert.equal(aliasTrace.fullStdout, '[1, 2, 3, 4]\n');
      const finalState = resolveStepState(aliasTrace, aliasTrace.steps.length - 1);
      assert.ok(finalState?.globals['a'] !== undefined);
      assert.equal(finalState?.globals['a'], finalState?.globals['b']);
    });
  }
});
