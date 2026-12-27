package config

import (
	"errors"
	"fmt"
	"os"
	"reflect"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

// 宿主业务配置段：框架只管自身六段（server/database/auth/cors/log/static），
// 业务侧的配置（如安全密钥、查询上限、地图令牌、资源目录）由宿主的结构体声明，
// 与框架共用同一份 config.yaml 与环境变量前缀。
//
// 结构体字段用 `yaml` 标签声明在文件中的键名，环境变量名默认由字段路径转大写下划线
// （security.datasourceKey → SECURITY_DATASOURCE_KEY，拼上前缀即 <PREFIX>_SECURITY_DATASOURCE_KEY）；
// 需要沿用既有名字时用 `env` 标签整名覆盖（如 `env:"TIANDITU_TOKEN"`）。

// LoadHost 把配置文件里属于宿主的业务配置段解析进 out（结构体指针），并应用同前缀的环境变量覆盖。
// 配置文件不存在等同「全部取结构体默认值」，与框架主配置一致。
func LoadHost(path, envPrefix string, out any) error {
	if out == nil {
		return nil
	}
	if path == "" {
		path = "configs/config.yaml"
	}

	if data, err := os.ReadFile(path); err == nil {
		if err := yaml.Unmarshal(data, out); err != nil {
			return fmt.Errorf("config: 解析宿主配置段 %s 失败: %w", path, err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("config: 读取宿主配置段 %s 失败: %w", path, err)
	}

	return ApplyHostEnv(envPrefix, out)
}

// ApplyHostEnv 按字段路径读取环境变量覆盖宿主配置：仅非空值生效，
// 类型不支持（结构体切片等复杂类型）时整段跳过，转换失败按未设置处理。
func ApplyHostEnv(envPrefix string, out any) error {
	if out == nil {
		return nil
	}
	if envPrefix == "" {
		envPrefix = "ADMIN"
	}
	prefix := strings.TrimSuffix(envPrefix, "_") + "_"

	value := reflect.ValueOf(out)
	if value.Kind() != reflect.Pointer {
		return errors.New("config: 宿主配置段必须是结构体指针")
	}
	if value.IsNil() {
		// 声明了类型但没给实例（nil 指针）等价于「没有宿主扩展」。
		return nil
	}
	return applyStructEnv(prefix, "", value.Elem())
}

func applyStructEnv(prefix, path string, value reflect.Value) error {
	if value.Kind() != reflect.Struct {
		return fmt.Errorf("config: 宿主配置段 %s 不是结构体", path)
	}

	typ := value.Type()
	for i := 0; i < typ.NumField(); i++ {
		field := typ.Field(i)
		if !field.IsExported() {
			continue
		}
		name := fieldName(field)
		if name == "-" {
			continue
		}
		if name == "" {
			continue
		}

		childPath := name
		if path != "" {
			childPath = path + "_" + name
		}

		fieldValue := value.Field(i)
		switch fieldValue.Kind() {
		case reflect.Struct:
			if err := applyStructEnv(prefix, childPath, fieldValue); err != nil {
				return err
			}
		case reflect.Pointer:
			if fieldValue.Type().Elem().Kind() != reflect.Struct {
				continue
			}
			if fieldValue.IsNil() {
				if !hasEnvPrefix(prefix, childPath) {
					continue
				}
				fieldValue.Set(reflect.New(fieldValue.Type().Elem()))
			}
			if err := applyStructEnv(prefix, childPath, fieldValue.Elem()); err != nil {
				return err
			}
		default:
			raw := os.Getenv(envName(prefix, field, childPath))
			if err := setFieldEnv(raw, fieldValue); err != nil {
				return fmt.Errorf("config: 环境变量 %s 取值失败: %w", envName(prefix, field, childPath), err)
			}
		}
	}
	return nil
}

// fieldName 返回字段在配置文件与环境变量路径中的名字：优先 yaml 标签，其次字段名转下划线。
func fieldName(field reflect.StructField) string {
	if tag := field.Tag.Get("yaml"); tag != "" {
		name := strings.Split(tag, ",")[0]
		if name != "" {
			return name
		}
	}
	return camelToSnake(field.Name)
}

// envName 计算最终环境变量名：env 标签整名覆盖（不含前缀）优先，否则前缀 + 大写下划线路径。
func envName(prefix string, field reflect.StructField, path string) string {
	if custom := strings.TrimSpace(field.Tag.Get("env")); custom != "" {
		return prefix + strings.TrimPrefix(strings.ToUpper(custom), prefix)
	}
	return prefix + strings.ToUpper(path)
}

// hasEnvPrefix 判断以该路径为前缀的环境变量是否存在（用于决定是否为指针字段分配结构体）。
func hasEnvPrefix(prefix, path string) bool {
	head := prefix + strings.ToUpper(path) + "_"
	upperPrefix := prefix + strings.ToUpper(path)
	for _, item := range os.Environ() {
		name, _, ok := strings.Cut(item, "=")
		if !ok {
			continue
		}
		if strings.HasPrefix(name, head) || name == upperPrefix {
			return true
		}
	}
	return false
}

func setFieldEnv(raw string, dst reflect.Value) error {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}

	switch dst.Kind() {
	case reflect.String:
		dst.SetString(raw)
	case reflect.Bool:
		parsed, err := strconv.ParseBool(raw)
		if err != nil {
			return err
		}
		dst.SetBool(parsed)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			return err
		}
		dst.SetInt(parsed)
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		parsed, err := strconv.ParseUint(raw, 10, 64)
		if err != nil {
			return err
		}
		dst.SetUint(parsed)
	case reflect.Float32, reflect.Float64:
		parsed, err := strconv.ParseFloat(raw, 64)
		if err != nil {
			return err
		}
		dst.SetFloat(parsed)
	case reflect.Slice:
		if dst.Type().Elem().Kind() != reflect.String {
			return nil
		}
		parts := strings.Split(raw, ",")
		out := make([]string, 0, len(parts))
		for _, part := range parts {
			if item := strings.TrimSpace(part); item != "" {
				out = append(out, item)
			}
		}
		dst.Set(reflect.ValueOf(out))
	}
	return nil
}

// camelToSnake 把 camelCase/PascalCase 字段名转成 UPPER_SNAKE 里的下划线形态。
// 连续大写按一个词处理（maxImageMB → MAX_IMAGE_MB）。
func camelToSnake(name string) string {
	runes := []rune(name)
	var b strings.Builder
	for i, r := range runes {
		if r >= 'A' && r <= 'Z' {
			prevLower := i > 0 && (runes[i-1] >= 'a' && runes[i-1] <= 'z')
			prevDigit := i > 0 && runes[i-1] >= '0' && runes[i-1] <= '9'
			nextLower := i+1 < len(runes) && runes[i+1] >= 'a' && runes[i+1] <= 'z'
			prevUpper := i > 0 && runes[i-1] >= 'A' && runes[i-1] <= 'Z'
			if i > 0 && (prevLower || prevDigit || (prevUpper && nextLower)) {
				b.WriteByte('_')
			}
		}
		b.WriteRune(r)
	}
	return b.String()
}
