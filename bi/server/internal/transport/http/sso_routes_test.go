package http_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// The SSO module is explicitly registered in the complete application even
// when disabled. Providers is a public, License-whitelisted endpoint and must
// still describe the configured provider as disabled.
func TestSSOEnabledRoutesAreRegistered(t *testing.T) {
	t.Setenv("BI_TEST_SSO_ENABLED", "true")
	app := apptest.NewApp(t, true)
	want := map[string]bool{
		"GET /api/auth/sso/:provider/start":    false,
		"GET /api/auth/sso/:provider/callback": false,
		"POST /api/auth/sso/exchange":          false,
		"POST /api/auth/sso/logout":            false,
	}
	for _, route := range app.App.Engine().Routes() {
		key := route.Method + " " + route.Path
		if _, ok := want[key]; ok {
			want[key] = true
		}
	}
	for route, found := range want {
		if !found {
			t.Errorf("SSO route not registered: %s", route)
		}
	}
}

func TestSSOProvidersRouteIsExplicitAndPublic(t *testing.T) {
	app := apptest.NewApp(t, true)
	resp := app.Do(http.MethodGet, "/api/auth/providers", nil, "").OK(t)

	var providers []struct {
		ID      string `json:"id"`
		Enabled bool   `json:"enabled"`
	}
	resp.Decode(t, &providers)
	if len(providers) != 1 || providers[0].ID != "base" || providers[0].Enabled {
		t.Fatalf("unexpected providers: %+v", providers)
	}
}
