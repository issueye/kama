// web.go：`license web` 子命令——基于 adminserver 微内核启动可视化授权管理台。
//
// 默认仅监听 127.0.0.1；签发台私钥不对外暴露。通用能力（setup/auth/rbac/preference/
// setting/audit/sso）由框架内置模块提供，授权域以 internal/modules/license 插件接入。
//
// 配置桥接：ls 的 yaml 用 `server.addr` / `data.dsn`，框架用 `server.host/port` /
// `database.driver/dsn`；这里把 ls 解析结果以 `LICENSE_*` 环境变量注入框架配置（框架 env 优先级最高）。
package main

import (
	"flag"
	"fmt"
	"net"
	"os"
	"strconv"
	"strings"

	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/builtin/sso"
	lsconfig "license/internal/config"
	licmod "license/internal/modules/license"
	"license/internal/static"
)

func runWeb(args []string) error {
	fs := flag.NewFlagSet("web", flag.ContinueOnError)
	fs.Usage = func() {
		fmt.Fprintln(os.Stderr, "用法: license web [--config configs/config.yaml] [--addr 127.0.0.1:7800] [--data ./data/license-admin.db] [--key ./keys/ed25519.key] [--pub ./keys/ed25519.pub]")
	}
	configPath := fs.String("config", lsconfig.DefaultConfigPath, "typed YAML 配置文件")
	addr := fs.String("addr", "", "监听地址（默认 127.0.0.1:7800）")
	dataPath := fs.String("data", "", "元数据 SQLite 文件路径")
	keyPath := fs.String("key", "", "Ed25519 私钥文件")
	pubPath := fs.String("pub", "", "Ed25519 公钥文件")
	if err := fs.Parse(args); err != nil {
		return err
	}

	cfg, err := lsconfig.LoadYAML(*configPath)
	if err != nil {
		return err
	}
	cfg.ApplyFlags(*addr, *dataPath, *keyPath, *pubPath)
	if err := cfg.ValidateLoopback(); err != nil {
		return err
	}
	if os.Getenv("LICENSE_ALLOW_NON_LOOPBACK") == "1" {
		fmt.Fprintln(os.Stderr, "警告: LICENSE_ALLOW_NON_LOOPBACK=1，签发台将监听非回环地址，请确认网络受控")
	}

	// 把 ls 配置映射为框架配置（env 优先级最高，覆盖框架对同一 yaml 的默认解析）。
	host, port := splitAddr(cfg.Server.Addr)
	setEnv("LICENSE_SERVER_HOST", host)
	setEnv("LICENSE_SERVER_PORT", strconv.Itoa(port))
	setEnv("LICENSE_DATABASE_DRIVER", "sqlite")
	setEnv("LICENSE_DATABASE_DSN", cfg.Data.DSN)
	if s := strings.TrimSpace(cfg.Auth.JWTSecret); s != "" {
		setEnv("LICENSE_AUTH_JWT_SECRET", s)
	}
	// 桥接 mode/CORS/Host 白名单：此前未桥接，仓库 yaml 启动时框架实际为 debug + CORS 全开。
	setEnv("LICENSE_SERVER_MODE", cfg.Server.Mode)
	setEnv("LICENSE_CORS_ALLOW_ALL", "false")
	setEnv("LICENSE_CORS_ORIGINS", "http://127.0.0.1:5189,http://localhost:5189")
	setEnv("LICENSE_SERVER_ALLOWED_HOSTS", "127.0.0.1,localhost,::1")

	app := adminserver.New(adminserver.Options{
		AppName:      "license",
		EnvPrefix:    "LICENSE_",
		DefaultTitle: "授权管理系统",
		ConfigPath:   *configPath,
		EmbedStatic:  static.DistFS(),
	})
	app.RegisterModule(sso.NewModule(cfg.SSOConfig()))
	app.RegisterModule(licmod.NewModule(cfg))
	return app.Run()
}

// splitAddr 把 "host:port" 拆为 host 与 port；非法时回落回环默认。
func splitAddr(addr string) (string, int) {
	host, portStr, err := net.SplitHostPort(strings.TrimSpace(addr))
	if err != nil {
		return "127.0.0.1", 7800
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port <= 0 {
		port = 7800
	}
	if strings.TrimSpace(host) == "" {
		host = "127.0.0.1"
	}
	return host, port
}

func setEnv(key, value string) {
	if strings.TrimSpace(value) != "" {
		_ = os.Setenv(key, value)
	}
}
