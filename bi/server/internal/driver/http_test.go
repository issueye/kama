package driver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"bi/internal/model/entity"
)

func TestHTTPDriver_Basic(t *testing.T) {
	// 启动一个模拟 API 服务
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status": "ok"}`))
			return
		}
		if r.URL.Path == "/api/sales" {
			city := r.URL.Query().Get("city")
			token := r.Header.Get("Authorization")
			if token != "Bearer test-secret-token" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			resp := map[string]any{
				"code": "00000",
				"data": map[string]any{
					"city": city,
					"list": []map[string]any{
						{"month": "1月", "sales": 120.5, "count": 10},
						{"month": "2月", "sales": 230.0, "count": 18},
					},
				},
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(resp)
			return
		}
		http.NotFound(w, r)
	}))
	defer ts.Close()

	ds := &entity.BiDataSource{
		Type:     entity.DSHTTP,
		Host:     ts.URL,
		Username: "",
	}

	ctx := context.Background()

	// 1. 探活测试
	elapsed, info, err := TestHTTPConnection(ctx, ds, "test-secret-token")
	if err != nil {
		t.Fatalf("TestHTTPConnection failed: %v", err)
	}
	if elapsed < 0 || info == "" {
		t.Fatalf("unexpected test info: %s", info)
	}

	// 2. 取数测试（带参数与 dataPath）
	reqText := `{"url": "/api/sales?city=:city", "method": "GET", "dataPath": "data.list"}`
	declared := []DatasetParam{
		{Name: "city", Label: "城市", DefaultValue: "Shanghai"},
	}
	values := map[string]any{
		"city": "Beijing",
	}

	qr, err := ExecuteHTTPRequest(ctx, ds, "test-secret-token", reqText, declared, values)
	if err != nil {
		t.Fatalf("ExecuteHTTPRequest failed: %v", err)
	}

	if len(qr.Rows) != 2 {
		t.Fatalf("expected 2 rows, got %d", len(qr.Rows))
	}
	if len(qr.Columns) != 3 {
		t.Fatalf("expected 3 columns (count, month, sales), got %d", len(qr.Columns))
	}

	// 3. 字段推断测试
	cols, err := AnalyzeHTTPColumns(ctx, ds, "test-secret-token", reqText, declared, values)
	if err != nil {
		t.Fatalf("AnalyzeHTTPColumns failed: %v", err)
	}
	if len(cols) != 3 {
		t.Fatalf("expected 3 cols, got %d", len(cols))
	}
}
