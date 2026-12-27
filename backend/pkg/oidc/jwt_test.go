package oidc

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	testIssuer   = "https://id.example.com"
	testAudience = "resource-api"
	testAZP      = "web-client"
	testClientID = "web-client"
)

func TestRS256SignerAndVerifier(t *testing.T) {
	now := time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC)
	key := mustGenerateKey(t)
	signer := mustSigner(t, key, now, 10*time.Minute)
	raw, err := signer.Issue(IssueRequest{
		Subject:         "user-1",
		Audience:        []string{testAudience},
		AuthorizedParty: testAZP,
		Scope:           "openid profile",
		Roles:           []string{"reader"},
		Permissions:     []string{"dataset:read"},
		ClientID:        testClientID,
		Nonce:           "nonce-1",
	})
	if err != nil {
		t.Fatalf("issue: %v", err)
	}
	verifier := mustVerifier(t, key, now, testAZP, 0)
	claims, err := verifier.Verify(raw)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if claims.Issuer != testIssuer || claims.Subject != "user-1" || claims.ID == "" ||
		claims.AuthorizedParty != testAZP || claims.ClientID != testClientID ||
		claims.Scope != "openid profile" || claims.Nonce != "nonce-1" || len(claims.Roles) != 1 || len(claims.Permissions) != 1 ||
		claims.ExpiresAt == nil || claims.IssuedAt == nil || claims.NotBefore == nil {
		t.Fatalf("unexpected claims: %+v", claims)
	}
	if len(claims.Audience) != 1 || claims.Audience[0] != testAudience {
		t.Fatalf("audience = %v", claims.Audience)
	}
}

func TestVerifierUsesJWKSAndRejectsUnknownKid(t *testing.T) {
	now := time.Now().UTC()
	signingKey := mustGenerateKey(t)
	otherKey := mustGenerateKey(t)
	signer := mustSigner(t, signingKey, now, time.Minute)
	raw, err := signer.Issue(validIssueRequest())
	if err != nil {
		t.Fatal(err)
	}

	jwk, err := otherKey.JWK()
	if err != nil {
		t.Fatal(err)
	}
	keySet, err := NewKeySetFromJWKS(JWKS{Keys: []JWK{jwk}})
	if err != nil {
		t.Fatal(err)
	}
	verifier, err := NewVerifier(VerifierOptions{
		Issuer:          testIssuer,
		Audience:        []string{testAudience},
		AuthorizedParty: testAZP,
		Keys:            keySet,
		Now:             func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = verifier.Verify(raw)
	if err == nil || !strings.Contains(err.Error(), "unknown kid") {
		t.Fatalf("unknown kid error = %v", err)
	}
}

func TestVerifierRejectsAlgNoneAndHS256(t *testing.T) {
	now := time.Now().UTC()
	key := mustGenerateKey(t)
	verifier := mustVerifier(t, key, now, testAZP, 0)
	claims := validClaims(now)

	noneToken := jwt.NewWithClaims(jwt.SigningMethodNone, claims)
	noneToken.Header["kid"] = key.KID()
	noneRaw, err := noneToken.SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := verifier.Verify(noneRaw); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("alg none error = %v", err)
	}

	hsToken := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	hsToken.Header["kid"] = key.KID()
	hsRaw, err := hsToken.SignedString([]byte("attacker-secret"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := verifier.Verify(hsRaw); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("HS256 error = %v", err)
	}
}

func TestVerifierRejectsClaimAndTimeErrors(t *testing.T) {
	now := time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC)
	key := mustGenerateKey(t)
	tests := []struct {
		name   string
		claims func() Claims
		at     time.Time
		azp    string
		skew   time.Duration
	}{
		{name: "wrong issuer", claims: func() Claims { c := validClaims(now); c.Issuer = "https://evil.example.com"; return c }, at: now, azp: testAZP},
		{name: "wrong audience", claims: func() Claims { c := validClaims(now); c.Audience = jwt.ClaimStrings{"other-api"}; return c }, at: now, azp: testAZP},
		{name: "wrong azp", claims: func() Claims { c := validClaims(now); c.AuthorizedParty = "other-client"; return c }, at: now, azp: testAZP},
		{name: "missing azp", claims: func() Claims { c := validClaims(now); c.AuthorizedParty = ""; return c }, at: now, azp: testAZP},
		{name: "expired", claims: func() Claims { return validClaims(now) }, at: now.Add(11 * time.Minute), azp: testAZP},
		{name: "not yet valid", claims: func() Claims {
			c := validClaims(now)
			c.NotBefore = jwt.NewNumericDate(now.Add(5 * time.Minute))
			return c
		}, at: now, azp: testAZP},
		{name: "future iat", claims: func() Claims {
			c := validClaims(now)
			c.IssuedAt = jwt.NewNumericDate(now.Add(5 * time.Minute))
			c.NotBefore = jwt.NewNumericDate(now)
			return c
		}, at: now, azp: testAZP},
		{name: "empty jti", claims: func() Claims { c := validClaims(now); c.ID = ""; return c }, at: now, azp: testAZP},
		{name: "missing scope", claims: func() Claims { c := validClaims(now); c.Scope = ""; return c }, at: now, azp: testAZP},
		{name: "missing client id", claims: func() Claims { c := validClaims(now); c.ClientID = ""; return c }, at: now, azp: testAZP},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			raw := signClaims(t, key, test.claims(), test.at)
			verifier := mustVerifier(t, key, test.at, test.azp, test.skew)
			if _, err := verifier.Verify(raw); !errors.Is(err, ErrInvalidToken) {
				t.Fatalf("error = %v", err)
			}
		})
	}
}

