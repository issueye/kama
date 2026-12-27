package entity

// SettingType 参数类型枚举
const (
	SettingTypeBool   = "bool"
	SettingTypeInt    = "int"
	SettingTypeString = "string"
	SettingTypeJSON   = "json"
)

// SettingCategory 参数分类常量
const (
	SettingCatFeature  = "feature"  // 功能开关
	SettingCatSecurity = "security" // 安全策略
	SettingCatUI       = "ui"       // 界面显示
	SettingCatGeneral  = "general"  // 基础配置
)

// SysSetting 是系统参数与特性开关实体（持久化于 sys_setting 表）。
type SysSetting struct {
	BaseModel
	Key         string `gorm:"column:key;size:128;uniqueIndex;not null" json:"key"`
	Value       string `gorm:"column:value;type:text;not null" json:"value"`
	Type        string `gorm:"column:type;size:32;not null;default:'string'" json:"type"` // bool | int | string | json
	Category    string `gorm:"column:category;size:64;not null;default:'general';index" json:"category"`
	Description string `gorm:"column:description;size:255;not null;default:''" json:"description"`
	IsSystem    bool   `gorm:"column:is_system;not null;default:false" json:"isSystem"`
}

func (SysSetting) TableName() string { return "sys_setting" }
