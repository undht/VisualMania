import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { executeCppTrace } from '../src/engines/cpp/tracer';
import { executeFastPythonTrace } from '../src/engines/python/fast/tracer';
import { useWorkbenchStore } from '../src/store/useWorkbenchStore';
import { translateError } from '../src/utils/errorTranslator';
import { explainCurrentStep, getStandardTips } from '../src/utils/stepExplainer';

test('translateError supports bilingual C++ and Python diagnostics', () => {
  const cppEn = translateError('compile', "Expected ';' but found 'return'", 4, 'en');
  assert.match(cppEn.headline, /Missing semicolon/i);
  assert.equal(cppEn.line, 4);

  const cppEs = translateError('compile', "Expected ';' but found 'return'", 4, 'es');
  assert.match(cppEs.headline, /punto y coma/i);

  const pyEn = translateError('runtime', "ZeroDivisionError: division by zero", 7, 'en');
  assert.match(pyEn.headline, /Division or modulo by zero/i);

  const pyNameEs = translateError('runtime', "NameError: name 'foo' is not defined", 2, 'es');
  assert.match(pyNameEs.headline, /foo/);
});

test('explainCurrentStep works in ES and EN for both C++ and Python traces', () => {
  const cppTrace = executeCppTrace('#include <iostream>\nusing namespace std;\nint main(){ int x = 5; cout << x; return 0; }', '');
  assert.equal(cppTrace.status, 'ok');
  const esExp = explainCurrentStep(cppTrace, 0, 'es');
  const enExp = explainCurrentStep(cppTrace, 0, 'en');
  assert.ok(esExp && esExp.badge.includes('Paso'));
  assert.ok(enExp && enExp.badge.includes('Step'));

  const pyTrace = executeFastPythonTrace('a = 1\nval = input()\nprint(val)\n', '', undefined, { interactiveStdinMode: true });
  assert.equal(pyTrace.status, 'waiting_for_input');
  const waitEn = explainCurrentStep(pyTrace, 0, 'en');
  assert.ok(waitEn && /Waiting for input/i.test(waitEn.badge));
  assert.ok(getStandardTips('python', 'en').length > 0);
  assert.ok(getStandardTips('cpp', 'es').length > 0);
});

test('mascotEnabled defaults to false in store and toggles cleanly', () => {
  const st = useWorkbenchStore.getState();
  const initial = st.mascotEnabled;
  assert.equal(initial, false);
  st.toggleMascot();
  assert.equal(useWorkbenchStore.getState().mascotEnabled, true);
  st.toggleMascot();
  assert.equal(useWorkbenchStore.getState().mascotEnabled, false);
});

test('Phase 3 cleanup: zero inline <style> in CatMascot, duplicate OIE shells deleted, dead Versus removed', () => {
  assert.equal(readFileSync('src/components/CatMascot.tsx', 'utf8').includes('<style>'), false);
  assert.equal(readFileSync('src/oie/OieCatMascot.tsx', 'utf8').includes('<style>'), false);
  assert.equal(readFileSync('src/index.css', 'utf8').includes('@keyframes oieCatTailWag'), true);
  assert.equal(existsSync('src/components/OieCodeEditorPanel.tsx'), false);
  assert.equal(existsSync('src/components/OieErrorBanner.tsx'), false);
  assert.equal(readFileSync('src/OieApp.tsx', 'utf8').includes('VersusWorkbench'), false);
});
