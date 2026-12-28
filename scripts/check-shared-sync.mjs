// 共享层同步守护（P2-5）：tokens 四份逐字一致、宿主 index.css 引 appearance、
// admin-web peer 依赖与宿主版本对齐（防双 React 实例）。CI 与本地共用。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let failed = false;
const fail = (msg) => { failed = true; console.error(`✗ ${msg}`); };

const tokenFiles = [
  'docs/assets/tokens.css',
  'bi/web/src/styles/tokens.css',
  'license/web/src/styles/tokens.css',
  'frontend/chestnut/src/styles/tokens.css',
];
const contents = tokenFiles.map((f) => read(f).replace(/\r\n?/g, '\n'));
if (!contents.every((c) => c === contents[0])) {
  fail(`tokens.css 四份不一致（${tokenFiles.join(', ')}），重跑 cd bi && node scripts/gen-tokens.mjs`);
} else {
  console.log('✓ tokens.css 四份逐字一致');
}

for (const host of ['bi/web', 'license/web']) {
  if (!read(`${host}/src/styles/index.css`).includes('appearance.css')) {
    fail(`${host}/src/styles/index.css 未引入 appearance.css`);
  }
}
console.log('✓ 宿主 index.css 均引入 appearance.css');

const adminWeb = JSON.parse(read('frontend/admin-web/package.json'));
const peers = adminWeb.peerDependencies ?? {};
for (const dep of ['react', 'react-dom', 'react-router-dom', 'zustand', 'axios']) {
  if (!peers[dep]) fail(`admin-web 缺 peerDependencies.${dep}（应由宿主提供，防双实例）`);
  if (adminWeb.dependencies?.[dep]) fail(`admin-web dependencies 不应再含 ${dep}（已改 peer）`);
}
for (const host of ['bi/web', 'license/web']) {
  const pkg = JSON.parse(read(`${host}/package.json`));
  for (const dep of Object.keys(peers)) {
    if (!pkg.dependencies?.[dep]) fail(`${host} 未提供 admin-web peer 依赖 ${dep}`);
  }
  if (pkg.dependencies?.react !== pkg.dependencies?.['react-dom']) {
    fail(`${host} react 与 react-dom 版本不一致: ${pkg.dependencies?.react} vs ${pkg.dependencies?.['react-dom']}`);
  }
}
console.log('✓ admin-web peer 依赖与宿主对齐');

if (failed) process.exit(1);
console.log('共享层同步检查通过');
