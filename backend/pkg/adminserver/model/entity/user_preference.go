package entity

// SysUserPreference 用户个人偏好（每用户一行，user_id 唯一）。
// 承载界面外观（主题设置抽屉）：色彩预设 / 圆角 / 字体 / 明暗模式 / 品牌 / auto；
// 取值由前端常量约束（chestnut theme），后端只做长度与白名单校验。
type SysUserPreference struct {
	BaseModel
	UserID       uint   `gorm:"column:user_id;not null;uniqueIndex:uk_pref_user" json:"userId"`
	Palette      string `gorm:"column:palette;size:32;not null;default:''" json:"palette"`
	Radius       string `gorm:"column:radius;size:16;not null;default:''" json:"radius"`
	Font         string `gorm:"column:font;size:16;not null;default:''" json:"font"`
	Mode         string `gorm:"column:mode;size:16;not null;default:''" json:"mode"`
	Brand        string `gorm:"column:brand;size:16;not null;default:''" json:"brand"`
	Auto         string `gorm:"column:auto;size:8;not null;default:''" json:"auto"`
	HeaderHeight int    `gorm:"column:header_height;not null;default:56" json:"headerHeight"`
	HeaderLayout string `gorm:"column:header_layout;size:16;not null;default:'segmented'" json:"headerLayout"`
}

func (SysUserPreference) TableName() string { return "sys_user_preference" }
