import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: { '2xl': '1400px' },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },

        /* ── Gowtham Enterprises Brand Colors ── */
        brand: {
          navy:    '#14263F',
          'navy-dark':  '#0E1B2E',
          'navy-hover': '#1A3252',
          gold:    '#C5A46D',
          'gold-light': '#D4B88A',
          'gold-muted': 'rgba(197,164,109,0.15)',
          white:   '#FFFFFF',
          surface: '#F5F7FA',
          text:    '#253247',
          'text-muted': '#758196',
          border:  '#E4E7EC',
        },

        /* ── Navy scale ── */
        navy: {
          50:  '#f0f4f8',
          100: '#d9e2ec',
          200: '#bcccdc',
          300: '#9fb3c8',
          400: '#829ab1',
          500: '#627d98',
          600: '#486581',
          700: '#334e68',
          800: '#243b53',
          900: '#14263F',
          950: '#0b1d30',
        },

        /* ── Gold scale ── */
        gold: {
          50:  '#fdf8f0',
          100: '#f8edd8',
          200: '#f0d9b0',
          300: '#e6c082',
          400: '#d9a65a',
          500: '#C5A46D',
          600: '#b08848',
          700: '#8f6a30',
          800: '#6e501e',
          900: '#4d3610',
        },
      },

      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },

      fontFamily: {
        sans: [
          'Manrope',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          '"Fira Code"',
          '"Courier New"',
          'Courier',
          'monospace',
        ],
      },

      boxShadow: {
        'brand-sm': '0 1px 3px rgba(20,38,63,0.08)',
        'brand-md': '0 4px 12px rgba(20,38,63,0.10)',
        'brand-lg': '0 8px 24px rgba(20,38,63,0.12)',
        'gold-glow': '0 0 0 3px rgba(197,164,109,0.15)',
      },

      animation: {
        'fade-in': 'fadeIn 0.2s ease-in-out',
        'slide-in': 'slideIn 0.2s ease-out',
      },

      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideIn: {
          '0%': { opacity: '0', transform: 'translateY(-4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
};

export default config;