func TestVerifierClockSkewAllowsRecentlyExpiredToken(t *testing.T) {
	now := time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC)
	key := mustGenerateKey(t)
	raw := signClaims(t, key, validClaims(now), now)
	verifier := mustVerifier(t, key, now.Add(65*time.Second), testAZP, 2*time.Minute)
	if _, err := verifier.Verify(raw); err != nil {
		t.Fatalf("clock skew rejected: %v", err)
	}
}

func TestVerifierRejectsMissingKid(t *testing.T) {
	now := time.Now().UTC()
	key := mustGenerateKey(t)
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, validClaims(now))
	raw, err := token.SignedString(key.private)
	if err != nil {
		t.Fatal(err)
	}
	verifier := mustVerifier(t, key, now, testAZP, 0)
	if _, err := verifier.Verify(raw); !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("missing kid error = %v", err)
	}
}

func mustGenerateKey(t *testing.T) *RSAKey {
	t.Helper()
	key, err := GenerateRSAKey(MinRSABits)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func mustSigner(t *testing.T, key *RSAKey, now time.Time, ttl time.Duration) *Signer {
	t.Helper()
	signer, err := NewSigner(testIssuer, key, WithSignerClock(func() time.Time { return now }), WithTokenTTL(ttl))
	if err != nil {
		t.Fatal(err)
	}
	return signer
}

func mustVerifier(t *testing.T, key *RSAKey, now time.Time, azp string, skew time.Duration) *Verifier {
	t.Helper()
	jwk, err := key.JWK()
	if err != nil {
		t.Fatal(err)
	}
	keySet, err := NewKeySetFromJWKS(JWKS{Keys: []JWK{jwk}})
	if err != nil {
		t.Fatal(err)
	}
	verifier, err := NewVerifier(VerifierOptions{
		Issuer:          testIssuer,
		Audience:        []string{testAudience},
		AuthorizedParty: azp,
		ClockSkew:       skew,
		Keys:            keySet,
		Now:             func() time.Time { return now },
	})
	if err != nil {
		t.Fatal(err)
	}
	return verifier
}

func validIssueRequest() IssueRequest {
	return IssueRequest{
		Subject:         "user-1",
		Audience:        []string{testAudience},
		AuthorizedParty: testAZP,
		Scope:           "openid",
		Roles:           []string{},
		Permissions:     []string{},
		ClientID:        testClientID,
	}
}

func validClaims(now time.Time) Claims {
	return Claims{
		Issuer:          testIssuer,
		Subject:         "user-1",
		Audience:        jwt.ClaimStrings{testAudience},
		AuthorizedParty: testAZP,
		ExpiresAt:       jwt.NewNumericDate(now.Add(10 * time.Minute)),
		IssuedAt:        jwt.NewNumericDate(now),
		NotBefore:       jwt.NewNumericDate(now),
		ID:              "jti-1",
		Scope:           "openid",
		Roles:           []string{},
		Permissions:     []string{},
		ClientID:        testClientID,
	}
}

func signClaims(t *testing.T, key *RSAKey, claims Claims, now time.Time) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	token.Header["kid"] = key.KID()
	raw, err := token.SignedString(key.private)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}
