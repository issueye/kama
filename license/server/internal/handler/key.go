package handler

import (
	"github.com/gin-gonic/gin"

	"kama/backend/pkg/response"
	"license/internal/service"
)

// KeyHandler 承载密钥管理接口：状态查看与显式确认换钥。
type KeyHandler struct{ keys *service.KeyService }

func NewKeyHandler(keys *service.KeyService) *KeyHandler { return &KeyHandler{keys: keys} }

// Status 输出密钥对状态：路径、存在性、公钥体与指纹。
func (h *KeyHandler) Status(c *gin.Context) {
	response.OK(c, h.keys.Status())
}

// Rotate 更换密钥对；请求体须携带 {"confirm":"REPLACE"} 显式确认。
func (h *KeyHandler) Rotate(c *gin.Context) {
	var req struct {
		Confirm string `json:"confirm"`
	}
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.keys.Rotate(c.Request.Context(), req.Confirm, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// EncryptPrivate 把明文私钥原地口令加密；请求体须携带 {"confirm":"ENCRYPT"}。
func (h *KeyHandler) EncryptPrivate(c *gin.Context) {
	var req struct {
		Confirm string `json:"confirm"`
	}
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.keys.EncryptPrivate(c.Request.Context(), req.Confirm, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
