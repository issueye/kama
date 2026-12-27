#!/usr/bin/env bash
# smoke_test.sh —— BI 大屏系统接口冒烟自测（任务 B18，覆盖 DOC-04 §8 联调清单的可自动化条目）。
#
# 前置：后端已启动（默认 http://127.0.0.1:8080，空库首启种子就绪）。脚本幂等，可重复执行；
# 末尾清理本脚本创建的数据源/数据集/大屏，不触碰种子数据。
#
# 用法：
#   bash scripts/smoke_test.sh
#   BASE_URL=http://127.0.0.1:9000 ADMIN_PASS='Admin@123' bash scripts/smoke_test.sh
#
# DOC-04 §8 中两条人工条目不在本脚本范围：
#   - "20 组件同数据集只发 1 次批量请求"：前端批量合并行为，归 F16 验收；
#   - "元数据库切换 MySQL/PostgreSQL/SQL Server 行为一致"：切换配置后重跑本脚本即可。
set -u

BASE_URL="${BASE_URL:-http://127.0.0.1:8080}"
ADMIN_USER="${ADMIN_USER:-admin}"
ADMIN_PASS="${ADMIN_PASS:-Admin@123}"
DEV_USER="${DEV_USER:-dev}"
DEV_PASS="${DEV_PASS:-Dev@123}"
VIEWER_USER="${VIEWER_USER:-viewer}"
VIEWER_PASS="${VIEWER_PASS:-Viewer@123}"

PYTHON=""
for c in python3 python; do
  if command -v "$c" >/dev/null 2>&1; then PYTHON="$c"; break; fi
