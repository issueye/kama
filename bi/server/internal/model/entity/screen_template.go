package entity

import "bi/internal/model/types"

// BiScreenTemplate 设计模板：可复用的整屏快照（DOC-04 §3.13）。
// 画布属性与 BiScreen 对齐（不含 code/status/owner/publish）；
// WidgetsJSON 为组件快照数组，与导出导入载荷同构
// （type/name/x/y/w/h/z/locked/hidden/option/dataConfig），后端透传不解析。
type BiScreenTemplate struct {
	Base
	Name            string        `gorm:"column:name;size:128;not null;index" json:"name"`
	Category        string        `gorm:"column:category;size:64;index" json:"category"`
	Width           int           `gorm:"column:width;not null;default:1920" json:"width"`
	Height          int           `gorm:"column:height;not null;default:1080" json:"height"`
	BgColor         string        `gorm:"column:bg_color;size:32" json:"bgColor"`
	BgImage         string        `gorm:"column:bg_image;size:255" json:"bgImage"`
	Thumb           string        `gorm:"column:thumb;size:255" json:"thumb"`
	FitMode         string        `gorm:"column:fit_mode;size:16;default:scale" json:"fitMode"`
	Theme           string        `gorm:"column:theme;size:16;default:dark" json:"theme"`
	RefreshInterval int           `gorm:"column:refresh_interval" json:"refreshInterval"`
	Remark          string        `gorm:"column:remark;size:255" json:"remark"`
	CreatorID       uint          `gorm:"column:creator_id;not null;index" json:"creatorId"`
	WidgetsJSON     types.JSONRaw `gorm:"column:widgets_json;type:text" json:"widgets"`
}

func (BiScreenTemplate) TableName() string { return "bi_screen_template" }
