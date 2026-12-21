import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        eve: {
          bg: 'rgb(var(--eve-bg-rgb) / <alpha-value>)',
          panel: 'rgb(var(--eve-panel-rgb) / <alpha-value>)',
          elevated: 'rgb(var(--eve-panel-elevated-rgb) / <alpha-value>)',
          border: 'rgb(var(--eve-border-rgb) / <alpha-value>)',
          'border-strong': 'rgb(var(--eve-border-strong-rgb) / <alpha-value>)',
          accent: 'rgb(var(--eve-accent-rgb) / <alpha-value>)',
          'accent-muted':
            'rgb(var(--eve-accent-rgb) / calc(var(--eve-accent-muted-alpha) * <alpha-value>))',
          warning: 'rgb(var(--eve-warning-rgb) / <alpha-value>)',
          danger: 'rgb(var(--eve-danger-rgb) / <alpha-value>)',
          success: 'rgb(var(--eve-success-rgb) / <alpha-value>)',
          text: 'rgb(var(--eve-text-rgb) / <alpha-value>)',
          muted: 'rgb(var(--eve-text-muted-rgb) / <alpha-value>)'
        }
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
};

export default config;

