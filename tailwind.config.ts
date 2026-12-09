import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
        code: [
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        stage: 'var(--bg-stage)',
        panel: 'var(--bg-panel)',
        elevated: 'var(--bg-elevated)',
        control: 'var(--bg-control)',
        hover: 'var(--bg-hover)',
        subtle: 'var(--border-subtle)',
        active: 'var(--border-active)',
        primary: 'var(--text-primary)',
        secondary: 'var(--text-secondary)',
        muted: 'var(--text-muted)',
        accent: {
          primary: 'var(--accent-primary)',
          run: 'var(--accent-run)',
          danger: 'var(--accent-danger)',
          success: 'var(--accent-success)',
          warn: 'var(--accent-warn)',
        },
      },
      borderRadius: {
        none: '0px',
        sm: '3px',
        DEFAULT: '5px',
        md: '6px',
        lg: '8px',
      },
    },
  },
  plugins: [],
} satisfies Config;
