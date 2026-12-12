import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MAX_CF_ASSET_BYTES = 25 * 1024 * 1024;
const editionIdx = process.argv.indexOf('--edition');
const edition = editionIdx >= 0 ? process.argv[editionIdx + 1] : 'standard';

if (edition !== 'standard' && edition !== 'oie') {
  console.error(`[verifyBuildDist] Invalid --edition '${edition}' (expected 'standard' or 'oie')`);
  process.exit(1);
}

const distDir = 'dist';
const indexHtmlPath = join(distDir, 'index.html');
const headersPath = join(distDir, '_headers');

if (!existsSync(indexHtmlPath) || !existsSync(headersPath)) {
  console.error('[verifyBuildDist] Missing dist/index.html or dist/_headers');
  process.exit(1);
}

const indexHtml = readFileSync(indexHtmlPath, 'utf8');
const headers = readFileSync(headersPath, 'utf8');

// 1. Verify title matches edition
const expectedTitle = edition === 'oie' ? 'VisualMania · OIE Nivel Inicial' : 'VisualMania';
if (!indexHtml.includes(`<title>${expectedTitle}</title>`)) {
  console.error(`[verifyBuildDist] Expected <title>${expectedTitle}</title> in dist/index.html`);
  process.exit(1);
}

// 2. Verify every emitted dist/assets/*.worker-*.js matches a header rule in dist/_headers
const headerRulePaths = headers
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l.startsWith('/assets/') && l.includes('.worker-'));

const globToRegExp = (pattern) =>
  new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+') + '$');
const headerRegexes = headerRulePaths.map(globToRegExp);

const assetsDir = join(distDir, 'assets');
const workerFiles = readdirSync(assetsDir).filter((f) => f.includes('.worker-') && f.endsWith('.js'));
if (workerFiles.length === 0) {
  console.error('[verifyBuildDist] No worker bundles found in dist/assets/');
  process.exit(1);
}
for (const wf of workerFiles) {
  const webPath = `/assets/${wf}`;
  if (!headerRegexes.some((re) => re.test(webPath))) {
    console.error(`[verifyBuildDist] Worker '${webPath}' has no matching CSP rule in dist/_headers`);
    process.exit(1);
  }
}

// 3. Enforce Cloudflare Workers 25 MiB single-asset limit across entire dist/
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (st.isFile() && st.size >= MAX_CF_ASSET_BYTES) {
      console.error(`[verifyBuildDist] File '${full}' exceeds 25 MiB (${(st.size / 1048576).toFixed(2)} MiB)`);
      process.exit(1);
    }
  }
};
walk(distDir);

// 4. Edition-specific asset checks
if (edition === 'standard') {
  if (!existsSync(join(distDir, 'py-sandbox.html'))) {
    console.error('[verifyBuildDist] Standard build missing dist/py-sandbox.html');
    process.exit(1);
  }
  const manifestPath = join(distDir, 'pyodide', 'ds-manifest.json');
  if (!existsSync(manifestPath)) {
    console.error('[verifyBuildDist] Standard build missing dist/pyodide/ds-manifest.json');
    process.exit(1);
  }
  if (process.env.VM_SKIP_WHEEL_DOWNLOAD !== '1') {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    for (const pkg of Object.values(manifest.packages ?? {})) {
      const wheelPath = join(distDir, 'pyodide', pkg.file_name);
      if (!existsSync(wheelPath)) {
        console.error(`[verifyBuildDist] Missing DS wheel in dist/pyodide/: ${pkg.file_name}`);
        process.exit(1);
      }
    }
  }
} else {
  if (existsSync(join(distDir, 'pyodide'))) {
    console.error('[verifyBuildDist] OIE build should not ship dist/pyodide/');
    process.exit(1);
  }
  if (existsSync(join(distDir, 'py-sandbox.html'))) {
    console.error('[verifyBuildDist] OIE build should not ship dist/py-sandbox.html');
    process.exit(1);
  }
}

console.log(`[verifyBuildDist] OK (${edition}, ${workerFiles.length} workers verified against _headers)`);
