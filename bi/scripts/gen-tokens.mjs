/**
 * kama 设计 token 生成器（DOC-05 §4.3）
 *
 * 单一色值来源：所有色阶、语义映射、暗色混合都写在这里，产物一次三写
 *   ../docs/assets/tokens.css                 文档预览（仓库根 docs/，UED 规范与产物同处）
 *   web/src/styles/tokens.css                 前端样式层
 *   ../license/web/src/styles/tokens.css      其余宿主的样式层（逐字一致，根 AGENTS.md §3.6）
 *
 * 三种模式：浅色 / 深色 / **护眼（暖米黄 · 羊皮纸）**，各 3 品牌色 = 9 套语义层。
 * 护眼是浅色系的第三档（不是叠加开关），其暖中性阶与冷灰阶逐档等明度 ——
 * 对比度只取决于相对亮度，等明度平移让浅色模式的调色结论可以直接继承。
 *
 * 用法：cd bi && node scripts/gen-tokens.mjs
 *
 * 为什么用脚本而不是手写 CSS：色阶数量 ≈ 90，其中暗色的状态底/边框是"状态色 × 暗面"
 * 按比例混合出来的，手改必然出现某个 600 与另一个 600 不同源。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/* ------------------------------------------------------------------ 工具 */

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const triplet = (h) => hexToRgb(h).join(' ');
const upper = (h) => h.toUpperCase();

/** sRGB 线性插值：t=0 得 a，t=1 得 b。用于暗色模式下的"状态色淡底/描边"。 */
const mix = (a, b, t) =>
  '#' +
  hexToRgb(a)
    .map((v, i) => Math.round(v + (hexToRgb(b)[i] - v) * t))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');

const ramp = (name, hexes) =>
  hexes.map(([step, hex]) => `  --${name}-${step}: ${triplet(hex)}; /* ${upper(hex)} */`).join('\n');

/* ---------------------------------------------------------- 对比度工具 */

const relLum = (h) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hexToRgb(h);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

/** WCAG 2.1 相对亮度比，保留两位小数。 */
const contrast = (a, b) => {
  const [x, y] = [relLum(a), relLum(b)].sort((m, n) => n - m);
  return +((x + 0.05) / (y + 0.05)).toFixed(2);
};

/**
 * DOC-05 §8.4：主按钮底逐品牌选档，规则是"标签字 ≥ 4.5:1"。
 * 浅色模式用深档 + 白字；深色模式反过来——深档贴不住深底（分离度 < 3:1），
 * 所以取浅档当底、把标签换成深墨，字与底的对比反而更高。
 * press 档在 blue/pink 上与 rest 重合：再往深一档走，深墨标签就跌破 4.5，
 * 而 :active 期间 hover 仍成立，回落即反馈。
 */
const BRAND_SOLID = {
  blue: { light: ['500', '600', '700'], dark: ['400', '300', '400'] },
  orange: { light: ['700', '800', '900'], dark: ['500', '400', '600'] },
  pink: { light: ['600', '700', '800'], dark: ['500', '400', '500'] },
};

/* --------------------------------------------------------------- 色板定义 */

const BRANDS = {
  blue: [
    ['50', '#eff5fd'], ['100', '#dde9fb'], ['200', '#bdd5f7'], ['300', '#8fb8f2'], ['400', '#5d99ec'],
    ['500', '#1a6ce0'], ['600', '#165dc0'], ['700', '#124b9b'], ['800', '#0e3a77'], ['900', '#0b2e60'],
    ['950', '#082144'],
  ],
  orange: [
    ['50', '#fef4ee'], ['100', '#fde8db'], ['200', '#fad3ba'], ['300', '#f7b48a'], ['400', '#f39256'],
    ['500', '#ef6c1a'], ['600', '#d75b0f'], ['700', '#ac490c'], ['800', '#8a3b0a'], ['900', '#6e2f08'],
    ['950', '#4c2105'],
  ],
  pink: [
    ['50', '#fdf0f5'], ['100', '#fadee9'], ['200', '#f5bfd4'], ['300', '#ee94b6'], ['400', '#e66395'],
    ['500', '#e0427f'], ['600', '#d72368'], ['700', '#af1d55'], ['800', '#8c1744'], ['900', '#6e1235'],
    ['950', '#4f0d26'],
  ],
};

