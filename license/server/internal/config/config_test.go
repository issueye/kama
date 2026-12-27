package config

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
)

// TestLoadYAML_AutoGenerate 验证当配置目录和配置文件均不存在时，能自动创建目录并生成默认配置文件，成功加载而不报错。
func TestLoadYAML_AutoGenerate(t *testing.T) {
	tempDir := t.TempDir()
	// 构造多级不存在的目录路径
	missingConfigPath := filepath.Join(tempDir, "custom_configs", "config.yaml")

	// 确认初态下目录与文件均不存在
	if _, err := os.Stat(missingConfigPath); err == nil {
		t.Fatalf("初态下不应存在文件: %s", missingConfigPath)
	}

	cfg, err := LoadYAML(missingConfigPath)
	if err != nil {
		t.Fatalf("LoadYAML 失败，期望自动生成配置而不报错: %v", err)
	}
	if cfg == nil {
		t.Fatal("LoadYAML 返回的 cfg 为空")
	}

	// 验证文件在磁盘上确实已生成
	fi, err := os.Stat(missingConfigPath)
	if err != nil {
		t.Fatalf("未在磁盘上找到生成的配置文件: %v", err)
	}
	if fi.Size() == 0 {
		t.Fatal("生成的配置文件大小为 0")
	}

	// 验证生成的配置项内容与默认值一致
	if cfg.Server.Addr != "127.0.0.1:7800" {
		t.Errorf("Server.Addr = %q; 期望 127.0.0.1:7800", cfg.Server.Addr)
	}
	if cfg.Server.Mode != "release" {
		t.Errorf("Server.Mode = %q; 期望 release", cfg.Server.Mode)
	}
	if cfg.Data.DSN != "./data/license-admin.db" {
		t.Errorf("Data.DSN = %q; 期望 ./data/license-admin.db", cfg.Data.DSN)
	}
	if cfg.Keys.PrivatePath != "./keys/ed25519.key" {
		t.Errorf("Keys.PrivatePath = %q; 期望 ./keys/ed25519.key", cfg.Keys.PrivatePath)
	}
	if cfg.SSO.Enabled {
		t.Errorf("SSO.Enabled = %v; 期望默认关闭 false", cfg.SSO.Enabled)
	}
}

// TestLoadYAML_ExistingNotOverwritten 验证当配置文件已存在时，不会被默认内容覆盖。
func TestLoadYAML_ExistingNotOverwritten(t *testing.T) {
	tempDir := t.TempDir()
	configPath := filepath.Join(tempDir, "config.yaml")

	customYAML := `server:
  addr: 127.0.0.1:9999
  mode: debug
data:
  dsn: ./custom/my.db
`
	if err := os.WriteFile(configPath, []byte(customYAML), 0o644); err != nil {
		t.Fatalf("写入测试配置失败: %v", err)
	}

	cfg, err := LoadYAML(configPath)
	if err != nil {
		t.Fatalf("加载已有配置失败: %v", err)
	}

	if cfg.Server.Addr != "127.0.0.1:9999" {
		t.Errorf("已有配置被篡改: Server.Addr = %s", cfg.Server.Addr)
	}
	if cfg.Server.Mode != "debug" {
		t.Errorf("已有配置被篡改: Server.Mode = %s", cfg.Server.Mode)
	}
	if cfg.Data.DSN != "./custom/my.db" {
		t.Errorf("已有配置被篡改: Data.DSN = %s", cfg.Data.DSN)
	}
}

// TestGenerateIfMissing_Concurrent 验证并发调用 GenerateIfMissing 时安全互斥且不报错。
func TestGenerateIfMissing_Concurrent(t *testing.T) {
	tempDir := t.TempDir()
	configPath := filepath.Join(tempDir, "sub_dir", "config.yaml")

	const goroutines = 8
	var wg sync.WaitGroup
	errs := make(chan error, goroutines)

	for i := 0; i < goroutines; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := GenerateIfMissing(configPath)
			if err != nil {
				errs <- err
			}
		}()
	}

	wg.Wait()
	close(errs)

	for err := range errs {
		t.Errorf("并发生成配置发生错误: %v", err)
	}

	if _, err := os.Stat(configPath); err != nil {
		t.Fatalf("配置文件未正确生成: %v", err)
	}
}

// TestResolveConfigPath 验证路径解析规则。
func TestResolveConfigPath(t *testing.T) {
	// 空路径解析为 DefaultConfigPath
	if got := ResolveConfigPath(""); got != DefaultConfigPath {
		t.Errorf("ResolveConfigPath(\"\") = %q; 期望 %q", got, DefaultConfigPath)
	}

	// 自定义路径保持原样
	customPath := filepath.Join("foo", "bar.yaml")
	if got := ResolveConfigPath(customPath); got != customPath {
		t.Errorf("ResolveConfigPath(%q) = %q; 期望 %q", customPath, got, customPath)
	}
}

func TestValidateLoopback(t *testing.T) {
	cases := []struct {
		addr string
		ok   bool
	}{
		{"127.0.0.1:7800", true},
		{"[::1]:7800", true},
		{"localhost:7800", true},
		{"0.0.0.0:7800", false},
		{"192.168.1.10:7800", false},
		{":7800", false},
		{"7800", false},
	}
	for _, tc := range cases {
		cfg := Default()
		cfg.Server.Addr = tc.addr
		err := cfg.ValidateLoopback()
		if tc.ok && err != nil {
			t.Errorf("addr %q 应放行: %v", tc.addr, err)
		}
		if !tc.ok && err == nil {
			t.Errorf("addr %q 应拒绝", tc.addr)
		}
	}
	t.Setenv("LICENSE_ALLOW_NON_LOOPBACK", "1")
	cfg := Default()
	cfg.Server.Addr = "0.0.0.0:7800"
	if err := cfg.ValidateLoopback(); err != nil {
		t.Errorf("逃生阀开启时应放行: %v", err)
	}
}
