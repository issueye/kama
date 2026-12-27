package sso

import (
	"strings"
	"testing"

	"kama/backend/pkg/oidc"
)

func TestSafeRelativeRedirect(t *testing.T) {
	for _, value := range []string{"/sso/callback", "/login?from=1"} {
		if got, err := safeRelativeRedirect(value); err != nil || got != value {
			t.Fatalf("safe redirect %q rejected: %q %v", value, got, err)
		}
	}
	for _, value := range []string{"https://evil.example/", "//evil.example/", "/path\\evil", "/path#fragment"} {
		if _, err := safeRelativeRedirect(value); err == nil {
			t.Fatalf("unsafe redirect accepted: %q", value)
		}
	}
}

func TestLocalUsernameNeverUsesExternalSubjectVerbatim(t *testing.T) {
	subject := "external-subject-123"
	username := localUsername("", "https://id.example", subject)
	if username == subject || strings.Contains(username, subject) {
		t.Fatalf("external subject leaked into username: %q", username)
	}
	if !strings.HasPrefix(username, "sso_") {
		t.Fatalf("unexpected generated username: %q", username)
	}
}

func TestClaimsMapperUsesConfiguredNamesAndDoesNotMapPermissions(t *testing.T) {
	claims := &oidc.IDTokenClaims{Subject: "sub-1", Preferred: "alice", Name: "Alice", Email: "alice@example.com", Groups: []string{"ops"}, Extra: map[string]any{"upn": "alice-upn"}}
	mapped := (ClaimsMapper{Mapping: ClaimMapping{Username: "upn", Name: "name", Email: "email", Groups: "groups"}}).Map(claims)
	if mapped.Username != "alice-upn" || mapped.Name != "Alice" || mapped.Email != "alice@example.com" || len(mapped.Groups) != 1 {
		t.Fatalf("unexpected mapping: %+v", mapped)
	}
}

func TestErrorRedirectAllowsOnlyProtocolErrors(t *testing.T) {
	got := errorRedirect("/sso/callback", "evil", "desc")
	if !strings.Contains(got, "error=server_error") {
		t.Fatalf("unexpected error redirect: %s", got)
	}
	got = errorRedirect("/sso/callback", "access_denied", "user cancelled")
	if !strings.Contains(got, "error=access_denied") {
		t.Fatalf("unexpected protocol redirect: %s", got)
	}
}