const NEUTRAL = [
  ['50', '#fafafb'], ['100', '#f4f5f6'], ['200', '#e7e9eb'], ['300', '#d8dbdf'], ['400', '#b9bec6'],
  ['500', '#979faa'], ['600', '#707b89'], ['700', '#58616c'], ['800', '#40464f'], ['900', '#2e3238'],
  ['950', '#1f2226'],
];

/* 暗色面：深灰蓝，禁止纯黑（DOC-05 §8.1） */
const DARK = {
  0: '#0c1015', 1: '#10151b', 2: '#151b23', 3: '#1a222d', 4: '#222c3a', 5: '#2b384a', 6: '#35445a',
};

/**
 * 护眼模式（暖米黄 / 羊皮纸）中性阶。
 *
 * 设计约束：**与 NEUTRAL 逐档等明度**（实测 Δ≤0.04）。WCAG 对比度只取决于相对亮度，
 * 因此等明度平移可以让浅色模式的全部语义映射与对比度结论原样继承，只需重验一遍 38 项，
 * 而不必为护眼模式重新调 6 组按钮三态。色相统一取 ~36°（暖黄），
 * 饱和度按档位递减（浅端 18% → 深端 13%），避免浅色端发粉、深色端发橙。
 */
const EYE = {
  50: '#fefcf6', 100: '#f6f0e2', 200: '#ede5d3', 300: '#e0d5be', 400: '#c9b99b', 500: '#ab9873',
  600: '#8a7857', 700: '#6b5c42', 800: '#4b4130', 900: '#362f24', 950: '#241f18',
};

/** 护眼模式的容器底：刻意不用纯白 —— 纯白贴在羊皮纸上会显脏，暖白才读得出「一层容器」 */
const EYE_SURFACE = '#fffdf8';

/* 状态色：50/100 浅色底与描边，500/600/700 主色阶，300/400-on-dark 暗色文字（DOC-05 §8.3） */
const STATUS = {
  success: { 50: '#edfcf7', 100: '#d3f8ea', 500: '#189567', 600: '#157f58', 700: '#116949', dark300: '#84ebc5', dark400: '#61e5b5' },
  warning: { 50: '#fef7eb', 100: '#fdecce', 500: '#dc8f09', 600: '#ba7908', 700: '#986206', dark300: '#facd80', dark400: '#f8be59' },
  danger: { 50: '#fdf2f1', 100: '#fbdcdb', 500: '#d5241a', 600: '#ba1f17', 700: '#9a1a13', dark300: '#ef8580', dark400: '#eb635c' },
  info: { 50: '#edf4fc', 100: '#d8e7f9', 500: '#1f6bc1', 600: '#1a5aa2', 700: '#154984', dark300: '#80b2ea', dark400: '#5d9ce5' },
};

/* 状态色实色底：与 §8.4 同一规则——取"白字 ≥ 4.5:1"的那一档，warning 的 600 只有 3.6，必须退到 700。 */
const STATUS_SOLID_LIGHT = { success: '600', warning: '700', danger: '600', info: '600' };

/* 大屏数据色板：与后台品牌解耦，不随 brand/mode 漂移（DOC-05 §12.2、§14.4） */
const SCREEN = {
  dark: {
    bgFrom: '#0b1220', bgTo: '#12294d',
    text: '#e6edf7', sub: '#8fa3bf', line: '#263a56', panel: '17 30 52 / .72', grid: '#2e4668',
    palette: ['#4dd0e1', '#6ee7b7', '#fbbf77', '#8ab4f8', '#f368a0', '#94d67a'],
  },
  light: {
    bgFrom: '#eef1f5', bgTo: '#ffffff',
    text: '#1e293b', sub: '#5c6a80', line: '#dee4ec', panel: '255 255 255 / .86', grid: '#e2e8f0',
    palette: ['#1a6ce0', '#0f9d6b', '#d98a00', '#c73c6e', '#4a6fa5', '#7a5c22'],
  },
};

/* ------------------------------------------------------------- 语义层生成 */

