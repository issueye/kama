#!/usr/bin/env bash
# BI 大屏系统一键全量打包脚本 (Bash)
# 作用：构建前端（直接产出进 Go 内嵌目录）-> 编译 Go 单二进制文件
#
# 注意：web/vite.config.ts 的 outDir 直接指向 server/internal/static/dist，
# 且 emptyOutDir=true（清空后重建，杜绝旧哈希文件残留）；public/（bg 预设图、favicon）
# 由 vite 自行复制进产物。因此不再有"复制 web/dist 到内嵌目录"这一步——
# 历史上该步骤曾把上一轮构建残留的陈旧 web/dist 覆盖到新产物上（cp 保留源文件
# 时间戳，同名 index.html 被旧版盖回），导致 exe 内嵌新旧混杂的前端。

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "==> BI 大屏系统根目录: ${ROOT_DIR}"

# 1. 构建前端（vite 直接清空并重写 server/internal/static/dist）
echo -e "\n\033[32m[1/2] 正在构建前端 web（产物直接进入 Go 内嵌目录）...\033[0m"
cd "${ROOT_DIR}/web"
npm run build

# 1.5 恢复跟踪占位：emptyOutDir 会把被跟踪的 .gitkeep 一并清掉，而 go:embed all:dist
#     在空目录上直接编译失败（新克隆仓库无产物时靠它保底）。构建后立即补回。
KEEP_FILE="${ROOT_DIR}/server/internal/static/dist/.gitkeep"
[ -f "${KEEP_FILE}" ] || touch "${KEEP_FILE}"

# 2. 编译后端可执行文件
echo -e "\n\033[32m[2/2] 编译内嵌静态资源的 Go 单二进制文件...\033[0m"
cd "${ROOT_DIR}/server"
mkdir -p "${ROOT_DIR}/bin"
EXE_SUFFIX=""
if [ "$(uname -s | tr '[:upper:]' '[:lower:]' | grep -E 'mingw|msys|cygwin')" != "" ]; then
    EXE_SUFFIX=".exe"
fi
go build -ldflags "-s -w -X bi/internal/transport/http.Version=v1.0.0" -o "${ROOT_DIR}/bin/bi${EXE_SUFFIX}" ./cmd/server

echo -e "\n\033[32m✔ 构建成功！产物已生成: ${ROOT_DIR}/bin/bi${EXE_SUFFIX}\033[0m"