done
[ -n "$PYTHON" ] || { echo "需要 python3（JSON 解析）"; exit 2; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PASS=0 FAIL=0
STEP=""

now_ms() { date +%s%3N; }

# jget <json> <python 表达式>：在表达式里用 d 引用解析后的对象。
# PYTHONIOENCODING/-X utf8：Windows 下 python 默认按本地码页（GBK）解码 stdin，
# 响应体里的中文会触发解码失败，必须强制 UTF-8。
jget() {
  PYTHONIOENCODING=utf-8 "$PYTHON" -X utf8 -c 'import json,sys
d = json.load(sys.stdin)
print(eval(sys.argv[1]))' "$2" <<<"$1" 2>/dev/null
}

# api <METHOD> <PATH> [TOKEN] [BODY]：执行后 http_code / resp 两个变量可用。
# 请求体必须走临时文件（--data-binary @file）：Windows curl 会把 argv 里的 UTF-8
# 中文按 ANSI 码页（GBK）转码后发送，服务端会存入脏字节，响应不再是合法 UTF-8。
api() {
  local method="$1" path="$2" token="${3:-}" body="${4:-}"
  local args=(-s -X "$method" "${BASE_URL}${path}" -H 'Content-Type: application/json' -o "$TMP/resp")
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  if [ -n "$body" ]; then
    printf '%s' "$body" >"$TMP/req"
    local req_ref="$TMP/req"
    command -v cygpath >/dev/null 2>&1 && req_ref="$(cygpath -w "$TMP/req")"
    args+=(--data-binary "@$req_ref")
  fi
  http_code="$(curl "${args[@]}" -w '%{http_code}')"
  resp="$(cat "$TMP/resp")"
}

step() { STEP="$1"; printf '\n[%s] %s\n' "$(date +%H:%M:%S)" "$STEP"; }
ok()   { PASS=$((PASS+1)); printf '  PASS  %s\n' "$1"; }
bad()  { FAIL=$((FAIL+1)); printf '  FAIL  %s\n        HTTP=%s BODY=%s\n' "$1" "${http_code:-?}" "$(printf '%s' "${resp:-}" | head -c 300)"; }

# assert <描述> <条件结果(0=真)>
assert() { if [ "$2" -eq 0 ]; then ok "$1"; else bad "$1"; fi; }

code_is()   { [ "$(jget "$resp" 'd["code"]')" = "$1" ] && return 0 || return 1; }
http_is()   { [ "${http_code:-}" = "$1" ]; }
field_is()  { [ "$(jget "$resp" "$1")" = "$2" ]; }
field_gt()  { [ "$(jget "$resp" "$1")" -gt "$2" ] 2>/dev/null; }

echo "BI 大屏系统冒烟测试 → $BASE_URL"
t0=$(now_ms)
api GET /healthz
assert "01 健康检查 /healthz" "$([ "$(jget "$resp" 'd.get("status","")')" = "ok" ] && [ "$http_code" = "200" ]; echo $?)"

# ---- 认证（§8 第 1 条：未带令牌 401 A0200） ----
api GET /api/users
assert "02 无令牌访问 /api/users → 401 A0200" "$( { http_is 401 && code_is A0200; } && echo 0 || echo 1 )"

step "登录三个种子账号"
api POST /api/auth/login "" "{\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PASS\"}"
ADMIN_TOKEN="$(jget "$resp" 'd["data"]["accessToken"]')"
assert "03 admin 登录" "$( [ -n "$ADMIN_TOKEN" ] && [ "$ADMIN_TOKEN" != "None" ]; echo $?)"

api POST /api/auth/login "" "{\"username\":\"$DEV_USER\",\"password\":\"$DEV_PASS\"}"
DEV_TOKEN="$(jget "$resp" 'd["data"]["accessToken"]')"
assert "04 dev 登录" "$( [ -n "$DEV_TOKEN" ] && [ "$DEV_TOKEN" != "None" ]; echo $?)"

api POST /api/auth/login "" "{\"username\":\"$VIEWER_USER\",\"password\":\"$VIEWER_PASS\"}"
VIEWER_TOKEN="$(jget "$resp" 'd["data"]["accessToken"]')"
assert "05 viewer 登录" "$( [ -n "$VIEWER_TOKEN" ] && [ "$VIEWER_TOKEN" != "None" ]; echo $?)"

# ---- 数据源（§8 第 3 条：错误口令 200 + success=false） ----
step "数据源：错误口令测试 / 建源 / 测连 / 口令掩码"
api POST /api/datasources/test "$ADMIN_TOKEN" \
  '{"name":"冒烟-错误口令","type":"mysql","host":"127.0.0.1","port":3390,"username":"smoke","password":"wrong-pass","databaseName":"none"}'
assert "06 错误口令测试 → 200 且 data.success=false" "$( { http_is 200 && field_is 'd["data"]["success"]' False; } && echo 0 || echo 1 )"

STAMP="$(date +%H%M%S)"
api POST /api/datasources "$ADMIN_TOKEN" \
  "{\"name\":\"冒烟测试库-$STAMP\",\"type\":\"sqlite\",\"filePath\":\"data/demo.db\",\"remark\":\"smoke_test.sh 自动创建\"}"
DS_ID="$(jget "$resp" 'd["data"]["id"]')"
assert "07 创建 sqlite 数据源 → id=$DS_ID" "$( [ -n "$DS_ID" ] && [ "$DS_ID" != "None" ]; echo $?)"

api POST "/api/datasources/$DS_ID/test" "$ADMIN_TOKEN"
assert "08 已存数据源测试连接 → success=true" "$( field_is 'd["data"]["success"]' True; echo $? )"

api GET "/api/datasources/$DS_ID" "$ADMIN_TOKEN"
assert "09 数据源详情口令恒为掩码 ******" "$( field_is 'd["data"]["password"]' '******'; echo $? )"

# ---- 数据集与取数（§8 第 4、5 条） ----
step "数据集：恶意 SQL 拦截 / 建集 / 缺参 / 正常取数 / 批量"
api POST /api/datasets/analyze "$ADMIN_TOKEN" \
  "{\"datasourceId\":$DS_ID,\"sqlText\":\"SELECT 1; DROP TABLE sales\",\"params\":{}}"
assert "10 SQL 含 DROP → B0511" "$( code_is B0511; echo $? )"

api POST /api/datasets "$ADMIN_TOKEN" \
  "{\"name\":\"冒烟数据集-$STAMP\",\"datasourceId\":$DS_ID,\"sqlText\":\"SELECT year, month, region, amount FROM sales WHERE year = :year ORDER BY month\",\"params\":[{\"name\":\"year\",\"label\":\"年份\",\"required\":true}]}"
DT_ID="$(jget "$resp" 'd["data"]["id"]')"
assert "11 创建数据集 → id=$DT_ID" "$( [ -n "$DT_ID" ] && [ "$DT_ID" != "None" ]; echo $? )"

api POST /api/datasets/analyze "$ADMIN_TOKEN" \
  "{\"datasourceId\":$DS_ID,\"sqlText\":\"SELECT year, month, region, amount FROM sales WHERE year = :year ORDER BY month\",\"params\":{\"year\":\"2026\"}}"
assert "11b analyze 字段推断（显式参数）→ fields > 0（建集时的自动推断依赖 defaultValue）" \
  "$( field_gt 'len(d["data"]["fields"])' 0; echo $? )"

api POST "/api/datasets/$DT_ID/query" "$ADMIN_TOKEN" '{"params":{}}'
assert "12 缺必填参数 year → B0512 且 data.missing=[year]" \
  "$( { code_is B0512 && [ "$(jget "$resp" '",".join(d["data"].get("missing") or [])')" = "year" ]; } && echo 0 || echo 1 )"

api POST "/api/datasets/$DT_ID/query" "$ADMIN_TOKEN" '{"params":{"year":"2026"},"limit":100}'
assert "13 正常取数 year=2026 → 行数 > 0" "$( field_gt 'len(d["data"]["rows"])' 0; echo $? )"

api POST /api/datasets/query/batch "$ADMIN_TOKEN" \
  "{\"queries\":[{\"key\":\"a\",\"datasetId\":$DT_ID,\"params\":{\"year\":\"2026\"}},{\"key\":\"b\",\"datasetId\":$DT_ID,\"params\":{\"year\":\"2025\"}}]}"
assert "14 批量取数 2 项 → results=2（同参去重，20 组件 1 请求归 F16 前端验收）" \
  "$( field_is 'len(d["data"]["results"])' 2; echo $? )"

# ---- 大屏（§8 第 2、6、7、8 条） ----
step "大屏：越权 / 建屏 / 全量保存 / 幂等 / z 连续 / 状态机"
api POST /api/screens "$VIEWER_TOKEN" '{"name":"冒烟越权屏","width":1920,"height":1080}'
assert "15 viewer 建屏 → 403 A0301" "$( { http_is 403 && code_is A0301; } && echo 0 || echo 1 )"

api POST /api/screens "$ADMIN_TOKEN" \
  "{\"name\":\"冒烟大屏-$STAMP\",\"category\":\"smoke\",\"width\":1920,\"height\":1080,\"bgColor\":\"#0b1a33\",\"fitMode\":\"scale\",\"theme\":\"dark\"}"
SC_ID="$(jget "$resp" 'd["data"]["id"]')"
assert "16 admin 创建大屏 → id=$SC_ID" "$( [ -n "$SC_ID" ] && [ "$SC_ID" != "None" ]; echo $?)"

WIDGETS_1="{\"widgets\":[
  {\"tempId\":\"t1\",\"type\":\"stat\",\"name\":\"销售额\",\"x\":0,\"y\":0,\"w\":200,\"h\":100,\"option\":{},\"dataConfig\":{\"kind\":\"dataset\",\"datasetId\":$DT_ID,\"params\":{\"year\":\"2026\"}}},
  {\"tempId\":\"t2\",\"type\":\"line\",\"name\":\"月度趋势\",\"x\":220,\"y\":0,\"w\":400,\"h\":300,\"option\":{},\"dataConfig\":{\"kind\":\"dataset\",\"datasetId\":$DT_ID,\"params\":{\"year\":\"2026\"}}},
  {\"tempId\":\"t3\",\"type\":\"text\",\"name\":\"标题\",\"x\":0,\"y\":320,\"w\":200,\"h\":60,\"option\":{},\"dataConfig\":{\"kind\":\"static\",\"value\":\"冒烟\"}}]}"
api PUT "/api/screens/$SC_ID/widgets" "$ADMIN_TOKEN" "$WIDGETS_1"
W1_ID="$(jget "$resp" 'd["data"]["idMap"].get("t1")')"
assert "17 全量保存 3 组件 → tempId 拿到数字 id（t1→$W1_ID）" \
  "$( { [ -n "$W1_ID" ] && [ "$W1_ID" != "None" ] && [ "$(jget "$resp" 'len(d["data"]["widgets"])')" = "3" ]; } && echo 0 || echo 1 )"

WIDGETS_2="{\"widgets\":[
  {\"id\":$W1_ID,\"type\":\"stat\",\"name\":\"销售额\",\"x\":0,\"y\":0,\"w\":200,\"h\":100,\"option\":{},\"dataConfig\":{\"kind\":\"dataset\",\"datasetId\":$DT_ID,\"params\":{\"year\":\"2026\"}}},
  {\"id\":$(jget "$resp" 'd["data"]["idMap"].get("t2")'),\"type\":\"line\",\"name\":\"月度趋势\",\"x\":220,\"y\":0,\"w\":400,\"h\":300,\"option\":{},\"dataConfig\":{\"kind\":\"dataset\",\"datasetId\":$DT_ID,\"params\":{\"year\":\"2026\"}}},
  {\"id\":$(jget "$resp" 'd["data"]["idMap"].get("t3")'),\"type\":\"text\",\"name\":\"标题\",\"x\":0,\"y\":320,\"w\":200,\"h\":60,\"option\":{},\"dataConfig\":{\"kind\":\"static\",\"value\":\"冒烟\"}}]}"
api PUT "/api/screens/$SC_ID/widgets" "$ADMIN_TOKEN" "$WIDGETS_2"
assert "18 带 id 再次保存 → 不产生重复（组件数仍 3）" "$( field_is 'len(d["data"]["widgets"])' 3; echo $? )"

api GET "/api/screens/$SC_ID" "$ADMIN_TOKEN"
assert "19 详情组件数=3 且 z 按提交顺序规范化为 [1,2,3]" \
  "$( [ "$(jget "$resp" '[w["z"] for w in d["data"]["widgets"]]')" = "[1, 2, 3]" ]; echo $? )"

api GET "/api/screens/$SC_ID/view" "$VIEWER_TOKEN"
assert "20 draft 状态 viewer 投放 → B0521" "$( code_is B0521; echo $? )"

api PUT "/api/screens/$SC_ID/status" "$ADMIN_TOKEN" '{"status":"published"}'
assert "21 发布 → status=published" "$( field_is 'd["data"]["status"]' published; echo $? )"

api GET "/api/screens/$SC_ID/view" "$VIEWER_TOKEN"
assert "22 发布后 viewer 投放 → 200 且出参含 3 组件（无后台字段）" \
  "$( { http_is 200 && [ "$(jget "$resp" 'len(d["data"]["widgets"])')" = "3" ] && [ "$(jget "$resp" '"ownerId" in d["data"]')" = "False" ]; } && echo 0 || echo 1 )"

api PUT "/api/screens/$SC_ID/status" "$ADMIN_TOKEN" '{"status":"offline"}'
api GET "/api/screens/$SC_ID/view" "$VIEWER_TOKEN"
assert "23 下线后 viewer 投放 → B0521" "$( code_is B0521; echo $? )"

# ---- 清理（先删引用方：屏 → 数据集 → 数据源） ----
step "清理冒烟数据"
api DELETE "/api/screens/$SC_ID" "$ADMIN_TOKEN";    assert "24 删除大屏 $SC_ID" "$( code_is 00000; echo $? )"
api DELETE "/api/datasets/$DT_ID" "$ADMIN_TOKEN";   assert "25 删除数据集 $DT_ID" "$( code_is 00000; echo $? )"
api DELETE "/api/datasources/$DS_ID" "$ADMIN_TOKEN"; assert "26 删除数据源 $DS_ID" "$( code_is 00000; echo $? )"

cost=$(( $(now_ms) - t0 ))
printf '\n========== 结果：%d 通过 / %d 失败，耗时 %dms ==========\n' "$PASS" "$FAIL" "$cost"
[ "$FAIL" -eq 0 ]
