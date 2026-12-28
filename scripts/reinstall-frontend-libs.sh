#!/usr/bin/env bash
# 共享前端库（chestnut / @aluka/admin-web）改动后一键重装宿主本地副本（P2-5）。
# 背景：两库是 file: 依赖 + install-links=true 复制安装，宿主 node_modules 里是旧副本，
# 不重装会出现「库改了、宿主没变」且不报错（根 AGENTS §2.5）。
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== 构建 chestnut =="
(cd frontend/chestnut && npm ci && npm run build)
echo "== 构建 admin-web =="
(cd frontend/admin-web && npm ci && npm run build)

for host in bi/web license/web; do
  echo "== 重装 $host 本地副本 =="
  (cd "$host" && rm -rf node_modules/chestnut node_modules/@aluka/admin-web && npm i)
done

node scripts/check-shared-sync.mjs
echo "完成。宿主 typecheck 自行复核: (cd bi/web && npm run typecheck) 等。"
