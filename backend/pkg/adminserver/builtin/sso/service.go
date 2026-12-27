package sso

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/url"
	"strings"
	"time"

	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	adminService "kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/cryptox"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/hashx"
	"kama/backend/pkg/oidc"
	"kama/backend/pkg/tokenx"
	"github.com/samber/do"
	"gorm.io/gorm"
)

var (
	ErrDisabled         = errors.New("sso: provider is disabled")
	ErrIdentityNotBound = errors.New("sso: external identity is not linked")
)

// ProviderInfo is returned by GET /api/auth/providers.
type ProviderInfo struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
}

type ExchangeUser struct {
	ID       uint   `json:"id"`
	Username string `json:"username"`
	Nickname string `json:"nickname"`
	Avatar   string `json:"avatar"`
}

// ExchangeResp intentionally has the same shape as auth.LoginResp.
type ExchangeResp struct {
	AccessToken  string        `json:"accessToken"`
	RefreshToken string        `json:"refreshToken"`
	ExpiresIn    int64         `json:"expiresIn"`
	TokenType    string        `json:"tokenType"`
	User         *ExchangeUser `json:"user,omitempty"`
}

type MappedClaims struct {
	Username string
	Name     string
	Email    string
	Groups   []string
}

// ClaimsMapper maps provider claims without granting permissions.
type ClaimsMapper struct{ Mapping ClaimMapping }

func (m ClaimsMapper) Map(claims *oidc.IDTokenClaims) MappedClaims {
	if claims == nil {
		return MappedClaims{}
	}
	mapping := m.Mapping
	if mapping == (ClaimMapping{}) {
		mapping = defaultClaimMapping()
	}
	return MappedClaims{
		Username: firstString(claims.Extra, mapping.Username, claims.Preferred, claims.Subject),
		Name:     firstString(claims.Extra, mapping.Name, claims.Name),
		Email:    firstString(claims.Extra, mapping.Email, claims.Email),
		Groups:   stringSlice(claimValue(claims.Extra, mapping.Groups, claims.Groups)),
	}
}

// ExternalTokenVerifier is a reusable verifier for hosts that want to inspect
// a provider ID token outside the browser flow. It verifies only identity; the
// caller must still resolve and enforce local RBAC.
type ExternalTokenVerifier struct{ service *Service }

func NewExternalTokenVerifier(service *Service) *ExternalTokenVerifier {
	return &ExternalTokenVerifier{service: service}
}

func (v *ExternalTokenVerifier) Verify(ctx context.Context, raw string) (*MappedClaims, error) {
	if v == nil || v.service == nil {
		return nil, errors.New("sso: external verifier is not configured")
	}
	claims, err := v.service.verifyExternal(ctx, raw)
	if err != nil {
		return nil, err
	}
	mapped := v.service.mapper.Map(claims)
	return &mapped, nil
}

type Service struct {
	module *Module
	store  *store
	users  *rbac.UserRepo
	roles  *rbac.RoleRepo
	perms  *rbac.PermCache
	tokens *tokenx.Manager[uint]
	audit  adminService.AuditLogger
	aead   *cryptox.Aead
	mapper ClaimsMapper
	oidc   *oidc.Client
}

func newService(module *Module, db *gorm.DB, i *do.Injector) (*Service, error) {
	normalized, err := module.config.normalized()
	if err != nil {
		return nil, err
	}
	module.config = normalized
	key := normalized.TransactionSecret
	if key == "" {
		key, err = randomTransactionKey()
		if err != nil {
			return nil, err
		}
	}
	aead, err := cryptox.NewAead(key)
	if err != nil {
		return nil, err
	}
	var auditLogger adminService.AuditLogger
	if value, invokeErr := do.Invoke[*audit.Repository](i); invokeErr == nil {
		auditLogger = value
	}
	httpClient := normalized.HTTPClient
	return &Service{
		module: module, store: &store{db: db},
		users: do.MustInvoke[*rbac.UserRepo](i), roles: do.MustInvoke[*rbac.RoleRepo](i),
		perms: do.MustInvoke[*rbac.PermCache](i), tokens: do.MustInvoke[*tokenx.Manager[uint]](i),
		audit: auditLogger, aead: aead, mapper: ClaimsMapper{Mapping: normalized.ClaimMapping},
		oidc: oidc.NewClient(oidc.ClientOptions{HTTPClient: httpClient, Timeout: normalized.HTTPTimeout}),
	}, nil
}

