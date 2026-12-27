package oidc

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// IDTokenClaims is the standard OIDC ID-token claim set. It deliberately does
// not require provider-specific roles or permissions in the token; those are
// mapped to local RBAC by the relying-party module.
type IDTokenClaims struct {
	Issuer          string           `json:"iss"`
	Subject         string           `json:"sub"`
	Audience        jwt.ClaimStrings `json:"aud"`
	AuthorizedParty string           `json:"azp"`
	ExpiresAt       *jwt.NumericDate `json:"exp"`
	IssuedAt        *jwt.NumericDate `json:"iat"`
	NotBefore       *jwt.NumericDate `json:"nbf"`
	ID              string           `json:"jti"`
	Nonce           string           `json:"nonce"`
	Name            string           `json:"name"`
	Email           string           `json:"email"`
	Preferred       string           `json:"preferred_username"`
	Groups          []string         `json:"groups"`
	Extra           map[string]any   `json:"-"`
}

func (c *IDTokenClaims) UnmarshalJSON(data []byte) error {
	type plain IDTokenClaims
	var decoded plain
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	var extra map[string]any
	if err := json.Unmarshal(data, &extra); err != nil {
		return err
	}
	for _, key := range []string{"iss", "sub", "aud", "azp", "exp", "iat", "nbf", "jti", "nonce", "name", "email", "preferred_username", "groups"} {
		delete(extra, key)
	}
	*c = IDTokenClaims(decoded)
	c.Extra = extra
	return nil
}

func (c *IDTokenClaims) GetExpirationTime() (*jwt.NumericDate, error) { return c.ExpiresAt, nil }
func (c *IDTokenClaims) GetIssuedAt() (*jwt.NumericDate, error)       { return c.IssuedAt, nil }
func (c *IDTokenClaims) GetNotBefore() (*jwt.NumericDate, error)      { return c.NotBefore, nil }
func (c *IDTokenClaims) GetIssuer() (string, error)                   { return c.Issuer, nil }
func (c *IDTokenClaims) GetSubject() (string, error)                  { return c.Subject, nil }
func (c *IDTokenClaims) GetAudience() (jwt.ClaimStrings, error)       { return c.Audience, nil }

// IDTokenVerifierOptions configures strict ID-token verification. A key set
// can be replaced between calls, which lets a network client refresh an
// unknown kid without weakening algorithm or claim checks.
type IDTokenVerifierOptions struct {
	Issuer        string
	ClientID      string
	ExpectedNonce string
	ClockSkew     time.Duration
	Keys          *KeySet
	Now           func() time.Time
}

// IDTokenVerifier verifies an RS256 ID token against an explicit key set.
type IDTokenVerifier struct {
	issuer, clientID, expectedNonce string
	clockSkew                       time.Duration
	keys                            *KeySet
	now                             func() time.Time
}

func NewIDTokenVerifier(options IDTokenVerifierOptions) (*IDTokenVerifier, error) {
	if err := validateIssuer(options.Issuer); err != nil {
		return nil, fmt.Errorf("oidc: ID token issuer: %w", err)
	}
	if strings.TrimSpace(options.ClientID) == "" {
		return nil, errors.New("oidc: ID token client ID is required")
	}
	if options.ClockSkew < 0 {
		return nil, errors.New("oidc: ID token clock skew must not be negative")
	}
	if options.Now == nil {
		options.Now = time.Now
	}
	return &IDTokenVerifier{issuer: options.Issuer, clientID: options.ClientID,
		expectedNonce: options.ExpectedNonce, clockSkew: options.ClockSkew,
		keys: options.Keys, now: options.Now}, nil
}

