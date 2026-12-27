package oidc

import (
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"strings"
	"testing"
)

func TestDiscoveryURLAndDocumentValidation(t *testing.T) {
	issuer := "https://id.example.com/tenant/a"
	got, err := DiscoveryURL(issuer)
	if err != nil {
		t.Fatalf("discovery URL: %v", err)
	}
	const want = "https://id.example.com/tenant/a/.well-known/openid-configuration"
	if got != want {
		t.Fatalf("URL = %q, want %q", got, want)
	}
	if err := ValidateDiscoveryURL(issuer, got); err != nil {
		t.Fatalf("validate URL: %v", err)
	}
	if err := ValidateDiscoveryURL(issuer, "https://id.example.com/.well-known/openid-configuration"); !errors.Is(err, ErrInvalidDiscovery) {
		t.Fatalf("mismatched URL error = %v", err)
	}
	document := validDiscoveryDocument(issuer)
	if err := document.ValidateIssuer(issuer); err != nil {
		t.Fatalf("validate document: %v", err)
	}
	document.Issuer = "https://other.example.com"
	if err := document.ValidateIssuer(issuer); !errors.Is(err, ErrInvalidDiscovery) {
		t.Fatalf("issuer mismatch error = %v", err)
	}
}

func TestDiscoveryURLAllowsLoopbackHTTP(t *testing.T) {
	got, err := DiscoveryURL("http://127.0.0.1:8080")
	if err != nil || got != "http://127.0.0.1:8080/.well-known/openid-configuration" {
		t.Fatalf("loopback URL = %q, %v", got, err)
	}
	if _, err := DiscoveryURL("http://id.example.com"); !errors.Is(err, ErrInvalidDiscovery) {
		t.Fatalf("non-loopback HTTP error = %v", err)
	}
}

func TestRSAKeyGenerateImportExportAndJWKS(t *testing.T) {
	key, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	if key.KID() == "" {
		t.Fatal("generated kid is empty")
	}
	computed, err := ComputeKeyID(mustPublicKey(t, key))
	if err != nil || computed != key.KID() {
		t.Fatalf("computed kid = %q, %v; want %q", computed, err, key.KID())
	}

	pemBytes, err := key.ExportPrivateKeyPEM()
	if err != nil {
		t.Fatalf("export: %v", err)
	}
	if !strings.Contains(string(pemBytes), "PRIVATE KEY") {
		t.Fatal("exported PEM is not a private key")
	}
	imported, err := ImportRSAPrivateKeyPEM(append(pemBytes, '\n'), "")
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if imported.KID() != key.KID() {
		t.Fatalf("imported kid = %q, want %q", imported.KID(), key.KID())
	}
	pkcs1 := pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key.private)})
	if _, err := ImportRSAPrivateKeyPEM(pkcs1, ""); err != nil {
		t.Fatalf("import PKCS#1: %v", err)
	}

	document, err := key.JWKS()
	if err != nil {
		t.Fatalf("JWKS: %v", err)
	}
	encoded, err := json.Marshal(document)
	if err != nil {
		t.Fatal(err)
	}
	var generic map[string]any
	if err := json.Unmarshal(encoded, &generic); err != nil {
		t.Fatal(err)
	}
	keys, ok := generic["keys"].([]any)
	if !ok || len(keys) != 1 {
		t.Fatalf("JWKS = %s", encoded)
	}
	fields := keys[0].(map[string]any)
	for _, allowed := range []string{"kty", "use", "alg", "kid", "n", "e"} {
		if _, exists := fields[allowed]; !exists {
			t.Fatalf("JWK missing %s: %s", allowed, encoded)
		}
	}
	if len(fields) != 6 {
		t.Fatalf("JWK contains private or unexpected fields: %s", encoded)
	}
	if strings.Contains(string(encoded), "PRIVATE") || strings.Contains(string(encoded), "\"d\"") || strings.Contains(string(encoded), "\"p\"") {
		t.Fatalf("private material leaked into JWKS: %s", encoded)
	}
}

func TestKeySetRejectsDuplicateKids(t *testing.T) {
	key, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatal(err)
	}
	jwk, err := key.JWK()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewKeySet(jwk, jwk); !strings.Contains(err.Error(), "duplicate") {
		t.Fatalf("duplicate kid error = %v", err)
	}
}

func mustPublicKey(t *testing.T, key *RSAKey) *rsa.PublicKey {
	t.Helper()
	public, err := key.PublicKey()
	if err != nil {
		t.Fatal(err)
	}
	return public
}

func validDiscoveryDocument(issuer string) DiscoveryDocument {
	return DiscoveryDocument{
		Issuer:                           issuer,
		AuthorizationEndpoint:            issuer + "/authorize",
		TokenEndpoint:                    issuer + "/token",
		JWKSURI:                          issuer + "/jwks",
		ResponseTypesSupported:           []string{"code"},
		SubjectTypesSupported:            []string{"public"},
		IDTokenSigningAlgValuesSupported: []string{"RS256"},
	}
}
