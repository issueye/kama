#!/usr/bin/env node
/**
 * 页面标签栏 + 列表页 URL query 的真机 E2E（headless Chrome / CDP 驱动，常驻回归用）。
 *
 * 覆盖（DOC-05 §9.18 的语义 + 「切页签恢复筛选」这条降级方案）：
 *   1. 首页标签常驻且不可关闭；
 *   2. 进列表页会多开一个标签，激活态跟随当前路径；
 *   3. 列表页提交筛选写进 URL query；
 *   4. **切到别的标签再切回来，筛选与页码仍在**（标签记住了各自的 query）；
 *   5. 关闭非激活标签：标签消失、当前页不动；
 *   6. 刷新后标签重置为「首页 + 当前页」（内存态的既定语义）；
 *   7. 窄屏（375px）下标签条不出现横向滚动条（不撑高）、单签宽度收到 108px；
 *   8. 授权配额裁剪时列表页出现「已按授权上限显示前 N 条」提示（DOC-04 §1.1 quotaLimit）。
 * 另有一组 HTTP 级断言，钉住迁移后最易破的两条框架不变式：
 *   9. License 门禁覆盖全部 `/api`：无授权时 `/api/screens` 回 `B0520`；
 *  10. License 门禁白名单生效：无授权时 `/api/auth/*` 与 `/api/publish/*` 仍可达（DOC-04 §8 验收项），
 *      且投放通道**不需要 JWT**（仅凭投放令牌自证）。
 *
 * 迁移说明（2026-09-24 全栈框架切换后）：
 *   - 服务端入口改为 adminserver 微内核，配置分段见下方 `startServer()`（server/database/auth/log +
 *     BI 宿主段 security/query/map/license/resource）；静态托管改由框架内嵌 `static.DistFS()` 承担，
 *     因此产物必须先进二进制（先 `npm run build` 再 `go build`），不再有 `static.dir` 指向 web/dist；
 *   - 标签栏由 `chestnut` 的 `PageTabs` 渲染（DOM 仍是 `role=tablist` / `role=tab` / `data-active` /
 *     `role=presentation` 包一层 + 一个非 tab 的关闭按钮），首页标签 = `/api/auth/menus` 的第一个菜单；
 *   - 令牌键与形状未变（`bi.token` = `{accessToken, refreshToken, expiresAt}`），仍可直接注入 localStorage。
 *     注入后会**回读校验**：注入失败（写进了别的文档/键名不被识别）会明确报出来，而不是等到"标签数为 0"。
 *
 * 前置：`npm run build`（前端产物要先用 `//go:embed` 进 Go 二进制）。
 * 用法：`npm run e2e`；环境变量 `BI_E2E_PORT`（默认 18080）、`BI_E2E_CHROME`（Chrome/Chromium 可执行文件，
 *       缺省在本机常见安装路径里挑一个）、`BI_E2E_KEEP=1`（保留临时目录，便于事后查库）。
 *       `BI_E2E_PORT` 与 `BI_E2E_PORT+1`（CDP）都必须空闲：已有别的进程应答时脚本直接失败，
 *       避免"HTTP 断言打到别人的服务、浏览器连上别人的 profile"这种静默测错对象。
 *
 * 隔离性：自建临时 SQLite 库与资源目录，**不碰开发者本地 `server/data/bi.db`**；
 *        自签一对 Ed25519 密钥做授权测试（临时库用完即弃）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign as ed25519Sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = resolve(SCRIPT_DIR, '..');
const SERVER_DIR = resolve(WEB_DIR, '..', 'server');
const DIST_INDEX = join(SERVER_DIR, 'internal', 'static', 'dist', 'index.html');

const PORT = Number(process.env.BI_E2E_PORT ?? 18080);
const CDP_PORT = PORT + 1;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = { username: 'admin', password: 'Admin@123' }; // 种子账号（migrator/seed_biz_rbac.go）
const KEYWORD = 'e2e筛选'; // 搜不到任何数据，但足够验证 query 往返
/** 种子演示大屏的稳定 code（migrator/seed_screen.go）：投放通道断言按它做匿名访问。 */
const DEMO_SCREEN_CODE = 'demo-overview';

