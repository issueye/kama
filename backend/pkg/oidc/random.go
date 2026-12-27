package oidc

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"io"
)

// RandomValueBytes is the entropy size used for OIDC protocol values.
const RandomValueBytes = 32

// RandomValue returns a cryptographically random, unpadded base64url value.
func RandomValue() (string, error) {
	buf := make([]byte, RandomValueBytes)
	if _, err := io.ReadFull(rand.Reader, buf); err != nil {
		return "", fmt.Errorf("oidc: generate random value: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// NewState creates an authorization request state value.
func NewState() (string, error) { return RandomValue() }

// NewNonce creates an ID token nonce value.
func NewNonce() (string, error) { return RandomValue() }

// NewAuthorizationCode creates an opaque authorization code.
func NewAuthorizationCode() (string, error) { return RandomValue() }

// NewCodeVerifier creates an RFC 7636 S256 PKCE code verifier.
func NewCodeVerifier() (string, error) { return RandomValue() }

// NewTicket creates an opaque one-time-use ticket.
func NewTicket() (string, error) { return RandomValue() }
