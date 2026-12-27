package oidc

import (
	"encoding/hex"
	"errors"
	"strings"
	"testing"
)

func TestRandomValuesHaveFullEntropyAndAreUnique(t *testing.T) {
	generators := map[string]func() (string, error){
		"state":              NewState,
		"nonce":              NewNonce,
		"authorization_code": NewAuthorizationCode,
		"code_verifier":      NewCodeVerifier,
		"ticket":             NewTicket,
	}
	for name, generate := range generators {
		t.Run(name, func(t *testing.T) {
			seen := make(map[string]struct{}, 512)
			for i := 0; i < 512; i++ {
				value, err := generate()
				if err != nil {
					t.Fatalf("generate: %v", err)
				}
				raw, err := DecodeBase64URL(value)
				if err != nil {
					t.Fatalf("decode base64url: %v", err)
				}
				if len(raw) != RandomValueBytes {
					t.Fatalf("entropy bytes = %d, want %d", len(raw), RandomValueBytes)
				}
				if _, duplicate := seen[value]; duplicate {
					t.Fatalf("duplicate random value %q", value)
				}
				seen[value] = struct{}{}
			}
		})
	}
}

func TestHashAndConstantTimeCompare(t *testing.T) {
	hashes := map[string]func(string) (string, error){
		"token":  HashToken,
		"code":   HashAuthorizationCode,
		"state":  HashState,
		"ticket": HashTicket,
	}
	for name, hash := range hashes {
		t.Run(name, func(t *testing.T) {
			first, err := hash("sensitive-value")
			if err != nil {
				t.Fatalf("hash: %v", err)
			}
			second, err := hash("sensitive-value")
			if err != nil {
				t.Fatalf("hash: %v", err)
			}
			if first != second || len(first) != hex.EncodedLen(32) {
				t.Fatalf("hash is not deterministic SHA-256 hex: %q", first)
			}
			if !VerifyHash("sensitive-value", first) {
				t.Fatal("VerifyHash rejected matching value")
			}
			if VerifyHash("wrong-value", first) {
				t.Fatal("VerifyHash accepted wrong value")
			}
		})
	}
	if _, err := HashValue(""); !errors.Is(err, ErrEmptySensitiveValue) {
		t.Fatalf("HashValue empty error = %v", err)
	}
	if !ConstantTimeEqual("same", "same") {
		t.Fatal("equal strings rejected")
	}
	if ConstantTimeEqual("same", "different") || ConstantTimeEqual("same", "same-longer") {
		t.Fatal("different strings accepted")
	}
	if VerifyHash("", strings64Hex()) {
		t.Fatal("empty value accepted by VerifyHash")
	}
}

func strings64Hex() string {
	return strings.Repeat("0", 64)
}
