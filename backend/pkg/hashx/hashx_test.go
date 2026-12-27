package hashx

import (
	"errors"
	"strings"
	"testing"
)

func TestHashAndMatch(t *testing.T) {
	hash, err := Hash("Admin@123")
	if err != nil {
		t.Fatalf("Hash: %v", err)
	}
	if hash == "Admin@123" || !strings.HasPrefix(hash, "$2") {
		t.Errorf("Hash 结果不是 bcrypt 摘要: %q", hash)
	}
	if err := Match(hash, "Admin@123"); err != nil {
		t.Errorf("正确口令匹配失败: %v", err)
	}
	if err := Match(hash, "wrong"); !errors.Is(err, ErrMismatchedPassword) {
		t.Errorf("错误口令应返回 ErrMismatchedPassword，实际 %v", err)
	}
}

func TestHashIsSalted(t *testing.T) {
	h1, _ := Hash("same")
	h2, _ := Hash("same")
	if h1 == h2 {
		t.Error("同一口令两次摘要相同，未加盐")
	}
}

func TestEmptyInputs(t *testing.T) {
	if _, err := Hash(""); err == nil {
		t.Error("空口令不应被散列")
	}
	if err := Match("", "x"); !errors.Is(err, ErrInvalidHash) {
		t.Errorf("空摘要应返回 ErrInvalidHash，实际 %v", err)
	}
	if err := Match("$2a$10$broken", "x"); !errors.Is(err, ErrInvalidHash) {
		t.Errorf("损坏摘要应返回 ErrInvalidHash，实际 %v", err)
	}
}
