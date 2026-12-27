package config

import (
	"os"
	"path/filepath"
	"testing"

	adminconfig "kama/backend/pkg/adminserver/config"
)

func TestDefaultSSOConfig(t *testing.T) {
	cfg := Default().SSOModuleConfig()
	if cfg.Enabled {
		t.Fatal("SSO must be disabled by default")
	}
	if cfg.ProviderID != "base" || cfg.ClientID != "bi" {
		t.Fatalf("unexpected provider defaults: %+v", cfg)
	}
	if cfg.Issuer != "http://127.0.0.1:7802" {
		t.Fatalf("unexpected issuer: %q", cfg.Issuer)
	}
	if cfg.RedirectURI != "http://127.0.0.1:5181/api/auth/sso/base/callback" {
		t.Fatalf("unexpected redirect URI: %q", cfg.RedirectURI)
	}
	if cfg.AutoProvision {
		t.Fatal("SSO must not auto-provision by default")
	}
	for _, role := range cfg.DefaultRoleCodes {
		if role == "admin" {
			t.Fatal("SSO must not default to admin")
		}
	}
	if len(cfg.AllowedOrigins) == 0 || cfg.AllowedOrigins[0] != "http://127.0.0.1:5181" {
		t.Fatalf("unexpected allowed origins: %v", cfg.AllowedOrigins)
	}
}

func TestSSOConfigLoadsYAMLAndEnvironment(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	yaml := []byte("sso:\n  enabled: true\n  providerID: base\n  clientID: bi\n  issuer: http://127.0.0.1:7802\n  redirectURI: http://127.0.0.1:5181/api/auth/sso/base/callback\n  allowedOrigins:\n    - http://127.0.0.1:5181\n")
	if err := os.WriteFile(path, yaml, 0o600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("BI_SSO_CLIENT_ID", "bi-from-env")
	t.Setenv("BI_SSO_ENABLED", "false")
	t.Setenv("BI_SSO_ALLOWED_ORIGINS", "http://127.0.0.1:4181")
	t.Setenv("BI_SSO_DEFAULT_ROLE_CODES", "viewer,developer")
	cfg := Default()
	if err := adminconfig.LoadHost(path, "BI_", cfg); err != nil {
		t.Fatalf("load host config: %v", err)
	}
	if cfg.SSO.Enabled {
		t.Fatal("BI_SSO_ENABLED=false should override YAML")
	}
	if cfg.SSO.ClientID != "bi-from-env" {
		t.Fatalf("client ID env override = %q", cfg.SSO.ClientID)
	}
	if len(cfg.SSO.AllowedOrigins) != 1 || cfg.SSO.AllowedOrigins[0] != "http://127.0.0.1:4181" {
		t.Fatalf("origins env override = %v", cfg.SSO.AllowedOrigins)
	}
	if len(cfg.SSO.DefaultRoleCodes) != 2 || cfg.SSO.DefaultRoleCodes[0] != "viewer" {
		t.Fatalf("role env override = %v", cfg.SSO.DefaultRoleCodes)
	}
}