/** 浅色模式：文字取 700，底取 50，边框取 100，实心底按 §8.4 逐状态选档（白字 ≥4.5）。 */
function statusLight() {
  return Object.keys(STATUS).flatMap((k) => [
    `  --${k}-fg: var(--${k}-700);`,
    `  --${k}-bg: var(--${k}-50);`,
    `  --${k}-border: var(--${k}-100);`,
    `  --${k}-solid: var(--${k}-${STATUS_SOLID_LIGHT[k]});`,
    `  --${k}-solid-hover: var(--${k}-700);`,
  ]);
}

/** 暗色模式：文字取 on-dark 300，底/边框由状态色与暗面混合；solid 直接取 on-dark 300 亮档，标签改深墨（--on-solid）。 */
function statusDark() {
  return Object.entries(STATUS).flatMap(([k, s]) => [
    `  --${k}-fg: var(--${k}-300-on-dark);`,
    `  --${k}-bg: ${triplet(mix(DARK[2], s[500], 0.16))}; /* ${upper(mix(DARK[2], s[500], 0.16))} = d-2 + 状态色 16% */`,
    `  --${k}-border: ${triplet(mix(DARK[4], s[500], 0.38))}; /* ${upper(mix(DARK[4], s[500], 0.38))} */`,
    `  --${k}-solid: var(--${k}-300-on-dark); /* ${upper(s.dark300)} 亮档底 + 深墨字 */`,
    `  --${k}-solid-hover: var(--${k}-400-on-dark);`,
  ]);
}

const GEOMETRY = `  --r-xs: 2px; --r-sm: 4px; --r-md: 6px; --r-lg: 8px; --r-xl: 12px; --r-full: 999px;
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-8: 32px; --sp-10: 40px; --sp-12: 48px;
  --h-ctrl-sm: 28px; --h-ctrl: 32px; --h-ctrl-lg: 36px; --h-row: 40px; --h-header: 56px;
  --fs-10: 10px; --fs-11: 11px; --fs-12: 12px; --fs-13: 13px; --fs-14: 14px; --fs-16: 16px; --fs-18: 18px; --fs-20: 20px; --fs-24: 24px; --fs-30: 30px;
  --dur-1: 120ms; --dur-2: 180ms; --dur-3: 240ms; --dur-4: 360ms;
  --ease-out: cubic-bezier(.22,.61,.36,1); --ease-in-out: cubic-bezier(.4,0,.2,1); --ease-spring: cubic-bezier(.34,1.32,.64,1);
  --z-sticky: 100; --z-drawer: 900; --z-modal: 1000; --z-popover: 1050; --z-toast: 1100; --z-guides: 1200;
  --font-sans: "PingFang SC","Hiragino Sans GB","Microsoft YaHei UI","Microsoft YaHei",-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  --font-mono: "JetBrains Mono","SFMono-Regular",Consolas,"Liberation Mono",Menlo,monospace;`;

const screenTheme = (name, t) =>
  // 元素级作用域：大屏是"交付内容"，其明暗由承载容器自己的 data-screen-theme 决定，
  // 不能要求它必须挂在 <html> 上。
  [`[data-screen-theme="${name}"], .screen-${name} {`,
    `  --screen-bg-from: ${triplet(t.bgFrom)}; /* ${upper(t.bgFrom)} */`,
    `  --screen-bg-to: ${triplet(t.bgTo)}; /* ${upper(t.bgTo)} */`,
    `  --screen-text: ${triplet(t.text)};`,
    `  --screen-text-sub: ${triplet(t.sub)};`,
    `  --screen-line: ${triplet(t.line)};`,
    `  --screen-panel: ${t.panel};`,
    `  --screen-grid: ${triplet(t.grid)};`,
    t.palette.map((h, i) => `  --screen-palette-${i + 1}: ${triplet(h)};`).join(' '),
    '}'].join('\n');

/* ------------------------------------------------------------------ 输出 */

