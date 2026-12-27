package config_test

import (
	"os"
	"path/filepath"
	"testing"

	"kama/backend/pkg/adminserver/config"
)

func TestConfigDefaultAndValidate(t *testing.T) {
	cfg := config.Default()
	if err := cfg.Validate(); err != nil {
		t.Fatalf("Default() validation failed: %v", err)
	}
	if !cfg.Bootstrap() {
		t.Fatalf("Default() must be in bootstrap mode")
	}
	if !cfg.IsSQLite() {
		t.Fatalf("Bootstrap mode must be treated as SQLite")
	}
	if cfg.Addr() != "0.0.0.0:7800" {
		t.Fatalf("unexpected addr: %s", cfg.Addr())
	}
}

func TestConfigLoadAndOverlay(t *testing.T) {
	tmpDir := t.TempDir()
	configPath := filepath.Join(tmpDir, "config.yaml")

	yamlContent := `
server:
  host: 127.0.0.1
  port: 9000
  mode: release
database:
  driver: sqlite
  dsn: "data/test.db"
auth:
  jwtSecret: "test-jwt-secret-1234567890"
  issuer: "testapp"
`
	if err := os.WriteFile(configPath, []byte(yamlContent), 0o600); err != nil {
		t.Fatalf("write config failed: %v", err)
	}

	cfg, err := config.Load(configPath, "TESTAPP")
	if err != nil {
		t.Fatalf("Load() failed: %v", err)
	}
	if cfg.Server.Port != 9000 {
		t.Fatalf("expected port 9000, got %d", cfg.Server.Port)
	}
	if cfg.Database.Driver != "sqlite" {
		t.Fatalf("expected driver sqlite, got %s", cfg.Database.Driver)
	}
	if cfg.Bootstrap() {
		t.Fatalf("should not be bootstrap mode")
	}

	// Test Overlay
	overlayDisplay := "MySQL · 127.0.0.1:3306/testdb"
	if err := cfg.SaveDbOverlay("mysql", "root:secret@tcp(127.0.0.1:3306)/testdb", overlayDisplay); err != nil {
		t.Fatalf("SaveDbOverlay failed: %v", err)
	}

	// Reload to verify overlay applied
	reloaded, err := config.Load(configPath, "TESTAPP")
	if err != nil {
		t.Fatalf("reload with overlay failed: %v", err)
	}
	if reloaded.Database.Driver != "mysql" {
		t.Fatalf("expected overlaid driver mysql, got %s", reloaded.Database.Driver)
	}
	if reloaded.Database.Display != overlayDisplay {
		t.Fatalf("expected display %s, got %s", overlayDisplay, reloaded.Database.Display)
	}
}

func TestConfigEnvOverride(t *testing.T) {
	t.Setenv("MYAPP_SERVER_PORT", "9999")
	t.Setenv("MYAPP_DATABASE_DRIVER", "postgres")
	t.Setenv("MYAPP_DATABASE_DSN", "host=localhost user=postgres dbname=test password=secret")
	t.Setenv("MYAPP_AUTH_JWT_SECRET", "super-secret-jwt-key-32-bytes-long")

	cfg, err := config.Load("", "MYAPP")
	if err != nil {
		t.Fatalf("Load with env failed: %v", err)
	}
	if cfg.Server.Port != 9999 {
		t.Fatalf("expected env port 9999, got %d", cfg.Server.Port)
	}
	if cfg.Database.Driver != "postgres" {
		t.Fatalf("expected env driver postgres, got %s", cfg.Database.Driver)
	}
}

func TestConfigValidationErrors(t *testing.T) {
	cfg := config.Default()
	cfg.Server.Port = 999999
	if err := cfg.Validate(); err == nil {
		t.Fatalf("expected error on invalid port")
	}

	cfg = config.Default()
	cfg.Database.Driver = "oracle"
	if err := cfg.Validate(); err == nil {
		t.Fatalf("expected error on unsupported driver")
	}

	cfg = config.Default()
	cfg.Auth.JWTSecret = "short"
	if err := cfg.Validate(); err == nil {
		t.Fatalf("expected error on short jwt secret")
	}
}

func TestValidateRejectsKnownWeakSecretInRelease(t *testing.T) {
	for _, secret := range []string{
		"adminserver-default-secret-key-32b",
		"change-me-in-prod-please-32chars",
		"test-secret-please-change-32chars",
	} {
		cfg := config.Default()
		cfg.Server.Mode = "release"
		cfg.Auth.JWTSecret = secret
		if err := cfg.Validate(); err == nil {
			t.Errorf("release + 已知默认密钥 %q 应拒绝启动", secret)
		}
		// debug 放行但须告警。
		cfg.Server.Mode = "debug"
		if err := cfg.Validate(); err != nil {
			t.Errorf("debug + 已知默认密钥应放行: %v", err)
		}
		if len(cfg.Warnings()) == 0 {
			t.Errorf("debug + 已知默认密钥应产生告警")
		}
	}
	cfg := config.Default()
	cfg.Server.Mode = "release"
	cfg.Auth.JWTSecret = "a-random-production-secret-0123456789"
	if err := cfg.Validate(); err != nil {
		t.Errorf("release + 随机密钥应放行: %v", err)
	}
}
