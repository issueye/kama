package oidc

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"math"
	"math/big"
)

const (
	MinRSABits = 2048
	JWKKeyType = "RSA"
	JWKUseSig  = "sig"
	AlgRS256   = "RS256"
)

// RSAKey is an RSA signing key with its stable JSON Web Key identifier.
type RSAKey struct {
	private *rsa.PrivateKey
	kid     string
}

// JWK is the public RSA JSON Web Key representation.
type JWK struct {
	Kty string `json:"kty"`
	Use string `json:"use,omitempty"`
	Alg string `json:"alg,omitempty"`
	Kid string `json:"kid,omitempty"`
	N   string `json:"n"`
	E   string `json:"e"`
}

// JWKS is a JSON Web Key Set.
type JWKS struct {
	Keys []JWK `json:"keys"`
}

// GenerateRSAKey creates an RSA key and computes its RFC 7638 thumbprint kid.
func GenerateRSAKey(bits int) (*RSAKey, error) {
	if bits < MinRSABits {
		return nil, fmt.Errorf("oidc: RSA key size must be at least %d bits", MinRSABits)
	}
	private, err := rsa.GenerateKey(rand.Reader, bits)
	if err != nil {
		return nil, fmt.Errorf("oidc: generate RSA key: %w", err)
	}
	kid, err := ComputeKeyID(&private.PublicKey)
	if err != nil {
		return nil, err
	}
	return &RSAKey{private: private, kid: kid}, nil
}

// NewRSAKey wraps an RSA private key. An empty kid is computed from the public key.
func NewRSAKey(private *rsa.PrivateKey, kid string) (*RSAKey, error) {
	if err := validateRSAKey(private); err != nil {
		return nil, err
	}
	if kid == "" {
		computed, err := ComputeKeyID(&private.PublicKey)
		if err != nil {
			return nil, err
		}
		kid = computed
	}
	return &RSAKey{private: private, kid: kid}, nil
}

// ImportRSAPrivateKeyPEM imports PKCS#1 or PKCS#8 PEM private key bytes.
func ImportRSAPrivateKeyPEM(data []byte, kid string) (*RSAKey, error) {
	block, rest := pem.Decode(data)
	if block == nil || len(bytes.TrimSpace(rest)) != 0 {
		return nil, errors.New("oidc: private key PEM is invalid or contains trailing data")
	}
	var (
		private *rsa.PrivateKey
		err     error
	)
	switch block.Type {
	case "RSA PRIVATE KEY":
		private, err = x509.ParsePKCS1PrivateKey(block.Bytes)
	case "PRIVATE KEY":
		var parsed any
		parsed, err = x509.ParsePKCS8PrivateKey(block.Bytes)
		if err == nil {
			var ok bool
			private, ok = parsed.(*rsa.PrivateKey)
			if !ok {
				err = errors.New("oidc: PKCS#8 key is not RSA")
			}
		}
	default:
		err = errors.New("oidc: PEM block must be RSA PRIVATE KEY or PRIVATE KEY")
	}
	if err != nil {
		return nil, fmt.Errorf("oidc: parse RSA private key: %w", err)
	}
	return NewRSAKey(private, kid)
}

// ExportPrivateKeyPEM exports the private key as an unencrypted PKCS#8 PEM.
// Callers must protect the returned bytes and must never publish them in JWKS.
func (k *RSAKey) ExportPrivateKeyPEM() ([]byte, error) {
	if err := validateRSAKey(k.private); err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(k.private)
	if err != nil {
		return nil, fmt.Errorf("oidc: marshal RSA private key: %w", err)
	}
	return pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}), nil
}

// KID returns the key identifier.
func (k *RSAKey) KID() string {
	if k == nil {
		return ""
	}
	return k.kid
}

// PublicKey returns a copy of the RSA public key.
func (k *RSAKey) PublicKey() (*rsa.PublicKey, error) {
	if err := validateRSAKey(k.private); err != nil {
		return nil, err
	}
	return cloneRSAPublicKey(&k.private.PublicKey), nil
}

