import type { Config } from 'tailwindcss';

export default {
  content: ['./web/index.html', './web/src/**/*.{vue,ts}'],
  theme: {
    extend: {
      colors: {
        ink: '#0b3558',
        signal: '#006bff',
        slate: '#476788',
        mist: '#a6bbd1',
        cloud: '#f8f9fb',
        paper: '#ffffff',
        pebble: '#f0f3f8',
        hairline: '#d4e0ed',
        cobalt: '#004eba',
        coral: '#e55cff',
        cyan: '#0099ff',
        success: '#14804a',
        'success-soft': '#e6f6ee',
        warning: '#a15c00',
        'warning-soft': '#fff4e0',
        danger: '#c0362c',
        'danger-soft': '#fdeceb',
        'info-soft': '#e8f1ff',
      },
      fontFamily: {
        sans: ['Manrope', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      borderRadius: {
        card: '16px',
        panel: '24px',
        button: '8px',
      },
      boxShadow: {
        card: 'rgba(71, 103, 136, 0.04) 0px 4px 5px 0px, rgba(71, 103, 136, 0.03) 0px 8px 15px 0px, rgba(71, 103, 136, 0.06) 0px 15px 30px 0px',
        panel: 'rgba(71, 103, 136, 0.04) 0px 4px 5px 0px, rgba(71, 103, 136, 0.03) 0px 8px 15px 0px, rgba(71, 103, 136, 0.08) 0px 30px 50px 0px',
        button: 'rgba(71, 103, 136, 0.04) 0px 4px 5px 0px, rgba(71, 103, 136, 0.03) 0px 8px 15px 0px, rgba(71, 103, 136, 0.06) 0px 15px 30px 0px',
      },
      maxWidth: {
        page: '1200px',
      },
      spacing: {
        18: '4.5rem',
      },
      transitionTimingFunction: {
        'out-soft': 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [require('@tailwindcss/forms')],
} satisfies Config;
