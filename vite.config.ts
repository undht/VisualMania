import { defineConfig } from 'vite';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const isOie =
    mode === 'oie' ||
    (mode !== 'standard' && (process.env.VM_EDITION === 'oie' || existsSync('.oie-edition')));
  const edition = isOie ? 'oie' : 'standard';

  return {
    define: {
      __VM_EDITION__: JSON.stringify(edition),
    },
    resolve: {
      alias: isOie
        ? [
            { find: /^\.\/App$/, replacement: './OieApp' },
            { find: /^\.\/StateConsoleVisualizer$/, replacement: './OieStateConsoleVisualizer' },
          ]
        : [],
    },
    base: './',
    plugins: [
      react(),
      {
        name: 'visualmania-edition-assets',
        transformIndexHtml(html) {
          return isOie
            ? html.replace('<title>VisualMania</title>', '<title>VisualMania · OIE Nivel Inicial</title>')
            : html;
        },
        closeBundle() {
          if (!isOie) return;
          // OIE Inicial is C++-only: strip Pyodide WASM/wheels and sandbox HTML from dist/
          rmSync(resolve('dist', 'pyodide'), { recursive: true, force: true });
          rmSync(resolve('dist', 'py-sandbox.html'), { force: true });
        },
      },
    ],
    worker: {
      format: 'es',
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('@codemirror/lang-python') || id.includes('@lezer/python')) {
              return 'codemirror-python';
            }
            if (id.includes('@codemirror/autocomplete')) {
              return 'codemirror-autocomplete';
            }
            if (id.includes('@codemirror/lint')) {
              return 'codemirror-lint';
            }
            if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/zustand')) {
              return 'vendor-zustand';
            }
            if (id.includes('node_modules/@codemirror') || id.includes('node_modules/@lezer')) {
              return 'vendor-codemirror';
            }
            return undefined;
          },
        },
      },
    },
  };
});
