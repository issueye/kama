package license

import (
	"github.com/gin-gonic/gin"
	adminservice "kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// Handler 提供无授权时也可访问的授权管理 API。
type Handler struct {
	service *LicenseService
	audit   adminservice.AuditLogger
}

func NewHandler(service *LicenseService, audit adminservice.AuditLogger) *Handler {
	return &Handler{service: service, audit: audit}
}

type importRequest struct {
	Token string `json:"token" binding:"required"`
}

func (h *Handler) Status(c *gin.Context) {
	status, err := h.service.GetStatus(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, status)
}

func (h *Handler) Import(c *gin.Context) {
	var request importRequest
	if err := c.ShouldBindJSON(&request); err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("授权文件内容不能为空"))
		return
	}
	status, err := h.service.Import(c.Request.Context(), request.Token)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	// token 与公钥原文不进入审计；只记录 licenseId。
	adminservice.AuditLog(c.Request.Context(), h.audit, "license-import", adminservice.ActLicenseImport, "导入产品授权 "+status.LicenseID, c.ClientIP())
	response.OK(c, status)
}

func (h *Handler) Fingerprint(c *gin.Context) {
	response.OK(c, gin.H{"fingerprint": h.service.MachineFingerprint()})
}

func (h *Handler) PublicKey(c *gin.Context) {
	status, err := h.service.GetStatus(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{
		"publicKeyConfigured": status.PublicKeyConfigured,
		"keyFingerprint":      status.KeyFingerprint,
	})
}