const out = [
  `/* kama 设计 token —— 由 docs/05-ued-spec.md 定义、bi/scripts/gen-tokens.mjs 生成。
   请勿手改单个色值；如需调整色相/明度，改生成脚本后重跑。产物逐字同步到 docs/assets 与各宿主 web/src/styles/tokens.css。
   模式：data-mode="light" | "dark" | "eye"（护眼 = 暖米黄，浅色系第三档）；品牌：data-brand="blue" | "orange" | "pink"。
   约定：所有颜色变量值为 "R G B" 三元组，Tailwind 以 rgb(var(--x) / <alpha-value>) 消费，
   因此 bg-brand/60 这类透明度写法可用。 */`,
  '',
  ':root {',
  '  /* ---------- 1. 原始色板：与明暗模式无关 ---------- */',
  Object.entries(BRANDS).map(([name, hexes]) => `  /* brand · ${name} */\n${ramp(name, hexes)}`).join('\n\n'),
  '',
  `  /* ---------- 2. 中性阶（冷灰，带 4% 蓝相，不用纯灰） ---------- */\n${ramp('n', NEUTRAL)}`,
  '',
  `  /* ---------- 2b. 护眼模式暖中性阶（与 n-* 逐档等明度，色相转暖 ~36°） ---------- */\n${ramp('e', Object.entries(EYE))}`,
  '',
  '  /* ---------- 3. 暗色面（深灰蓝，禁止纯黑 #000） ---------- */',
  ...Object.entries(DARK).map(([k, h]) => `  --d-${k}: ${triplet(h)}; /* ${upper(h)} */`),
  '',
  '  /* ---------- 4. 语义色（状态色，不随品牌漂移） ---------- */',
  ...Object.entries(STATUS).flatMap(([k, s]) => [
    ...Object.entries(s).map(([step, h]) => {
      const name = step.startsWith('dark') ? `${step.replace('dark', '')}-on-dark` : step;
      return `  --${k}-${name}: ${triplet(h)}; /* ${upper(h)} */`;
    }),
  ]),
  '',
  '  /* ---------- 5. 几何 / 排版 / 动效 token（两模式共用） ---------- */',
  GEOMETRY,
  '}',
  '',
  '/* ---------- 6. 语义层：模式 × 品牌 正交 ---------- */',
  '/* 浅色模式 */',
  `:root,
:root[data-mode="light"] {
  --bg-canvas: var(--n-100);
  --bg-surface: 255 255 255;
  --bg-raised: 255 255 255;
  --bg-sunken: var(--n-50);
  --bg-hover: var(--n-100);
  --bg-active: var(--n-200);
  --bg-mask: 15 20 28 / .45;
  --bg-selected: var(--b-50);
  --text-primary: var(--n-950);
  --text-secondary: var(--n-700);
  --text-tertiary: var(--n-600);
  --text-disabled: var(--n-400);
  --text-inverse: 255 255 255;
  --text-link: var(--b-700);
  --text-brand: var(--b-700);
  --border-subtle: var(--n-200);
  --border-default: var(--n-200);
  --border-strong: var(--n-300);
  --border-focus: var(--b-500);
  --brand-fg: 255 255 255;
  --brand-bg: var(--b-solid);
  --brand-bg-hover: var(--b-solid-hover);
  --brand-bg-active: var(--b-solid-press);
  --brand-subtle-bg: var(--b-50);
  --brand-subtle-fg: var(--b-700);
  --brand-ring: rgb(var(--b-500) / .28);
  --tip-bg: var(--n-950);
  --tip-fg: 255 255 255;
  --thumb: 255 255 255;
  --shadow-color: 30 38 50;
  --scrollbar: var(--n-300);
${statusLight().join('\n')}
  --on-solid: 255 255 255;
}`,
  '',
  `/* 深色模式 */
:root[data-mode="dark"] {
  --bg-canvas: var(--d-1);
  --bg-surface: var(--d-2);
  --bg-raised: var(--d-3);
  --bg-sunken: var(--d-0);
  --bg-hover: var(--d-3);
  --bg-active: var(--d-4);
  --bg-mask: 6 9 14 / .62;
  --bg-selected: var(--b-950);
  --text-primary: var(--n-50);
  --text-secondary: var(--n-300);
  --text-tertiary: var(--n-400);
  --text-disabled: var(--n-600);
  --text-inverse: var(--n-950);
  --text-link: var(--b-300);
  --text-brand: var(--b-300);
  --border-subtle: var(--d-3);
  --border-default: var(--d-4);
  --border-strong: var(--d-5);
  --border-focus: var(--b-400);
  --brand-fg: var(--d-0);
  --brand-bg: var(--b-solid-on-dark);
  --brand-bg-hover: var(--b-solid-on-dark-hover);
  --brand-bg-active: var(--b-solid-on-dark-press);
  --brand-subtle-bg: var(--b-950);
  --brand-subtle-fg: var(--b-300);
  --brand-ring: rgb(var(--b-400) / .35);
  --tip-bg: var(--d-6);
  --tip-fg: var(--n-50);
  --thumb: var(--n-300);
  --shadow-color: 0 0 0;
  --scrollbar: var(--d-5);
${statusDark().join('\n')}
  --on-solid: var(--d-0);
}`,
  '',
  `/* 护眼模式（暖米黄 / 羊皮纸）：语义映射与浅色模式逐条对应，只是中性阶换成 --e-*
   （等明度），容器底用暖白而非纯白。品牌色与状态色**不转暖**——它们是识别色，
   与明暗模式一样保持同一色相，否则同一个「成功」在三种模式下会读成三种颜色。 */
:root[data-mode="eye"] {
  --bg-canvas: var(--e-100);
  --bg-surface: ${triplet(EYE_SURFACE)}; /* ${upper(EYE_SURFACE)} */
  --bg-raised: ${triplet(EYE_SURFACE)};
  --bg-sunken: var(--e-50);
  --bg-hover: var(--e-100);
  --bg-active: var(--e-200);
  --bg-mask: 36 31 24 / .45;
  --bg-selected: var(--b-50);
  --text-primary: var(--e-950);
  --text-secondary: var(--e-700);
  --text-tertiary: var(--e-600);
  --text-disabled: var(--e-400);
  --text-inverse: 255 255 255;
  --text-link: var(--b-700);
  --text-brand: var(--b-700);
  --border-subtle: var(--e-200);
  --border-default: var(--e-200);
  --border-strong: var(--e-300);
  --border-focus: var(--b-500);
  --brand-fg: 255 255 255;
  --brand-bg: var(--b-solid);
  --brand-bg-hover: var(--b-solid-hover);
  --brand-bg-active: var(--b-solid-press);
  --brand-subtle-bg: var(--b-50);
  --brand-subtle-fg: var(--b-700);
  --brand-ring: rgb(var(--b-500) / .28);
  --tip-bg: var(--e-950);
  --tip-fg: var(--e-50);
  --thumb: var(--e-50);
  --shadow-color: 36 31 24;
  --scrollbar: var(--e-300);
${statusLight().join('\n')}
  --on-solid: 255 255 255;
}`,
  '',
  '/* 品牌切换：重定向 --b-*，并按 §8.4 选定该品牌的按钮实色档；blue 同时是无属性时的默认值 */',
  ...Object.keys(BRANDS).map((b) => {
    const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
      .map((s) => `  --b-${s}: var(--${b}-${s});`);
    const [lr, lh, lp] = BRAND_SOLID[b].light;
    const [dr, dh, dp] = BRAND_SOLID[b].dark;
    const solids = [
      `  --b-solid: var(--${b}-${lr}); --b-solid-hover: var(--${b}-${lh}); --b-solid-press: var(--${b}-${lp});`,
      `  --b-solid-on-dark: var(--${b}-${dr}); --b-solid-on-dark-hover: var(--${b}-${dh}); --b-solid-on-dark-press: var(--${b}-${dp});`,
    ];
    const selector = b === 'blue' ? `:root,\n:root[data-brand="${b}"]` : `:root[data-brand="${b}"]`;
    return `${selector} {\n${[...steps, ...solids].join('\n')}\n}`;
  }),
  '',
  '/* ---------- 7. 大屏（内容态）：不随后台主题漂移 ---------- */',
  screenTheme('dark', SCREEN.dark),
  screenTheme('light', SCREEN.light),
  '',
  `/* ---------- 8. 阴影：只用 3 级，来源同一变量 ---------- */
:root {
  --shadow-1: 0 1px 2px rgb(var(--shadow-color) / .06);
  --shadow-2: 0 4px 12px -2px rgb(var(--shadow-color) / .10);
  --shadow-3: 0 16px 40px -8px rgb(var(--shadow-color) / .18);
}`,
];

