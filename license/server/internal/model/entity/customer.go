package entity

import (
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// LicenseCustomer 是被授权方主数据（可选）：签发时可选择客户自动带入「授权对象」。
// Name 唯一（软删后同名仍被唯一索引拒绝，与框架 sys_user 的口径一致）。
// 授权记录保存的是签发时的名称快照，客户改名不回写历史授权。
type LicenseCustomer struct {
	adminentity.BaseModel
	Name    string `gorm:"column:name;size:128;not null;uniqueIndex:uk_customer_name" json:"name"`
	Contact string `gorm:"column:contact;size:64" json:"contact"`
	Phone   string `gorm:"column:phone;size:32" json:"phone"`
	Email   string `gorm:"column:email;size:128" json:"email"`
	Remark  string `gorm:"column:remark;size:255" json:"remark"`
}

func (LicenseCustomer) TableName() string { return "license_customer" }
