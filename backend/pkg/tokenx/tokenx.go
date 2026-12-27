// Package tokenx 签发与解析 JWT 双令牌（access + refresh）。
//
// UserID 的类型因服务而异（数值自增主键或字符串可排序 ID），故 Manager 与
// Claims 以泛型参数化：gw/bi 用 tokenx.Manager[uint]，license 签发端用 tokenx.Manager[string]。
package tokenx

import (
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"kama/backend/pkg/errcode"
)

// token_use 用于区分同密钥签发的两类令牌，refresh 不得访问业务接口。
const (
	UseAccess  = "access"
	UseRefresh = "refresh"
)

var (
	ErrTokenMissing = errcode.New(errcode.A0200)
	ErrTokenInvalid = errcode.New(errcode.A0211)
	// ErrAccessTokenExpired 对应 HTTP 400/A0212，前端据此静默刷新并重放请求。
	ErrAccessTokenExpired = errcode.New(errcode.A0212)
)

// Claims 不含 permissions：权限集合每次由 DB/缓存解析，避免令牌膨胀与过期不一致。
type Claims[T any] struct {
	UserID   T        `json:"uid"`
	Username string   `json:"username"`
	Roles    []string `json:"roles"`
	TokenUse string   `json:"token_use"`
	jwt.RegisteredClaims
}

type Manager[T any] struct {
	secret     []byte
	issuer     string
	accessTTL  time.Duration
	refreshTTL time.Duration
}

// NewManager 构造令牌管理器；T 与服务的主键类型一致，如 tokenx.NewManager[uint](...)。
func NewManager[T any](secret, issuer string, accessTTL, refreshTTL time.Duration) *Manager[T] {
	return &Manager[T]{
		secret:     []byte(secret),
		issuer:     issuer,
		accessTTL:  accessTTL,
		refreshTTL: refreshTTL,
	}
}

func (m *Manager[T]) AccessTTL() time.Duration { return m.accessTTL }

// SignPair 返回 access、refresh 以及 access 的有效期秒数（响应的 expiresIn）。
func (m *Manager[T]) SignPair(uid T, username string, roles []string) (access, refresh string, expiresIn int64, err error) {
	now := time.Now()
	if access, err = m.sign(uid, username, roles, UseAccess, now, m.accessTTL); err != nil {
		return "", "", 0, err
	}
	if refresh, err = m.sign(uid, username, roles, UseRefresh, now, m.refreshTTL); err != nil {
		return "", "", 0, err
	}
	return access, refresh, int64(m.accessTTL.Seconds()), nil
}

func (m *Manager[T]) sign(uid T, username string, roles []string, use string, now time.Time, ttl time.Duration) (string, error) {
	if ttl <= 0 {
		return "", fmt.Errorf("tokenx: %s 令牌有效期必须为正，当前 %v", use, ttl)
	}
	if m.issuer == "" {
		return "", errors.New("tokenx: issuer 不能为空")
	}
	claims := Claims[T]{
		UserID:   uid,
		Username: username,
		Roles:    roles,
		TokenUse: use,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    m.issuer,
			Subject:   username,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		},
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	s, err := tok.SignedString(m.secret)
	if err != nil {
		return "", fmt.Errorf("tokenx: 签发 %s 令牌失败: %w", use, err)
	}
	return s, nil
}

// Parse 解析并校验 access 令牌：签名、有效期、issuer、token_use。
func (m *Manager[T]) Parse(tokenStr string) (*Claims[T], error) {
	return m.ParseUse(tokenStr, UseAccess)
}

// ParseUse 按期望用途解析令牌，refresh 流程用 UseRefresh 调用。
func (m *Manager[T]) ParseUse(tokenStr, use string) (*Claims[T], error) {
	if tokenStr == "" {
		return nil, ErrTokenMissing
	}

	claims := &Claims[T]{}
	tok, err := jwt.ParseWithClaims(tokenStr, claims,
		func(t *jwt.Token) (any, error) { return m.secret, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(m.issuer),
		jwt.WithExpirationRequired(),
	)
	if err != nil {
		if errors.Is(err, jwt.ErrTokenExpired) {
			if use == UseAccess {
				return nil, ErrAccessTokenExpired
			}
			return nil, ErrTokenInvalid
		}
		return nil, ErrTokenInvalid
	}
	if !tok.Valid {
		return nil, ErrTokenInvalid
	}
	if claims.TokenUse != use {
		return nil, errcode.With(errcode.A0211,
			fmt.Sprintf("令牌类型不匹配：需要 %s", use), nil)
	}
	return claims, nil
}
