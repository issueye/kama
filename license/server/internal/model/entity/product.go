package entity

import (
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// 产品状态（license_product.status）：与框架 StatusEnabled/StatusDisabled 同值。
const (
	ProductStatusEnabled  = "enabled"
	ProductStatusDisabled = "disabled"
)

// LicenseProduct 是一个可被签发授权的产品（业务系统）。
//
// 身份由注册文件的 system 字段唯一确定（Code，创建后不可改——改编码等于另一个产品）；
// 注册文件经 quota.ParseRegistry 严格校验后整份落库（Registry），版本 / 配额 / 功能 / 受限路径
// 全部以它为事实源，签发端不内置任何产品的白名单。Name/Version 是注册文件里 systemName/version
// 的冗余列，只为列表展示与检索，替换注册文件时同步刷新。
type LicenseProduct struct {
	adminentity.BaseModel
	Code     string `gorm:"column:code;size:64;not null;uniqueIndex:uk_product_code" json:"code"`
	Name     string `gorm:"column:name;size:128;not null" json:"name"`
	Version  string `gorm:"column:version;size:32" json:"version"`
	Status   string `gorm:"column:status;size:16;not null;default:enabled;index" json:"status"`
	Registry string `gorm:"column:registry;type:text;not null" json:"-"`
	Remark   string `gorm:"column:remark;size:255" json:"remark"`
}

func (LicenseProduct) TableName() string { return "license_product" }
