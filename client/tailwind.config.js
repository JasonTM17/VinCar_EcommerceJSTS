/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        obsidian: '#000000',
        carbon: '#0B0D10',
        gallery: '#F7F7F7',
        studio: '#F2F2F2',
        electric: '#0066CC',
      },
    },
  },
  plugins: [],
};
