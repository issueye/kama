package sso

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ClaimMapping controls how standard or provider-specific ID-token claims are
// mapped to local identity attributes. External roles are never accepted as
// local permissions; only the explicitly configured role mapping is used.
type ClaimMapping struct {
	Username string `json:"username" yaml:"username"`
	Name     string `json:"name" yaml:"name"`
	Email    string `json:"email" yaml:"email"`
	Groups   string `json:"groups" yaml:"groups"`

	UsernameClaim string `json:"usernameClaim,omitempty" yaml:"usernameClaim"`
	NameClaim     string `json:"nameClaim,omitempty" yaml:"nameClaim"`
	EmailClaim    string `json:"emailClaim,omitempty" yaml:"emailClaim"`
	GroupsClaim   string `json:"groupsClaim,omitempty" yaml:"groupsClaim"`
}

func defaultClaimMapping() ClaimMapping {
	return ClaimMapping{Username: "preferred_username", Name: "name", Email: "email", Groups: "groups"}
}

// Config is the explicit configuration for one OIDC relying-party provider.
// NewModule is intentionally non-failing so it can be passed directly to
// app.RegisterModule; invalid configuration is reported from RegisterDI.
type Config struct {
	Enabled          bool
	ProviderID       string
	ProviderName     string
	Name             string
	Issuer           string
	DiscoveryURL     string
	ClientID         string
	ClientSecret     string
	RedirectURI      string
	Scopes           []string
	AllowedOrigins   []string
	HTTPTimeout      time.Duration
	Timeout          time.Duration
	ClockSkew        time.Duration
	AutoProvision    bool
	DefaultRoleCodes []string
	GroupRoleMapping map[string]string
	ClaimMapping     ClaimMapping

	// TransactionSecret is an optional 32-byte hex key for encrypted
	// transaction storage. If omitted a process-local random key is generated.
	TransactionSecret string
	// TransactionTTL and TicketTTL are deliberately short-lived.
	TransactionTTL time.Duration
	TicketTTL      time.Duration
	// HTTPClient is optional and primarily useful for tests/host integration.
	HTTPClient *http.Client
}

func (c Config) normalized() (Config, error) {
	if !c.Enabled {
		return c, nil
	}
	c.ProviderID = strings.TrimSpace(c.ProviderID)
	if c.ProviderName == "" {
		c.ProviderName = strings.TrimSpace(c.Name)
	}
	c.ProviderName = strings.TrimSpace(c.ProviderName)
	if c.ProviderID == "" {
		return c, fmt.Errorf("sso: providerID is required")
	}
	if err := validateAbsoluteEndpoint(c.Issuer, "issuer"); err != nil {
		return c, err
	}
	if strings.TrimSpace(c.DiscoveryURL) == "" {
		c.DiscoveryURL = strings.TrimRight(c.Issuer, "/") + "/.well-known/openid-configuration"
	}
	if err := validateAbsoluteEndpoint(c.DiscoveryURL, "discoveryURL"); err != nil {
		return c, err
	}
	if strings.TrimSpace(c.ClientID) == "" {
		return c, fmt.Errorf("sso: clientID is required")
	}
	if err := validateAbsoluteEndpoint(c.RedirectURI, "redirectURI"); err != nil {
		return c, err
	}
	if len(c.Scopes) == 0 {
		c.Scopes = []string{"openid", "profile", "email"}
	} else {
		seen := make(map[string]struct{}, len(c.Scopes))
		hasOpenID := false
		for i, scope := range c.Scopes {
			scope = strings.TrimSpace(scope)
			if scope == "" {
				return c, fmt.Errorf("sso: scopes contain an empty value")
			}
			if _, exists := seen[scope]; exists {
				return c, fmt.Errorf("sso: duplicate scope %q", scope)
			}
			seen[scope] = struct{}{}
			if scope == "openid" {
				hasOpenID = true
			}
			c.Scopes[i] = scope
		}
		if !hasOpenID {
			return c, fmt.Errorf("sso: openid scope is required")
		}
	}
	if len(c.AllowedOrigins) == 0 {
		return c, fmt.Errorf("sso: at least one allowed origin is required")
	}
	for _, origin := range c.AllowedOrigins {
		parsed, err := url.Parse(strings.TrimSpace(origin))
		if err != nil || !parsed.IsAbs() || parsed.Host == "" || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
			return c, fmt.Errorf("sso: allowed origin %q is not an origin", origin)
		}
	}
	if c.HTTPTimeout <= 0 {
		c.HTTPTimeout = c.Timeout
	}
	if c.HTTPTimeout <= 0 {
		c.HTTPTimeout = 10 * time.Second
	}
	if c.ClockSkew < 0 {
		return c, fmt.Errorf("sso: clock skew must not be negative")
	}
	if c.TransactionTTL <= 0 {
		c.TransactionTTL = 5 * time.Minute
	}
	if c.TicketTTL <= 0 {
		c.TicketTTL = 60 * time.Second
	}
	if c.ClaimMapping.Username == "" {
		c.ClaimMapping.Username = c.ClaimMapping.UsernameClaim
	}
	if c.ClaimMapping.Name == "" {
		c.ClaimMapping.Name = c.ClaimMapping.NameClaim
	}
	if c.ClaimMapping.Email == "" {
		c.ClaimMapping.Email = c.ClaimMapping.EmailClaim
	}
	if c.ClaimMapping.Groups == "" {
		c.ClaimMapping.Groups = c.ClaimMapping.GroupsClaim
	}
	if c.ClaimMapping == (ClaimMapping{}) {
		c.ClaimMapping = defaultClaimMapping()
	}
	if c.ProviderName == "" {
		c.ProviderName = c.ProviderID
	}
	return c, nil
}

func validateAbsoluteEndpoint(raw, name string) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || !parsed.IsAbs() || parsed.Host == "" || parsed.Fragment != "" || parsed.User != nil {
		return fmt.Errorf("sso: %s must be an absolute endpoint", name)
	}
	if parsed.Scheme == "https" {
		return nil
	}
	if parsed.Scheme == "http" {
		host := strings.ToLower(parsed.Hostname())
		if host == "localhost" {
			return nil
		}
		if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
			return nil
		}
	}
	return fmt.Errorf("sso: %s must use https (or loopback http)", name)
}

func randomTransactionKey() (string, error) {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return "", err
	}
	return hex.EncodeToString(key), nil
}
