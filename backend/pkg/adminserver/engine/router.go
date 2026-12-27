package engine

import (
	"context"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/config"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
	"gorm.io/gorm"
)

var (
	// Version 版本标识（可在编译时通过 -ldflags 注入）
	Version   = "v1.0.0"
	startedAt = time.Now()
)

// GinMode 将配置中的字符串映射为 Gin 运行模式
func GinMode(mode string) string {
	switch strings.ToLower(mode) {
	case gin.ReleaseMode:
		return gin.ReleaseMode
	case gin.TestMode:
		return gin.TestMode
	default:
		return gin.DebugMode
	}
}

// HealthzHandler 探活健康检查
func HealthzHandler(db *gorm.DB, cfg *config.Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
		defer cancel()

		dbStatus := "up"
		if db == nil {
			dbStatus = "down"
		} else if sqlDB, err := db.DB(); err != nil {
			dbStatus = "down"
		} else if err := sqlDB.PingContext(ctx); err != nil {
			dbStatus = "down"
		}

		body := gin.H{
			"status":    "ok",
			"version":   Version,
			"driver":    cfg.Database.Driver,
			"db":        dbStatus,
			"uptimeSec": int64(time.Since(startedAt).Seconds()),
		}
		if dbStatus == "up" {
			c.JSON(http.StatusOK, body)
			return
		}

		body["status"] = "degraded"
		c.JSON(http.StatusServiceUnavailable, response.Body{
			Code:    errcode.B0100.Code,
			Message: errcode.B0100.Msg,
			Data:    body,
			TraceID: c.GetString(response.KeyRequestID),
		})
	}
}

// NotFoundHandler 处理未匹配路由，兼容外部目录与内嵌 SPA
func NotFoundHandler(cfg *config.Config, embedFS fs.FS) gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.Request.URL.Path
		if isProtocolPath(path) {
			response.Fail(c, errcode.A0400)
			return
		}
		if !strings.HasPrefix(path, "/api/") && path != "/api" && c.Request.Method == http.MethodGet {
			// 1. 优先尝试从本地磁盘目录加载
			if cfg.Static.Enable && cfg.Static.Dir != "" {
				if target, ok := resolveDiskStatic(cfg.Static.Dir, path); ok {
					c.File(target)
					return
				}
			}
			// 2. 其次尝试从内嵌 FS 加载
			if embedFS != nil && serveEmbeddedStatic(c, embedFS, path) {
				return
			}
		}
		response.Fail(c, errcode.A0400)
	}
}

func isProtocolPath(path string) bool {
	return strings.HasPrefix(path, "/configs/") || strings.HasPrefix(path, "/configfiles/") || path == "/services/config" || strings.HasPrefix(path, "/notifications/")
}

func resolveDiskStatic(dir, urlPath string) (string, bool) {
	root, err := filepath.Abs(dir)
	if err != nil {
		return "", false
	}

	requested := filepath.Clean(filepath.Join(root, filepath.FromSlash(strings.TrimPrefix(urlPath, "/"))))
	if requested != root && !strings.HasPrefix(requested, root+string(filepath.Separator)) {
		return "", false
	}
	if info, err := os.Stat(requested); err == nil && !info.IsDir() {
		return requested, true
	}

	index := filepath.Join(root, "index.html")
	if info, err := os.Stat(index); err == nil && !info.IsDir() {
		return index, true
	}
	return "", false
}

func serveEmbeddedStatic(c *gin.Context, embedFS fs.FS, urlPath string) bool {
	cleanPath := strings.TrimPrefix(filepath.ToSlash(urlPath), "/")
	if cleanPath == "" {
		cleanPath = "index.html"
	}

	// 尝试直接读取请求的文件
	if data, err := fs.ReadFile(embedFS, cleanPath); err == nil {
		ctype := mime.TypeByExtension(filepath.Ext(cleanPath))
		if ctype == "" {
			ctype = http.DetectContentType(data)
		}
		c.Data(http.StatusOK, ctype, data)
		return true
	}

	// SPA 回退 index.html
	if data, err := fs.ReadFile(embedFS, "index.html"); err == nil {
		c.Data(http.StatusOK, "text/html; charset=utf-8", data)
		return true
	}

	return false
}
