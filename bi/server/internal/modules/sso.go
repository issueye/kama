package modules

import (
	"bi/internal/config"

	"kama/backend/pkg/adminserver"
	adminsso "kama/backend/pkg/adminserver/builtin/sso"
)

// NewSSOModule makes registration explicit in BI without changing License/quota guard ordering.
func NewSSOModule(cfg config.Config) adminserver.Module {
	return adminsso.NewModule(cfg.SSOModuleConfig())
}
