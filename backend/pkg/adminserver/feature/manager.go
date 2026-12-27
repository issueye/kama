package feature

import (
	"context"
	"strconv"
	"strings"
	"sync"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 常见框架级功能开关键定义
const (
	KeyAuditEnabled         = "feature.audit_enabled"
	KeyAllowSelfPassword    = "feature.allow_self_password"
	KeyStrictPasswordPolicy = "feature.strict_password_policy"
	KeyEnableTabs           = "feature.enable_tabs"

	// 基础站点配置键常量
	KeySiteName        = "site.name"
	KeySiteBaseURL     = "site.base_url"
	KeySiteDescription = "site.description"
	KeySiteContact     = "site.contact"
	KeySiteDocURL      = "site.doc_url"
)

// 预设默认种子数据
var defaultSettings = []entity.SysSetting{
	{
		Key:         KeyAuditEnabled,
		Value:       "true",
		Type:        entity.SettingTypeBool,
		Category:    entity.SettingCatFeature,
		Description: "控制写操作是否落审计库",
		IsSystem:    true,
	},
	{
		Key:         KeyAllowSelfPassword,
		Value:       "true",
		Type:        entity.SettingTypeBool,
		Category:    entity.SettingCatSecurity,
		Description: "控制是否允许用户自助修改密码",
		IsSystem:    true,
	},
	{
		Key:         KeyStrictPasswordPolicy,
		Value:       "false",
		Type:        entity.SettingTypeBool,
		Category:    entity.SettingCatSecurity,
		Description: "控制密码是否强制要求包含大小写/数字/特殊字符",
		IsSystem:    true,
	},
	{
		Key:         KeyEnableTabs,
		Value:       "true",
		Type:        entity.SettingTypeBool,
		Category:    entity.SettingCatUI,
		Description: "控制是否默认开启多标签页",
		IsSystem:    true,
	},
	{
		Key:         KeySiteName,
		Value:       "AdminServer",
		Type:        entity.SettingTypeString,
		Category:    entity.SettingCatGeneral,
		Description: "站点名称",
		IsSystem:    false,
	},
	{
		Key:         KeySiteBaseURL,
		Value:       "",
		Type:        entity.SettingTypeString,
		Category:    entity.SettingCatGeneral,
		Description: "对外服务基准地址",
		IsSystem:    false,
	},
	{
		Key:         KeySiteDescription,
		Value:       "基于微内核架构的企业级管理后台",
		Type:        entity.SettingTypeString,
		Category:    entity.SettingCatGeneral,
		Description: "系统描述",
		IsSystem:    false,
	},
	{
		Key:         KeySiteContact,
		Value:       "admin@example.com",
		Type:        entity.SettingTypeString,
		Category:    entity.SettingCatGeneral,
		Description: "维护支持联系方式",
		IsSystem:    false,
	},
	{
		Key:         KeySiteDocURL,
		Value:       "https://docs.example.com",
		Type:        entity.SettingTypeString,
		Category:    entity.SettingCatGeneral,
		Description: "接入或帮助文档地址",
		IsSystem:    false,
	},
}

// Manager 是动态参数与特性开关管理器。
// 内部使用读写锁 (sync.RWMutex) 维持内存热缓存，提供纳秒级读性能与零 DB 查询开销的 IsEnabled 判断。
type Manager struct {
	db    *gorm.DB
	mu    sync.RWMutex
	cache map[string]string
}

// NewManager 构造特性管理器。若 db 非空，会自动初始化缓存 map。
func NewManager(db *gorm.DB) *Manager {
	return &Manager{
		db:    db,
		cache: make(map[string]string),
	}
}

// LoadAll 从数据库加载全部生效参数至内存缓存中
func (m *Manager) LoadAll(ctx context.Context) error {
	if m.db == nil {
		return nil
	}
	var list []entity.SysSetting
	if err := m.db.WithContext(ctx).Find(&list).Error; err != nil {
		return repository.Wrap(err)
	}

	newCache := make(map[string]string, len(list))
	for _, item := range list {
		newCache[item.Key] = item.Value
	}

	m.mu.Lock()
	m.cache = newCache
	m.mu.Unlock()

	return nil
}

// Reload 重新加载缓存
func (m *Manager) Reload(ctx context.Context) error {
	return m.LoadAll(ctx)
}

// normalizeFeatureKey 规范化特性键，支持 "audit_enabled" 与 "feature.audit_enabled" 双向快速解析
func normalizeFeatureKey(name string) (exact string, alt string) {
	exact = name
	if strings.HasPrefix(name, "feature.") {
		alt = strings.TrimPrefix(name, "feature.")
	} else {
		alt = "feature." + name
	}
	return
}

// IsEnabled 纳秒级只读判断指定特性是否开启。
// 兼容 "feature.audit_enabled" 或 "audit_enabled" 两种传参方式。
func (m *Manager) IsEnabled(name string) bool {
	m.mu.RLock()
	defer m.mu.RUnlock()

	exact, alt := normalizeFeatureKey(name)
	if val, ok := m.cache[exact]; ok {
		return parseBool(val)
	}
	if val, ok := m.cache[alt]; ok {
		return parseBool(val)
	}

	// 查默认备选值铺底
	for _, def := range defaultSettings {
		if def.Key == exact || def.Key == alt {
			return parseBool(def.Value)
		}
	}
	return false
}

// parseBool 安全解析布尔值
func parseBool(val string) bool {
	lower := strings.ToLower(strings.TrimSpace(val))
	return lower == "true" || lower == "1" || lower == "yes" || lower == "on"
}

// Get 读取指定键参数
func (m *Manager) Get(key string) (string, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	val, ok := m.cache[key]
	return val, ok
}

// GetString 读取字符串参数，未配置时返回 defaultVal
func (m *Manager) GetString(key, defaultVal string) string {
	if val, ok := m.Get(key); ok {
		return val
	}
	return defaultVal
}

// GetBool 读取布尔参数，未配置时返回 defaultVal
func (m *Manager) GetBool(key string, defaultVal bool) bool {
	if val, ok := m.Get(key); ok {
		return parseBool(val)
	}
	return defaultVal
}

// GetInt 读取整数参数，未配置时返回 defaultVal
func (m *Manager) GetInt(key string, defaultVal int) int {
	if val, ok := m.Get(key); ok {
		if parsed, err := strconv.Atoi(strings.TrimSpace(val)); err == nil {
			return parsed
		}
	}
	return defaultVal
}

// All 返回当前内存中全部参数的副本
func (m *Manager) All() map[string]string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	res := make(map[string]string, len(m.cache))
	for k, v := range m.cache {
		res[k] = v
	}
	return res
}

