package entity

// SysRole 角色。builtin=true 的内置角色禁止改 code、禁止删除，但权限集合可由管理员调整。
// code 是接口与前端路由鉴权用的稳定标识，唯一索引且不随软删除释放。
type SysRole struct {
	BaseModel
	Code    string `gorm:"column:code;size:64;not null;uniqueIndex:uk_role_code" json:"code"`
	Name    string `gorm:"column:name;size:64;not null" json:"name"`
	Remark  string `gorm:"column:remark;size:255" json:"remark"`
	Sort    int    `gorm:"column:sort" json:"sort"`
	Status  int    `gorm:"column:status;not null;default:1;index" json:"status"`
	Builtin bool   `gorm:"column:builtin;not null;default:false" json:"builtin"`
}

func (SysRole) TableName() string { return "sys_role" }
