import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const TARGET = 'public/pyodide';
const MAX_CF_ASSET_BYTES = 25 * 1024 * 1024; // Cloudflare Workers 25 MiB single-asset limit
const DS_ROOT_PACKAGES = ['numpy', 'pandas'];

mkdirSync(TARGET, { recursive: true });

// 1. Copy core Pyodide runtime files unchanged from node_modules/pyodide
for (const file of [
  'pyodide.mjs',
  'pyodide.js',
  'pyodide.asm.js',
  'pyodide.asm.wasm',
  'pyodide-lock.json',
  'python_stdlib.zip',
]) {
  copyFileSync(`node_modules/pyodide/${file}`, join(TARGET, file));
}

// 2. Resolve exact transitive wheel closure for NumPy & Pandas from pinned pyodide-lock.json
const lock = JSON.parse(readFileSync('node_modules/pyodide/pyodide-lock.json', 'utf8'));
const pyodideVersion = lock.info?.version ?? '0.27.5';
const cdnBase = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/`;

const wheelPackages = [];
const visited = new Set();
const collectDeps = (pkgName) => {
  if (visited.has(pkgName)) return;
  const pkg = lock.packages?.[pkgName];
  if (!pkg || pkg.name !== pkgName || typeof pkg.file_name !== 'string' ||
      !/^[a-zA-Z0-9_.+-]+\.whl$/.test(pkg.file_name) ||
      typeof pkg.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(pkg.sha256) ||
      !Array.isArray(pkg.depends ?? []) || (pkg.depends ?? []).some(dep => typeof dep !== 'string')) {
    throw new Error(`Invalid or missing Pyodide package metadata for ${pkgName}`);
  }
  visited.add(pkgName);
  wheelPackages.push(pkg);
  for (const dep of pkg.depends ?? []) {
    collectDeps(dep);
  }
};
for (const root of DS_ROOT_PACKAGES) collectDeps(root);

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

// 3. Ensure pinned DS wheels exist locally and match pyodide-lock.json SHA-256
const skipDownload = process.env.VM_SKIP_WHEEL_DOWNLOAD === '1';
for (const pkg of wheelPackages) {
  const destPath = join(TARGET, pkg.file_name);
  if (existsSync(destPath)) {
    const actualHash = sha256File(destPath);
    if (actualHash === pkg.sha256) continue;
    console.warn(`[prepare-python] Hash mismatch on cached ${pkg.file_name}, removing and re-fetching...`);
    unlinkSync(destPath);
  }
  if (skipDownload) {
    console.warn(`[prepare-python] Skipping download of ${pkg.file_name} (VM_SKIP_WHEEL_DOWNLOAD=1)`);
    continue;
  }
  const url = `${cdnBase}${pkg.file_name}`;
  try {
    const resp = await fetch(url, { redirect: 'error' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    const bytes = new Uint8Array(await resp.arrayBuffer());
    const actualHash = createHash('sha256').update(bytes).digest('hex');
    if (actualHash !== pkg.sha256) {
      throw new Error(
        `SHA-256 mismatch for ${pkg.file_name}: expected ${pkg.sha256}, got ${actualHash}`
      );
    }
    writeFileSync(destPath, bytes);
    console.log(
      `[prepare-python] Cached verified wheel: ${pkg.file_name} (${(bytes.byteLength / 1048576).toFixed(2)} MiB)`
    );
  } catch (err) {
    console.error(`[prepare-python] Failed to fetch/verify ${pkg.file_name}: ${err.message}`);
    process.exit(1);
  }
}

// 4. Write lightweight DS manifest for client-side lazy loading & SHA-256 checks
const dsManifest = {
  version: pyodideVersion,
  packages: Object.fromEntries(
    wheelPackages.map((pkg) => [
      pkg.name,
      {
        file_name: pkg.file_name,
        sha256: pkg.sha256,
        depends: pkg.depends ?? [],
      },
    ])
  ),
};
writeFileSync(join(TARGET, 'ds-manifest.json'), JSON.stringify(dsManifest, null, 2));

// 5. Enforce Cloudflare Workers 25 MiB single-asset limit across every file in public/pyodide/
let totalBytes = 0;
for (const entry of readdirSync(TARGET)) {
  const fullPath = join(TARGET, entry);
  const st = statSync(fullPath);
  if (!st.isFile()) continue;
  totalBytes += st.size;
  if (st.size >= MAX_CF_ASSET_BYTES) {
    console.error(
      `[prepare-python] Asset ${entry} is ${(st.size / 1048576).toFixed(2)} MiB, exceeding Cloudflare Workers 25 MiB single-asset limit!`
    );
    process.exit(1);
  }
}
console.log(
  `[prepare-python] Ready (${readdirSync(TARGET).length} files, ${(totalBytes / 1048576).toFixed(2)} MiB total, all < 25 MiB).`
);