// JWK returns only public key material.
func (k *RSAKey) JWK() (JWK, error) {
	public, err := k.PublicKey()
	if err != nil {
		return JWK{}, err
	}
	return jwkFromPublic(public, k.kid), nil
}

// JWKS returns a one-key public JWKS. Private fields cannot be represented by JWK.
func (k *RSAKey) JWKS() (JWKS, error) {
	key, err := k.JWK()
	if err != nil {
		return JWKS{}, err
	}
	return JWKS{Keys: []JWK{key}}, nil
}

// ComputeKeyID computes the RFC 7638 SHA-256 JWK thumbprint in base64url form.
func ComputeKeyID(public *rsa.PublicKey) (string, error) {
	if err := validateRSAPublicKey(public); err != nil {
		return "", err
	}
	canonical, err := json.Marshal(struct {
		E   string `json:"e"`
		Kty string `json:"kty"`
		N   string `json:"n"`
	}{
		E:   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(public.E)).Bytes()),
		Kty: JWKKeyType,
		N:   base64.RawURLEncoding.EncodeToString(public.N.Bytes()),
	})
	if err != nil {
		return "", fmt.Errorf("oidc: compute key thumbprint: %w", err)
	}
	sum := sha256.Sum256(canonical)
	return base64.RawURLEncoding.EncodeToString(sum[:]), nil
}

func jwkFromPublic(public *rsa.PublicKey, kid string) JWK {
	return JWK{
		Kty: JWKKeyType,
		Use: JWKUseSig,
		Alg: AlgRS256,
		Kid: kid,
		N:   base64.RawURLEncoding.EncodeToString(public.N.Bytes()),
		E:   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(public.E)).Bytes()),
	}
}

func publicKeyFromJWK(key JWK) (*rsa.PublicKey, error) {
	if key.Kty != JWKKeyType {
		return nil, fmt.Errorf("oidc: unsupported JWK key type %q", key.Kty)
	}
	if key.Alg != "" && key.Alg != AlgRS256 {
		return nil, fmt.Errorf("oidc: unsupported JWK algorithm %q", key.Alg)
	}
	if key.Use != "" && key.Use != JWKUseSig {
		return nil, fmt.Errorf("oidc: unsupported JWK use %q", key.Use)
	}
	if key.Kid == "" {
		return nil, errors.New("oidc: JWK kid is required")
	}
	nBytes, err := base64.RawURLEncoding.DecodeString(key.N)
	if err != nil {
		return nil, errors.New("oidc: invalid JWK modulus")
	}
	eBytes, err := base64.RawURLEncoding.DecodeString(key.E)
	if err != nil {
		return nil, errors.New("oidc: invalid JWK exponent")
	}
	public := &rsa.PublicKey{N: new(big.Int).SetBytes(nBytes), E: 0}
	for _, b := range eBytes {
		if public.E > (int(^uint(0)>>1)-int(b))/256 {
			return nil, errors.New("oidc: JWK exponent is too large")
		}
		public.E = public.E*256 + int(b)
	}
	if err := validateRSAPublicKey(public); err != nil {
		return nil, err
	}
	return public, nil
}

func validateRSAKey(key *rsa.PrivateKey) error {
	if key == nil {
		return errors.New("oidc: RSA private key is nil")
	}
	if err := validateRSAPublicKey(&key.PublicKey); err != nil {
		return err
	}
	if err := key.Validate(); err != nil {
		return fmt.Errorf("oidc: invalid RSA private key: %w", err)
	}
	return nil
}

func validateRSAPublicKey(key *rsa.PublicKey) error {
	if key == nil || key.N == nil || key.N.Sign() <= 0 || key.E <= 1 || key.E > math.MaxInt32 || key.E%2 == 0 {
		return errors.New("oidc: invalid RSA public key")
	}
	if key.N.BitLen() < MinRSABits {
		return fmt.Errorf("oidc: RSA key size must be at least %d bits", MinRSABits)
	}
	return nil
}

func cloneRSAPublicKey(key *rsa.PublicKey) *rsa.PublicKey {
	return &rsa.PublicKey{N: new(big.Int).Set(key.N), E: key.E}
}
