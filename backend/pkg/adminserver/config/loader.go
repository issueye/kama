package config

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

// Load 读取 yaml 配置，叠加数据库覆盖文件与环境变量，最后校验。
func Load(path string, envPrefix string) (*Config, error) {
	cfg := Default()

	if path == "" {
		path = "configs/config.yaml"
	}
	cfg.EnsurePaths(path)

	if data, err := os.ReadFile(path); err == nil {
		if err := yaml.Unmarshal(data, cfg); err != nil {
			return nil, fmt.Errorf("config: 解析配置文件 %s 失败: %w", path, err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("config: 读取配置文件 %s 失败: %w", path, err)
	}

	if err := cfg.ApplyOverlay(); err != nil {
		return nil, err
	}
	cfg.ApplyEnv(envPrefix)
	if err := cfg.Validate(); err != nil {
		return nil, fmt.Errorf("config: 配置校验失败: %w", err)
	}
	return cfg, nil
}

// LoadWithExtension 在加载框架配置后，继续把同一份 YAML 与环境变量应用到宿主扩展。
// 扩展由宿主声明，因而框架不感知业务配置字段；加载顺序与框架配置保持一致。
func LoadWithExtension(path, envPrefix string, extension any) (*Config, error) {
	cfg, err := Load(path, envPrefix)
	if err != nil {
		return nil, err
	}
	if err := LoadHost(path, envPrefix, extension); err != nil {
		return nil, err
	}
	return cfg, nil
}

// ApplyOverlay 合并初始化向导写出的数据库覆盖文件（主配置 → 覆盖文件 → 环境变量）。
func (c *Config) ApplyOverlay() error {
	if c.OverlayPath == "" {
		return nil
	}
	raw, err := os.ReadFile(c.OverlayPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("config: 读取数据库覆盖配置 %s 失败: %w", c.OverlayPath, err)
	}
	var ov struct {
		Driver  string `yaml:"driver"`
		DSN     string `yaml:"dsn"`
		Display string `yaml:"display"`
	}
	if err := yaml.Unmarshal(raw, &ov); err != nil {
		return fmt.Errorf("config: 解析数据库覆盖配置 %s 失败: %w", c.OverlayPath, err)
	}
	if ov.Driver != "" {
		c.Database.Driver = ov.Driver
	}
	if ov.DSN != "" {
		c.Database.DSN = ov.DSN
	}
	c.Database.Display = ov.Display
	return nil
}

// SaveDbOverlay 把初始化向导确认的数据库配置写入覆盖文件（0600，供下次启动合并）。
func (c *Config) SaveDbOverlay(driver, dsn, display string) error {
	if c.OverlayPath == "" {
		return errors.New("config: 未配置数据库覆盖文件路径，无法保存数据库配置")
	}
	raw, err := yaml.Marshal(map[string]string{
		"driver":  driver,
		"dsn":     dsn,
		"display": display,
	})
	if err != nil {
		return fmt.Errorf("config: 序列化数据库覆盖配置失败: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(c.OverlayPath), 0o750); err != nil {
		return fmt.Errorf("config: 创建配置目录失败: %w", err)
	}
	if err := os.WriteFile(c.OverlayPath, raw, 0o600); err != nil {
		return fmt.Errorf("config: 写入数据库覆盖配置失败: %w", err)
	}
	c.Database.Driver = driver
	c.Database.DSN = dsn
	c.Database.Display = display
	return nil
}

// ApplyEnv 读取以前缀命名的环境变量覆盖已有配置。
func (c *Config) ApplyEnv(prefix string) {
	if prefix == "" {
		prefix = "ADMIN"
	}
	prefix = strings.TrimSuffix(prefix, "_") + "_"

	setIntEnv(os.Getenv(prefix+"SERVER_PORT"), &c.Server.Port)
	setStrEnv(os.Getenv(prefix+"SERVER_HOST"), &c.Server.Host)
	setStrEnv(os.Getenv(prefix+"SERVER_MODE"), &c.Server.Mode)
	setBoolEnv(os.Getenv(prefix+"SERVER_AUTO_RESTART"), &c.Server.AutoRestart)

	setStrEnv(os.Getenv(prefix+"DATABASE_DRIVER"), &c.Database.Driver)
	setStrEnv(os.Getenv(prefix+"DATABASE_DSN"), &c.Database.DSN)
	setBoolEnv(os.Getenv(prefix+"DATABASE_AUTO_MIGRATE"), &c.Database.AutoMigrate)
	setBoolEnv(os.Getenv(prefix+"DATABASE_SEED"), &c.Database.Seed)
	setBoolEnv(os.Getenv(prefix+"DATABASE_SEED_DEMO_USERS"), &c.Database.SeedDemoUsers)

	setStrEnv(os.Getenv(prefix+"AUTH_JWT_SECRET"), &c.Auth.JWTSecret)
	setStrEnv(os.Getenv(prefix+"AUTH_ISSUER"), &c.Auth.Issuer)
	setIntEnv(os.Getenv(prefix+"AUTH_ACCESS_TTL_MIN"), &c.Auth.AccessTTLMin)
	setIntEnv(os.Getenv(prefix+"AUTH_REFRESH_TTL_HOUR"), &c.Auth.RefreshTTLHour)

	setStrEnv(os.Getenv(prefix+"LOG_LEVEL"), &c.Log.Level)
	setStrEnv(os.Getenv(prefix+"LOG_FORMAT"), &c.Log.Format)

	setBoolEnv(os.Getenv(prefix+"CORS_ALLOW_ALL"), &c.Cors.AllowAll)
	if v := strings.TrimSpace(os.Getenv(prefix + "CORS_ORIGINS")); v != "" {
		c.Cors.Origins = splitCSV(v)
	}
	if v := strings.TrimSpace(os.Getenv(prefix + "SERVER_ALLOWED_HOSTS")); v != "" {
		c.Server.AllowedHosts = splitCSV(v)
	}

	setBoolEnv(os.Getenv(prefix+"STATIC_ENABLE"), &c.Static.Enable)
	setStrEnv(os.Getenv(prefix+"STATIC_DIR"), &c.Static.Dir)
}

func setStrEnv(v string, dst *string) {
	if v = strings.TrimSpace(v); v != "" {
		*dst = v
	}
}

func setIntEnv(v string, dst *int) {
	if v = strings.TrimSpace(v); v == "" {
		return
	}
	if n, err := strconv.Atoi(v); err == nil {
		*dst = n
	}
}

func setBoolEnv(v string, dst *bool) {
	if v = strings.TrimSpace(v); v == "" {
		return
	}
	if b, err := strconv.ParseBool(v); err == nil {
		*dst = b
	}
}

// splitCSV 解析逗号分隔的环境变量列表（去空白、去空项）。
func splitCSV(v string) []string {
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}
