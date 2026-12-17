import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCppTrace } from '../src/engines/cpp';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { getStdoutAtStep } from '../src/types/traceHelpers';
import {
  buildCodeFilename,
  sanitizeCodeFilenameBase,
  suggestCodeFilenameBase,
} from '../src/utils/downloadCode';
import { analyzeRecursionState } from '../src/visualizers/structures/recursionAnalyzer';

const USER_STRINGSTREAM_CODE = `#include <iostream>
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

test('User global stringstream + recursive parse works on single and multi-case stdin and builds recursion tree', () => {
  const single = executeCppTrace(USER_STRINGSTREAM_CODE, '2\n2 0 2 0 0\n');
  assert.equal(single.status, 'ok', single.error?.message);
  assert.equal(single.fullStdout, '2\n');

  const analysis = analyzeRecursionState(single, single.steps.length - 1, 'parse');
  assert.ok(analysis);
  assert.ok(analysis.treeNodes.length >= 5, 'Should capture all recursive parse() calls');
  assert.ok(analysis.treeEdges.length >= 4, 'Should capture parent-child recursion edges');

  const multi = executeCppTrace(
    USER_STRINGSTREAM_CODE,
    '2\n2 0 2 0 0\n1\n3 0 0 2 0 0\n0\n0\n'
  );
  assert.equal(multi.status, 'ok', multi.error?.message);
  assert.equal(multi.fullStdout, '2\n4\n1\n');
});

test('stringstream handles delimiters, eof vs fail, manipulators, peek/ignore/get/unget/swap, vector<stringstream>, and getline', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
int main() {
  stringstream s1("12,34");
  int a = 0, b = 0;
  char sep = 0;
  s1 >> a >> sep >> b;
  cout << a << "|" << sep << "|" << b << "\\n";

  stringstream s2("42");
  int x = 0;
  s2 >> x;
  cout << bool(s2) << " " << s2.eof() << " " << s2.fail() << "\\n";

  stringstream s3("abc");
  int y = 9;
  s3 >> y;
  cout << bool(s3) << " " << s3.fail() << " " << y << "\\n";

  stringstream s4("  abc,123");
  s4 >> ws;
  cout << (char)s4.peek() << " ";
  char ch;
  s4.get(ch);
  cout << ch << " ";
  s4.unget();
  s4.ignore(4, ',');
  int n = 0;
  s4 >> n;
  cout << n << "\\n";

  stringstream sa("1 2"), sb("9");
  sa.swap(sb);
  int u = 0, v = 0;
  sa >> u;
  sb >> v;
  cout << u << " " << v << "\\n";

  ostringstream os;
  os << true << " " << boolalpha << true << " " << fixed << setprecision(2) << 3.14159;
  cout << os.str() << "\\n";

  vector<stringstream> vs(2);
  vs[0].str("10 20");
  vs[1].str("30 40");
  int p = 0, q = 0, r = 0, t = 0;
  vs[0] >> p >> q;
  vs[1] >> r >> t;
  cout << p << " " << q << " " << r << " " << t << "\\n";

  stringstream csv("a,bb,ccc");
  string tok;
  vector<string> parts;
  while (getline(csv, tok, ',')) parts.push_back(tok);
  cout << parts.size() << ":" << parts[0] << "|" << parts[1] << "|" << parts[2] << "\\n";
}`;
  const res = executeCppTrace(code, '');
  assert.equal(res.status, 'ok', res.error?.message);
  assert.equal(
    res.fullStdout,
    [
      '12|,|34',
      '1 1 0',
      '0 1 0',
      'a a 123',
      '9 1',
      '1 true 3.14',
      '10 20 30 40',
      '3:a|bb|ccc',
      '',
    ].join('\n')
  );
});

test('C++ engine supports switch/case, enum class, static locals, std::array, named casts, sizeof, numeric_limits, STL algos, string methods, printf, cerr, and templates', () => {
  const code = `#include <bits/stdc++.h>
using namespace std;
constexpr long double PI = 3.14L;
enum class Color { Red = 1, Green = 2, Blue = 3 };
template<typename T>
T add2(T a, T b) { return a + b; }
int counter() {
  static int c = 0;
  return ++c;
}
int main() {
  int acc = 0;
  for (int i = 0; i < 4; ++i) {
    switch (i) {
      case 0: acc += 1; break;
      case 1: acc += 10;
      case 2: acc += 100; break;
      default: acc += 1000;
    }
  }
  array<int, 4> a;
  a.fill(5);
  a[1] = 2; a[2] = 2; a[3] = 9;
  sort(a.begin(), a.end());
  auto it = unique(a.begin(), a.end());

  vector<int> perm = {1, 2, 3};
  int perms = 0;
  do { perms++; } while (next_permutation(perm.begin(), perm.end()));

  string s = "hello world";
  bool missing = (s.find("xyz") == string::npos);
  int lastL = s.rfind("l");
  s.erase(5, 6);

  cerr << "ignored debug line\\n";
  printf("%d %d %d %d %d %d %d %d %s %d\\n",
    static_cast<int>(PI),
    (int)sizeof(long long),
    (int)(numeric_limits<streamsize>::max() > 1000),
    acc,
    (int)Color::Green,
    counter() + counter(),
    (int)(it - a.begin()) + min({9, 3, 7, 1}) + perms,
    (int)missing + lastL,
    s.c_str(),
    add2(3, 4)
  );
}`;
  const res = executeCppTrace(code, '');
  assert.equal(res.status, 'ok', res.error?.message);
  assert.equal(res.fullStdout, '3 8 1 1211 2 3 10 10 hello 7\n');
});

test('downloadCode filename helpers strip duplicate extensions and avoid reusing old template names for custom code', () => {
  assert.equal(buildCodeFilename('cpp', 'my_tree.cpp'), 'my_tree.cpp');
  assert.equal(buildCodeFilename('python', 'solver.py'), 'solver.py');
  assert.equal(sanitizeCodeFilenameBase('cpp', 'My Solution!.cpp'), 'My_Solution');
  assert.equal(
    suggestCodeFilenameBase({
      language: 'cpp',
      presetId: 'dijkstra_pq',
      isCustomCode: true,
    }),
    'solution'
  );
  assert.equal(
    suggestCodeFilenameBase({
      language: 'cpp',
      presetId: 'dijkstra_pq',
      isCustomCode: false,
    }),
    'dijkstra_pq'
  );
  assert.equal(
    suggestCodeFilenameBase({
      language: 'cpp',
      lastSavedName: 'tree_parse.cpp',
      presetId: 'dijkstra_pq',
      isCustomCode: true,
    }),
    'tree_parse'
  );
});

test('Compiler-Only outputOnly mode returns fullStdout cleanly with zero steps for C++ and Python', () => {
  const cppOut = executeCppTrace(USER_STRINGSTREAM_CODE, '2\n2 0 2 0 0\n', {
    outputOnly: true,
  });
  assert.equal(cppOut.status, 'ok');
  assert.equal(cppOut.steps.length, 0);
  assert.equal(cppOut.fullStdout, '2\n');
  assert.equal(getStdoutAtStep(cppOut, 0), '2\n');

  const pyOut = executeFastPythonTrace('x = int(input())\nprint(x * 3)\n', '7\n', undefined, {
    outputOnly: true,
  });
  assert.equal(pyOut.status, 'ok');
  assert.equal(pyOut.steps.length, 0);
  assert.equal(pyOut.fullStdout, '21\n');
  assert.equal(getStdoutAtStep(pyOut, 0), '21\n');
});
