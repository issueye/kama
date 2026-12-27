package oidc

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"slices"
	"strings"
)

const DiscoveryPath = "/.well-known/openid-configuration"

var ErrInvalidDiscovery = errors.New("oidc: invalid discovery document")

// DiscoveryDocument is the subset of OpenID Provider Metadata needed by this package.
type DiscoveryDocument struct {
	Issuer                           string   `json:"issuer"`
	AuthorizationEndpoint            string   `json:"authorization_endpoint"`
	TokenEndpoint                    string   `json:"token_endpoint"`
	JWKSURI                          string   `json:"jwks_uri"`
	UserInfoEndpoint                 string   `json:"userinfo_endpoint,omitempty"`
	ResponseTypesSupported           []string `json:"response_types_supported"`
	SubjectTypesSupported            []string `json:"subject_types_supported"`
	IDTokenSigningAlgValuesSupported []string `json:"id_token_signing_alg_values_supported"`
}

// Validate checks required metadata without making network requests.
func (d DiscoveryDocument) Validate() error {
	if err := validateIssuer(d.Issuer); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidDiscovery, err)
	}
	for name, endpoint := range map[string]string{
		"authorization_endpoint": d.AuthorizationEndpoint,
		"token_endpoint":         d.TokenEndpoint,
		"jwks_uri":               d.JWKSURI,
	} {
		if err := validateEndpoint(endpoint); err != nil {
			return fmt.Errorf("%w: %s %v", ErrInvalidDiscovery, name, err)
		}
	}
	if d.UserInfoEndpoint != "" {
		if err := validateEndpoint(d.UserInfoEndpoint); err != nil {
			return fmt.Errorf("%w: userinfo_endpoint %v", ErrInvalidDiscovery, err)
		}
	}
	if !slices.Contains(d.ResponseTypesSupported, "code") {
		return fmt.Errorf("%w: response_types_supported must include code", ErrInvalidDiscovery)
	}
	if !slices.Contains(d.SubjectTypesSupported, "public") {
		return fmt.Errorf("%w: subject_types_supported must include public", ErrInvalidDiscovery)
	}
	if !slices.Contains(d.IDTokenSigningAlgValuesSupported, "RS256") {
		return fmt.Errorf("%w: id_token_signing_alg_values_supported must include RS256", ErrInvalidDiscovery)
	}
	return nil
}

// ValidateIssuer checks that a discovery document belongs to issuer.
func (d DiscoveryDocument) ValidateIssuer(issuer string) error {
	if err := d.Validate(); err != nil {
		return err
	}
	if !ConstantTimeEqual(d.Issuer, issuer) {
		return fmt.Errorf("%w: issuer does not match", ErrInvalidDiscovery)
	}
	return nil
}

// DiscoveryURL returns the well-known configuration URL for issuer.
func DiscoveryURL(issuer string) (string, error) {
	if err := validateIssuer(issuer); err != nil {
		return "", fmt.Errorf("%w: %v", ErrInvalidDiscovery, err)
	}
	return strings.TrimRight(issuer, "/") + DiscoveryPath, nil
}

// ValidateDiscoveryURL ensures discoveryURL is the exact well-known URL for issuer.
func ValidateDiscoveryURL(issuer, discoveryURL string) error {
	expected, err := DiscoveryURL(issuer)
	if err != nil {
		return err
	}
	parsed, err := url.Parse(discoveryURL)
	if err != nil || !parsed.IsAbs() || parsed.Host == "" || parsed.Fragment != "" {
		return fmt.Errorf("%w: discovery URL must be absolute", ErrInvalidDiscovery)
	}
	if parsed.String() != expected {
		return fmt.Errorf("%w: discovery URL does not match issuer", ErrInvalidDiscovery)
	}
	return nil
}

func validateIssuer(issuer string) error {
	parsed, err := url.Parse(issuer)
	if err != nil || !parsed.IsAbs() || parsed.Host == "" || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
		return errors.New("issuer must be an absolute URL without query, fragment, or userinfo")
	}
	return validateProtocolHost(parsed)
}

func validateEndpoint(endpoint string) error {
	parsed, err := url.Parse(endpoint)
	if err != nil || !parsed.IsAbs() || parsed.Host == "" || parsed.Fragment != "" || parsed.User != nil {
		return errors.New("must be an absolute URL without fragment or userinfo")
	}
	return validateProtocolHost(parsed)
}

func validateProtocolHost(parsed *url.URL) error {
	if parsed.Scheme == "https" && parsed.Hostname() != "" {
		return nil
	}
	if parsed.Scheme != "http" {
		return errors.New("must use https")
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "localhost" {
		return nil
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		return nil
	}
	return errors.New("http is only allowed for loopback hosts")
}
