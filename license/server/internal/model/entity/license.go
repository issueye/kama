package entity

import "time"

// 授权记录状态（license_record.status）。
const (
	LicenseStatusActive  = "active"  // 有效（到期由 expiresAt 计算，不改状态）
	LicenseStatusRevoked = "revoked" // 签发端已撤销（台账标记；离线文件无法真正吊销）
)

// SysLicense 是一笔已签发授权的落库快照：业务字段 + 完整授权文件原文。
// Token 存原文（单行），下载/复核直接输出，绝不重序列化。
// 集合字段（配额/功能/指纹）用 GORM json 序列化器落库。
//
// 通用化字段：System 是产品编码（注册文件的 system，必填）；CustomerID 可选关联客户；
// Licensee 永远保存签发时的快照，客户后续改名不回写。Status/Revoked* 构成台账生命周期。
type SysLicense struct {
	ID           string         `gorm:"column:id;primaryKey;size:32" json:"id"`
	LicenseID    string         `gorm:"column:license_id;size:64;not null;uniqueIndex:uk_license_license_id" json:"licenseId"`
	System       string         `gorm:"column:system;size:64;not null;index" json:"system"`
	ProductID    uint           `gorm:"column:product_id;not null;default:0;index" json:"-"`
	CustomerID   uint           `gorm:"column:customer_id;not null;default:0;index" json:"-"`
	Edition      string         `gorm:"column:edition;size:32;not null;index" json:"edition"`
	Licensee     string         `gorm:"column:licensee;size:255;not null" json:"licensee"`
	Quotas       map[string]int `gorm:"column:quotas;serializer:json" json:"quotas,omitempty"`
	Features     []string       `gorm:"column:features;serializer:json" json:"features,omitempty"`
	IssuedAt     time.Time      `gorm:"column:issued_at;not null" json:"issuedAt"`
	ExpiresAt    *time.Time     `gorm:"column:expires_at" json:"expiresAt"`
	Fingerprints []string       `gorm:"column:fingerprints;serializer:json" json:"fingerprints,omitempty"`
	Notes        string         `gorm:"column:notes;size:512" json:"notes,omitempty"`
	Token        string         `gorm:"column:token;type:text;not null" json:"-"`
	// KeyFingerprint 是签发时私钥对应公钥的 SHA-256 前 16 位 hex，用于换钥后识别"旧钥授权"。
	KeyFingerprint string `gorm:"column:key_fingerprint;size:32" json:"keyFingerprint"`
	// Kid/Seq 为 V2 载荷的签发公钥标识与单调序号（P3-2/P3-1）；存量 V1 记录为 ""/0。
	Kid          string     `gorm:"column:kid;size:16" json:"kid"`
	Seq          int64      `gorm:"column:seq;not null;default:0" json:"seq"`
	Status       string     `gorm:"column:status;size:16;not null;default:active;index" json:"status"`
	RevokedAt    *time.Time `gorm:"column:revoked_at" json:"revokedAt"`
	RevokedBy    string     `gorm:"column:revoked_by;size:64" json:"revokedBy"`
	RevokeReason string     `gorm:"column:revoke_reason;size:255" json:"revokeReason"`
	CreatedBy    string     `gorm:"column:created_by;size:64" json:"createdBy"`
	CreatedAt    time.Time  `gorm:"column:created_at;index" json:"createdAt"`
}

func (SysLicense) TableName() string { return "license_record" }
