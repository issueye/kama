package entity

// BiDataSource 动态数据源连接配置。
// password_cipher 存 AES-256-GCM 密文 base64(nonce|ciphertext)，长度随明文增长，故用 text 列；
// 接口出参一律脱敏为 ******（DOC-04 §3.5），密文不允许出现在任何响应结构里。
// file_path 供 sqlite 数据源使用，extra_params 存方言私有参数串（如 charset/encrypt）。
// name 只建普通索引：软删后允许同名重建，唯一性由 repository 用 WHERE deleted_at IS NULL 校验（DOC-02 §3.3）。
type BiDataSource struct {
	Base
	Name           string `gorm:"column:name;size:64;not null;index" json:"name"`
	Type           string `gorm:"column:type;size:32;not null;index" json:"type"`
	Host           string `gorm:"column:host;size:128" json:"host"`
	Port           int    `gorm:"column:port" json:"port"`
	Username       string `gorm:"column:username;size:64" json:"username"`
	PasswordCipher string `gorm:"column:password_cipher;type:text" json:"-"`
	DatabaseName   string `gorm:"column:database_name;size:64" json:"databaseName"`
	SchemaName     string `gorm:"column:schema_name;size:64" json:"schemaName"`
	FilePath       string `gorm:"column:file_path;size:255" json:"filePath"`
	ExtraParams    string `gorm:"column:extra_params;size:512" json:"extraParams"`
	Status         int    `gorm:"column:status;not null;default:1;index" json:"status"`
	Remark         string `gorm:"column:remark;size:255" json:"remark"`
	CreatorID      uint   `gorm:"column:creator_id;not null;index" json:"creatorId"`
}

func (BiDataSource) TableName() string { return "bi_datasource" }
