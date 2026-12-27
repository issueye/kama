package sso

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

type Handler struct{ service *Service }

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

func (h *Handler) Providers(c *gin.Context) { response.OK(c, h.service.providers()) }

func (h *Handler) Start(c *gin.Context) {
	if c.Param("provider") != h.service.module.config.ProviderID {
		response.Fail(c, ssoParameterCode(), errcode.WithMsg("provider 不存在"))
		return
	}
	origin := c.GetHeader("Origin")
	if origin == "" {
		origin = c.Query("origin")
	}
	authURL, err := h.service.Start(c.Request.Context(), origin, c.Query("redirect"))
	if err != nil {
		redirect, redirectErr := safeRelativeRedirect(c.Query("redirect"))
		if redirectErr != nil || redirect == "" {
			response.Fail(c, ssoParameterCode(), errcode.WithMsg(errcodeMessage(err)))
			return
		}
		c.Redirect(http.StatusFound, errorRedirect(redirect, "invalid_request", "SSO start rejected"))
		return
	}
	c.Redirect(http.StatusFound, authURL)
}

func (h *Handler) Callback(c *gin.Context) {
	if c.Param("provider") != h.service.module.config.ProviderID {
		c.Redirect(http.StatusFound, "/sso/callback?error=invalid_request")
		return
	}
	result, err := h.service.Callback(c.Request.Context(), c.Query("code"), c.Query("state"), c.Query("error"), c.Query("error_description"))
	if err != nil {
		c.Redirect(http.StatusFound, "/sso/callback?error=invalid_request")
		return
	}
	if result.ErrorCode != "" {
		c.Redirect(http.StatusFound, result.Redirect)
		return
	}
	c.Redirect(http.StatusFound, result.Redirect)
}

func (h *Handler) Exchange(c *gin.Context) {
	var req struct {
		Ticket   string `json:"ticket"`
		Redirect string `json:"redirect"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, ssoParameterCode(), errcode.WithMsg("请求体不是有效 JSON"))
		return
	}
	origin := c.GetHeader("Origin")
	if origin == "" {
		origin = c.Query("origin")
	}
	resp, err := h.service.Exchange(c.Request.Context(), req.Ticket, req.Redirect, origin)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *Handler) Logout(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		return
	}
	username := handler.CurrentUsername(c)
	if err := h.service.Logout(c.Request.Context(), uid, username); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

func ssoParameterCode() errcode.Code { return errcode.A0100 }
func errcodeMessage(err error) string {
	if err == nil {
		return "请求无效"
	}
	if strings.Contains(err.Error(), "origin") {
		return "请求来源不被允许"
	}
	if strings.Contains(err.Error(), "redirect") {
		return "redirect 不安全或不被允许"
	}
	return "SSO 请求无效"
}

// Module is an explicit, opt-in AdminServer module. It is intentionally not
// registered by adminserver.New, allowing hosts with their own IdP routes to
// choose a non-conflicting registration point.
type Module struct{ config Config }

func NewModule(config Config) *Module { return &Module{config: config} }
func (m *Module) Name() string        { return "sso" }
func (m *Module) Models() []any {
	return []any{&SysIdentityLink{}, &SysSSOTransaction{}, &SysSSOTicket{}}
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	normalized, err := m.config.normalized()
	if err != nil {
		return err
	}
	m.config = normalized
	do.Provide(i, func(inj *do.Injector) (*Service, error) { return newService(m, db, inj) })
	do.Provide(i, func(inj *do.Injector) (*Handler, error) { return NewHandler(do.MustInvoke[*Service](inj)), nil })
	return nil
}

func (m *Module) Seeds(*gorm.DB) error { return nil }

func (m *Module) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, _ adminserver.PermChecker) {
	h := func() *Handler { return do.MustInvoke[*Handler](i) }
	public.GET("/auth/providers", func(c *gin.Context) { h().Providers(c) })
	public.GET("/auth/sso/:provider/start", func(c *gin.Context) { h().Start(c) })
	public.GET("/auth/sso/:provider/callback", func(c *gin.Context) { h().Callback(c) })
	public.POST("/auth/sso/exchange", func(c *gin.Context) { h().Exchange(c) })
	protected.POST("/auth/sso/logout", func(c *gin.Context) { h().Logout(c) })
}

// ExternalVerifier returns the reusable identity-only verifier after DI setup.
func (m *Module) ExternalVerifier(i *do.Injector) *ExternalTokenVerifier {
	return NewExternalTokenVerifier(do.MustInvoke[*Service](i))
}
