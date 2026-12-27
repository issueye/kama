package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLSYAMLSSODefaultsAndEnv(t *testing.T) {
	cfg := Default()
	if cfg.SSO.Enabled || cfg.SSO.AutoProvision || cfg.SSO.DefaultRole == "admin" {
		t.Fatalf("默认不安全: %+v", cfg.SSO)
	}
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte("sso:\n  enabled: true\n  issuer: https://id.example.com\n  transactionKey: 00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff\n"), 0600); err != nil {
		t.Fatal(err)
	}
	got, err := LoadYAML(path)
	if err != nil {
		t.Fatal(err)
	}
	if !got.SSO.Enabled || got.SSO.RedirectURI != "http://127.0.0.1:5189/api/auth/sso/base/callback" {
		t.Fatalf("YAML 默认不正确: %+v", got.SSO)
	}
	t.Setenv("LICENSE_SSO_DEFAULT_ROLE", "admin")
	if _, err = LoadYAML(path); err == nil || !strings.Contains(err.Error(), "不能为 admin") {
		t.Fatalf("admin 默认角色应拒绝: %v", err)
	}
}
func TestLSEnvRejectsNonExactCallback(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	os.WriteFile(path, []byte("sso: {}\n"), 0600)
	t.Setenv("LICENSE_SSO_ENABLED", "true")
	t.Setenv("LICENSE_SSO_ISSUER", "https://id.example.com")
	t.Setenv("LICENSE_SSO_REDIRECT_URI", "https://evil.example.com/api/auth/sso/base/callback")
	t.Setenv("LICENSE_SSO_TRANSACTION_KEY", "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff")
	if _, err := LoadYAML(path); err == nil || !strings.Contains(err.Error(), "allowedOrigins") {
		t.Fatalf("非精确 callback 应拒绝: %v", err)
	}
}
