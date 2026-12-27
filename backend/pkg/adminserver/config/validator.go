package config

import (
	"fmt"
	"strings"
)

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
		missing = append(missing, "auth.jwtSecret 长度至少 16 字符")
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
