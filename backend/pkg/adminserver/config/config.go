package config

import (
	"fmt"
	"path/filepath"
	"strings"
)

const (
	// DbOverlayName 是初始化向导写出的数据库覆盖文件名（与主配置同目录）。
	DbOverlayName = "db.generated.yaml"
)

// Config 定义服务全量配置模型
type Config struct {
	Server   Server   `yaml:"server"`
	Database Database `yaml:"database"`
	Auth     Auth     `yaml:"auth"`
	Cors     Cors     `yaml:"cors"`
	Log      Log      `yaml:"log"`
	Static   Static   `yaml:"static"`

	// 运行期路径（Load/EnsurePaths 注入，不参与序列化）
	Path        string `yaml:"-"`
	OverlayPath string `yaml:"-"`
}

type Server struct {
	Host            string `yaml:"host"`
	Port            int    `yaml:"port"`
	Mode            string `yaml:"mode"`
	ReadTimeout     int    `yaml:"readTimeout"`
	WriteTimeout    int    `yaml:"writeTimeout"`
	ShutdownTimeout int    `yaml:"shutdownTimeout"`
	// AutoRestart：初始化向导保存数据库配置后是否自动重启服务使其生效（默认 true）。
	AutoRestart bool `yaml:"autoRestart"`
	// AllowedHosts 非空时启用 Host 白名单校验（防 DNS rebinding），按主机名比对、忽略端口。
	// 对外服务经反代时 Host 多变，默认空=不校验；仅回环服务（如签发台）应显式配置。
	AllowedHosts []string `yaml:"allowedHosts"`
}

type Database struct {
	Driver         string `yaml:"driver"`
	DSN            string `yaml:"dsn"`
	Display        string `yaml:"display"` // 脱敏展示串（覆盖文件回读，不参与连接）
	MaxIdle        int    `yaml:"maxIdle"`
	MaxOpen        int    `yaml:"maxOpen"`
	MaxLifetimeMin int    `yaml:"maxLifetimeMin"`
	LogLevel       string `yaml:"logLevel"`
	AutoMigrate    bool   `yaml:"autoMigrate"`
	Seed           bool   `yaml:"seed"`
	SeedDemoUsers  bool   `yaml:"seedDemoUsers"`
}

type Auth struct {
	JWTSecret      string `yaml:"jwtSecret"`
	Issuer         string `yaml:"issuer"`
	AccessTTLMin   int    `yaml:"accessTTLMin"`
	RefreshTTLHour int    `yaml:"refreshTTLHour"`
}

type Cors struct {
	AllowAll bool     `yaml:"allowAll"`
	Origins  []string `yaml:"origins"`
}

type Log struct {
	Level  string `yaml:"level"`
	Format string `yaml:"format"`
}

type Static struct {
	Enable bool   `yaml:"enable"`
	Dir    string `yaml:"dir"`
}

// Default 返回开箱即用的默认配置。
// database.driver 缺省为空 → 引导模式（Bootstrap）：等待初始化向导配置数据库。
func Default() *Config {
	return &Config{
		Server: Server{
			Host: "0.0.0.0", Port: 7800, Mode: "debug",
			ReadTimeout: 15, WriteTimeout: 30, ShutdownTimeout: 10,
			AutoRestart: true,
		},
		Database: Database{
			Driver: "", DSN: "",
			MaxIdle: 5, MaxOpen: 20, MaxLifetimeMin: 60,
			LogLevel: "warn", AutoMigrate: true, Seed: true, SeedDemoUsers: false,
		},
		Auth:   Auth{JWTSecret: "adminserver-default-secret-key-32b", Issuer: "adminserver", AccessTTLMin: 120, RefreshTTLHour: 168},
		Cors:   Cors{AllowAll: false, Origins: []string{"http://127.0.0.1:5181", "http://127.0.0.1:4181", "http://127.0.0.1:5189", "http://localhost:5173", "http://localhost:5174", "http://localhost:5175"}},
		Log:    Log{Level: "info", Format: "text"},
		Static: Static{Enable: false, Dir: "../web/dist"},
	}
}

// EnsurePaths 设置配置文件路径与数据库覆盖文件路径（幂等）。
func (c *Config) EnsurePaths(path string) {
	if c.Path == "" {
		if path == "" {
			path = "configs/config.yaml"
		}
		c.Path = path
	}
	if c.OverlayPath == "" {
		c.OverlayPath = filepath.Join(filepath.Dir(c.Path), DbOverlayName)
	}
}

// Bootstrap 报告是否处于"引导模式"：主配置未指定数据库驱动，
// 服务以进程内 SQLite 启动，等待初始化向导配置真实数据库。
func (c *Config) Bootstrap() bool {
	return strings.TrimSpace(c.Database.Driver) == ""
}

// Addr 返回 HTTP 监听地址
func (c *Config) Addr() string {
	return fmt.Sprintf("%s:%d", c.Server.Host, c.Server.Port)
}

// IsSQLite 表示元数据库是否为 SQLite：影响连接池上限与 PrepareStmt 开关。
// 引导模式使用进程内 SQLite，同样按 SQLite 处理。
func (c *Config) IsSQLite() bool {
	return c.Bootstrap() || strings.ToLower(strings.TrimSpace(c.Database.Driver)) == "sqlite"
}
