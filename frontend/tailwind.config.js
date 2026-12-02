/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        neon: {
          blue: '#00f5ff',
          purple: '#c040ff',
          green: '#00ff88',
          red: '#ff3344',
        },
        space: {
          950: '#04040f',
          900: '#06061a',
          800: '#0a0a20',
          700: '#111130',
        }
      },
      fontFamily: {
        mono: ['"Space Mono"', 'monospace'],
        display: ['"Orbitron"', 'monospace'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'glow': 'glow 2s ease-in-out infinite alternate',
      },
      keyframes: {
        glow: {
          from: { boxShadow: '0 0 10px rgba(0,100,255,0.3)' },
          to: { boxShadow: '0 0 20px rgba(0,100,255,0.7), 0 0 40px rgba(0,100,255,0.3)' },
        }
      },
      backdropBlur: {
        xs: '2px',
      },
      borderRadius: {
        lg: '0.9rem',
        xl: '1.1rem',
      },
    },
  },
  plugins: [],
};