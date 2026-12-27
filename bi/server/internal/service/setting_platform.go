// Package service 承载业务规则与事务边界（DOC-02 §2.1）。
//
// 本文件是平台设置域：sys_setting 的读写统一走框架内置 setting 模块的仓储，
// BI 只在此维护「内置默认值 + 数据库覆盖」的合并视图，不再自建设置仓储。
package service

import (
	"context"
	"strings"

	"kama/backend/pkg/adminserver/model/entity"
)

// SettingStore 是平台域需要的设置读写窄接口，由框架 builtin/setting 的 *Repository 实现。
// 只声明用到的三个方法：域之间靠窄接口耦合，不拖整个仓储。
type SettingStore interface {
	GetAll(ctx context.Context, category string) ([]entity.SysSetting, error)
	GetByKey(ctx context.Context, key string) (*entity.SysSetting, error)
	SaveMap(ctx context.Context, kvs map[string]string) error
}

// platformDefaults 平台设置的内置默认值（键 → 值）。
// 数据库里的同键行优先；未落库的键取这里的值，保证设置页与投放页首次打开即有可用值。
func platformDefaults() map[string]string {
	return map[string]string{
		"map.tianditu.token":           "8a1e2f759600e236a2222272e023b477",
		"map.tianditu.defaultLayer":    "vec",
		"map.tianditu.defaultFilter":   "dark-tech",
		"map.tianditu.defaultCenter":   "",
		"map.tianditu.defaultLocation": "china",
		"general.title":                "BI 大屏系统",
		"general.copyright":            "",
		"screen.defaultWidth":          "1920",
		"screen.defaultHeight":         "1080",
		"screen.defaultBgColor":        "#0b1a33",
		"screen.defaultFitMode":        "scale",
	}
}

// PlatformSettings 负责平台设置的读取视图：内置默认值 + 数据库覆盖。
type PlatformSettings struct {
	store SettingStore
}

// NewPlatformSettings 由模块装配注入框架的设置仓储。
func NewPlatformSettings(store SettingStore) *PlatformSettings {
	return &PlatformSettings{store: store}
}

// All 返回合并后的全量平台设置，供平台设置页填充表单。
func (s *PlatformSettings) All(ctx context.Context) (map[string]string, error) {
	out := platformDefaults()

	rows, err := s.store.GetAll(ctx, "")
	if err != nil {
		return nil, unexpected(err)
	}
	for _, row := range rows {
		key := strings.TrimSpace(row.Key)
		// 白名单合并：只接受已声明的平台键。license.* 等敏感键与未知键不下发，
		// 避免任意登录账号经平台设置读到授权原文/验签公钥。
		if _, declared := out[key]; !declared {
			continue
		}
		out[key] = row.Value
	}
	return out, nil
}

// Public 只回 general.* 键：登录前（登录页/投放页）可读的站点信息，其余键不下发。
func (s *PlatformSettings) Public(ctx context.Context) (map[string]string, error) {
	merged, err := s.All(ctx)
	if err != nil {
		return nil, err
	}

	out := make(map[string]string)
	for key, value := range merged {
		if strings.HasPrefix(key, "general.") {
			out[key] = value
		}
	}
	return out, nil
}
