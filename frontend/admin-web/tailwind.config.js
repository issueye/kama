/**
 * Tailwind 映射表（DOC-05 §14.1）
 *
 * 把 tokens.css 里的语义变量映射成工具类，扫描 chestnut 与本地 src。
 */

/** 颜色 token 是 "R G B" 三元组，包一层 rgb() 才能吃到 Tailwind 的 /alpha 写法 */
const t = (v) => `rgb(var(--${v}) / <alpha-value>)`;
/** 值里已自带 alpha 的 token 不能再拼 <alpha-value> */
const fixed = (v) => `rgb(var(--${v}))`;
/** 非颜色 token 直接透传 */
const raw = (v) => `var(--${v})`;

/** 状态色四件套：浅底 + 深字 */
const status = (k) => ({
  DEFAULT: t(`${k}-fg`),
  fg: t(`${k}-fg`),
  bg: t(`${k}-bg`),
  border: t(`${k}-border`),
  solid: t(`${k}-solid`),
  'solid-hover': t(`${k}-solid-hover`),
});

export default {
  content: ['./src/**/*.{ts,tsx}', '../chestnut/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      opacity: {
        8: '8%',
        15: '15%',
      },
      colors: {
        canvas: t('bg-canvas'),
        surface: t('bg-surface'),
        raised: t('bg-raised'),
        sunken: t('bg-sunken'),
        hover: t('bg-hover'),
        active: t('bg-active'),
        selected: t('bg-selected'),
        mask: fixed('bg-mask'),

        ink: {
          DEFAULT: t('text-primary'),
          2: t('text-secondary'),
          3: t('text-tertiary'),
          dis: t('text-disabled'),
          inv: t('text-inverse'),
          link: t('text-link'),
          brand: t('text-brand'),
        },

        line: {
          DEFAULT: t('border-default'),
          subtle: t('border-subtle'),
          strong: t('border-strong'),
          focus: t('border-focus'),
        },

        brand: {
          DEFAULT: t('brand-bg'),
          bg: t('brand-bg'),
          hover: t('brand-bg-hover'),
          press: t('brand-bg-active'),
          fg: t('brand-fg'),
          subtle: t('brand-subtle-bg'),
          text: t('brand-subtle-fg'),
        },

        tip: { DEFAULT: t('tip-bg'), fg: t('tip-fg') },
        thumb: t('thumb'),

        success: status('success'),
        warning: status('warning'),
        danger: status('danger'),
        info: status('info'),
        'on-solid': t('on-solid'),

        screen: {
          bgFrom: t('screen-bg-from'),
          bgTo: t('screen-bg-to'),
          text: t('screen-text'),
          sub: t('screen-text-sub'),
          line: t('screen-line'),
          panel: fixed('screen-panel'),
          grid: t('screen-grid'),
        },
      },
      fontSize: {
        11: ['11px', '16px'],
        12: ['12px', '18px'],
        13: ['13px', '20px'],
        14: ['14px', '22px'],
        15: ['15px', '22px'],
        16: ['16px', '24px'],
        18: ['18px', '26px'],
        20: ['20px', '28px'],
        24: ['24px', '32px'],
        28: ['28px', '36px'],
        32: ['32px', '40px'],
      },
      borderRadius: {
        none: '0px',
        xs: raw('r-xs'),
        sm: raw('r-sm'),
        DEFAULT: raw('r-md'),
        md: raw('r-md'),
        lg: raw('r-lg'),
        xl: raw('r-xl'),
        full: '9999px',
      },
      boxShadow: {
        none: 'none',
        1: raw('shadow-1'),
        2: raw('shadow-2'),
        3: raw('shadow-3'),
        modal: raw('shadow-modal'),
      },
      fontFamily: {
        sans: [raw('font-sans')],
        mono: [raw('font-mono')],
      },
      spacing: {
        header: 'var(--h-header, 56px)',
      },
    },
  },
};
