package entity

import "time"

// BiScreen 大屏基础信息与画布设置。
// status 取值 draft | published | offline（DOC-04 §3.7），仅 published 可被投放页访问；
// code 是投放 URL 用的稳定标识，保持数据库唯一（不允许复用），name 只建普通索引（DOC-02 §3.3）。
// 带 default 的列在 Go 侧为零值时不落列，由数据库默认值兜底：新建大屏即使不填也是 1920x1080 / scale / dark / draft。
type BiScreen struct {
	Base
	Name     string `gorm:"column:name;size:128;not null;index" json:"name"`
	Code     string `gorm:"column:code;size:64;not null;uniqueIndex:uk_screen_code" json:"code"`
	Category string `gorm:"column:category;size:64;index" json:"category"`
	Width    int    `gorm:"column:width;not null;default:1920" json:"width"`
	Height   int    `gorm:"column:height;not null;default:1080" json:"height"`
	BgColor  string `gorm:"column:bg_color;size:32" json:"bgColor"`
	BgImage  string `gorm:"column:bg_image;size:255" json:"bgImage"`
	// Thumb 简介图 URL（DOC-04 §3.7）：恒为 /api/files/screen/{name} 或空串，列表卡片封面展示用
	Thumb           string     `gorm:"column:thumb;size:255" json:"thumb"`
	FitMode         string     `gorm:"column:fit_mode;size:16;default:scale" json:"fitMode"`
	Theme           string     `gorm:"column:theme;size:16;default:dark" json:"theme"`
	RefreshInterval int        `gorm:"column:refresh_interval" json:"refreshInterval"` // 秒，0 表示不自动刷新
	Status          string     `gorm:"column:status;size:16;not null;default:draft;index" json:"status"`
	PublishAt       *time.Time `gorm:"column:publish_at" json:"publishAt"`
	// PublishToken 投放令牌（DOC-04 §3.19 的免登录凭据）：48 位小写十六进制，空串表示尚未发布过。
	// 不设 default/not null：四库 AutoMigrate 对既有行只需可空新增列，零值即空串；令牌只铸不改。
	PublishToken string `gorm:"column:publish_token;size:64" json:"publishToken"`
	Remark       string `gorm:"column:remark;size:255" json:"remark"`
	OwnerID      uint   `gorm:"column:owner_id;not null;index" json:"ownerId"`
}

func (BiScreen) TableName() string { return "bi_screen" }
