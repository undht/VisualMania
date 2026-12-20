import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { detectCpTraps } from '../src/analysis/cpTraps';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { explainCurrentStep, getStandardTips } from '../src/utils/stepExplainer';
import { translateError } from '../src/utils/errorTranslator';
import { getTopicTips } from '../src/oie/oieStepExplainer';

const CppHeader = '#include <bits/stdc++.h>\nusing namespace std;\n';

function trapKeys(code: string, language: 'cpp' | 'python' = 'cpp'): string[] {
  return detectCpTraps(code, language, null).map((t) => t.key);
}

describe('Static CP trap detectors', () => {
  it('flags likely 32-bit int multiplication overflow but accepts long long casts', () => {
    const risky = `${CppHeader}int main(){ int a = 100000, b = 100000; int c = a * b; cout << c; return 0; }`;
    assert.ok(trapKeys(risky).includes('traps.intMulOverflow'));
    const safe = `${CppHeader}int main(){ long long a = 100000, b = 100000; long long c = a * b; int d = 999; int e = d * 1LL * d; cout << c << e; return 0; }`;
    assert.equal(trapKeys(safe).includes('traps.intMulOverflow'), false);
  });

  it('flags int accumulators used for prefix sums', () => {
    const code = `${CppHeader}int main(){ int n; cin >> n; vector<int> a(n); int sum = 0; for (int i = 0; i < n; i++) sum += a[i]; cout << sum; }`;
    assert.ok(trapKeys(code).includes('traps.prefixSumInt'));
    const safe = `${CppHeader}int main(){ int n; cin >> n; vector<int> a(n); long long sum = 0; for (int i = 0; i < n; i++) sum += a[i]; cout << sum; }`;
    assert.equal(trapKeys(safe).includes('traps.prefixSumInt'), false);
  });

  it('flags O(n^2) nested loops with input bounds and skips small constant loops', () => {
    const quad = `${CppHeader}int main(){ int n; cin >> n; vector<int> a(n); for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) { a[i] += a[j]; } } }`;
    assert.ok(trapKeys(quad).includes('traps.quadraticLoop'));
    const small = `${CppHeader}int main(){ int s = 0; for (int i = 0; i < 8; i++) { for (int j = 0; j < 8; j++) { s += i * j; } } cout << s; }`;
    assert.equal(trapKeys(small).includes('traps.quadraticLoop'), false);
  });

  it('warns about vector erase inside a loop', () => {
    const code = `${CppHeader}int main(){ vector<int> v = {1,2,3,4}; for (int i = 0; i < (int)v.size(); i++) { if (v[i] % 2 == 0) v.erase(v.begin() + i); } }`;
    assert.ok(trapKeys(code).includes('traps.eraseInLoop'));
  });

  it('detects off-by-one <= loops that index a container (C++ and Python)', () => {
    const cpp = `${CppHeader}int main(){ int n = 5; vector<int> a(n, 0); for (int i = 0; i <= n; i++) cout << a[i]; }`;
    assert.ok(trapKeys(cpp).includes('traps.offByOne'));
    const py = 'n = 5\na = [0] * n\nfor i in range(n + 1):\n    print(a[i])\n';
    assert.ok(trapKeys(py, 'python').includes('traps.offByOne'));
    const pySafe = 'n = 5\na = [0] * n\nfor i in range(n):\n    print(a[i])\n';
    assert.equal(trapKeys(pySafe, 'python').includes('traps.offByOne'), false);
  });

  it('detects visited/seen checks that are never marked (C++ and Python)', () => {
    const cpp = `${CppHeader}void dfs(int u, vector<vector<int>>& adj, vector<int>& visited){ if (visited[u]) return; for (int v : adj[u]) dfs(v, adj, visited); }`;
    assert.ok(trapKeys(cpp).includes('traps.missingVisited'));
    const cppOk = `${CppHeader}void dfs(int u, vector<vector<int>>& adj, vector<int>& visited){ if (visited[u]) return; visited[u] = true; for (int v : adj[u]) dfs(v, adj, visited); }`;
    assert.equal(trapKeys(cppOk).includes('traps.missingVisited'), false);
    const py = 'def dfs(u):\n    if seen[u]:\n        return\n    for v in adj[u]:\n        dfs(v)\n';
    assert.ok(trapKeys(py, 'python').includes('traps.missingVisited'));
    const pySet = 'def dfs(u):\n    if u in seen:\n        return\n    seen.add(u)\n    for v in adj[u]:\n        dfs(v)\n';
    assert.equal(trapKeys(pySet, 'python').includes('traps.missingVisited'), false);
  });

  it('detects cin >> mixed with getline without cin.ignore()', () => {
    const mixed = `${CppHeader}int main(){ int n; cin >> n; string s; getline(cin, s); cout << n << s; }`;
    assert.ok(trapKeys(mixed).includes('traps.cinGetlineMix'));
    const fixed = `${CppHeader}int main(){ int n; cin >> n; cin.ignore(); string s; getline(cin, s); cout << n << s; }`;
    assert.equal(trapKeys(fixed).includes('traps.cinGetlineMix'), false);
  });

  it('detects swapped n/m bounds on a matrix declaration', () => {
    const code = `${CppHeader}int main(){ int n, m; cin >> n >> m; vector<vector<int>> a(m, vector<int>(n, 0)); for (int i = 0; i < n; i++) { for (int j = 0; j < m; j++) { cin >> a[i][j]; } } }`;
    assert.ok(trapKeys(code).includes('traps.swappedBounds'));
    const ok = `${CppHeader}int main(){ int n, m; cin >> n >> m; vector<vector<int>> a(n, vector<int>(m, 0)); for (int i = 0; i < n; i++) { for (int j = 0; j < m; j++) { cin >> a[i][j]; } } }`;
    assert.equal(trapKeys(ok).includes('traps.swappedBounds'), false);
  });

  it('keeps runtime out-of-bounds and overflow detection working', () => {
    const trace = executeCppTrace(
      `${CppHeader}int main(){ int a = 2147483647; a++; cout << a; return 0; }`
    );
    const keys = detectCpTraps(trace.sourceCode, 'cpp', trace).map((tr) => tr.key);
    assert.ok(keys.includes('traps.int32Overflow'));
  });
});

