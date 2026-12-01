import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        vigil: {
          bg: '#070B14',
          surface: '#0D1422',
          glass: 'rgba(255,255,255,0.04)',
          border: 'rgba(255,255,255,0.10)',
          cyan: '#22D3EE',
          alert: '#34D399',
          distracted: '#FBBF24',
          drowsy: '#FB923C',
          sleeping: '#F43F5E',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-jetbrains-mono)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        'vigil-glow': '0 0 28px rgba(34, 211, 238, 0.12)',
      },
    },
  },
  plugins: [],
};

export default config;
