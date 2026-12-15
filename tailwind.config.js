/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        lens: {
          canvas: '#f4f2ed',
          surface: '#fffefa',
          ink: '#202923',
          muted: '#7e8980',
          line: '#e7e4dc',
          green: '#315c4b',
          greenSoft: '#e8f0e9',
          copper: '#bd794e',
          copperSoft: '#f7ede4',
          night: '#17211c',
        },
      },
      boxShadow: {
        soft: '0 14px 42px rgba(35, 43, 37, 0.06)',
        float: '0 24px 70px rgba(35, 43, 37, 0.13)',
      },
      borderRadius: {
        '4xl': '2rem',
      },
    },
  },
  plugins: [],
};
