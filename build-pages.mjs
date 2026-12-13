import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Each Vite build empties dist. Keep the verified first edition outside it.
const staging = mkdtempSync('.pages-build-');
const site = join(staging, 'site');
const read = file => readFileSync(join('dist', file), 'utf8');

function build(edition, env) {
  execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build:' + edition], {
    stdio: 'inherit', env: { ...process.env, ...env },
  });
  execFileSync(process.execPath, ['tests/verifyBuildDist.mjs', '--edition', edition], { stdio: 'inherit' });

  // Pages ignores _headers. Apply supported document directives before any resource loads.
  const headers = read('_headers').replaceAll('\r\n', '\n');
  for (const file of edition === 'oie' ? ['index.html'] : ['index.html', 'py-sandbox.html']) {
    const block = headers.split('\n/' + file + '\n')[1]?.split('\n\n')[0];
    const policy = block?.match(/Content-Security-Policy: (.+)/)?.[1]
      .split(';').filter(part => !part.trim().startsWith('frame-ancestors')).join(';');
    assert.ok(policy?.includes("base-uri 'none'") && !policy.includes('"'), 'Invalid CSP for ' + file);
    if (file === 'py-sandbox.html') assert.ok(policy.includes("connect-src 'none'") && policy.includes("worker-src 'none'"));
    const html = read(file);
    assert.ok(html.includes('<head>'));
    const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">`;
    writeFileSync(join('dist', file), html.replace('<head>', '<head>' + meta));
  }
  unlinkSync(join('dist', '_headers'));
  if (edition === 'oie') {
    // The OIE edition has no Python sandbox to precache.
    const sw = read('sw.js').replace("'./py-sandbox.html', ", '');
    assert.ok(!sw.includes('py-sandbox.html'));
    writeFileSync('dist/sw.js', sw);
  }
}

build('standard', { VITE_OIE_URL: './oie/' });
renameSync('dist', site);
build('oie', { VITE_STANDARD_URL: '../' });
renameSync('dist', join(site, 'oie'));
renameSync(site, 'dist');
rmdirSync(staging);
if (process.env.GITHUB_SHA) writeFileSync('dist/revision.txt', process.env.GITHUB_SHA + '\n');
