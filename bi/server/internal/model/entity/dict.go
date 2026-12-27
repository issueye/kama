package entity

// SysDictType 字典类型：一组业务枚举的分组（如 sys_gender、bi_screen_theme）。
// code 即类型的对外标识，全局唯一且创建后不允许修改——数据项靠它挂接，改码会产生悬空引用
// （DOC-04 §3.17）。
type SysDictType struct {
	Base
	Name   string `gorm:"column:name;size:64;not null" json:"name"`
	Code   string `gorm:"column:code;size:64;not null;uniqueIndex:uk_dict_type_code" json:"code"`
	Remark string `gorm:"column:remark;size:255" json:"remark"`
	Status int    `gorm:"column:status;not null;default:1;index" json:"status"`
}

func (SysDictType) TableName() string { return "sys_dict_type" }

// SysDictData 字典数据项。dictType 冗余存储类型编码（与 §3.17 契约一致）：
// 业务方凭 type + value 直取 label，零 JOIN；类型 code 不可改，因此不会出现悬空。
// value 只在「同一类型内」要求唯一，跨类型允许同值。
type SysDictData struct {
	Base
	DictType string `gorm:"column:dict_type;size:64;not null;index:idx_dict_data_type" json:"dictType"`
	Label    string `gorm:"column:label;size:64;not null" json:"label"`
	Value    string `gorm:"column:value;size:64;not null;index:idx_dict_data_type" json:"value"`
	Sort     int    `gorm:"column:sort" json:"sort"`
	Remark   string `gorm:"column:remark;size:255" json:"remark"`
	Status   int    `gorm:"column:status;not null;default:1" json:"status"`
}

func (SysDictData) TableName() string { return "sys_dict_data" }
