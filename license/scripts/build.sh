#!/usr/bin/env bash
# ls 授权签发台 一键构建脚本（前端 → 内嵌产物 → 单二进制）
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> 1/2 Build frontend..."
(cd web && npm run build)

echo "==> 2/2 Build backend..."
(cd server && go build -o ../bin/license ./cmd/license)

echo "==> Success: bin/license（运行：cd server && ../bin/license → http://127.0.0.1:7800）"
