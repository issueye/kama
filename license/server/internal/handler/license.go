package handler

import (
	"fmt"
	"net/http"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
	"license/internal/repository"
	"license/internal/service"
)

// LicenseHandler 承载授权管理接口：签发、查询、详情、下载、验签复核、撤销 / 恢复、删除。
type LicenseHandler struct{ licenses *service.LicenseService }

func NewLicenseHandler(licenses *service.LicenseService) *LicenseHandler {
	return &LicenseHandler{licenses: licenses}
}

// listLicenseReq 对应 GET /api/licenses 的 query。
type listLicenseReq struct {
	pagex.Page
	Keyword    string `form:"keyword"`
	Edition    string `form:"edition"`
	System     string `form:"system"`
	Status     string `form:"status"`
	CustomerID uint   `form:"customerId"`
}

func (h *LicenseHandler) List(c *gin.Context) {
	var req listLicenseReq
	if err := bindQuery(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	req.Normalize()
	filter := repository.LicenseFilter{
		Keyword: req.Keyword, Edition: req.Edition, System: req.System, Status: req.Status, CustomerID: req.CustomerID,
	}
	resp, err := h.licenses.List(c.Request.Context(), req.Page, filter)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *LicenseHandler) Get(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	resp, err := h.licenses.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Sign 执行"选产品 → 签发闸门 → 签名 → 落库 → 审计"的完整链路。
func (h *LicenseHandler) Sign(c *gin.Context) {
	var req service.SignReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.licenses.Sign(c.Request.Context(), &req, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

// Verify 用当前公钥复核任意授权文件文本（交付前自检）。
func (h *LicenseHandler) Verify(c *gin.Context) {
	var req struct {
		Token string `json:"token"`
	}
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.licenses.Verify(c.Request.Context(), req.Token)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Download 以附件形式输出授权文件原文（text/plain，不套响应包）。
func (h *LicenseHandler) Download(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	rec, err := h.licenses.Download(c.Request.Context(), id, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", rec.LicenseID+".license"))
	c.Data(http.StatusOK, "text/plain; charset=utf-8", []byte(rec.Token+"\n"))
}

// Revoke 撤销授权记录；请求体 { "reason": "" } 可选。
func (h *LicenseHandler) Revoke(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req struct {
		Reason string `json:"reason"`
	}
	if c.Request.ContentLength > 0 {
		if err := bindJSON(c, &req); err != nil {
			response.FailErr(c, err)
			return
		}
	}
	resp, err := h.licenses.Revoke(c.Request.Context(), id, req.Reason, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Restore 把已撤销的授权记录恢复为有效。
func (h *LicenseHandler) Restore(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	resp, err := h.licenses.Restore(c.Request.Context(), id, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *LicenseHandler) Delete(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := h.licenses.Delete(c.Request.Context(), id, currentUsername(c), currentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
