package tokenx

import (
	"errors"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"kama/backend/pkg/errcode"
)

const (
	testSecret = "unit-test-secret"
	testIssuer = "aluka-test"
)

func newMgr[T any]() *Manager[T] {
	return NewManager[T](testSecret, testIssuer, 2*time.Hour, 168*time.Hour)
}

// runSuite 对同一套用例分别跑数值主键与字符串主键两种实例化，
// 保证泛型化后两种服务形态行为一致。
func runSuite[T comparable](t *testing.T, uid T) {
	t.Helper()
	m := newMgr[T]()

	access, refresh, expiresIn, err := m.SignPair(uid, "dev", []string{"developer", "viewer"})
	if err != nil {
		t.Fatalf("SignPair: %v", err)
	}
	if access == "" || refresh == "" {
		t.Fatal("令牌为空")
	}
	if expiresIn != int64((2 * time.Hour).Seconds()) {
		t.Errorf("expiresIn = %d，应为 access 有效期秒数", expiresIn)
	}
	if access == refresh {
		t.Error("access 与 refresh 内容相同，token_use 未区分")
	}

	c, err := m.Parse(access)
	if err != nil {
		t.Fatalf("Parse(access): %v", err)
	}
	if c.UserID != uid || c.Username != "dev" || len(c.Roles) != 2 || c.TokenUse != UseAccess {
		t.Errorf("claims 还原失真: %+v", c)
	}

	rc, err := m.ParseUse(refresh, UseRefresh)
	if err != nil {
		t.Fatalf("ParseUse(refresh): %v", err)
	}
	if rc.TokenUse != UseRefresh {
		t.Errorf("token_use = %q，应为 refresh", rc.TokenUse)
	}

	// refresh 令牌不得访问业务接口。
	if _, err := m.Parse(refresh); !isCode(err, "A0211") {
		t.Errorf("拒绝 refresh 的错误 = %v，应为 A0211", err)
	}

	// 过期 access 回 A0212（HTTP 400），前端据此静默刷新。
	expired := craft(t, testSecret, Claims[T]{
		UserID: uid, Username: "admin", TokenUse: UseAccess,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    testIssuer,
			IssuedAt:  jwt.NewNumericDate(time.Now().Add(-2 * time.Hour)),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(-time.Hour)),
		},
	})
	_, err = m.Parse(expired)
	if !isCode(err, "A0212") {
		t.Fatalf("过期 access 错误 = %v，应为 A0212", err)
	}
	var e *errcode.BizError
	if errors.As(err, &e) && e.Code.HTTP != 400 {
		t.Errorf("A0212 HTTP = %d，应为 400", e.Code.HTTP)
	}

	// 错误密钥 / issuer 不匹配的令牌一律拒绝。
	foreign := craft(t, "another-secret", Claims[T]{
		UserID: uid, TokenUse: UseAccess,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    testIssuer,
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	})
	if _, err := m.Parse(foreign); err == nil {
		t.Error("错误密钥签发的令牌应被拒绝")
	}
	otherIssuer := craft(t, testSecret, Claims[T]{
		UserID: uid, TokenUse: UseAccess,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    "someone-else",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	})
	if _, err := m.Parse(otherIssuer); err == nil {
		t.Error("issuer 不匹配的令牌应被拒绝")
	}

	// 非法与空令牌。
	if _, err := newMgr[T]().Parse("不是令牌"); err == nil {
		t.Error("非法令牌字符串应报错")
	}
	if _, err := newMgr[T]().Parse(""); !isCode(err, "A0200") {
		t.Errorf("空令牌错误 = %v，应为 A0200", err)
	}
}

func TestManagerWithUintID(t *testing.T)   { runSuite[uint](t, 7) }
func TestManagerWithStringID(t *testing.T) { runSuite[string](t, "0x18f3a2bc01") }

func TestInvalidOptions(t *testing.T) {
	if _, _, _, err := NewManager[uint](testSecret, "", time.Minute, time.Hour).SignPair(1, "dev", nil); err == nil {
		t.Error("issuer 为空时签发应报错")
	}
	if _, _, _, err := NewManager[uint](testSecret, testIssuer, 0, time.Hour).SignPair(1, "dev", nil); err == nil {
		t.Error("access TTL 为 0 时签发应报错")
	}
}

func isCode(err error, code string) bool {
	var e *errcode.BizError
	return errors.As(err, &e) && e.Code.Code == code
}

// craft 用指定密钥直接签发令牌，用于构造管理器自身产不出的异常令牌。
func craft[T any](t *testing.T, signingSecret string, claims Claims[T]) string {
	t.Helper()
	tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(signingSecret))
	if err != nil {
		t.Fatalf("craft token: %v", err)
	}
	return tok
}
