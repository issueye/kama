package oidc

import (
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestIDTokenVerifierChecksClaimsAndCustomClaims(t *testing.T) {
	now := time.Now().UTC()
	key, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatal(err)
	}
	jwk, err := key.JWK()
	if err != nil {
		t.Fatal(err)
	}
	keys, err := NewKeySet(jwk)
	if err != nil {
		t.Fatal(err)
	}
	claims := IDTokenClaims{Issuer: "https://id.example", Subject: "sub-1", Audience: jwt.ClaimStrings{"client-1"}, AuthorizedParty: "client-1", ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute)), IssuedAt: jwt.NewNumericDate(now), NotBefore: jwt.NewNumericDate(now), ID: "jti-1", Nonce: "nonce-1", Preferred: "alice", Groups: []string{"reader"}}
	raw := signIDToken(t, key, claims)
	verifier, err := NewIDTokenVerifier(IDTokenVerifierOptions{Issuer: claims.Issuer, ClientID: "client-1", ExpectedNonce: "nonce-1", Keys: keys, Now: func() time.Time { return now }})
	if err != nil {
		t.Fatal(err)
	}
	got, err := verifier.Verify(raw)
	if err != nil {
		t.Fatal(err)
	}
	if got.Subject != "sub-1" || got.Nonce != "nonce-1" || len(got.Groups) != 1 {
		t.Fatalf("unexpected claims: %+v", got)
	}

	bad := claims
	bad.Nonce = "other"
	if _, err := verifier.Verify(signIDToken(t, key, bad)); err == nil {
		t.Fatal("expected nonce rejection")
	}
	bad = claims
	bad.AuthorizedParty = "other"
	if _, err := verifier.Verify(signIDToken(t, key, bad)); err == nil {
		t.Fatal("expected azp rejection")
	}
	bad = claims
	bad.Audience = jwt.ClaimStrings{"other"}
	if _, err := verifier.Verify(signIDToken(t, key, bad)); err == nil {
		t.Fatal("expected audience rejection")
	}
	bad = claims
	bad.ID = ""
	if _, err := verifier.Verify(signIDToken(t, key, bad)); err == nil {
		t.Fatal("expected jti rejection")
	}
}

func TestIDTokenVerifierRejectsHS256AndUnknownKid(t *testing.T) {
	key, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatal(err)
	}
	jwk, err := key.JWK()
	if err != nil {
		t.Fatal(err)
	}
	keys, err := NewKeySet(jwk)
	if err != nil {
		t.Fatal(err)
	}
	claims := IDTokenClaims{Issuer: "https://id.example", Subject: "sub-1", Audience: jwt.ClaimStrings{"client-1"}, AuthorizedParty: "client-1", ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute)), IssuedAt: jwt.NewNumericDate(time.Now()), NotBefore: jwt.NewNumericDate(time.Now()), ID: "jti-1"}
	verifier, err := NewIDTokenVerifier(IDTokenVerifierOptions{Issuer: claims.Issuer, ClientID: "client-1", Keys: keys})
	if err != nil {
		t.Fatal(err)
	}
	hs := jwt.NewWithClaims(jwt.SigningMethodHS256, &claims)
	hs.Header["kid"] = jwk.Kid
	raw, err := hs.SignedString([]byte("not-an-rsa-key"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := verifier.Verify(raw); err == nil || !strings.Contains(err.Error(), "invalid") {
		t.Fatalf("expected RS256 rejection, got %v", err)
	}
	other, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := verifier.Verify(signIDToken(t, other, claims)); err == nil || !strings.Contains(err.Error(), "unknown kid") {
		t.Fatalf("expected unknown kid rejection, got %v", err)
	}
}

func signIDToken(t *testing.T, key *RSAKey, claims IDTokenClaims) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, &claims)
	token.Header["kid"] = key.KID()
	raw, err := token.SignedString(key.private)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}
