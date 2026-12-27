package sso

import "time"

// SysIdentityLink binds one external OIDC identity to a local user. External
// subjects are never copied into sys_user.username.
type SysIdentityLink struct {
	ID         uint      `gorm:"primaryKey" json:"id"`
	ProviderID string    `gorm:"column:provider_id;size:128;not null;uniqueIndex:uk_sso_identity" json:"providerId"`
	Issuer     string    `gorm:"column:issuer;size:512;not null;uniqueIndex:uk_sso_identity" json:"issuer"`
	Subject    string    `gorm:"column:subject;size:512;not null;uniqueIndex:uk_sso_identity" json:"subject"`
	UserID     uint      `gorm:"column:user_id;not null;index" json:"userId"`
	CreatedAt  time.Time `gorm:"column:created_at" json:"createdAt"`
	UpdatedAt  time.Time `gorm:"column:updated_at" json:"updatedAt"`
}

func (SysIdentityLink) TableName() string { return "sys_sso_identity_link" }

// SysSSOTransaction is short-lived, controlled storage for a PKCE verifier
// and nonce. Both values are encrypted by Module before persistence.
type SysSSOTransaction struct {
	ID        uint       `gorm:"primaryKey" json:"-"`
	StateHash string     `gorm:"column:state_hash;size:64;not null;uniqueIndex" json:"-"`
	Verifier  string     `gorm:"column:verifier;size:512;not null" json:"-"`
	Nonce     string     `gorm:"column:nonce;size:512;not null" json:"-"`
	Origin    string     `gorm:"column:origin;size:512;not null" json:"-"`
	Redirect  string     `gorm:"column:redirect;size:1024;not null" json:"-"`
	ExpiresAt time.Time  `gorm:"column:expires_at;not null;index" json:"-"`
	UsedAt    *time.Time `gorm:"column:used_at" json:"-"`
	CreatedAt time.Time  `gorm:"column:created_at" json:"-"`
}

func (SysSSOTransaction) TableName() string { return "sys_sso_transaction" }

// SysSSOTicket is a one-time browser-to-API bridge. Only the ticket hash is
// stored; the original ticket never touches the database.
type SysSSOTicket struct {
	ID         uint       `gorm:"primaryKey" json:"-"`
	TicketHash string     `gorm:"column:ticket_hash;size:64;not null;uniqueIndex" json:"-"`
	UserID     uint       `gorm:"column:user_id;not null;index" json:"-"`
	Origin     string     `gorm:"column:origin;size:512;not null" json:"-"`
	Redirect   string     `gorm:"column:redirect;size:1024;not null" json:"-"`
	ExpiresAt  time.Time  `gorm:"column:expires_at;not null;index" json:"-"`
	UsedAt     *time.Time `gorm:"column:used_at" json:"-"`
	CreatedAt  time.Time  `gorm:"column:created_at" json:"-"`
}

func (SysSSOTicket) TableName() string { return "sys_sso_ticket" }