func (s *Service) providers() []ProviderInfo {
	return []ProviderInfo{{ID: s.module.config.ProviderID, Name: s.module.config.ProviderName, Enabled: s.module.config.Enabled}}
}

func (s *Service) Start(ctx context.Context, origin, redirect string) (string, error) {
	if !s.module.config.Enabled {
		return "", ErrDisabled
	}
	origin = s.validOrigin(origin)
	if origin == "" {
		return "", errors.New("sso: request origin is not allowed")
	}
	redirect, err := safeRelativeRedirect(redirect)
	if err != nil {
		return "", err
	}
	if redirect == "" {
		redirect = "/sso/callback"
	}
	doc, err := s.oidc.Discover(ctx, s.module.config.Issuer, s.module.config.DiscoveryURL)
	if err != nil {
		return "", err
	}
	state, err := oidc.NewState()
	if err != nil {
		return "", err
	}
	nonce, err := oidc.NewNonce()
	if err != nil {
		return "", err
	}
	verifier, err := oidc.NewCodeVerifier()
	if err != nil {
		return "", err
	}
	challenge, err := oidc.S256Challenge(verifier)
	if err != nil {
		return "", err
	}
	stateHash, err := oidc.HashState(state)
	if err != nil {
		return "", err
	}
	encryptedVerifier, err := s.aead.Encrypt(verifier)
	if err != nil {
		return "", err
	}
	encryptedNonce, err := s.aead.Encrypt(nonce)
	if err != nil {
		return "", err
	}
	if err := s.store.putTransaction(ctx, &SysSSOTransaction{StateHash: stateHash, Verifier: encryptedVerifier, Nonce: encryptedNonce, Origin: origin, Redirect: redirect, ExpiresAt: time.Now().UTC().Add(s.module.config.TransactionTTL)}); err != nil {
		return "", err
	}
	values := url.Values{
		"response_type": {"code"}, "client_id": {s.module.config.ClientID}, "redirect_uri": {s.module.config.RedirectURI},
		"scope": {strings.Join(s.module.config.Scopes, " ")}, "state": {state}, "nonce": {nonce},
		"code_challenge": {challenge}, "code_challenge_method": {oidc.CodeChallengeMethodS256},
	}
	authURL, err := url.Parse(doc.AuthorizationEndpoint)
	if err != nil {
		return "", err
	}
	authURL.RawQuery = values.Encode()
	return authURL.String(), nil
}

type CallbackResult struct {
	Redirect    string
	ErrorCode   string
	Description string
}

