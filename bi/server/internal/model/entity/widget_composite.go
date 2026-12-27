package entity

import "bi/internal/model/types"

// BiWidgetComposite 组合组件：可复用的多组件片段（DOC-04 §3.14）。
// WidgetsJSON 为相对坐标组件数组（包围盒左上为原点）；
// Width/Height 为包围盒尺寸；后端归一化存储、透传不解析类型枚举。
type BiWidgetComposite struct {
	Base
	Name        string        `gorm:"column:name;size:128;not null;index" json:"name"`
	Category    string        `gorm:"column:category;size:64;index" json:"category"`
	Width       int           `gorm:"column:width;not null" json:"width"`
	Height      int           `gorm:"column:height;not null" json:"height"`
	Thumb       string        `gorm:"column:thumb;size:255" json:"thumb"`
	Remark      string        `gorm:"column:remark;size:255" json:"remark"`
	CreatorID   uint          `gorm:"column:creator_id;not null;index" json:"creatorId"`
	WidgetsJSON types.JSONRaw `gorm:"column:widgets_json;type:text" json:"widgets"`
}

func (BiWidgetComposite) TableName() string { return "bi_widget_composite" }