const results = [];
const browserErrors = []; // 页面异常/报错（失败时打印，省得只看到一个"超时"）
let pageDiagnostics = null; // 连上浏览器后装配：失败时 dump 当前地址与正文，区分"白屏"和"被弹回登录页"
let serverProcess = null;
let chromeProcess = null;
let chromeProfile = null; // 本次独有的 Chrome profile 路径：收尾按它反查进程（Windows 启动器会先退出）
let workDir = null;
let shuttingDown = false; // 收尾期被强杀的进程退出码非 0，属预期，不必报错

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(probe, { timeoutMs = 30_000, intervalMs = 250, label = '条件' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`等待「${label}」超时（${timeoutMs}ms）${lastError ? `：${lastError.message}` : ''}`);
}

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? `  — ${detail}` : ''}`);
  return Boolean(ok);
}

/* ------------------------------ HTTP 小工具 ------------------------------ */

async function api(method, path, { body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    /* 非 JSON 响应（如 /healthz 之外的错误页）保留原文 */
  }
  return { status: res.status, payload, text };
}

/** 按 bi 的授权格式签发一份授权（与 license 签发端字节布局一致：签的是文件内载荷原文） */
function signLicense(privateKey, quotas) {
  const payload = JSON.stringify({
    v: 1,
    system: 'bi',
    licenseId: 'BI-E2E-2026-0001',
    edition: 'free',
    licensee: 'E2E',
    quotas,
    issuedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    expiresAt: null,
  });
  const sig = ed25519Sign(null, Buffer.from(payload), privateKey);
  return `KAMA-LICENSE-V1.${Buffer.from(payload).toString('base64url')}.${sig.toString('base64url')}`;
}

/* -------------------------------- CDP -------------------------------- */

/** 极简 CDP 客户端：只实现本项目用到的 send / 事件订阅（Node 22 自带 WebSocket） */
async function connectCdp(wsUrl, onEvent) {
  const ws = new WebSocket(wsUrl);
  const client = { seq: 0, pending: new Map(), listeners: new Map() };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && client.pending.has(msg.id)) {
      const { resolve: done, reject: fail } = client.pending.get(msg.id);
      client.pending.delete(msg.id);
      if (msg.error) fail(new Error(`${msg.method ?? 'cdp'} 失败: ${msg.error.message}`));
      else done(msg.result);
    } else if (msg.method && onEvent) {
      // 页面侧事件（异常、console）交回调用方：外壳迁移期"白屏但断言只报超时"最难查
      onEvent(msg);
    }
  });
  await new Promise((done, fail) => {
    ws.addEventListener('open', done, { once: true });
    ws.addEventListener('error', () => fail(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  client.send = (method, params = {}, sessionId) =>
    new Promise((done, fail) => {
      const id = ++client.seq;
      client.pending.set(id, { resolve: done, reject: fail });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  client.close = () => ws.close();
  return client;
}

/* ------------------------------ 浏览器定位 ------------------------------ */

/**
 * 解析 Chrome/Chromium 可执行文件：显式环境变量优先，否则在其中挑一个存在的本机安装。
 *
 * 为什么不再写死单个 playwright 路径：真机回归要在开发者自己的浏览器上跑，
 * 而 playwright 的 chromium 目录名带版本号、且常常根本没装（装了也未必是那个版本号）。
 */
function resolveChrome() {
  const explicit = (process.env.BI_E2E_CHROME ?? '').trim();
  if (explicit) return explicit;

  const programFiles = process.env['ProgramFiles'] ?? 'C:/Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)';
  const localAppData = process.env['LOCALAPPDATA'] ?? '';
  const candidates = [
    `${programFiles}/Google/Chrome/Application/chrome.exe`,
    `${programFilesX86}/Google/Chrome/Application/chrome.exe`,
    localAppData && `${localAppData}/Google/Chrome/Application/chrome.exe`,
    // Edge 与 Chrome 同为 Chromium，CDP 口径一致，作为兜底（Windows 上几乎必然存在）
    `${programFilesX86}/Microsoft/Edge/Application/msedge.exe`,
    `${programFiles}/Microsoft/Edge/Application/msedge.exe`,
    // 非 Windows 环境（CI / 容器）
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];

  // playwright 下载的 chromium：目录名形如 chromium-1228，取版本号最大的一份
  const playwrightRoots = [
    localAppData && `${localAppData}/ms-playwright`,
    process.env['HOME'] && `${process.env['HOME']}/.cache/ms-playwright`,
  ].filter(Boolean);
  for (const root of playwrightRoots) {
    try {
      const builds = readdirSync(root)
        .filter((name) => name.startsWith('chromium-'))
        .sort((a, b) => Number(b.split('-')[1] ?? 0) - Number(a.split('-')[1] ?? 0));
      for (const build of builds) {
        candidates.push(
          `${root}/${build}/chrome-win64/chrome.exe`,
          `${root}/${build}/chrome-linux/chrome`,
          `${root}/${build}/chrome-mac/Chromium.app/Contents/MacOS/Chromium`,
        );
      }
    } catch {
      /* 目录不存在：跳过 */
    }
  }

  const hit = candidates.find((path) => path && existsSync(path));
  if (!hit) {
    throw new Error(`未找到 Chrome/Chromium，可用 BI_E2E_CHROME 指定可执行文件；已尝试：\n  ${candidates.filter(Boolean).join('\n  ')}`);
  }
  return hit;
}

/**
 * 抢占检查：端口上已有别的进程在应答时直接失败。
 *
 * 为什么必须有：本脚本对「项目端口」与「CDP 端口」都只做"等它就绪"的等待，
 * 如果这两个端口已被别的实例（开发中的另一套服务、上一次跑剩的 Chrome）占用，
 * 脚本会**静默地测错对象**——HTTP 断言打到别人的服务、浏览器连上别人的 profile，
 * 结果可能全绿也可能全红，但都与本次构建无关。宁可先失败一次。
 */
async function assertPortFree(probeUrl, label, hint) {
  try {
    await fetch(probeUrl, { signal: AbortSignal.timeout(1500) });
  } catch {
    return; // 连不上 = 空闲，符合预期
  }
  throw new Error(`${label} 已被其它进程占用（${probeUrl} 有响应）：${hint}`);
}

/* ------------------------------ 启动 / 收尾 ------------------------------ */

async function startServer() {
  const goBin = process.platform === 'win32' ? 'go.exe' : 'go';
  const binary = join(workDir, process.platform === 'win32' ? 'bi-e2e.exe' : 'bi-e2e');

  console.log('· 编译 BI 大屏系统（go build ./cmd/server）');
  await new Promise((done, fail) => {
    const build = spawn(goBin, ['build', '-o', binary, './cmd/server'], { cwd: SERVER_DIR, stdio: 'inherit' });
    build.on('exit', (code) => (code === 0 ? done() : fail(new Error(`go build 退出码 ${code}`))));
  });

  // 配置分段（框架六段 + BI 宿主五段）：见 backend/pkg/adminserver/config 与 bi/internal/config。
  // server.port 必须落在 1-65535（0 已不再表示「随机端口」）；static 段留空即用内嵌 dist。
  const configPath = join(workDir, 'config.yaml');
  writeFileSync(
    configPath,
    [
      'server:',
      '  host: 127.0.0.1',
      `  port: ${PORT}`,
      '  mode: release',
      'database:',
      '  driver: sqlite',
      `  dsn: ${join(workDir, 'meta.db').replace(/\\/g, '/')}`,
      '  autoMigrate: true',
      '  seed: true',
      'auth:',
      '  jwtSecret: bi-e2e-jwt-secret-0123456789',
      '  issuer: bi',
      'security:',
      '  datasourceKey: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'log:',
      '  level: error',
      '  format: json',
      'resource:',
      `  dir: ${join(workDir, 'uploads').replace(/\\/g, '/')}`,
      '',
    ].join('\n'),
    'utf8',
  );

  console.log(`· 启动服务（临时库 ${configPath}）`);
  await assertPortFree(`${BASE}/healthz`, `服务端口 ${PORT}`, '用 BI_E2E_PORT 换一个空闲端口');
  serverProcess = spawn(binary, ['-config', configPath], { cwd: SERVER_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  const logs = [];
  serverProcess.stdout.on('data', (chunk) => logs.push(String(chunk)));
  serverProcess.stderr.on('data', (chunk) => logs.push(String(chunk)));
  serverProcess.on('exit', (code) => {
    if (!shuttingDown && code !== 0 && code !== null) console.error(`服务异常退出（code=${code}）\n${logs.join('')}`);
  });

  await waitFor(
    async () => {
      const res = await fetch(`${BASE}/healthz`);
      return res.ok;
    },
    { label: '服务 /healthz 就绪', timeoutMs: 90_000 },
  );
}

async function startChrome() {
  const chromePath = resolveChrome();
  console.log(`· 使用浏览器 ${chromePath}`);
  // 上一次跑剩下的 Chrome（或别人的调试 Chrome）会让后面的断言全部打在错的 profile 上
  await assertPortFree(
    `http://127.0.0.1:${CDP_PORT}/json/version`,
    `CDP 端口 ${CDP_PORT}`,
    '先关掉残留的 headless Chrome，或用 BI_E2E_PORT 换一个端口段',
  );
  const profile = join(workDir, 'chrome-profile');
  mkdirSync(profile, { recursive: true });
  chromeProfile = profile;
  chromeProcess = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox', // 容器/沙箱受限环境下必须；否则报 Sandbox cannot access executable
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profile}`,
      '--window-size=1280,860',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const wsUrl = await waitFor(
    async () => {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      const info = await res.json();
      return info.webSocketDebuggerUrl;
    },
    { label: 'Chrome CDP 就绪', timeoutMs: 30_000 },
  );
  return wsUrl;
}

/**
 * 结束进程树（Go 服务用；Chrome 见 killChrome）。
 *
 * Windows 上 `proc.kill()` 只杀直接子进程，`taskkill /T` 才连带子孙一起收掉。
 */
function killTree(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  try {
    if (process.platform === 'win32' && proc.pid) {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { stdio: 'ignore' });
      return;
    }
    proc.kill();
  } catch {
    /* 进程可能已退出 */
  }
}

/**
 * 收掉本次启动的 Chrome。
 *
 * 不能按 spawn 出来的 pid 杀：Windows 上 Chrome 的启动器会**立刻退出**（exitCode=0），
 * 真正持有 CDP 端口与 profile 文件句柄的是它另起的浏览器进程，pid 早就失效了
 * （实测：启动器 exit 0 之后 /json/version 仍可访问）。改为按本次独有的 user-data-dir
 * 反查进程——profile 路径每次运行都不同，不会误杀开发者自己的 Chrome。
 */
function killChrome(profile) {
  if (!profile) return;
  try {
    if (process.platform === 'win32') {
      const script =
        "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' or Name='msedge.exe'\" | " +
        `Where-Object { $_.CommandLine -like '*${profile}*' } | ` +
        'ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }';
      spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore', timeout: 20_000 });
      return;
    }
    spawnSync('pkill', ['-f', profile], { stdio: 'ignore' });
  } catch {
    /* 收尾失败不改变断言结论，下面的目录清理会把残留路径打出来 */
  }
}

async function cleanup() {
  // 收尾阶段不再报"服务异常退出"：被强杀的进程退出码就是非 0，那是预期行为
  shuttingDown = true;
  killChrome(chromeProfile);
  killTree(serverProcess);
  await sleep(600); // 给 Windows 一点时间释放 profile 与 sqlite 的文件句柄
  if (!workDir || process.env.BI_E2E_KEEP === '1') return;
  // Windows 上刚被 kill 的进程还会短暂占用文件（chrome 的 profile、sqlite 的 -wal/-shm），
  // 所以给几次机会、每次间隔 500ms；仍失败就打印路径而不是静默留下垃圾。
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      rmSync(workDir, { recursive: true, force: true });
      return;
    } catch {
      if (attempt === 4) {
        console.warn(`· 临时目录未能删除（可手动清理）：${workDir}`);
        return;
      }
      await sleep(500);
    }
  }
}

/* -------------------------------- 主流程 -------------------------------- */

async function main() {
  if (!existsSync(DIST_INDEX)) {
    throw new Error(`缺少前端产物 ${DIST_INDEX}：请先在 bi/web 执行 npm run build（框架按内嵌 dist 托管 SPA）`);
  }
  workDir = mkdtempSync(join(tmpdir(), 'bi-e2e-'));
  console.log(`· 临时工作目录 ${workDir}`);
  await startServer();

  // ---- 阶段一：无授权环境的两条门禁不变式（DOC-04 §8）----
  const login = await api('POST', '/api/auth/login', { body: ADMIN });
  if (login.status !== 200) throw new Error(`登录失败：${login.status} ${login.text}`);
  const access = login.payload.data.accessToken;

  const gated = await api('GET', '/api/screens?page=1&pageSize=5', { token: access });
  check(
    '无授权时业务接口被 License 门禁拦截（B0520）',
    gated.status === 403 && gated.payload?.code === 'B0520',
    `status=${gated.status} code=${gated.payload?.code}`,
  );

  // 投放通道必须走白名单：未授权环境连投放页都打不开就没法用了。
  // 用「错误令牌拿到 B0541」而不是 B0520 来证明请求确实进到了投放处理器（DOC-04 §3.19 的失败口径）。
  const publishBlocked = await api('GET', `/api/publish/screens/${DEMO_SCREEN_CODE}/view`);
  check(
    '无授权时投放通道不在门禁内（错误令牌回 B0541 而非 B0520）',
    publishBlocked.status === 403 && publishBlocked.payload?.code === 'B0541',
    `status=${publishBlocked.status} code=${publishBlocked.payload?.code}`,
  );

  const menus = await api('GET', '/api/auth/menus', { token: access });
  const menuPaths = [];
  const walkMenus = (nodes) => {
    for (const node of nodes ?? []) {
      if (node.route) menuPaths.push(node.route);
      walkMenus(node.children);
    }
  };
  walkMenus(menus.payload?.data);
  check(
    '无授权时认证接口在白名单内且菜单树可用（标签栏依赖它）',
    menus.status === 200 && menuPaths.includes('/dashboard') && menuPaths.includes('/bi/dataset') && menuPaths.includes('/bi/asset'),
    `status=${menus.status} 菜单=${menuPaths.join(',')}`,
  );

  // ---- 阶段二：授权与配额数据准备 ----
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const rawPub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
  const setKey = await api('PUT', '/api/license/public-key', { body: { publicKey: rawPub }, token: access });
  if (setKey.status !== 200) throw new Error(`写入公钥失败：${setKey.status} ${setKey.text}`);

  const unlimited = {
    screen: -1,
    template: -1,
    composite: -1,
    datasource: -1,
    dataset: -1,
    member: -1,
    announcement: -1,
  };
  const imported = await api('POST', '/api/license/import', { body: { token: signLicense(privateKey, unlimited) }, token: access });
  if (imported.status !== 200) throw new Error(`导入授权失败：${imported.status} ${imported.text}`);

  // 演示大屏（种子数据，已发布）是投放通道断言的目标：拿到它的投放令牌后匿名访问。
  // 必须在降级授权前读列表——降级后列表会被裁到 2 条，演示屏可能落在裁剪之外。
  const seeded = await api('GET', '/api/screens?page=1&pageSize=50', { token: access });
  const demoRow = (seeded.payload?.data?.list ?? []).find((row) => row.code === DEMO_SCREEN_CODE);
  const demoTicket = demoRow?.publishToken ?? '';
  const publishView = demoTicket
    ? await api('GET', `/api/publish/screens/${DEMO_SCREEN_CODE}/view?token=${demoTicket}`)
    : { status: 0, payload: null };
  check(
    '投放通道凭令牌匿名可达（不带任何 JWT）',
    /^[0-9a-f]{48}$/.test(demoTicket) &&
      publishView.status === 200 &&
      publishView.payload?.data?.name === demoRow?.name &&
      Boolean(demoRow?.name),
    `token=${demoTicket.slice(0, 8)}… status=${publishView.status} screen=${publishView.payload?.data?.name ?? ''}`,
  );

  // 建满 3 个大屏（演示屏 + 2 张）后再换成 screen=2 的小配额 → 列表会被裁剪，出现 quotaLimit 提示
  for (const name of ['E2E 大屏 A', 'E2E 大屏 B']) {
    const created = await api('POST', '/api/screens', { body: { name, width: 1920, height: 1080 }, token: access });
    if (created.status !== 201) throw new Error(`建屏失败：${created.status} ${created.text}`);
  }
  const clipped = await api('POST', '/api/license/import', {
    body: { token: signLicense(privateKey, { ...unlimited, screen: 2 }) },
    token: access,
  });
  if (clipped.status !== 200) throw new Error(`降级授权失败：${clipped.status} ${clipped.text}`);

  const listRes = await api('GET', '/api/screens?page=1&pageSize=10', { token: access });
  const quotaLimit = listRes.payload?.data?.quotaLimit;
  check('后端在裁剪时返回 quotaLimit=2', quotaLimit === 2, `quotaLimit=${quotaLimit}`);

  // ---- 阶段三：浏览器 ----
  const browser = await connectCdp(await startChrome(), (msg) => {
    if (msg.method === 'Runtime.exceptionThrown') {
      browserErrors.push(`页面异常：${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      browserErrors.push(`console.error：${msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
    }
  });
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');

  const evaluate = async (expression) => {
    const out = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (out.exceptionDetails) throw new Error(`页面脚本异常：${out.exceptionDetails.text}`);
    return out.result?.value;
  };
  pageDiagnostics = async () => {
    const href = await evaluate('location.href').catch(() => 'n/a');
    const tabs = await evaluate('document.querySelectorAll("[role=tablist] [role=tab]").length').catch(() => -1);
    const text = await evaluate('document.body.innerText.replace(/\\s+/g, " ").slice(0, 120)').catch(() => '');
    console.error(`  页面现场：href=${href} 标签数=${tabs} 正文="${text}"`);
    if (browserErrors.length > 0) console.error(`  页面异常：\n${browserErrors.map((line) => `    ${line}`).join('\n')}`);
  };
  const navigate = async (path) => {
    await send('Page.navigate', { url: `${BASE}${path}` });
  };
  const waitForTabs = (min) =>
    waitFor(
      async () => {
        const count = await evaluate('document.querySelectorAll("[role=tablist] [role=tab]").length');
        return count >= min ? count : false;
      },
      { label: `标签数 ≥ ${min}`, timeoutMs: 20_000 },
    );

  // 直接注入令牌，省掉驱动登录表单（令牌键见 web/src/main.tsx 的 setTokenStorageKey）。
  // 必须**回读确认**：页面尚未加载完时写的是上一个文档（about:blank）的存储，会静默失败，
  // 表现为"莫名回到登录页"；因此循环重试到同源文档里真的读到为止（带超时，不会静默挂死）。
  await navigate('/login');
  const expiresAt = Date.now() + 3600_000;
  const tokenJson = JSON.stringify(
    JSON.stringify({ accessToken: access, refreshToken: login.payload.data.refreshToken, expiresAt }),
  );
  await waitFor(
    async () => {
      await evaluate(
        `(() => { try { localStorage.setItem('bi.token', ${tokenJson}); } catch { /* 文档还没就绪 */ } })()`,
      );
      const readBack = await evaluate(
        `(() => { try { return JSON.parse(localStorage.getItem('bi.token') ?? '{}').accessToken ?? ''; } catch { return ''; } })()`,
      );
      return readBack === access ? readBack : false;
    },
    { label: '注入登录令牌（localStorage 回读一致）', timeoutMs: 20_000, intervalMs: 300 },
  );

  await navigate('/bi/dataset');
  // 先把「外壳是否渲染」单独判一次：白屏（构建产物坏了）与「被弹回登录页」都会让后面
  // 只显示一个"等不到标签"的超时，分开判一次才能一眼看出是哪一类。
  // 判据只用稳定不变的三样：地址仍是目标路由、有 <main> 内容区、正文非空。
  const shellState = await waitFor(
    async () => {
      const state = await evaluate(
        '({ path: location.pathname, main: Boolean(document.querySelector("main")), text: document.body.innerText.trim().length })',
      );
      return state && state.path === '/bi/dataset' && state.main && state.text > 0 ? state : false;
    },
    { label: '管理端外壳渲染（停在 /bi/dataset 且有 <main>）', timeoutMs: 20_000 },
  ).catch(async () => {
    const href = await evaluate('location.href').catch(() => 'n/a');
    return `停在 ${href}`;
  });
  check('管理端外壳渲染成功（未被弹回登录页、非白屏）', Boolean(shellState?.path), typeof shellState === 'string' ? shellState : '');
  if (typeof shellState === 'string') throw new Error(`管理端外壳未渲染：${shellState}（下面会打印页面现场与未捕获异常）`);
  await waitForTabs(2);
  const pathname = () => evaluate('location.pathname');
  const search = () => evaluate('location.search');
  const tabLabels = () => evaluate('[...document.querySelectorAll("[role=tablist] [role=tab]")].map((t) => t.textContent.trim())');
  const activeTab = () => evaluate('document.querySelector("[role=tablist] [data-active=true] [role=tab]")?.textContent.trim() ?? ""');
  const clickTab = (label) =>
    evaluate(
      `(() => {
        const tab = [...document.querySelectorAll('[role=tablist] [role=tab]')].find((t) => t.textContent.trim() === ${JSON.stringify(label)});
        if (!tab) return false;
        tab.click();
        return true;
      })()`,
    );

  // 1. 首页标签常驻不可关
  const labels = await tabLabels();
  const homeLabel = labels[0];
  const datasetLabel = labels.find((label) => label !== homeLabel) ?? labels[0];
  const homePath = await (async () => {
    await clickTab(homeLabel);
    await waitFor(async () => (await pathname()) !== '/bi/dataset', { label: '回到首页标签' });
    return pathname();
  })();
  const closableFirst = await evaluate(
    '(() => { const w = document.querySelector("[role=tablist] [role=presentation]"); return w ? [...w.querySelectorAll("button")].filter((b) => b.getAttribute("role") !== "tab").length : -1; })()',
  );
  check('首页标签常驻且没有关闭按钮', labels.length >= 1 && closableFirst === 0, `home=${homeLabel}(${homePath}) 关闭键=${closableFirst}`);

  // 2. 进列表页会多开一个标签
  await clickTab(datasetLabel);
  await waitFor(async () => (await pathname()) === '/bi/dataset', { label: '回到数据集标签' });
  const datasetTabs = (await tabLabels()).length;
  check('列表页有自己的标签且激活态跟随路径', datasetTabs >= 2 && (await activeTab()) !== homeLabel, `标签数=${datasetTabs}`);

  // 3. 提交筛选写进 URL（筛选条是 chestnut 的 SearchBar：一个 <form> + type=submit 的「查询」）
  const typed = await evaluate(
    `(() => {
      const scope = document.querySelector('main') ?? document.body;
      const form = scope.querySelector('form');
      const inputs = [...(form ?? scope).querySelectorAll('input')].filter(
        (i) => !['checkbox', 'radio', 'file', 'hidden'].includes(i.type),
      );
      const buttons = [...(form ?? scope).querySelectorAll('button')];
      const label = (b) => (b.textContent || '').trim();
      const input = inputs[0];
      if (!input) return { ok: false, why: '未找到搜索框', inputs: inputs.length, buttons: buttons.map(label).slice(0, 12) };
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(KEYWORD)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const button =
        buttons.find((b) => b.type === 'submit') ?? buttons.find((b) => /查询|搜索|Search|Query/i.test(label(b)));
      if (!button) return { ok: false, why: '未找到搜索按钮', buttons: buttons.map(label).slice(0, 12) };
      button.click();
      return { ok: true, inputs: inputs.map((i) => i.type) };
    })()`,
  );
  check('列表页能提交一次关键词筛选', typed?.ok === true, JSON.stringify(typed));
  const filteredSearch = await waitFor(
    async () => {
      const s = await search();
      return s.includes(encodeURIComponent(KEYWORD)) ? s : false;
    },
    { label: '筛选写进 URL query', timeoutMs: 10_000 },
  );
  check('筛选条件写进 URL query（刷新/分享可用）', Boolean(filteredSearch), filteredSearch);

  // 4. 切走再切回：query 仍在（标签记住了各自的 query，这是整改的核心目的）
  await clickTab(homeLabel);
  await waitFor(async () => (await pathname()) === homePath, { label: '切到首页' });
  const homeSearch = await search();
  await clickTab(datasetTabs > 0 ? (await tabLabels()).find((l) => l !== homeLabel) : homeLabel);
  await waitFor(async () => (await pathname()) === '/bi/dataset', { label: '切回数据集页' });
  const restored = await search();
  const inputValue = await evaluate('document.querySelector("main form input")?.value ?? ""');
  check(
    '切回标签后筛选与输入框一起复原',
    restored.includes(encodeURIComponent(KEYWORD)) && inputValue === KEYWORD,
    `search=${restored} input=${JSON.stringify(inputValue)}`,
  );
  check('切走时首页自身的 query 是空的', homeSearch === '' || homeSearch === '?', `home search=${JSON.stringify(homeSearch)}`);

  // 4b. 再开一个页面：点侧栏链接（走前端路由，才不会重置内存态标签，Page.navigate 会整页重载）
  const openedAsset = await evaluate(
    `(() => {
      const link = document.querySelector('a[href="/bi/asset"]');
      if (!link) return false;
      link.click();
      return true;
    })()`,
  );
  await waitFor(async () => (await pathname()) === '/bi/asset', { label: '进入资源管理页' });
  await waitForTabs(3);
  const threeTabs = await tabLabels();
  check('第三个页面再开一个标签', openedAsset === true && threeTabs.length === 3, `标签=${threeTabs.join(' | ')}`);

  // 5. 关闭非激活标签：标签消失、当前页不动
  await clickTab(datasetLabel);
  await waitFor(async () => (await pathname()) === '/bi/dataset', { label: '切回数据集页' });
  const before = await tabLabels();
  const closedOk = await evaluate(
    `(() => {
      const wrap = [...document.querySelectorAll('[role=tablist] [role=presentation]')].find(
        (w) => w.dataset.active !== 'true' && [...w.querySelectorAll('button')].some((b) => b.getAttribute('role') !== 'tab'),
      );
      if (!wrap) return false;
      [...wrap.querySelectorAll('button')].find((b) => b.getAttribute('role') !== 'tab').click();
      return true;
    })()`,
  );
  const afterClose = await waitFor(
    async () => {
      const now = await tabLabels();
      return now.length === before.length - 1 ? now : false;
    },
    { label: '非激活标签被关闭', timeoutMs: 10_000 },
  ).catch(() => null);
  check(
    '关闭非激活标签：数量 -1、当前页不变',
    closedOk === true && Array.isArray(afterClose) && (await pathname()) === '/bi/dataset',
    `before=${before.length} after=${afterClose?.length ?? 'n/a'}`,
  );

  // 6. 刷新后重置为「首页 + 当前页」
  await send('Page.reload');
  await waitForTabs(1);
  const afterReload = await waitFor(
    async () => {
      const now = await tabLabels();
      return now.length === 2 ? now : false;
    },
    { label: '刷新后标签为 2 个', timeoutMs: 15_000 },
  ).catch(() => tabLabels());
  check('刷新后标签重置为「首页 + 当前页」', afterReload.length === 2, `标签=${afterReload.join(' | ')}`);

  // 7. 窄屏：关闭按钮占位 + 滚动条不撑高（375px 手机宽度）
  await send('Emulation.setDeviceMetricsOverride', {
    width: 375,
    height: 720,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await sleep(300); // 等 matchMedia 与 ResizeObserver 生效
  const narrow = await evaluate(
    `(() => {
      const list = document.querySelector('[role=tablist]');
      if (!list) return null;
      const tabs = [...list.querySelectorAll('[role=tab]')];
      return {
        barHeight: list.offsetHeight,
        barClientHeight: list.clientHeight,
        scrollable: list.scrollWidth >= list.clientWidth,
        maxTabWidth: Math.max(...tabs.map((t) => Math.round(t.getBoundingClientRect().width)), 0),
      };
    })()`,
  );
  check(
    '窄屏：标签条不出现横向滚动条（offsetHeight = clientHeight）',
    narrow && narrow.barHeight === narrow.barClientHeight,
    `offset=${narrow?.barHeight} client=${narrow?.barClientHeight}`,
  );
  check('窄屏：单签宽度收到 108px 以内', narrow && narrow.maxTabWidth <= 110, `maxTabWidth=${narrow?.maxTabWidth}`);
  await send('Emulation.clearDeviceMetricsOverride');

  // 8. 配额裁剪提示（DOC-04 §1.1 的 quotaLimit）
  await navigate('/bi/screen');
  const hintText = await waitFor(
    async () =>
      evaluate(
        `(() => {
          const hit = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && d.textContent.includes('已按授权上限显示前'));
          return hit ? hit.textContent.trim() : false;
        })()`,
      ),
    { label: '出现配额裁剪提示', timeoutMs: 15_000 },
  ).catch(async () => {
    // 失败时把页面关键信息带出来，便于判断是「列表没加载」还是「提示没渲染」
    const diag = await evaluate(
      `(async () => {
        const token = JSON.parse(localStorage.getItem('bi.token') ?? '{}').accessToken;
        const res = await fetch('/api/screens?page=1&pageSize=12', { headers: { Authorization: 'Bearer ' + token } });
        const body = await res.json();
        return { status: res.status, code: body.code, data: body.data, text: document.body.innerText.slice(0, 200) };
      })()`,
    );
    console.error('  诊断：', JSON.stringify(diag));
    return '';
  });
  check('列表页出现「已按授权上限显示前 2 条」', hintText === '已按授权上限显示前 2 条', `hint=${JSON.stringify(hintText)}`);

  browser.close();
}

/* -------------------------------- 入口 -------------------------------- */

try {
  await main();
} catch (err) {
  // 白屏类故障（外壳迁移最常见）在断言层只表现为"等不到标签"，把页面现场与异常一并打出来
  if (pageDiagnostics) await pageDiagnostics().catch(() => undefined);
  else if (browserErrors.length > 0) console.error(`  页面异常：\n${browserErrors.map((line) => `    ${line}`).join('\n')}`);
  check(`执行异常：${err.message}`, false);
} finally {
  await cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 项断言通过`);
if (failed.length > 0) {
  console.error('失败项：');
  for (const item of failed) console.error(`  - ${item.name}${item.detail ? `（${item.detail}）` : ''}`);
  process.exit(1);
}
