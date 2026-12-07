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
  for (const p of CPP_PRESETS) {
    const file = join(dir, p.id + '.cpp');
    const exe = join(dir, p.id + (process.platform === 'win32' ? '.exe' : ''));
    writeFileSync(file, p.code);
    execFileSync('g++', ['-std=c++17', file, '-o', exe], { timeout: 60000 });
    const input = p.id === 'interactive_guess' ? '>\n<\n<\n>\n<\n=\n' : p.stdin;
    const expected = execFileSync(exe, { input, encoding: 'utf8', timeout: 5000 }).replaceAll('\r\n', '\n');
    const result = executeCppTrace(p.code, p.stdin);
    assert.equal(result.status, 'ok', p.id);
    assert.equal(result.fullStdout, expected, p.id);
    console.log('OK', p.id);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
