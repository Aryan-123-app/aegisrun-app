/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#101615', // exact Obsidian background
          900: '#131A19',
          875: '#161E1C',
          850: '#1A2321',
          800: '#1F2A27',
          750: '#26332F',
          700: '#2F3E39',
          600: '#42534B',
        },
        ivory: {
          DEFAULT: '#E9E8E1', // exact Warm Ivory primary emblem & headings
          muted: '#C8C8BF',
        },
        acid: {
          DEFAULT: '#B8F36B', // exact Acid Lime selective signature accents
          hover: '#C9F78B',
          deep: '#8BC34A',
        },
        sage: {
          DEFAULT: '#65766B', // exact Slate Green secondary details
          light: '#8B9C91',
          dark: '#4B5950',
        },
      },
      boxShadow: {
        pane: '0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -12px rgba(0,0,0,0.65)',
        pill: '0 1px 0 0 rgba(255,255,255,0.05) inset, 0 2px 10px -2px rgba(0,0,0,0.5)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 180ms ease-out',
        shimmer: 'shimmer 1.6s infinite',
      },
    },
  },
  plugins: [],
};
