import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        subtle: 'var(--bg-subtle)',
        ink: {
          primary: 'var(--ink-primary)',
          secondary: 'var(--ink-secondary)',
          muted: 'var(--ink-muted)',
          disabled: 'var(--ink-disabled)',
        },
        border: {
          hairline: 'var(--border-hairline)',
          control: 'var(--border-control)',
        },
        brand: {
          DEFAULT: 'var(--brand-primary)',
          hover: 'var(--brand-hover)',
          tint: 'var(--brand-tint)',
          on: 'var(--brand-on)',
        },
        action: {
          DEFAULT: 'var(--action-primary)',
          hover: 'var(--action-hover)',
          tint: 'var(--action-tint)',
          on: 'var(--action-on)',
        },
        warm: {
          DEFAULT: 'var(--accent-warm)',
          hover: 'var(--accent-warm-hover)',
          tint: 'var(--accent-warm-tint)',
        },
        status: {
          success: 'var(--status-success)',
          'success-bg': 'var(--status-success-bg)',
          warning: 'var(--status-warning)',
          'warning-bg': 'var(--status-warning-bg)',
          danger: 'var(--status-danger)',
          'danger-bg': 'var(--status-danger-bg)',
        },
        hero: {
          bg: 'var(--hero-bg)',
          surface: 'var(--hero-surface)',
          border: 'var(--hero-border)',
          ink: 'var(--hero-ink)',
          muted: 'var(--hero-muted)',
          accent: 'var(--hero-accent)',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        'display-hero': ['clamp(2.5rem, 5vw, 4.25rem)', { lineHeight: '1.05', letterSpacing: '-0.025em' }],
        'display-section': ['clamp(1.75rem, 3vw, 2.5rem)', { lineHeight: '1.14', letterSpacing: '-0.02em' }],
        'title-lg': ['1.375rem', { lineHeight: '1.25', letterSpacing: '-0.015em' }],
        'title-md': ['1.125rem', { lineHeight: '1.35', letterSpacing: '-0.01em' }],
        'body-md': ['0.9375rem', { lineHeight: '1.55' }],
        'body-sm': ['0.8125rem', { lineHeight: '1.45' }],
        caption: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.01em' }],
      },
      spacing: {
        '18': '4.5rem',
        '22': '5.5rem',
      },
      borderRadius: {
        btn: 'var(--radius-btn)',
        control: 'var(--radius-control)',
        card: 'var(--radius-card)',
        modal: 'var(--radius-modal)',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
        modal: 'var(--shadow-modal)',
      },
      transitionTimingFunction: {
        'ease-out-ui': 'var(--ease-out)',
        'ease-inout-ui': 'var(--ease-in-out)',
      },
    },
  },
  plugins: [],
};

export default config;