// Features 下发当前全部已启用的特性字典（供前端 /api/features 使用）
// 每一个特性同时提供原始键（如 "feature.audit_enabled"）与短键别名（如 "audit_enabled"）
func (m *Manager) Features() map[string]bool {
	m.mu.RLock()
	defer m.mu.RUnlock()

	res := make(map[string]bool)
	// 1. 先用默认种子打底
	for _, def := range defaultSettings {
		if def.Category == entity.SettingCatFeature || strings.HasPrefix(def.Key, "feature.") {
			b := parseBool(def.Value)
			res[def.Key] = b
			res[strings.TrimPrefix(def.Key, "feature.")] = b
		}
	}

	// 2. 用当前缓存值覆盖
	for k, v := range m.cache {
		if strings.HasPrefix(k, "feature.") {
			b := parseBool(v)
			res[k] = b
			res[strings.TrimPrefix(k, "feature.")] = b
		}
	}

	return res
}

// Set 更新单个配置，同时写入数据库并即时刷新内存缓存
func (m *Manager) Set(ctx context.Context, key, val string) error {
	return m.BatchSet(ctx, map[string]string{key: val})
}

// BatchSet 批量更新配置，并在事务完成后即刻刷新内存缓存
func (m *Manager) BatchSet(ctx context.Context, kvs map[string]string) error {
	if len(kvs) == 0 {
		return nil
	}
	if m.db == nil {
		m.mu.Lock()
		for k, v := range kvs {
			m.cache[k] = v
		}
		m.mu.Unlock()
		return nil
	}

	err := m.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for k, v := range kvs {
			var existing entity.SysSetting
			findErr := tx.Where("`key` = ?", k).First(&existing).Error
			if findErr == nil {
				// 更新已有
				if updateErr := tx.Model(&existing).Update("value", v).Error; updateErr != nil {
					return repository.Wrap(updateErr)
				}
			} else if findErr == gorm.ErrRecordNotFound {
				// 新增记录
				settingType := entity.SettingTypeString
				cat := entity.SettingCatGeneral
				if strings.HasPrefix(k, "feature.") {
					settingType = entity.SettingTypeBool
					cat = entity.SettingCatFeature
				}
				newRow := &entity.SysSetting{
					Key:         k,
					Value:       v,
					Type:        settingType,
					Category:    cat,
					Description: k,
				}
				if createErr := tx.Create(newRow).Error; createErr != nil {
					return repository.Wrap(createErr)
				}
			} else {
				return repository.Wrap(findErr)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	// 即刻同步刷新内存缓存
	return m.LoadAll(ctx)
}

// Seeds 幂等初始化预设参数与特性开关种子数据
func (m *Manager) Seeds(db *gorm.DB) error {
	for _, def := range defaultSettings {
		var cnt int64
		if err := db.Model(&entity.SysSetting{}).Where("`key` = ?", def.Key).Count(&cnt).Error; err != nil {
			return repository.Wrap(err)
		}
		if cnt == 0 {
			item := def
			if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&item).Error; err != nil {
				return repository.Wrap(err)
			}
		}
	}
	return m.LoadAll(context.Background())
}
