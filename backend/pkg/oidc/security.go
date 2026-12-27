package oidc

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
)

var ErrEmptySensitiveValue = errors.New("oidc: sensitive value is empty")

// HashValue returns a SHA-256 hash suitable for storing an opaque OIDC value.
// It is intentionally unkeyed: the value itself must have high entropy.
func HashValue(value string) (string, error) {
	if value == "" {
		return "", ErrEmptySensitiveValue
	}
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:]), nil
}

// HashToken hashes a bearer token or similar opaque value.
func HashToken(token string) (string, error) { return HashValue(token) }

// HashAuthorizationCode hashes an authorization code.
func HashAuthorizationCode(code string) (string, error) { return HashValue(code) }

// HashState hashes an authorization request state.
func HashState(state string) (string, error) { return HashValue(state) }

// HashTicket hashes a one-time-use ticket.
func HashTicket(ticket string) (string, error) { return HashValue(ticket) }

// ConstantTimeEqual compares two strings without data-dependent short-circuiting.
// Different lengths are rejected without exposing the common prefix length.
func ConstantTimeEqual(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// VerifyHash checks a sensitive value against its stored hexadecimal SHA-256 hash.
func VerifyHash(value, encodedHash string) bool {
	actual, err := HashValue(value)
	if err != nil {
		return false
	}
	return ConstantTimeEqual(actual, encodedHash)
}

// DecodeBase64URL decodes padded or unpadded base64url data.
func DecodeBase64URL(value string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(value)
}
