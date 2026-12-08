import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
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
});
