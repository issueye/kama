package handler

import (
	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

type MapHandler struct {
	svc *service.MapService
}

func NewMapHandler(svc *service.MapService) *MapHandler {
	return &MapHandler{svc: svc}
}

// GetTiandituConfig GET /api/map/tianditu/config
func (h *MapHandler) GetTiandituConfig(c *gin.Context) {
	resp, err := h.svc.GetTiandituConfig(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

type verifyTokenReq struct {
	Token string `json:"token"`
}

// VerifyTiandituToken POST /api/map/tianditu/verify
func (h *MapHandler) VerifyTiandituToken(c *gin.Context) {
	var req verifyTokenReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	resp, err := h.svc.VerifyTiandituToken(c.Request.Context(), req.Token)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// GetGeoJSON GET /api/map/geojson/:adcode
func (h *MapHandler) GetGeoJSON(c *gin.Context) {
	adcode := c.Param("adcode")
	data, err := h.svc.GetGeoJSON(c.Request.Context(), adcode)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, data)
}
