package oidc

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestClientDiscoveryAndJWKSCache(t *testing.T) {
	key, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatal(err)
	}
	jwk, err := key.JWK()
	if err != nil {
		t.Fatal(err)
	}
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case DiscoveryPath:
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"issuer":"` + server.URL + `","authorization_endpoint":"` + server.URL + `/authorize","token_endpoint":"` + server.URL + `/token","jwks_uri":"` + server.URL + `/jwks","response_types_supported":["code"],"subject_types_supported":["public"],"id_token_signing_alg_values_supported":["RS256"]}`))
		case "/jwks":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"keys":[{"kty":"RSA","use":"sig","alg":"RS256","kid":"` + jwk.Kid + `","n":"` + jwk.N + `","e":"` + jwk.E + `"}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	client := NewClient(ClientOptions{HTTPClient: server.Client()})
	doc, err := client.Discover(context.Background(), server.URL, server.URL+DiscoveryPath)
	if err != nil {
		t.Fatal(err)
	}
	if doc.TokenEndpoint != server.URL+"/token" {
		t.Fatalf("unexpected token endpoint: %s", doc.TokenEndpoint)
	}
	first, err := client.JWKS(context.Background(), doc.JWKSURI)
	if err != nil {
		t.Fatal(err)
	}
	second, err := client.JWKS(context.Background(), doc.JWKSURI)
	if err != nil {
		t.Fatal(err)
	}
	if len(first.Keys) != 1 || len(second.Keys) != 1 {
		t.Fatalf("unexpected key sets: %+v %+v", first, second)
	}
}

func TestClientRejectsMismatchedDiscoveryIssuer(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"issuer":"https://other.example","authorization_endpoint":"https://other.example/a","token_endpoint":"https://other.example/t","jwks_uri":"https://other.example/j","response_types_supported":["code"],"subject_types_supported":["public"],"id_token_signing_alg_values_supported":["RS256"]}`))
	}))
	defer server.Close()
	_, err := NewClient(ClientOptions{HTTPClient: server.Client()}).Discover(context.Background(), server.URL, server.URL+DiscoveryPath)
	if err == nil {
		t.Fatal("expected issuer mismatch")
	}
}
