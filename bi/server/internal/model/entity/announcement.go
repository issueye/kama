package entity

import (
	"time"

	"bi/internal/model/types"
)

// 公告范围与展示位置枚举（DOC-04 §3.16）。
const (
	AnnounceScopeAll       = "all"
	AnnounceScopeSpecified = "specified"

	AnnouncePositionTop    = "top"
	AnnouncePositionBottom = "bottom"
)

// BiAnnouncement 公告：面向大屏投放页的滚动通知条（DOC-04 §3.16）。
// Scope=All 时对全部大屏生效；Scope=Specified 时仅 ScreenIDsJson 内的大屏生效。
// StartAt/EndAt 生效时间窗均可空（空 = 长期生效），投放页轮询 active 接口获取。
type BiAnnouncement struct {
	Base
	Title     string        `gorm:"column:title;size:128;not null;index" json:"title"`
	Content   string        `gorm:"column:content;size:1024;not null" json:"content"`
	Scope     string        `gorm:"column:scope;size:16;not null;default:all" json:"scope"`
	ScreenIDs types.JSONRaw `gorm:"column:screen_ids_json;type:text" json:"screenIds"`
	BgColor   string        `gorm:"column:bg_color;size:32;not null;default:#12325E" json:"bgColor"`
	TextColor string        `gorm:"column:text_color;size:32;not null;default:#E6EDF7" json:"textColor"`
	FontSize  int           `gorm:"column:font_size;not null;default:14" json:"fontSize"`
	Speed     int           `gorm:"column:speed;not null;default:20" json:"speed"`
	Position  string        `gorm:"column:position;size:16;not null;default:top" json:"position"`
	Sort      int           `gorm:"column:sort;not null;default:0" json:"sort"`
	StartAt   *time.Time    `gorm:"column:start_at" json:"startAt"`
	EndAt     *time.Time    `gorm:"column:end_at" json:"endAt"`
	Status    int           `gorm:"column:status;not null;default:1;index" json:"status"`
	CreatorID uint          `gorm:"column:creator_id;not null;default:0" json:"creatorId"`
}

func (BiAnnouncement) TableName() string { return "bi_announcement" }
