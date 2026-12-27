package oidc

import (
	"crypto/rsa"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

var ErrInvalidToken = errors.New("oidc: invalid token")

// Claims is the OIDC token claim set issued and validated by this package.
type Claims struct {
	Issuer            string           `json:"iss"`
	Subject           string           `json:"sub"`
	Audience          jwt.ClaimStrings `json:"aud"`
	AuthorizedParty   string           `json:"azp"`
	ExpiresAt         *jwt.NumericDate `json:"exp"`
	IssuedAt          *jwt.NumericDate `json:"iat"`
	NotBefore         *jwt.NumericDate `json:"nbf"`
	ID                string           `json:"jti"`
	Scope             string           `json:"scope"`
	Roles             []string         `json:"roles"`
	Permissions       []string         `json:"permissions"`
	ClientID          string           `json:"client_id"`
	Nonce             string           `json:"nonce,omitempty"`
	PreferredUsername string           `json:"preferred_username,omitempty"`
	Name              string           `json:"name,omitempty"`
	Email             string           `json:"email,omitempty"`
}

// ScopeValues returns the space-delimited scope claim.
func (c Claims) ScopeValues() []string {
	return strings.Fields(c.Scope)
}

func (c Claims) GetExpirationTime() (*jwt.NumericDate, error) { return c.ExpiresAt, nil }
func (c Claims) GetIssuedAt() (*jwt.NumericDate, error)       { return c.IssuedAt, nil }
func (c Claims) GetNotBefore() (*jwt.NumericDate, error)      { return c.NotBefore, nil }
func (c Claims) GetIssuer() (string, error)                   { return c.Issuer, nil }
func (c Claims) GetSubject() (string, error)                  { return c.Subject, nil }
func (c Claims) GetAudience() (jwt.ClaimStrings, error)       { return c.Audience, nil }

// IssueRequest contains caller-controlled claims for a token.
type IssueRequest struct {
	Subject           string
	Audience          []string
	AuthorizedParty   string
	Scope             string
	Roles             []string
	Permissions       []string
	ClientID          string
	Nonce             string
	PreferredUsername string
	Name              string
	Email             string
}

// Signer issues RS256 tokens with a fixed issuer and RSA key.
type Signer struct {
	issuer string
	key    *RSAKey
	ttl    time.Duration
	now    func() time.Time
}

// SignerOption customizes a Signer.
type SignerOption func(*Signer) error

// WithTokenTTL sets the token lifetime.
func WithTokenTTL(ttl time.Duration) SignerOption {
	return func(signer *Signer) error {
		if ttl <= 0 {
			return errors.New("oidc: token TTL must be positive")
		}
		signer.ttl = ttl
		return nil
	}
}

// WithSignerClock replaces the clock for deterministic tests or key rotation workflows.
func WithSignerClock(now func() time.Time) SignerOption {
	return func(signer *Signer) error {
		if now == nil {
			return errors.New("oidc: signer clock is nil")
		}
		signer.now = now
		return nil
	}
}

// NewSigner creates an RS256 signer.
func NewSigner(issuer string, key *RSAKey, options ...SignerOption) (*Signer, error) {
	if err := validateIssuer(issuer); err != nil {
		return nil, fmt.Errorf("oidc: signer issuer: %w", err)
	}
	if key == nil {
		return nil, errors.New("oidc: signer RSA key is nil")
	}
	if err := validateRSAKey(key.private); err != nil {
		return nil, err
	}
	signer := &Signer{issuer: issuer, key: key, ttl: 15 * time.Minute, now: time.Now}
	for _, option := range options {
		if option == nil {
			continue
		}
		if err := option(signer); err != nil {
			return nil, err
		}
	}
	return signer, nil
}

// Issue signs a token containing the required OIDC and authorization claims.
func (s *Signer) Issue(request IssueRequest) (string, error) {
	now := s.now().UTC()
	jti, err := NewNonce()
	if err != nil {
		return "", err
	}
	roles := append([]string{}, request.Roles...)
	permissions := append([]string{}, request.Permissions...)
	claims := Claims{
		Issuer:            s.issuer,
		Subject:           request.Subject,
		Audience:          append(jwt.ClaimStrings{}, request.Audience...),
		AuthorizedParty:   request.AuthorizedParty,
		ExpiresAt:         jwt.NewNumericDate(now.Add(s.ttl)),
		IssuedAt:          jwt.NewNumericDate(now),
		NotBefore:         jwt.NewNumericDate(now),
		ID:                jti,
		Scope:             request.Scope,
		Roles:             roles,
		Permissions:       permissions,
		ClientID:          request.ClientID,
		Nonce:             request.Nonce,
		PreferredUsername: request.PreferredUsername,
		Name:              request.Name,
		Email:             request.Email,
	}
	if err := validateClaimsForSigning(claims); err != nil {
		return "", err
	}
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	token.Header["kid"] = s.key.kid
	signed, err := token.SignedString(s.key.private)
	if err != nil {
		return "", fmt.Errorf("oidc: sign RS256 token: %w", err)
	}
	return signed, nil
}

// KeySet holds public verification keys by kid.
type KeySet struct {
	keys map[string]*rsa.PublicKey
}

// NewKeySetFromJWKS imports public keys from a JWKS document.
func NewKeySetFromJWKS(document JWKS) (*KeySet, error) {
	return NewKeySet(document.Keys...)
}

// NewKeySet imports public JWKs. Duplicate kids are rejected.
func NewKeySet(keys ...JWK) (*KeySet, error) {
	set := &KeySet{keys: make(map[string]*rsa.PublicKey, len(keys))}
	for _, key := range keys {
		if _, exists := set.keys[key.Kid]; exists {
			return nil, fmt.Errorf("oidc: duplicate JWK kid %q", key.Kid)
		}
		public, err := publicKeyFromJWK(key)
		if err != nil {
			return nil, err
		}
		set.keys[key.Kid] = public
	}
	return set, nil
}

// VerifierOptions configures strict RS256 token verification.
type VerifierOptions struct {
	Issuer          string
	Audience        []string
	AuthorizedParty string
	ClockSkew       time.Duration
	Keys            *KeySet
	Now             func() time.Time
}

// Verifier validates OIDC tokens against an explicit public KeySet.
type Verifier struct {
	issuer    string
	audience  []string
	azp       string
	clockSkew time.Duration
	keys      *KeySet
	now       func() time.Time
}

// NewVerifier creates a strict token verifier.
func NewVerifier(options VerifierOptions) (*Verifier, error) {
	if err := validateIssuer(options.Issuer); err != nil {
		return nil, fmt.Errorf("oidc: verifier issuer: %w", err)
	}
	if len(options.Audience) == 0 {
		return nil, errors.New("oidc: verifier audience is required")
	}
	if options.Keys == nil || len(options.Keys.keys) == 0 {
		return nil, errors.New("oidc: verifier key set is required")
	}
	if options.ClockSkew < 0 {
		return nil, errors.New("oidc: verifier clock skew must not be negative")
	}
	if options.Now == nil {
		options.Now = time.Now
	}
	return &Verifier{
		issuer:    options.Issuer,
		audience:  append([]string{}, options.Audience...),
		azp:       options.AuthorizedParty,
		clockSkew: options.ClockSkew,
		keys:      options.Keys,
		now:       options.Now,
	}, nil
}

// Verify parses a signed token and enforces RS256, issuer, audience, time, jti,
// and authorized-party constraints. Unknown kids are never accepted.
func (v *Verifier) Verify(raw string) (*Claims, error) {
	claims := &Claims{}
	parsed, err := jwt.ParseWithClaims(raw, claims,
		func(token *jwt.Token) (any, error) {
			kid, ok := token.Header["kid"].(string)
			if !ok || kid == "" {
				return nil, errors.New("oidc: token kid is required")
			}
			key, exists := v.keys.keys[kid]
			if !exists {
				return nil, fmt.Errorf("oidc: unknown kid %q", kid)
			}
			return key, nil
		},
		jwt.WithValidMethods([]string{AlgRS256}),
		jwt.WithIssuer(v.issuer),
		jwt.WithAudience(v.audience...),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(v.clockSkew),
		jwt.WithTimeFunc(v.now),
	)
	if err != nil || parsed == nil || !parsed.Valid {
		return nil, fmt.Errorf("%w: %v", ErrInvalidToken, err)
	}
	if err := validateVerifiedClaims(claims, v.azp); err != nil {
		return nil, err
	}
	return claims, nil
}

func validateClaimsForSigning(claims Claims) error {
	if claims.Issuer == "" || claims.Subject == "" || claims.ID == "" {
		return fmt.Errorf("%w: iss, sub, and jti are required", ErrInvalidToken)
	}
	if len(claims.Audience) == 0 || claims.AuthorizedParty == "" {
		return fmt.Errorf("%w: aud and azp are required", ErrInvalidToken)
	}
	if claims.ExpiresAt == nil || claims.IssuedAt == nil || claims.NotBefore == nil {
		return fmt.Errorf("%w: exp, iat, and nbf are required", ErrInvalidToken)
	}
	if claims.Scope == "" || claims.ClientID == "" || claims.Roles == nil || claims.Permissions == nil {
		return fmt.Errorf("%w: scope, client_id, roles, and permissions are required", ErrInvalidToken)
	}
	return nil
}

func validateVerifiedClaims(claims *Claims, expectedAZP string) error {
	if err := validateClaimsForSigning(*claims); err != nil {
		return err
	}
	if claims.AuthorizedParty == "" {
		return fmt.Errorf("%w: azp is required", ErrInvalidToken)
	}
	if expectedAZP != "" && !ConstantTimeEqual(claims.AuthorizedParty, expectedAZP) {
		return fmt.Errorf("%w: azp does not match", ErrInvalidToken)
	}
	if claims.IssuedAt.After(claims.NotBefore.Time) {
		return fmt.Errorf("%w: iat must not be after nbf", ErrInvalidToken)
	}
	return nil
}
