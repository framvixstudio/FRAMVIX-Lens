/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#09090c',
        charcoal: '#141416',
        elevated: '#1b1b1e',
        ivory: '#f5f0e9',
        muted: '#9d9aa0',
        copper: '#d6a36d',
        orange: '#ff7900',
        'copper-soft': '#edc08d',
        hairline: 'rgba(255,255,255,.085)',
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Manrope', 'system-ui', '-apple-system', 'sans-serif'],
      },
      letterSpacing: {
        editorial: '0.22em',
        widest2: '0.32em',
      },
      transitionTimingFunction: {
        cinematic: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
