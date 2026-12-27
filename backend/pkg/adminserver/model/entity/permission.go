package entity

// SysPermission 权限点，一张表承载目录/菜单/按钮三类节点：
// parent_id = 0 表示根节点，type 取值见 PermType* 常量，route 与 icon 仅对 catalog/menu 有意义。
// code 全局唯一且不允许复用。这就是「多级菜单」的存储形态：目录 → 菜单 → 操作。
type SysPermission struct {
	BaseModel
	ParentID  uint   `gorm:"column:parent_id;not null;default:0;index" json:"parentId"`
	ServiceID uint   `gorm:"column:service_id;not null;default:0;index" json:"serviceId"`
	Name      string `gorm:"column:name;size:64;not null" json:"name"`
	Code      string `gorm:"column:code;size:128;not null;uniqueIndex:uk_perm_code" json:"code"`
	Type      string `gorm:"column:type;size:16;not null" json:"type"`
	Route     string `gorm:"column:route;size:128" json:"route"`
	Icon      string `gorm:"column:icon;size:64" json:"icon"`
	Sort      int    `gorm:"column:sort" json:"sort"`
	Status    int    `gorm:"column:status;not null;default:1;index" json:"status"`
}

func (SysPermission) TableName() string { return "sys_permission" }