func (s *Service) Callback(ctx context.Context, code, state, providerError, description string) (*CallbackResult, error) {
	if !s.module.config.Enabled {
		return nil, ErrDisabled
	}
	if state == "" {
		return nil, errors.New("sso: state is required")
	}
	stateHash, err := oidc.HashState(state)
	if err != nil {
		return nil, err
	}
	txn, err := s.store.consumeTransaction(ctx, stateHash, time.Now().UTC())
	if errors.Is(err, repository.ErrNotFound) {
		return nil, errors.New("sso: state is invalid, expired, or already used")
	}
	if err != nil {
		return nil, err
	}
	verifier, err := s.aead.Decrypt(txn.Verifier)
	if err != nil {
		return nil, err
	}
	nonce, err := s.aead.Decrypt(txn.Nonce)
	if err != nil {
		return nil, err
	}
	if providerError != "" {
		return &CallbackResult{Redirect: errorRedirect(txn.Redirect, providerError, description)}, nil
	}
	if code == "" {
		return nil, errors.New("sso: authorization code is required")
	}
	doc, err := s.oidc.Discover(ctx, s.module.config.Issuer, s.module.config.DiscoveryURL)
	if err != nil {
		return nil, err
	}
	tokens, err := s.oidc.ExchangeCode(ctx, doc.TokenEndpoint, s.module.config.ClientID, s.module.config.ClientSecret, code, verifier, s.module.config.RedirectURI)
	if err != nil {
		return nil, err
	}
	claims, err := s.oidc.VerifyWithRefresh(ctx, tokens.IDToken, oidc.IDTokenVerifierOptions{Issuer: s.module.config.Issuer, ClientID: s.module.config.ClientID, ExpectedNonce: nonce, ClockSkew: s.module.config.ClockSkew}, doc.JWKSURI)
	if err != nil {
		return nil, err
	}
	user, err := s.resolveUser(ctx, claims)
	if err != nil {
		return nil, err
	}
	ticket, err := oidc.NewTicket()
	if err != nil {
		return nil, err
	}
	ticketHash, err := oidc.HashTicket(ticket)
	if err != nil {
		return nil, err
	}
	if err := s.store.putTicket(ctx, &SysSSOTicket{TicketHash: ticketHash, UserID: user.ID, Origin: txn.Origin, Redirect: txn.Redirect, ExpiresAt: time.Now().UTC().Add(s.module.config.TicketTTL)}); err != nil {
		return nil, err
	}
	values := url.Values{"ticket": {ticket}, "redirect": {txn.Redirect}}
	return &CallbackResult{Redirect: "/sso/callback?" + values.Encode()}, nil
}

func (s *Service) Exchange(ctx context.Context, ticket, redirect, origin string) (*ExchangeResp, error) {
	if !s.module.config.Enabled {
		return nil, ErrDisabled
	}
	if ticket == "" {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("ticket 不能为空"))
	}
	ticketHash, err := oidc.HashTicket(ticket)
	if err != nil {
		return nil, err
	}
	row, err := s.store.consumeTicket(ctx, ticketHash, time.Now().UTC())
	if errors.Is(err, repository.ErrNotFound) {
		return nil, errcode.New(errcode.A0211, errcode.WithMsg("ticket 无效、已过期或已使用"))
	}
	if err != nil {
		return nil, err
	}
	if redirect != "" && redirect != row.Redirect {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("redirect 不匹配"))
	}
	if origin != "" && !oidc.ConstantTimeEqual(origin, row.Origin) {
		return nil, errcode.New(errcode.A0211, errcode.WithMsg("origin 不匹配"))
	}
	user, err := s.users.FindByID(ctx, row.UserID)
	if err != nil {
		return nil, err
	}
	if user.Status != entity.StatusEnabled {
		return nil, errcode.New(errcode.A0213)
	}
	authz, err := s.perms.Authorization(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	access, refresh, expires, err := s.tokens.SignPair(user.ID, user.Username, authz.RoleCodes())
	if err != nil {
		return nil, err
	}
	_ = s.users.UpdateLastLogin(ctx, user.ID, time.Now().UTC())
	adminService.AuditLog(ctx, s.audit, user.Username, adminService.ActLogin, "SSO 登录成功", "")
	return &ExchangeResp{AccessToken: access, RefreshToken: refresh, ExpiresIn: expires, TokenType: "Bearer", User: &ExchangeUser{ID: user.ID, Username: user.Username, Nickname: user.Nickname, Avatar: user.Avatar}}, nil
}

func (s *Service) Logout(ctx context.Context, uid uint, username string) error {
	adminService.AuditLog(ctx, s.audit, username, adminService.ActLogout, "SSO 退出登录", "")
	s.perms.InvalidateUser(uid)
	return nil
}

