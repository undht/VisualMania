import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCodeFilename } from '../src/utils/downloadCode';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { analyzeConditionLine } from '../src/oie/oieLogicEval';
import { getStepLine, resolveStepState } from '../src/types/traceHelpers';
import { OIE_LESSONS } from '../src/oie/oieCurriculum';
import { getCachedTheoryForLesson, loadTheoryForLesson } from '../src/oie/theory';

test('OIE theory chapters lazy-load dynamically and cache all 13 topics', async () => {
  assert.equal(OIE_LESSONS.length, 13);
  for (const lesson of OIE_LESSONS) {
    const loaded = await loadTheoryForLesson(lesson.id);
    assert.ok(loaded, `Missing theory for ${lesson.id}`);
    assert.equal(loaded.lessonId, lesson.id);
    assert.ok(loaded.sections.length > 0, `Empty sections for ${lesson.id}`);
    assert.equal(getCachedTheoryForLesson(lesson.id), loaded);
  }
});

test('Service worker is subpath-safe and resilient when py-sandbox.html is omitted', () => {
  const sw = readFileSync('public/sw.js', 'utf8');
  assert.equal(sw.includes("parsed.pathname.startsWith('/assets/')"), false);
  assert.equal(sw.includes('ASSETS_PREFIX'), true);
  assert.ok(sw.includes("'./py-sandbox.html'") && sw.includes('Promise.allSettled'));
});

test('wrangler.oie.jsonc and OIE self-hosting guide are configured cleanly', () => {
  const wranglerOie = JSON.parse(readFileSync('wrangler.oie.jsonc', 'utf8'));
  assert.equal(wranglerOie.name, 'visualmania-enterprise');
  assert.equal(wranglerOie.assets?.directory, './dist');

  const guide = readFileSync('docs/SELF_HOSTING_OIE.md', 'utf8');
  assert.ok(guide.includes('nginx') || guide.includes('Nginx'));
  assert.ok(guide.includes('Apache') && guide.includes('.htaccess'));
  assert.ok(guide.includes('VITE_STANDARD_URL'));
  assert.ok(guide.includes('npm run build:oie'));
});

test('Both editions render the VM VisualMania BrandLogo and Standard includes animated mascot tour', () => {
  const topBar = readFileSync('src/components/TopBar.tsx', 'utf8');
  const oieTopBar = readFileSync('src/components/OieTopBar.tsx', 'utf8');
  const guide = readFileSync('src/components/GuideModal.tsx', 'utf8');
  const tour = readFileSync('src/components/StandardMascotTour.tsx', 'utf8');
  assert.ok(topBar.includes('<BrandLogo'), 'TopBar should use BrandLogo');
  assert.ok(oieTopBar.includes('<BrandLogo'), 'OieTopBar should use BrandLogo');
  assert.equal(topBar.includes('>\n              V\n            </span>'), false);
  assert.equal(oieTopBar.includes('>\n              V\n            </span>'), false);
  assert.ok(guide.includes('onStartTour'), 'GuideModal should offer the interactive interface tour');
  assert.ok(tour.includes('<CatMascot'), 'StandardMascotTour should render animated CatMascot');
});

test('same-line if (cond) stmt; emits a single step and evaluates pre-mutation condition accurately', () => {
  const code = [
    '#include <iostream>',
    'using namespace std;',
    'int main() {',
    '  int lo = 0;',
    '  int x = 3;',
    '  if (x > lo) lo = x;',
    '  if (x > lo) lo = 99;',
    '  cout << lo;',
    '  return 0;',
    '}',
  ].join('\n');
  const trace = executeCppTrace(code, '');
  assert.equal(trace.status, 'ok');
  assert.equal(trace.fullStdout, '3');

  const line6Steps = trace.steps
    .map((_, idx) => idx)
    .filter((idx) => getStepLine(trace, idx) === 6);
  assert.equal(line6Steps.length, 1, 'Expected single step for true inline if');

  const line7Steps = trace.steps
    .map((_, idx) => idx)
    .filter((idx) => getStepLine(trace, idx) === 7);
  assert.equal(line7Steps.length, 1, 'Expected single step for false inline if');

  const prev = resolveStepState(trace, line6Steps[0] - 1)!;
  const cond = analyzeConditionLine('  if (x > lo) lo = x;', prev.activeVarVids, trace.valuePool);
  assert.ok(cond && cond.overall === true);

  const parenCond = analyzeConditionLine('  if (x > 0) foo(x);', prev.activeVarVids, trace.valuePool);
  assert.ok(parenCond && parenCond.overall === true);
});

test('buildCodeFilename formats .cpp and .py exports and OIE exposes visible Asistente toggle', () => {
  assert.equal(buildCodeFilename('cpp', 'aer_116'), 'aer_116.cpp');
  assert.equal(buildCodeFilename('python', 'fib_memo'), 'fib_memo.py');
  assert.equal(buildCodeFilename('cpp', ''), 'solution.cpp');
  assert.equal(buildCodeFilename('python', '  '), 'solution.py');

  const editor = readFileSync('src/components/CodeEditorPanel.tsx', 'utf8');
  assert.ok(editor.includes('downloadSourceCode'), 'CodeEditorPanel should allow downloading .cpp/.py');

  const oieTopBar = readFileSync('src/components/OieTopBar.tsx', 'utf8');
  assert.ok(oieTopBar.includes('>Asistente</span>'), 'OieTopBar should display visible Asistente button');
});

test('arrow keys are not blocked by focused buttons in Standard or OIE', () => {
  for (const file of ['src/App.tsx', 'src/OieApp.tsx']) {
    const src = readFileSync(file, 'utf8');
    assert.equal(src.includes("['TEXTAREA', 'INPUT', 'SELECT', 'BUTTON', 'A']"), false, file);
    assert.ok(src.includes("e.key === 'ArrowRight' || e.key === 'PageDown'"), file);
    assert.ok(src.includes("e.key === 'ArrowLeft' || e.key === 'PageUp'"), file);
  }
});
