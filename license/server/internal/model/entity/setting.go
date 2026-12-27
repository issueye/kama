package entity

import "strings"

// SysSetting 是 license 业务自有的键值表（表名 license_setting）：
// 放签发端自己的持久化项——各产品的授权编号流水号（license_seq:<code>）。
//
// 为什么不用框架的 sys_setting：框架 setting 模块的 sys_setting 是
// `key/value/type/category` 结构，与本表的 `skey/svalue` 结构不兼容且同表冲突；
// 业务自有项落独立表，二者互不干扰。
type SysSetting struct {
	Key   string `gorm:"column:skey;primaryKey;size:64" json:"key"`
	Value string `gorm:"column:svalue;type:text;not null" json:"value"`
}

func (SysSetting) TableName() string { return "license_setting" }

// 设置键前缀。
const (
	licenseSeqPrefix = "license_seq:"
)

// LicenseSeqKey 返回某产品授权编号流水号的设置键。
// 流水按产品编码独立计数，两个产品的编号互不抢占序号。
func LicenseSeqKey(productCode string) string {
	return licenseSeqPrefix + strings.TrimSpace(productCode)
}
