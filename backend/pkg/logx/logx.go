// Package logx 提供基于 log/slog 的全局日志初始化。
package logx

import (
	"log/slog"
	"os"
	"strings"
	"sync"
)

var (
	mu     sync.RWMutex
	global *slog.Logger
)

// Setup 按 level(debug|info|warn|error) 与 format(json|text) 构建全局 logger 并返回它。
func Setup(level, format string) *slog.Logger {
	opts := &slog.HandlerOptions{Level: parseLevel(level)}

	var h slog.Handler
	if strings.EqualFold(strings.TrimSpace(format), "text") {
		h = slog.NewTextHandler(os.Stdout, opts)
	} else {
		h = slog.NewJSONHandler(os.Stdout, opts)
	}

	l := slog.New(h)
	SetDefault(l)
	return l
}

// SetDefault 替换包级 logger，供测试与启动阶段注入。
func SetDefault(l *slog.Logger) {
	mu.Lock()
	defer mu.Unlock()
	global = l
}

// L 返回当前全局 logger；未初始化时回退到 slog.Default()，保证任何调用点都可用。
func L() *slog.Logger {
	mu.RLock()
	l := global
	mu.RUnlock()
	if l != nil {
		return l
	}
	return slog.Default()
}

func parseLevel(level string) slog.Level {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "debug":
		return slog.LevelDebug
	case "warn", "warning":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}
