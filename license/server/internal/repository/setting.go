package repository

import (
	"context"
	"fmt"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"license/internal/model/entity"
)

// SettingRepo 负责键值设置表 license_setting 的读写：各产品的授权编号流水号。
// JWT 密钥由框架 adminserver 自管，不在此表。
type SettingRepo struct{ db *gorm.DB }

func NewSettingRepo(db *gorm.DB) *SettingRepo { return &SettingRepo{db: db} }

// Get 返回设置值；未设置返回 ErrNotFound。
func (r *SettingRepo) Get(ctx context.Context, key string) (string, error) {
	var s entity.SysSetting
	if err := r.db.WithContext(ctx).First(&s, "skey = ?", key).Error; err != nil {
		return "", wrap(err)
	}
	return s.Value, nil
}

// Set 写入或覆盖设置值。
func (r *SettingRepo) Set(ctx context.Context, key, value string) error {
	return wrap(r.db.WithContext(ctx).
		Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "skey"}},
			DoUpdates: clause.Assignments(map[string]any{"svalue": value}),
		}).
		Create(&entity.SysSetting{Key: key, Value: value}).Error)
}

// IssueSeqKey 是 V2 签发单调序号的全局键（跨产品递增，验签端防降级依据）。
const IssueSeqKey = "license_issue_seq"

// NextIssueSeq 返回全局签发序号的下一个值（从 1 开始，单调递增，允许跳号）。
func (r *SettingRepo) NextIssueSeq(ctx context.Context) (int64, error) {
	seq, err := r.nextSeq(ctx, IssueSeqKey)
	return int64(seq), err
}

// NextLicenseSeq 返回某产品授权编号流水号的自增下一个值（从 1 开始）。
// 流水**按产品编码独立**：键为 license_seq:<code>，两个产品的编号互不抢占序号。
// SQLite 单连接串行写，事务内读-改-写足够安全。
func (r *SettingRepo) NextLicenseSeq(ctx context.Context, productCode string) (int, error) {
	return r.nextSeq(ctx, entity.LicenseSeqKey(productCode))
}

func (r *SettingRepo) nextSeq(ctx context.Context, key string) (int, error) {
	seq := 0
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var s entity.SysSetting
		err := tx.First(&s, "skey = ?", key).Error
		switch {
		case err == nil:
			if _, err := fmt.Sscanf(s.Value, "%d", &seq); err != nil {
				return fmt.Errorf("repository: %s 不是合法整数: %w", key, err)
			}
		case err == gorm.ErrRecordNotFound:
			seq = 0
		default:
			return wrap(err)
		}
		seq++
		return tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "skey"}},
			DoUpdates: clause.Assignments(map[string]any{"svalue": fmt.Sprintf("%d", seq)}),
		}).Create(&entity.SysSetting{Key: key, Value: fmt.Sprintf("%d", seq)}).Error
	})
	return seq, wrap(err)
}

// GetLicenseSeq 读取某产品当前流水号；未设置返回 0。
func (r *SettingRepo) GetLicenseSeq(ctx context.Context, productCode string) (int, error) {
	raw, err := r.Get(ctx, entity.LicenseSeqKey(productCode))
	if err == ErrNotFound {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	seq := 0
	if _, err := fmt.Sscanf(raw, "%d", &seq); err != nil {
		return 0, fmt.Errorf("repository: license_seq 不是合法整数: %w", err)
	}
	return seq, nil
}
