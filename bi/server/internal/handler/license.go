package handler

import (
	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

type LicenseHandler struct {
	svc *service.LicenseService
}

func NewLicenseHandler(svc *service.LicenseService) *LicenseHandler {
	return &LicenseHandler{svc: svc}
}

// GetStatus GET /api/license
func (h *LicenseHandler) GetStatus(c *gin.Context) {
	status, err := h.svc.GetStatus(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, status)
}

type importLicenseReq struct {
	Token string `json:"token"`
}

// Import POST /api/license/import
func (h *LicenseHandler) Import(c *gin.Context) {
	var req importLicenseReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	if req.Token == "" {
		response.Fail(c, errcode.A0100, errcode.WithMsg("授权文件内容不能为空"))
		return
	}

	status, err := h.svc.Import(c.Request.Context(), req.Token, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, status)
}

// GetFingerprint GET /api/license/fingerprint
func (h *LicenseHandler) GetFingerprint(c *gin.Context) {
	response.OK(c, gin.H{
		"fingerprint": h.svc.MachineFingerprint(),
	})
}

// GetPublicKey GET /api/license/public-key
func (h *LicenseHandler) GetPublicKey(c *gin.Context) {
	status, err := h.svc.GetStatus(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{
		"publicKey":      status.PublicKey,
		"keyFingerprint": status.KeyFP,
		"keyExists":      status.KeyExists,
	})
}

type updatePublicKeyReq struct {
	PublicKey string `json:"publicKey"`
}

// UpdatePublicKey PUT /api/license/public-key
func (h *LicenseHandler) UpdatePublicKey(c *gin.Context) {
	var req updatePublicKeyReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	if req.PublicKey == "" {
		response.Fail(c, errcode.A0100, errcode.WithMsg("公钥内容不能为空"))
		return
	}

	if err := h.svc.UpdatePublicKey(c.Request.Context(), req.PublicKey, currentUsername(c), currentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"message": "公钥已更新"})
}