func (s *Service) verifyExternal(ctx context.Context, raw string) (*oidc.IDTokenClaims, error) {
	doc, err := s.oidc.Discover(ctx, s.module.config.Issuer, s.module.config.DiscoveryURL)
	if err != nil {
		return nil, err
	}
	return s.oidc.VerifyWithRefresh(ctx, raw, oidc.IDTokenVerifierOptions{Issuer: s.module.config.Issuer, ClientID: s.module.config.ClientID, ClockSkew: s.module.config.ClockSkew}, doc.JWKSURI)
}

func (s *Service) resolveUser(ctx context.Context, claims *oidc.IDTokenClaims) (*entity.SysUser, error) {
	link, err := s.store.findLink(ctx, s.module.config.ProviderID, s.module.config.Issuer, claims.Subject)
	if err == nil {
		user, findErr := s.users.FindByID(ctx, link.UserID)
		if findErr != nil {
			return nil, findErr
		}
		if user.Status != entity.StatusEnabled {
			return nil, errcode.New(errcode.A0213)
		}
		if mapErr := s.mapRoles(ctx, user, claims); mapErr != nil {
			return nil, mapErr
		}
		// External claims never supply permissions, but every successful
		// identity mapping still invalidates a possibly stale local cache.
		s.perms.InvalidateUser(user.ID)
		return user, nil
	}
	if !errors.Is(err, repository.ErrNotFound) {
		return nil, err
	}
	if !s.module.config.AutoProvision {
		return nil, ErrIdentityNotBound
	}
	user, mapErr := s.provision(ctx, claims)
	if mapErr != nil {
		return nil, mapErr
	}
	return user, nil
}

func (s *Service) provision(ctx context.Context, claims *oidc.IDTokenClaims) (*entity.SysUser, error) {
	mapped := s.mapper.Map(claims)
	username := localUsername(mapped.Username, claims.Issuer, claims.Subject)
	password, err := oidc.RandomValue()
	if err != nil {
		return nil, err
	}
	hashed, err := hashx.Hash("Sso!" + password)
	if err != nil {
		return nil, err
	}
	user := &entity.SysUser{Username: username, Password: hashed, Nickname: strings.TrimSpace(mapped.Name), Email: strings.TrimSpace(mapped.Email), Status: entity.StatusEnabled}
	roleIDs, err := s.roleIDsFor(ctx, claims)
	if err != nil {
		return nil, err
	}
	if err := s.users.Create(ctx, user, roleIDs); err != nil {
		return nil, err
	}
	link := &SysIdentityLink{ProviderID: s.module.config.ProviderID, Issuer: claims.Issuer, Subject: claims.Subject, UserID: user.ID}
	if err := s.store.createLink(ctx, link); err != nil {
		return nil, err
	}
	s.perms.InvalidateUser(user.ID)
	return user, nil
}

func (s *Service) mapRoles(ctx context.Context, user *entity.SysUser, claims *oidc.IDTokenClaims) error {
	desired, err := s.roleIDsFor(ctx, claims)
	if err != nil {
		return err
	}
	if len(desired) == 0 {
		return nil
	}
	existing, err := s.users.ListRolesByUserID(ctx, user.ID)
	if err != nil {
		return err
	}
	seen := make(map[uint]struct{}, len(existing)+len(desired))
	merged := make([]uint, 0, len(existing)+len(desired))
	for _, role := range existing {
		if _, ok := seen[role.ID]; !ok {
			seen[role.ID] = struct{}{}
			merged = append(merged, role.ID)
		}
	}
	changed := false
	for _, id := range desired {
		if _, ok := seen[id]; !ok {
			seen[id] = struct{}{}
			merged = append(merged, id)
			changed = true
		}
	}
	if !changed {
		return nil
	}
	if err := s.users.AssignRoles(ctx, user.ID, merged); err != nil {
		return err
	}
	s.perms.InvalidateUser(user.ID)
	return nil
}

