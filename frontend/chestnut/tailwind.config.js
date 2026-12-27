/**
 * Chestnut UI · Tailwind 映射表（继承 BigBI DOC-05 §14.1）
 *
 * 本文件只做一件事：把 src/styles/tokens.css 里的语义变量映射成工具类。
 * 禁止在这里出现裸色值——色值一律调 token，保持与 BigBI 设计体系同源。
 *
 * 组件侧只允许写语义类名（bg-surface / text-ink-2 / border-line / shadow-2）。
 * 这里不再提供任何默认色板别名：写了 gray-500 / rose-300 之类的名字，
 * Tailwind 会照常按默认色出图，编译不报错，但暗色模式下必然失配——
 * 这类写法一律按 bug 处理。
 *
 * content 同时覆盖库源码（src/）与演示站（playground/）：
 * 前者决定 dist/chestnut.css 的产出，后者支撑本地演示页。
 */

/** 颜色 token 是 "R G B" 三元组，包一层 rgb() 才能吃到 Tailwind 的 /alpha 写法 */
const t = (v) => `rgb(var(--${v}) / <alpha-value>)`;
/** 值里已自带 alpha 的 token（如 --bg-mask: 15 20 28 / .45）不能再拼 <alpha-value> */
const fixed = (v) => `rgb(var(--${v}))`;
/** 非颜色 token（阴影、缓动）直接透传 */
const raw = (v) => `var(--${v})`;

/** 状态色四件套：浅底 + 深字（§8.3），solid 仅用于不可逆操作按钮 */
const status = (k) => ({
  DEFAULT: t(`${k}-fg`),
  fg: t(`${k}-fg`),
  bg: t(`${k}-bg`),
  border: t(`${k}-border`),
  solid: t(`${k}-solid`),
  'solid-hover': t(`${k}-solid-hover`),
});