describe('Bilingual explanations and error translation', () => {
  it('explains C++ and Python steps in both EN and ES', () => {
    const cpp = executeCppTrace(
      `${CppHeader}int main(){ for (int i = 0; i < 2; i++) { cout << i; } return 0; }`
    );
    const cppEs = explainCurrentStep(cpp, 1, 'es');
    const cppEn = explainCurrentStep(cpp, 1, 'en');
    assert.ok(cppEs && cppEn);
    assert.notEqual(cppEs.detail, cppEn.detail);
    assert.match(cppEn.badge, /Step/);

    const py = executeFastPythonTrace('s = 0\nfor i in range(2):\n    s += i\nprint(s)\n', '');
    const pyEs = explainCurrentStep(py, 1, 'es');
    const pyEn = explainCurrentStep(py, 1, 'en');
    assert.ok(pyEs && pyEn);
    assert.notEqual(pyEs.headline, pyEn.headline);
  });

  it('translates EOF and not-callable errors in EN and ES', () => {
    const eofEn = translateError('runtime', 'EOFError: EOF when reading a line', 3, 'en');
    const eofEs = translateError('runtime', 'EOFError: EOF when reading a line', 3, 'es');
    assert.match(eofEn.headline, /EOF/);
    assert.match(eofEs.headline, /EOF/);
    assert.notEqual(eofEn.explanation, eofEs.explanation);

    const callEn = translateError('runtime', "'int' object is not callable", 2, 'en');
    const callEs = translateError('runtime', "'int' object is not callable", 2, 'es');
    assert.match(callEn.headline, /not a function/i);
    assert.match(callEs.headline, /no es una función/i);

    const recEn = translateError('runtime', 'Recursion depth exceeded: maximum call stack size exceeded', 5, 'en');
    const recEs = translateError('runtime', 'Recursion depth exceeded: maximum call stack size exceeded', 5, 'es');
    assert.match(recEn.headline, /recursion depth/i);
    assert.match(recEs.headline, /recursivas/i);
  });

  it('provides tips in both languages for standard and OIE helpers', () => {
    assert.ok(getStandardTips('cpp', 'en')[0].includes('long long'));
    assert.ok(getStandardTips('python', 'es').length >= 4);
    assert.ok(getTopicTips('oie_06_vectores', 'en').some((tip) => /vector<int> v\(n, 0\)/.test(tip)));
    assert.ok(getTopicTips('oie_06_vectores', 'es').some((tip) => /v\.size\(\) - 1/.test(tip)));
    assert.ok(getTopicTips('unknown_topic', 'en').length > 0);
  });
});

describe('i18n key parity', () => {
  function flatten(obj: Record<string, unknown>, prefix = ''): string[] {
    const out: string[] = [];
    for (const [key, value] of Object.entries(obj)) {
      const full = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        out.push(...flatten(value as Record<string, unknown>, full));
      } else {
        out.push(full);
      }
    }
    return out.sort();
  }

  it('en.json and es.json have identical key sets', () => {
    const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8')) as Record<string, unknown>;
    const es = JSON.parse(readFileSync('src/i18n/es.json', 'utf8')) as Record<string, unknown>;
    assert.deepEqual(flatten(en), flatten(es));
  });

  it('every trap key used by detectors exists in both locales', () => {
    const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8')) as { traps: Record<string, string> };
    const es = JSON.parse(readFileSync('src/i18n/es.json', 'utf8')) as { traps: Record<string, string> };
    const allKeys = [
      'traps.assignInCond',
      'traps.uninitialized',
      'traps.int32Overflow',
      'traps.outOfBounds',
      'traps.infiniteOrBase',
      'traps.stalledLoop',
      'traps.intMulOverflow',
      'traps.prefixSumInt',
      'traps.quadraticLoop',
      'traps.eraseInLoop',
      'traps.offByOne',
      'traps.missingVisited',
      'traps.cinGetlineMix',
      'traps.swappedBounds',
    ];
    for (const full of allKeys) {
      const key = full.slice('traps.'.length);
      assert.ok(en.traps[key], `Missing ${full} in en.json`);
      assert.ok(es.traps[key], `Missing ${full} in es.json`);
    }
  });
});
