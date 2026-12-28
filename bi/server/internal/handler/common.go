// 本文件提供 handler 层的公共助手：路径参数解析、当前用户读取与入参绑定。
//
// 迁移前这些助手寄居在 auth.go（RBAC 域，已交给框架），而全部业务 handler 都依赖它们，
// 因此单独成文——实现直接复用框架 backend/pkg/adminserver/handler 的同名能力，
// 保证 BI 与框架对 A0100 字段级错误、鉴权上下文键的理解完全一致。
package handler

import (
	"context"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	adminhandler "kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"

	"bi/internal/service"
)

// currentUserUID 读取认证中间件写入的 uid（框架 middleware.Auth 的上下文键）。
// 取不到说明该路由漏挂了鉴权，宁可回 A0200 也不能带着 0 号身份继续往下调 service。
func currentUserUID(c *gin.Context) (uint, bool) {
	return adminhandler.CurrentUserUID(c)
}

// currentUID 是 currentUserUID 的宽松版本：缺鉴权上下文时回落 0，
// 供「归属人可缺席」的写操作使用（文档化的降级路径，不做身份校验）。
func currentUID(c *gin.Context) uint {
	uid, _ := adminhandler.CurrentUserUID(c)
	return uid
}

// currentUsername 读取认证中间件写入的用户名。
func currentUsername(c *gin.Context) string {
	return adminhandler.CurrentUsername(c)
}

// auditCtx 把操作者注入请求 context，供 service 写审计（P2-4）。
func auditCtx(c *gin.Context) context.Context {
	return service.WithAuditOperator(c.Request.Context(), currentUsername(c), currentClientIP(c))
}

// currentClientIP 读取客户端 IP（审计用），委托框架实现。
func currentClientIP(c *gin.Context) string {
	return adminhandler.CurrentClientIP(c)
}

// pathID 解析 {id} 路径参数；非正整数按 A0100 拒绝，绝不能带着 0 去查库。
func pathID(c *gin.Context) (uint, bool) {
	raw := strings.TrimSpace(c.Param("id"))
	n, err := strconv.ParseUint(raw, 10, 32)
	if err != nil || n == 0 {
		response.FailErr(c, service.ParamErr(service.FieldError{Field: "id", Message: "id 必须为正整数"}))
		return 0, false
	}
	return uint(n), true
}

// bindJSON 绑定并校验 JSON 请求体，失败返回 A0100（带 data.fieldErrors）。
func bindJSON(c *gin.Context, dst any) *errcode.BizError {
	return adminhandler.BindJSON(c, dst)
}

// bindQuery 绑定 query 参数，失败同样回 A0100。
func bindQuery(c *gin.Context, dst any) *errcode.BizError {
	return adminhandler.BindQuery(c, dst)
}
