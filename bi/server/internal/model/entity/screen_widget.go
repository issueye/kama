package entity

import "bi/internal/model/types"

// BiScreenWidget 大屏组件。坐标与尺寸单位为画布像素（w/h 最小 20 由 service 校验）。
// option_json 是组件渲染配置，后端透传不解析；
// data_config_json 形如 {kind, value | datasetId, params, mapping, refreshInterval}。
// idx_screen_z(screen_id, z) 同时服务"按大屏取全部组件"与"按 z 升序渲染"，故不再单建 screen_id 之外的索引。
// 组件生命周期完全从属于大屏：保存走全量覆盖（DOC-02 §5.9），不在库层建唯一约束。
type BiScreenWidget struct {
	Base
	ScreenID       uint          `gorm:"column:screen_id;not null;index:idx_screen_id;index:idx_screen_z,priority:1" json:"screenId"`
	Type           string        `gorm:"column:type;size:32;not null" json:"type"`
	Name           string        `gorm:"column:name;size:64" json:"name"`
	X              int           `gorm:"column:x;not null" json:"x"`
	Y              int           `gorm:"column:y;not null" json:"y"`
	W              int           `gorm:"column:w;not null" json:"w"`
	H              int           `gorm:"column:h;not null" json:"h"`
	Z              int           `gorm:"column:z;not null;index:idx_screen_z,priority:2" json:"z"`
	Locked         bool          `gorm:"column:locked;not null" json:"locked"`
	Hidden         bool          `gorm:"column:hidden;not null" json:"hidden"`
	OptionJSON     types.JSONRaw `gorm:"column:option_json;type:text" json:"option"`
	DataConfigJSON types.JSONRaw `gorm:"column:data_config_json;type:text" json:"dataConfig"`
	SortHint       int           `gorm:"column:sort_hint" json:"sortHint"` // DOC-02 §3.1 保留列，前端不传则恒为 0
}

func (BiScreenWidget) TableName() string { return "bi_screen_widget" }