// Verify validates signature, kid, issuer, aud, azp, time claims, jti and nonce.
func (v *IDTokenVerifier) Verify(raw string) (*IDTokenClaims, error) {
	if v.keys == nil || len(v.keys.keys) == 0 {
		return nil, fmt.Errorf("%w: key set is required", ErrInvalidToken)
	}
	claims := &IDTokenClaims{}
	parsed, err := jwt.ParseWithClaims(raw, claims, func(token *jwt.Token) (any, error) {
		if token.Method != jwt.SigningMethodRS256 {
			return nil, errors.New("oidc: ID token algorithm must be RS256")
		}
		kid, ok := token.Header["kid"].(string)
		if !ok || kid == "" {
			return nil, errors.New("oidc: ID token kid is required")
		}
		key, exists := v.keys.keys[kid]
		if !exists {
			return nil, fmt.Errorf("oidc: unknown kid %q", kid)
		}
		return key, nil
	}, jwt.WithValidMethods([]string{AlgRS256}), jwt.WithIssuer(v.issuer),
		jwt.WithAudience(v.clientID), jwt.WithExpirationRequired(), jwt.WithIssuedAt(),
		jwt.WithLeeway(v.clockSkew), jwt.WithTimeFunc(v.now))
	if err != nil || parsed == nil || !parsed.Valid {
		return nil, fmt.Errorf("%w: %v", ErrInvalidToken, err)
	}
	if claims.Issuer == "" || claims.Subject == "" || claims.ID == "" ||
		claims.ExpiresAt == nil || claims.IssuedAt == nil || claims.NotBefore == nil {
		return nil, fmt.Errorf("%w: iss, sub, jti, exp, iat, and nbf are required", ErrInvalidToken)
	}
	if claims.AuthorizedParty == "" || !ConstantTimeEqual(claims.AuthorizedParty, v.clientID) {
		return nil, fmt.Errorf("%w: azp does not match", ErrInvalidToken)
	}
	if claims.IssuedAt.After(claims.NotBefore.Time) {
		return nil, fmt.Errorf("%w: iat must not be after nbf", ErrInvalidToken)
	}
	if v.expectedNonce != "" && !ConstantTimeEqual(claims.Nonce, v.expectedNonce) {
		return nil, fmt.Errorf("%w: nonce does not match", ErrInvalidToken)
	}
	return claims, nil
}

// IDTokenVerifierFactory refreshes a key set once when a token has an unknown
// kid, then retries verification. A stale key set is only used by Client's
// bounded stale-if-error policy; no unverified token is ever accepted.
func (c *Client) IDTokenVerifier(ctx context.Context, options IDTokenVerifierOptions, jwksEndpoint string) (*IDTokenVerifier, error) {
	if options.Issuer == "" || options.ClientID == "" {
		return nil, errors.New("oidc: issuer and client ID are required")
	}
	if options.Keys == nil {
		document, err := c.JWKS(ctx, jwksEndpoint)
		if err != nil {
			return nil, err
		}
		keys, err := NewKeySetFromJWKS(*document)
		if err != nil {
			return nil, err
		}
		options.Keys = keys
	}
	return NewIDTokenVerifier(options)
}

// VerifyWithRefresh performs one bounded unknown-kid refresh. The first
// verification is always strict; a failed refresh is returned without using a
// stale key unless Client.JWKS's stale-if-error policy permits it.
func (c *Client) VerifyWithRefresh(ctx context.Context, raw string, options IDTokenVerifierOptions, jwksEndpoint string) (*IDTokenClaims, error) {
	verifier, err := c.IDTokenVerifier(ctx, options, jwksEndpoint)
	if err != nil {
		return nil, err
	}
	claims, err := verifier.Verify(raw)
	if err == nil || !strings.Contains(err.Error(), "unknown kid") {
		return claims, err
	}
	document, refreshErr := c.RefreshJWKS(ctx, jwksEndpoint)
	if refreshErr != nil {
		// Client.JWKS can provide a bounded stale set on a refresh failure.
		document, refreshErr = c.JWKS(ctx, jwksEndpoint)
		if refreshErr != nil {
			return nil, err
		}
	}
	keys, keyErr := NewKeySetFromJWKS(*document)
	if keyErr != nil {
		return nil, err
	}
	options.Keys = keys
	verifier, err = NewIDTokenVerifier(options)
	if err != nil {
		return nil, err
	}
	return verifier.Verify(raw)
}
