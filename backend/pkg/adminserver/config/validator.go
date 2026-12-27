package config

import (
	"fmt"
	"strings"
)

// knownWeakJWTSecrets 是仓库内公开过的默认/示例密钥。知密钥者可伪造任意用户 JWT，
// 生产模式（server.mode=release）下拒绝启动；debug/test 仅告警（见 Warnings）。
var knownWeakJWTSecrets = map[string]bool{
	"adminserver-default-secret-key-32b": true, // 框架 Default()
	"change-me-in-prod-please-32chars":   true, // bi 仓库 config.yaml 旧值
	"test-secret-please-change-32chars":  true, // apptest 示例值
}

// IsKnownWeakJWTSecret 判定密钥是否为已知公开默认值。
func IsKnownWeakJWTSecret(secret string) bool {
	return knownWeakJWTSecrets[strings.TrimSpace(secret)]
}

// Warnings 返回不阻断启动但必须让运维看见的配置风险（Build 时逐条 Warn）。
func (c *Config) Warnings() []string {
	var out []string
	if IsKnownWeakJWTSecret(c.Auth.JWTSecret) {
		out = append(out, "auth.jwtSecret 为已知公开默认值，仅限本地调试；生产请以环境变量 <PREFIX>_AUTH_JWT_SECRET 注入随机密钥并将 server.mode 设为 release")
	}
	if c.Database.SeedDemoUsers {
		out = append(out, "database.seedDemoUsers 已开启，演示账号为公开默认口令，生产环境请关闭")
	}
	if c.Cors.AllowAll {
		out = append(out, "cors.allowAll 已开启，任意站点可跨源调用接口，生产环境请收紧为 origins 白名单")
	}
	return out
}

// Validate 校验启动必需项；返回的 error 直接面向运维，需含修复动作。
func (c *Config) Validate() error {
	var missing []string

	driver := strings.ToLower(strings.TrimSpace(c.Database.Driver))
	switch driver {
	case "":
		// 引导模式（Bootstrap）：等待初始化向导配置数据库，driver/dsn 允许为空。
	case "sqlite", "mysql", "postgres", "sqlserver":
		c.Database.Driver = driver
	default:
		missing = append(missing, fmt.Sprintf("database.driver=%q 仅支持 sqlite|mysql|postgres|sqlserver（留空进入初始化引导）", c.Database.Driver))
	}
	if driver != "" && strings.TrimSpace(c.Database.DSN) == "" {
		missing = append(missing, "database.dsn 不能为空")
	}
	if c.Server.Port <= 0 || c.Server.Port > 65535 {
		missing = append(missing, fmt.Sprintf("server.port=%d 必须在 1-65535", c.Server.Port))
	}
	switch strings.ToLower(strings.TrimSpace(c.Server.Mode)) {
	case "debug", "release", "test":
	default:
		missing = append(missing, fmt.Sprintf("server.mode=%q 仅支持 debug|release|test", c.Server.Mode))
	}
	if len([]rune(c.Auth.JWTSecret)) < 16 {
		missing = append(missing, "auth.jwtSecret 长度至少 16 字符，请以环境变量 <PREFIX>_AUTH_JWT_SECRET 注入随机密钥")
	}
	if strings.EqualFold(strings.TrimSpace(c.Server.Mode), "release") && IsKnownWeakJWTSecret(c.Auth.JWTSecret) {
		missing = append(missing, "auth.jwtSecret 为已知公开默认值，生产模式（server.mode=release）拒绝启动；请以环境变量 <PREFIX>_AUTH_JWT_SECRET 注入随机密钥（本地调试可暂用 server.mode=debug）")
	}
	if c.Auth.AccessTTLMin <= 0 || c.Auth.RefreshTTLHour <= 0 {
		missing = append(missing, "auth.accessTTLMin / auth.refreshTTLHour 必须为正")
	}
	if c.Server.ReadTimeout <= 0 || c.Server.WriteTimeout <= 0 || c.Server.ShutdownTimeout <= 0 {
		missing = append(missing, "server.readTimeout / writeTimeout / shutdownTimeout 必须为正（秒）")
	}
	if c.Database.MaxIdle < 0 || c.Database.MaxOpen < 0 {
		missing = append(missing, "database.maxIdle / maxOpen 不能为负")
	}
	if c.Static.Enable && strings.TrimSpace(c.Static.Dir) == "" {
		missing = append(missing, "static.enable=true 时 static.dir 不能为空")
	}

	if len(missing) > 0 {
		return fmt.Errorf("%s", strings.Join(missing, "；"))
	}
	return nil
}
