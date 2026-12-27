package entity

// SysDept 部门，单表树：parent_id = 0 表示根部门。
// name 只要求「同一父部门下不重名」（service 层预检），跨部门允许同名；
// 用户经 sys_user.dept_id 归属部门，删除前由 service 校验占用（DOC-04 §3.18）。
type SysDept struct {
	Base
	ParentID uint   `gorm:"column:parent_id;not null;default:0;index" json:"parentId"`
	Name     string `gorm:"column:name;size:64;not null" json:"name"`
	Leader   string `gorm:"column:leader;size:64" json:"leader"`
	Phone    string `gorm:"column:phone;size:32" json:"phone"`
	Email    string `gorm:"column:email;size:128" json:"email"`
	Sort     int    `gorm:"column:sort" json:"sort"`
	Status   int    `gorm:"column:status;not null;default:1;index" json:"status"`
}

func (SysDept) TableName() string { return "sys_dept" }
