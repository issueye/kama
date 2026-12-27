package oidc

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

var (
	ErrDuplicateAuthorizationParameter = errors.New("oidc: duplicate authorization parameter")
	ErrInvalidAuthorizationRequest     = errors.New("oidc: invalid authorization request")
)

// AuthorizationRequest is the validated protocol portion of an OIDC
// authorization request. Client and redirect URI registration checks belong to
// the caller because this package has no database dependency.
type AuthorizationRequest struct {
	ResponseType        string
	ClientID            string
	RedirectURI         string
	Scope               string
	State               string
	Nonce               string
	CodeChallenge       string
	CodeChallengeMethod string
}

// ScopeValues returns the validated space-delimited scopes.
func (r AuthorizationRequest) ScopeValues() []string {
	return strings.Fields(r.Scope)
}

// ParseAuthorizationRequest validates an OIDC Authorization Code request.
// It rejects missing values, duplicate parameters, and non-S256 PKCE.
func ParseAuthorizationRequest(values url.Values) (AuthorizationRequest, error) {
	if len(values) == 0 {
		return AuthorizationRequest{}, fmt.Errorf("%w: parameters are required", ErrInvalidAuthorizationRequest)
	}
	for name, entries := range values {
		if len(entries) != 1 {
			return AuthorizationRequest{}, fmt.Errorf("%w: %s", ErrDuplicateAuthorizationParameter, name)
		}
	}

	request := AuthorizationRequest{
		ResponseType:        values.Get("response_type"),
		ClientID:            values.Get("client_id"),
		RedirectURI:         values.Get("redirect_uri"),
		Scope:               values.Get("scope"),
		State:               values.Get("state"),
		Nonce:               values.Get("nonce"),
		CodeChallenge:       values.Get("code_challenge"),
		CodeChallengeMethod: values.Get("code_challenge_method"),
	}
	if err := validateAuthorizationRequest(request); err != nil {
		return AuthorizationRequest{}, err
	}
	return request, nil
}

func validateAuthorizationRequest(request AuthorizationRequest) error {
	if request.ResponseType != "code" {
		return fmt.Errorf("%w: response_type must be code", ErrInvalidAuthorizationRequest)
	}
	if request.ClientID == "" {
		return fmt.Errorf("%w: client_id is required", ErrInvalidAuthorizationRequest)
	}
	if err := validateRedirectURI(request.RedirectURI); err != nil {
		return err
	}
	if err := validateScope(request.Scope); err != nil {
		return err
	}
	if request.State == "" {
		return fmt.Errorf("%w: state is required", ErrInvalidAuthorizationRequest)
	}
	if request.Nonce == "" {
		return fmt.Errorf("%w: nonce is required", ErrInvalidAuthorizationRequest)
	}
	if request.CodeChallenge == "" {
		return fmt.Errorf("%w: code_challenge is required", ErrInvalidAuthorizationRequest)
	}
	if request.CodeChallengeMethod != CodeChallengeMethodS256 {
		return fmt.Errorf("%w: code_challenge_method must be S256", ErrInvalidAuthorizationRequest)
	}
	decoded, err := base64RawURLDecode(request.CodeChallenge)
	if err != nil || len(decoded) != 32 {
		return fmt.Errorf("%w: code_challenge must be a 256-bit base64url value", ErrInvalidAuthorizationRequest)
	}
	return nil
}

func validateRedirectURI(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || !parsed.IsAbs() || parsed.Host == "" {
		return fmt.Errorf("%w: redirect_uri must be absolute", ErrInvalidAuthorizationRequest)
	}
	if parsed.Fragment != "" || parsed.User != nil {
		return fmt.Errorf("%w: redirect_uri must not contain userinfo or fragment", ErrInvalidAuthorizationRequest)
	}
	if err := validateProtocolHost(parsed); err != nil {
		return fmt.Errorf("%w: redirect_uri %v", ErrInvalidAuthorizationRequest, err)
	}
	return nil
}

func validateScope(scope string) error {
	if scope == "" {
		return fmt.Errorf("%w: scope is required", ErrInvalidAuthorizationRequest)
	}
	values := strings.Split(scope, " ")
	seen := make(map[string]struct{}, len(values))
	hasOpenID := false
	for _, value := range values {
		if value == "" {
			return fmt.Errorf("%w: invalid scope spacing", ErrInvalidAuthorizationRequest)
		}
		for _, c := range []byte(value) {
			if c == 0x21 || (c >= 0x23 && c <= 0x5b) || (c >= 0x5d && c <= 0x7e) {
				continue
			}
			return fmt.Errorf("%w: invalid scope character", ErrInvalidAuthorizationRequest)
		}
		if _, exists := seen[value]; exists {
			return fmt.Errorf("%w: duplicate scope %q", ErrInvalidAuthorizationRequest, value)
		}
		seen[value] = struct{}{}
		if value == "openid" {
			hasOpenID = true
		}
	}
	if !hasOpenID {
		return fmt.Errorf("%w: openid scope is required", ErrInvalidAuthorizationRequest)
	}
	return nil
}

func base64RawURLDecode(value string) ([]byte, error) {
	return DecodeBase64URL(value)
}
