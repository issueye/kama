package adminserver_test

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"kama/backend/pkg/adminserver"
)

func TestPermissionCRUDAPI(t *testing.T) {
	tmpDir := t.TempDir()
	configPath := filepath.Join(tmpDir, "config.yaml")
	configYAML := `
server:
  host: 127.0.0.1
  port: 7800
  mode: test
  autoRestart: false
database:
  driver: ""
  dsn: ""
auth:
  jwtSecret: "test-super-secret-key-32-bytes-long"
  issuer: "permission-api-test"
`
	if err := os.WriteFile(configPath, []byte(configYAML), 0o600); err != nil {
		t.Fatalf("write config failed: %v", err)
	}
	app := adminserver.New(adminserver.Options{
		AppName: "permission-api-test", DefaultTitle: "Permission API Test", ConfigPath: configPath,
	})
	if err := app.Build(); err != nil {
		t.Fatalf("build app failed: %v", err)
	}
	engine := app.Engine()

	w := performRequest(engine, http.MethodPost, "/api/setup/db", map[string]any{
		"driver": "sqlite", "path": filepath.Join(tmpDir, "permission-api.sqlite"),
	}, "")
	if w.Code != http.StatusOK {
		t.Fatalf("configure database failed: %d %s", w.Code, w.Body.String())
	}
	w = performRequest(engine, http.MethodPost, "/api/setup", map[string]any{
		"username": "admin", "password": "Admin@123", "nickname": "管理员",
	}, "")
	if w.Code != http.StatusCreated {
		t.Fatalf("setup failed: %d %s", w.Code, w.Body.String())
	}
	w = performRequest(engine, http.MethodPost, "/api/auth/login", map[string]any{
		"username": "admin", "password": "Admin@123",
	}, "")
	if w.Code != http.StatusOK {
		t.Fatalf("login failed: %d %s", w.Code, w.Body.String())
	}
	token := parseResponseBody(t, w)["data"].(map[string]any)["accessToken"].(string)

	w = performRequest(engine, http.MethodPost, "/api/permissions", map[string]any{
		"name": "平台菜单", "code": "api:platform", "type": "menu", "route": "/api-platform", "serviceId": 0,
	}, token)
	if w.Code != http.StatusCreated {
		t.Fatalf("create permission failed: %d %s", w.Code, w.Body.String())
	}
	created := parseResponseBody(t, w)["data"].(map[string]any)
	id := int(created["id"].(float64))
	if created["serviceId"] != float64(0) {
		t.Fatalf("expected serviceId=0, got %v", created["serviceId"])
	}

	permissionPath := fmt.Sprintf("/api/permissions/%d", id)
	w = performRequest(engine, http.MethodPut, permissionPath, map[string]any{
		"name": "平台菜单（已更新）", "code": "api:platform", "type": "menu", "route": "/api-platform", "serviceId": 0,
	}, token)
	if w.Code != http.StatusOK {
		t.Fatalf("update permission failed: %d %s", w.Code, w.Body.String())
	}

	w = performRequest(engine, http.MethodGet, "/api/permissions/tree?serviceId=0", nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("list permission tree failed: %d %s", w.Code, w.Body.String())
	}

	w = performRequest(engine, http.MethodDelete, permissionPath, nil, token)
	if w.Code != http.StatusOK {
		t.Fatalf("delete permission failed: %d %s", w.Code, w.Body.String())
	}
}
