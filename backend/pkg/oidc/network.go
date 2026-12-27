package oidc

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// ClientOptions controls the small, deliberately bounded OIDC network client.
type ClientOptions struct {
	HTTPClient       *http.Client
	Timeout          time.Duration
	MaxResponseBytes int64
	JWKSTTL          time.Duration
	StaleIfError     time.Duration
	Now              func() time.Time
}

// Client performs discovery, JWKS and token endpoint calls. It never follows
// arbitrary redirect URLs; the endpoints are validated by the OIDC metadata
// validator before a request is made.
type Client struct {
	http            *http.Client
	timeout         time.Duration
	maxResponseBody int64
	jwksTTL         time.Duration
	staleIfError    time.Duration
	now             func() time.Time

	mu   sync.Mutex
	keys map[string]cachedJWKS
}

type cachedJWKS struct {
	keys     JWKS
	fetched  time.Time
	lastGood time.Time
}

// NewClient constructs a network client. Zero values are intentionally useful
// for tests and small hosts, while production callers should set a timeout.
func NewClient(options ClientOptions) *Client {
	httpClient := options.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	}
	timeout := options.Timeout
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	maxBody := options.MaxResponseBytes
	if maxBody <= 0 {
		maxBody = 2 << 20
	}
	ttl := options.JWKSTTL
	if ttl <= 0 {
		ttl = 15 * time.Minute
	}
	stale := options.StaleIfError
	if stale < 0 {
		stale = 0
	}
	now := options.Now
	if now == nil {
		now = time.Now
	}
	return &Client{http: httpClient, timeout: timeout, maxResponseBody: maxBody,
		jwksTTL: ttl, staleIfError: stale, now: now, keys: make(map[string]cachedJWKS)}
}

// Discover fetches and validates discovery metadata for issuer.
func (c *Client) Discover(ctx context.Context, issuer, discoveryURL string) (*DiscoveryDocument, error) {
	if err := ValidateDiscoveryURL(issuer, discoveryURL); err != nil {
		return nil, err
	}
	var doc DiscoveryDocument
	if err := c.getJSON(ctx, discoveryURL, &doc); err != nil {
		return nil, err
	}
	if err := doc.ValidateIssuer(issuer); err != nil {
		return nil, err
	}
	return &doc, nil
}

// JWKS fetches a key set and caches it according to ClientOptions. A stale set
// is only returned when the refresh itself fails and StaleIfError is positive.
func (c *Client) JWKS(ctx context.Context, endpoint string) (*JWKS, error) {
	if err := validateEndpoint(endpoint); err != nil {
		return nil, err
	}
	now := c.now()
	c.mu.Lock()
	cached, ok := c.keys[endpoint]
	if ok && now.Sub(cached.fetched) < c.jwksTTL {
		copy := cached.keys
		c.mu.Unlock()
		return &copy, nil
	}
	c.mu.Unlock()

	var document JWKS
	fetchErr := c.getJSON(ctx, endpoint, &document)
	if fetchErr == nil {
		if _, err := NewKeySetFromJWKS(document); err != nil {
			fetchErr = err
		}
	}
	if fetchErr == nil {
		c.mu.Lock()
		c.keys[endpoint] = cachedJWKS{keys: document, fetched: now, lastGood: now}
		c.mu.Unlock()
		copy := document
		return &copy, nil
	}

	c.mu.Lock()
	cached, ok = c.keys[endpoint]
	c.mu.Unlock()
	if ok && c.staleIfError > 0 && (c.now().Sub(cached.lastGood) <= c.staleIfError) {
		copy := cached.keys
		return &copy, nil
	}
	return nil, fetchErr
}

// RefreshJWKS forces one JWKS fetch. It is used for a single unknown-kid retry.
func (c *Client) RefreshJWKS(ctx context.Context, endpoint string) (*JWKS, error) {
	if err := validateEndpoint(endpoint); err != nil {
		return nil, err
	}
	var document JWKS
	if err := c.getJSON(ctx, endpoint, &document); err != nil {
		return nil, err
	}
	if _, err := NewKeySetFromJWKS(document); err != nil {
		return nil, err
	}
	now := c.now()
	c.mu.Lock()
	c.keys[endpoint] = cachedJWKS{keys: document, fetched: now, lastGood: now}
	c.mu.Unlock()
	return &document, nil
}

func (c *Client) getJSON(ctx context.Context, endpoint string, target any) error {
	if err := validateEndpoint(endpoint); err != nil {
		return err
	}
	reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return fmt.Errorf("oidc: create request: %w", err)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("oidc: request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("oidc: endpoint returned HTTP %d", resp.StatusCode)
	}
	limited := io.LimitReader(resp.Body, c.maxResponseBody+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return fmt.Errorf("oidc: read response: %w", err)
	}
	if int64(len(data)) > c.maxResponseBody {
		return errors.New("oidc: response exceeds configured size limit")
	}
	if err := json.Unmarshal(data, target); err != nil {
		return fmt.Errorf("oidc: decode JSON: %w", err)
	}
	return nil
}

// TokenResponse is the subset of an OAuth token response needed by an RP.
type TokenResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int64  `json:"expires_in"`
	RefreshToken string `json:"refresh_token,omitempty"`
	IDToken      string `json:"id_token"`
}

// ExchangeCode performs an authorization-code exchange with PKCE S256.
func (c *Client) ExchangeCode(ctx context.Context, endpoint, clientID, clientSecret, code, verifier, redirectURI string) (*TokenResponse, error) {
	if err := validateEndpoint(endpoint); err != nil {
		return nil, err
	}
	values := make(url.Values)
	values.Set("grant_type", "authorization_code")
	values.Set("client_id", clientID)
	values.Set("code", code)
	values.Set("code_verifier", verifier)
	values.Set("redirect_uri", redirectURI)
	if clientSecret != "" {
		values.Set("client_secret", clientSecret)
	}
	body := strings.NewReader(values.Encode())
	reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, endpoint, body)
	if err != nil {
		return nil, fmt.Errorf("oidc: create token request: %w", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("oidc: token request: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, c.maxResponseBody+1))
	if err != nil {
		return nil, fmt.Errorf("oidc: read token response: %w", err)
	}
	if int64(len(data)) > c.maxResponseBody {
		return nil, errors.New("oidc: token response exceeds configured size limit")
	}
	var result TokenResponse
	if err := json.Unmarshal(data, &result); err != nil {
		return nil, fmt.Errorf("oidc: decode token response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("oidc: token endpoint returned HTTP %d", resp.StatusCode)
	}
	if result.IDToken == "" {
		return nil, errors.New("oidc: token response has no id_token")
	}
	return &result, nil
}