// 宿主的样式层全部由这里生成，不靠手工复制：新增宿主时在数组里加一行即可。
// 产物恒为 LF：脚本文件自身在 Windows 检出下可能是 CRLF，模板字符串会把 \r 带进产物，这里统一压平。
const files = ['../docs/assets/tokens.css', 'web/src/styles/tokens.css', '../license/web/src/styles/tokens.css', '../frontend/chestnut/src/styles/tokens.css'];
const content = `${out.join('\n').replace(/\r\n?/g, '\n')}\n`;
for (const target of files) {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
console.log(`tokens: ${out.length} lines -> ${files.join(', ')}`);

/* ---------------------------------------------------- 对比度自检（§15.1） */

const BRAND_HEX = Object.fromEntries(
  Object.entries(BRANDS).map(([name, pairs]) => [name, Object.fromEntries(pairs)]),
);
const MODES = {
  light: { canvas: NEUTRAL[1][1], surface: '#ffffff', text: NEUTRAL[10][1], sub: NEUTRAL[7][1], label: '#ffffff' },
  dark: { canvas: DARK[1], surface: DARK[2], text: NEUTRAL[0][1], sub: NEUTRAL[3][1], label: DARK[0] },
  /* 护眼走「浅色」分支的全部判据（品牌/状态色档位、标签墨色），只是底色换成暖中性阶 */
  eye: { canvas: EYE[100], surface: EYE_SURFACE, text: EYE[950], sub: EYE[700], label: '#ffffff' },
};

const checks = [];
const expect = (name, fg, bg, min) => checks.push({ name, min, got: contrast(fg, bg), fg, bg });

for (const [mode, m] of Object.entries(MODES)) {
  /* 护眼是浅色系的第三个模式，凡「浅色 vs 深色」的分岔一律按 isDark 判断，
     不要再写 mode === 'light' —— 那样 eye 会掉进深色分支。 */
  const isDark = mode === 'dark';
  expect(`${mode} 正文/页面底`, m.text, m.canvas, 7);
  expect(`${mode} 正文/容器底`, m.text, m.surface, 7);
  expect(`${mode} 次要字/容器底`, m.sub, m.surface, 4.5);
  for (const b of Object.keys(BRANDS)) {
    const r = BRAND_HEX[b];
    expect(`${b}-${mode} 品牌文字`, isDark ? r['300'] : r['700'], m.surface, 4.5);
    expect(
      `${b}-${mode} 浅底品牌字`,
      isDark ? r['300'] : r['700'],
      isDark ? r['950'] : r['50'],
      4.5,
    );
    const states = BRAND_SOLID[b][isDark ? 'dark' : 'light'];
    states.forEach((step, i) => {
      const fill = r[step];
      expect(
        `${b}-${mode} 按钮${['rest', 'hover', 'press'][i]} 标签`,
        m.label,
        fill,
        4.5,
      );
      if (i === 0) expect(`${b}-${mode} 按钮/容器底分离`, fill, m.surface, 3);
    });
  }
  for (const [k, s] of Object.entries(STATUS)) {
    const fg = isDark ? s.dark300 : s[700];
    const bg = isDark ? mix(DARK[2], s[500], 0.16) : s[50];
    const solid = isDark ? s.dark300 : s[STATUS_SOLID_LIGHT[k]];
    const solidHover = isDark ? s.dark400 : s[700];
    expect(`${k}-${mode} 文字/浅底`, fg, bg, 4.5);
    expect(`${k}-${mode} 实色标签`, m.label, solid, 4.5);
    expect(`${k}-${mode} 实色hover 标签`, m.label, solidHover, 4.5);
    expect(`${k}-${mode} 实色/容器底分离`, solid, m.surface, 3);
  }
  const tip = isDark
    ? { bg: DARK[6], fg: NEUTRAL[0][1] }
    : mode === 'eye'
      ? { bg: EYE[950], fg: EYE[50] }
      : { bg: NEUTRAL[10][1], fg: '#ffffff' };
  expect(`${mode} 浮层文字`, tip.fg, tip.bg, 4.5);
}

const failed = checks.filter((c) => c.got < c.min);
for (const c of checks) {
  if (process.env.TOKEN_VERBOSE) {
    console.log(`  ${c.got >= c.min ? 'ok  ' : 'FAIL'} ${c.name.padEnd(26)} ${c.got} (≥${c.min})`);
  }
}
if (failed.length) {
  console.error('\n对比度未达标：');
  for (const c of failed) {
    console.error(`  ${c.name}: ${c.got} < ${c.min}  (${upper(c.fg)} on ${upper(c.bg)})`);
  }
  process.exit(1);
}
console.log(`contrast: ${checks.length} checks passed`);
