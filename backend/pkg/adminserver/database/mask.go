package database

import (
	"net/url"
	"regexp"
	"strings"
)

var (
	mysqlPasswordRe    = regexp.MustCompile(`(:)[^@:]+(@tcp\()`)
	postgresPasswordRe = regexp.MustCompile(`(?i)(password=)[^\s]+`)
)

// MaskDSN 统一对不同驱动的 DSN 中包含的敏感密码进行脱敏，替换为 ******
func MaskDSN(driver, dsn string) string {
	d := strings.ToLower(strings.TrimSpace(driver))
	switch d {
	case "sqlite":
		return dsn
	case "mysql":
		return mysqlPasswordRe.ReplaceAllString(dsn, "${1}******${2}")
	case "postgres":
		return postgresPasswordRe.ReplaceAllString(dsn, "${1}******")
	case "sqlserver":
		re := regexp.MustCompile(`(?i)(sqlserver://[^:]+:)[^@]+(@)`)
		return re.ReplaceAllString(dsn, "${1}******${2}")
	default:
		return dsn
	}
}

// DisplayFromDSN 根据驱动和 DSN 生成简要的可视化展示串
func DisplayFromDSN(driver, dsn string) string {
	d := strings.ToLower(strings.TrimSpace(driver))
	switch d {
	case "sqlite":
		return "SQLite · " + strings.TrimSpace(dsn)
	case "mysql":
		// mysql dsn: user:pass@tcp(host:port)/dbname?params
		if idx := strings.Index(dsn, "@tcp("); idx != -1 {
			after := dsn[idx+len("@tcp("):]
			if endHost := strings.Index(after, ")/"); endHost != -1 {
				host := after[:endHost]
				rest := after[endHost+2:]
				dbName := rest
				if qIdx := strings.Index(rest, "?"); qIdx != -1 {
					dbName = rest[:qIdx]
				}
				return "MYSQL · " + host + "/" + dbName
			}
		}
		return "MYSQL · " + MaskDSN(driver, dsn)
	case "postgres":
		// host=... port=... dbname=...
		var host, port, db string
		parts := strings.Fields(dsn)
		for _, part := range parts {
			kv := strings.SplitN(part, "=", 2)
			if len(kv) == 2 {
				switch strings.ToLower(kv[0]) {
				case "host":
					host = kv[1]
				case "port":
					port = kv[1]
				case "dbname":
					db = kv[1]
				}
			}
		}
		if port == "" {
			port = "5432"
		}
		if host != "" && db != "" {
			return "POSTGRES · " + host + ":" + port + "/" + db
		}
		return "POSTGRES · " + MaskDSN(driver, dsn)
	case "sqlserver":
		if u, err := url.Parse(dsn); err == nil {
			db := u.Query().Get("database")
			return "SQLSERVER · " + u.Host + "/" + db
		}
		return "SQLSERVER · " + MaskDSN(driver, dsn)
	default:
		return driver
	}
}