export default {
  content: ['./src/**/*.{ts,tsx}', './playground/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      // 默认 opacity 刻度没有 8% / 15%，组件里 bg-ink/8、bg-brand/15、ring-brand/15
      // 会静默不出图（骨架屏因此透明），这里补齐缺档
      opacity: {
        8: '8%',
        15: '15%',
      },

      colors: {
        // 表面层级：页面底 < 容器 < 浮起 < 弹层（§8.1）
        canvas: t('bg-canvas'),
        surface: t('bg-surface'),
        raised: t('bg-raised'),
        sunken: t('bg-sunken'),
        hover: t('bg-hover'),
        active: t('bg-active'),
        selected: t('bg-selected'),
        mask: fixed('bg-mask'),

        // 文字层级（§7.3 已实测对比度）
        ink: {
          DEFAULT: t('text-primary'),
          2: t('text-secondary'),
          3: t('text-tertiary'),
          dis: t('text-disabled'),
          inv: t('text-inverse'),
          link: t('text-link'),
          brand: t('text-brand'),
        },

        // 边框
        line: {
          DEFAULT: t('border-default'),
          subtle: t('border-subtle'),
          strong: t('border-strong'),
          focus: t('border-focus'),
        },

        // 品牌：brand-bg / brand-hover 是按钮底，brand-subtle 是选中态底
        brand: {
          DEFAULT: t('brand-bg'),
          bg: t('brand-bg'),
          hover: t('brand-bg-hover'),
          press: t('brand-bg-active'),
          fg: t('brand-fg'),
          subtle: t('brand-subtle-bg'),
          text: t('brand-subtle-fg'),
        },

        // 浮层（Tooltip）：与页面反向的一层底，暗色下不会退化成白底白字
        tip: { DEFAULT: t('tip-bg'), fg: t('tip-fg') },
        // 开关滑块
        thumb: t('thumb'),

        // 语义状态色（§8.3），不随品牌漂移
        success: status('success'),
        warning: status('warning'),
        danger: status('danger'),
        info: status('info'),
        'on-solid': t('on-solid'),

        // 大屏内容态（§12）：只允许 editor / screen 页面引用
        screen: {
          bgFrom: t('screen-bg-from'),
          bgTo: t('screen-bg-to'),
          text: t('screen-text'),
          sub: t('screen-text-sub'),
          line: t('screen-line'),
          panel: fixed('screen-panel'),
          grid: t('screen-grid'),
          1: t('screen-palette-1'),
          2: t('screen-palette-2'),
          3: t('screen-palette-3'),
          4: t('screen-palette-4'),
          5: t('screen-palette-5'),
          6: t('screen-palette-6'),
        },
      },

      fontFamily: {
        sans: ['var(--font-sans)'],
        mono: ['var(--font-mono)'],
      },

      fontSize: {
        10: ['var(--fs-10)', '14px'],
        11: ['var(--fs-11)', '14px'],
        12: ['var(--fs-12)', '18px'],
        13: ['var(--fs-13)', '20px'],
        14: ['var(--fs-14)', '22px'],
        16: ['var(--fs-16)', '24px'],
        18: ['var(--fs-18)', '26px'],
        20: ['var(--fs-20)', '26px'],
        24: ['var(--fs-24)', '32px'],
        30: ['var(--fs-30)', '38px'],
        // 现存组件用的是 xs/sm/base/lg，这里对齐到同一阶梯，避免出现第 5 档字号
        xs: ['var(--fs-12)', '18px'],
        sm: ['var(--fs-14)', '22px'],
        base: ['var(--fs-16)', '24px'],
        lg: ['var(--fs-18)', '26px'],
        xl: ['var(--fs-20)', '26px'],
      },

      borderRadius: {
        none: '0',
        xs: 'var(--r-xs)',
        sm: 'var(--r-sm)',
        DEFAULT: 'var(--r-md)',
        md: 'var(--r-md)',
        lg: 'var(--r-lg)',
        xl: 'var(--r-xl)',
        full: 'var(--r-full)',
      },

      spacing: {
        0: '0',
        ctrl: 'var(--h-ctrl)',
        row: 'var(--h-row)',
        header: 'var(--h-header)',
      },

      boxShadow: {
        1: raw('shadow-1'),
        2: raw('shadow-2'),
        3: raw('shadow-3'),
        sm: raw('shadow-1'),
        card: raw('shadow-2'),
        popup: raw('shadow-3'),
        ring: `0 0 0 2px var(--brand-ring)`,
      },

      zIndex: {
        sticky: 'var(--z-sticky)',
        drawer: 'var(--z-drawer)',
        modal: 'var(--z-modal)',
        popover: 'var(--z-popover)',
        toast: 'var(--z-toast)',
        guides: 'var(--z-guides)',
      },

      transitionDuration: {
        150: 'var(--dur-1)',
        200: 'var(--dur-2)',
        300: 'var(--dur-3)',
        1: 'var(--dur-1)',
        2: 'var(--dur-2)',
        3: 'var(--dur-3)',
        4: 'var(--dur-4)',
      },

      transitionTimingFunction: {
        out: 'var(--ease-out)',
        inOut: 'var(--ease-in-out)',
        spring: 'var(--ease-spring)',
      },

      keyframes: {
        flow: { '0%': { backgroundPosition: '0% 50%' }, '100%': { backgroundPosition: '200% 50%' } },
        'pulse-slow': { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.45' } },
        scan: {
          '0%': { transform: 'translateY(-100%)', opacity: '0' },
          '40%': { opacity: '0.9' },
          '100%': { transform: 'translateY(100%)', opacity: '0' },
        },
        'toast-in': {
          '0%': { transform: 'translateY(-8px) scale(0.98)', opacity: '0' },
          '100%': { transform: 'translateY(0) scale(1)', opacity: '1' },
        },
        // Dropdown 菜单入场（原实现引用了未安装的 tailwindcss-animate 类，动画一直没生效）
        'menu-in': {
          '0%': { transform: 'translateY(-4px) scale(0.98)', opacity: '0' },
          '100%': { transform: 'translateY(0) scale(1)', opacity: '1' },
        },
        // Modal 弹窗入场：中心轻微上浮 + 淡入
        'modal-in': {
          '0%': { transform: 'scale(0.96) translateY(8px)', opacity: '0' },
          '100%': { transform: 'scale(1) translateY(0)', opacity: '1' },
        },
        // Drawer 抽屉入场：自右侧滑入
        'drawer-in': {
          '0%': { transform: 'translateX(100%)', opacity: '0.6' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
      },
      animation: {
        flow: 'flow 6s linear infinite',
        'pulse-slow': 'pulse-slow 2.4s ease-in-out infinite',
        scan: 'scan 2.8s ease-in-out infinite',
        'toast-in': 'toast-in 0.18s var(--ease-out)',
        'menu-in': 'menu-in 0.14s var(--ease-out)',
        'modal-in': 'modal-in 0.18s var(--ease-out)',
        'drawer-in': 'drawer-in 0.24s var(--ease-out)',
      },
    },
  },
  plugins: [],
};
