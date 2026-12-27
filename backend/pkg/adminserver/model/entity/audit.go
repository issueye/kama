package entity

// SysAudit 操作审计。Detail 只放业务标识（目标用户名、操作目标等），不放入参全文。
// 写入只在关键操作（登录/登出/改密/用户/角色/设置/初始化）时进行。
type SysAudit struct {
	BaseModel
	Username string `gorm:"column:username;size:64;index" json:"username"`
	Action   string `gorm:"column:action;size:64;index" json:"action"`
	Detail   string `gorm:"column:detail;size:255" json:"detail"`
	IP       string `gorm:"column:ip;size:64" json:"ip"`
}

func (SysAudit) TableName() string { return "sys_audit" }
