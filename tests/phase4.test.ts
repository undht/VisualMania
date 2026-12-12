import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  assert.equal(sw.includes("cache.add('./py-sandbox.html')"), true);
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
