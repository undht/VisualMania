import { copyFileSync, mkdirSync } from 'node:fs';

// Serve the runtime unchanged so Pyodide can find its companion files by name.
const target = 'public/pyodide';
mkdirSync(target, { recursive: true });
for (const file of [
  'pyodide.mjs',
  'pyodide.asm.js',
  'pyodide.asm.wasm',
  'pyodide-lock.json',
  'python_stdlib.zip',
]) {
  copyFileSync(`node_modules/pyodide/${file}`, `${target}/${file}`);
}
