package entity

import "time"

// SysUser 平台账号。password 列存 bcrypt 摘要（不可逆），任何出参结构都不得携带该字段。
// username 全局唯一且不允许复用：软删除后同名账号仍被唯一索引拒绝。
type SysUser struct {
	BaseModel
	Username    string     `gorm:"column:username;size:64;not null;uniqueIndex:uk_user_username" json:"username"`
	Password    string     `gorm:"column:password;size:100;not null" json:"-"`
	Nickname    string     `gorm:"column:nickname;size:64" json:"nickname"`
	Email       string     `gorm:"column:email;size:128" json:"email"`
	Phone       string     `gorm:"column:phone;size:32" json:"phone"`
	Avatar      string     `gorm:"column:avatar;size:255" json:"avatar"`
	DeptID      uint       `gorm:"column:dept_id;not null;default:0;index" json:"deptId"`
	Status      int        `gorm:"column:status;not null;default:1;index" json:"status"`
	Remark      string     `gorm:"column:remark;size:255" json:"remark"`
	LastLoginAt *time.Time `gorm:"column:last_login_at" json:"lastLoginAt"`
}

func (SysUser) TableName() string { return "sys_user" }