func (s *Service) roleIDsFor(ctx context.Context, claims *oidc.IDTokenClaims) ([]uint, error) {
	codes := make(map[string]struct{}, len(s.module.config.DefaultRoleCodes))
	for _, code := range s.module.config.DefaultRoleCodes {
		if code = strings.TrimSpace(code); code != "" {
			codes[code] = struct{}{}
		}
	}
	groups := s.mapper.Map(claims).Groups
	for group := range s.module.config.GroupRoleMapping {
		for _, actual := range groups {
			if actual == group {
				codes[s.module.config.GroupRoleMapping[group]] = struct{}{}
			}
		}
	}
	if len(codes) == 0 {
		return nil, nil
	}
	roles, err := s.roles.ListAll(ctx)
	if err != nil {
		return nil, err
	}
	ids := make([]uint, 0, len(codes))
	for _, role := range roles {
		if _, ok := codes[role.Code]; ok {
			ids = append(ids, role.ID)
		}
	}
	return ids, nil
}

func (s *Service) validOrigin(origin string) string {
	origin = strings.TrimSpace(origin)
	for _, allowed := range s.module.config.AllowedOrigins {
		if oidc.ConstantTimeEqual(strings.TrimRight(origin, "/"), strings.TrimRight(allowed, "/")) {
			return allowed
		}
	}
	return ""
}

func safeRelativeRedirect(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", nil
	}
	if strings.ContainsAny(raw, "\r\n\\") || strings.HasPrefix(raw, "//") {
		return "", errors.New("sso: redirect must be a safe relative path")
	}
	parsed, err := url.Parse(raw)
	if err != nil || !strings.HasPrefix(parsed.Path, "/") || parsed.IsAbs() || parsed.Host != "" || parsed.Fragment != "" {
		return "", errors.New("sso: redirect must be a safe relative path")
	}
	return parsed.String(), nil
}

func errorRedirect(redirect, code, description string) string {
	switch code {
	case "access_denied", "invalid_request", "unauthorized_client", "unsupported_response_type", "invalid_scope", "server_error", "temporarily_unavailable", "interaction_required", "login_required", "account_selection_required", "consent_required":
		// RFC 6749 / OIDC authorization error values are pass-through.
	default:
		code = "server_error"
	}
	values := url.Values{"error": {code}}
	if description != "" {
		values.Set("error_description", description[:min(256, len(description))])
	}
	if redirect == "" {
		redirect = "/sso/callback"
	}
	return redirect + "?" + values.Encode()
}

func localUsername(raw, issuer, subject string) string {
	raw = strings.TrimSpace(raw)
	var b strings.Builder
	for _, r := range raw {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '.' || r == '-' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	value := strings.Trim(b.String(), "._-")
	if value == "" {
		value = "sso"
	}
	sum := sha256.Sum256([]byte(issuer + "\x00" + subject))
	suffix := hex.EncodeToString(sum[:])[:8]
	value = value[:min(24, len(value))] + "_" + suffix
	return value
}

func claimValue(extra map[string]any, name string, fallback any) any {
	if name != "" {
		if v, ok := extra[name]; ok {
			return v
		}
	}
	return fallback
}
func firstString(extra map[string]any, name string, fallbacks ...string) string {
	if v := claimValue(extra, name, nil); v != nil {
		if s, ok := v.(string); ok {
			return s
		}
	}
	for _, v := range fallbacks {
		if v != "" {
			return v
		}
	}
	return ""
}
func stringSlice(v any) []string {
	switch values := v.(type) {
	case []string:
		return append([]string(nil), values...)
	case []any:
		out := make([]string, 0, len(values))
		for _, value := range values {
			if s, ok := value.(string); ok {
				out = append(out, s)
			}
		}
		return out
	case string:
		return strings.Fields(values)
	default:
		return nil
	}
}
