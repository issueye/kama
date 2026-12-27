package preference

import (
	"context"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
)

// Repository 负责 sys_user_preference（每用户一行的个人偏好）。
type Repository struct {
	db *gorm.DB
}

func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// FindByUserID 返回该用户的偏好；无记录时返回零值对象与 nil error。
func (r *Repository) FindByUserID(ctx context.Context, uid uint) (*entity.SysUserPreference, error) {
	var p entity.SysUserPreference
	err := r.db.WithContext(ctx).Where("user_id = ?", uid).First(&p).Error
	if err == gorm.ErrRecordNotFound {
		return &entity.SysUserPreference{UserID: uid}, nil
	}
	if err != nil {
		return nil, repository.Wrap(err)
	}
	return &p, nil
}

// Upsert 以 user_id 为唯一键整行覆盖保存。
func (r *Repository) Upsert(ctx context.Context, p *entity.SysUserPreference) error {
	return repository.Wrap(r.db.WithContext(ctx).
		Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "user_id"}},
			DoUpdates: clause.AssignmentColumns([]string{
				"palette", "radius", "font", "mode", "brand", "auto", "header_height", "header_layout", "updated_at",
			}),
		}).
		Create(p).Error)
}
