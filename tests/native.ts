// Compile only the repository's fixed examples. Never compile editor or shared input here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CPP_PRESETS } from '../src/presets/cppPresets';
import { executeCppTrace } from '../src/engines/cpp/tracer';

const dir = mkdtempSync(join(tmpdir(), 'visualmania-native-'));
try {
  const comparisons = [];
  for (const signed of ['int','long long']) {
    for (const unsigned of ['unsigned int','unsigned long long','size_t','unsigned short']) {
      for (const op of ['<','>','<=','>=','==','!=']) {
        for (const value of [-1,0,1,2]) {
          comparisons.push(`{ ${signed} a=${value}; ${unsigned} b=1; cout<<(a${op}b)<<(b${op}a); }`);
        }
      }
    }
  }
  for (const digits of [0,1,2,6,20]) {
    for (const x of ['2.125','-2.125','2.375','1.25','2.5','2.675','0.005','-0.125']) {
      comparisons.push(`cout<<fixed<<setprecision(${digits})<<${x}<<" ";`);
    }
  }
  const numeric = { id:'numeric_semantics', stdin:'', code:
    '#include <bits/stdc++.h>\nusing namespace std;\nint main(){\n' +
    comparisons.join('\n') +
    '\nvector<int> v={1}; int i=-1; cout<<(i<v.size())<<(i<1U)<<(i<1ULL); return 0; }' };
  for (const p of [...CPP_PRESETS,numeric]) {
    const file = join(dir, p.id + '.cpp');
    const exe = join(dir, p.id + (process.platform === 'win32' ? '.exe' : ''));
    writeFileSync(file, p.code);
    execFileSync('g++', ['-std=c++17', file, '-o', exe], { timeout: 60000 });
    const input = p.id === 'interactive_guess' ? '>\n<\n<\n>\n<\n=\n' : p.stdin;
    const expected = execFileSync(exe, { input, encoding: 'utf8', timeout: 5000 }).replaceAll('\r\n', '\n');
    const result = executeCppTrace(p.code, p.stdin);
    assert.equal(result.status, 'ok', p.id);
    assert.equal(result.fullStdout, expected, p.id);
    if (p === numeric) {
      const strict = executeCppTrace(p.code,p.stdin,{strictIntOverflow:true});
      assert.equal(strict.fullStdout,expected);
    }
    console.log('OK', p.id);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
