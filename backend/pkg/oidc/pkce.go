package oidc

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
)

const CodeChallengeMethodS256 = "S256"

var (
	ErrInvalidCodeVerifier = errors.New("oidc: invalid PKCE code verifier")
	ErrInvalidChallenge    = errors.New("oidc: invalid PKCE code challenge")
)

// S256Challenge derives an RFC 7636 S256 challenge from a code verifier.
func S256Challenge(verifier string) (string, error) {
	if err := validateCodeVerifier(verifier); err != nil {
		return "", err
	}
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:]), nil
}

// VerifyS256Challenge verifies a code verifier in constant time.
func VerifyS256Challenge(verifier, challenge, method string) error {
	if method != CodeChallengeMethodS256 {
		return fmt.Errorf("%w: method must be %s", ErrInvalidChallenge, CodeChallengeMethodS256)
	}
	actual, err := S256Challenge(verifier)
	if err != nil {
		return err
	}
	decoded, err := base64.RawURLEncoding.DecodeString(challenge)
	if err != nil || len(decoded) != sha256.Size {
		return ErrInvalidChallenge
	}
	actualDecoded, err := base64.RawURLEncoding.DecodeString(actual)
	if err != nil {
		return fmt.Errorf("oidc: derive PKCE challenge: %w", err)
	}
	if subtle.ConstantTimeCompare(actualDecoded, decoded) != 1 {
		return ErrInvalidChallenge
	}
	return nil
}

func validateCodeVerifier(verifier string) error {
	if len(verifier) < 43 || len(verifier) > 128 {
		return ErrInvalidCodeVerifier
	}
	for _, c := range []byte(verifier) {
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') || c == '-' || c == '.' || c == '_' || c == '~' {
			continue
		}
		return ErrInvalidCodeVerifier
	}
	return nil
}
