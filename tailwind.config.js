/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./site/**/*.{html,js}'],
  theme: {
    extend: {
      colors: {
        // Cinematic theme in Skyup blue
        paper: '#05070D',          // main background
        surface: '#0C1222',        // secondary background
        navy: '#0C1222',           // dark bands (name kept so existing classes still work)
        'navy-2': '#131B33',
        deep: '#162860',
        brand: '#0237C8',          // Skyup brand blue (from the logo)
        'brand-soft': 'rgba(22, 40, 96, 0.28)', // blue glass
        silver: '#B6B5B5',
        ink: '#FFFFFF',            // main text
        muted: '#B6B5B5',          // secondary text (silver)
        line: 'rgba(182, 181, 181, 0.14)',
        focus: '#BFD0FF',          // light blue focus ring, visible on black and blue
      },
      fontFamily: {
        sans: ['"Schibsted Grotesk"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
      },
      maxWidth: { page: '1200px' },
      boxShadow: {
        card: '0 1px 0 rgb(255 255 255 / 0.04) inset, 0 18px 40px -24px rgb(0 0 0 / 0.9)',
        lift: '0 0 0 1px rgb(255 255 255 / 0.06), 0 30px 80px -30px rgb(2 55 200 / 0.45), 0 30px 60px -30px rgb(0 0 0 / 0.9)',
      },
    },
  },
  plugins: [],
};
