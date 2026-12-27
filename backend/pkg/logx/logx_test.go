package logx

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"
)

func TestSetupJSONAndLevel(t *testing.T) {
	var buf bytes.Buffer
	l := slog.New(slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: parseLevel("warn")}))
	SetDefault(l)
	defer SetDefault(nil)

	L().Info("应被过滤")
	L().Warn("应被保留", "k", "v")

	out := buf.String()
	if strings.Contains(out, "应被过滤") {
		t.Errorf("info 级别未被 warn 过滤: %s", out)
	}
	if !strings.Contains(out, "应被保留") {
		t.Fatalf("warn 记录缺失: %s", out)
	}
	var rec map[string]any
	if err := json.Unmarshal([]byte(strings.TrimSpace(out)), &rec); err != nil {
		t.Fatalf("输出不是合法 JSON: %v / %s", err, out)
	}
}

func TestParseLevel(t *testing.T) {
	cases := map[string]slog.Level{
		"debug":   slog.LevelDebug,
		"DEBUG":   slog.LevelDebug,
		"warn":    slog.LevelWarn,
		"warning": slog.LevelWarn,
		"error":   slog.LevelError,
		"":        slog.LevelInfo,
		"info":    slog.LevelInfo,
		"其他":      slog.LevelInfo,
	}
	for in, want := range cases {
		if got := parseLevel(in); got != want {
			t.Errorf("parseLevel(%q) = %v，应为 %v", in, got, want)
		}
	}
}

func TestLFallsBackToSlogDefault(t *testing.T) {
	SetDefault(nil)
	if L() != slog.Default() {
		t.Error("未初始化时 L() 应回退 slog.Default()")
	}
}
