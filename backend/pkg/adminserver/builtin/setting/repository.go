package setting

import (
	"context"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
)

// Repository 负责 sys_setting（系统参数与特性开关）数据持久化。
type Repository struct {
	db *gorm.DB
}

func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// GetAll 读取系统配置列表，支持可选 category 分类过滤
func (r *Repository) GetAll(ctx context.Context, category string) ([]entity.SysSetting, error) {
	var list []entity.SysSetting
	q := r.db.WithContext(ctx).Model(&entity.SysSetting{})
	if category != "" {
		q = q.Where("category = ?", category)
	}
	err := q.Order("category asc, id asc").Find(&list).Error
	return list, repository.Wrap(err)
}

// GetByKey 根据唯一 key 查找配置项
func (r *Repository) GetByKey(ctx context.Context, key string) (*entity.SysSetting, error) {
	var s entity.SysSetting
	err := r.db.WithContext(ctx).Where("`key` = ?", key).First(&s).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, repository.ErrNotFound
		}
		return nil, repository.Wrap(err)
	}
	return &s, nil
}

// Save 保存或更新单个配置项
func (r *Repository) Save(ctx context.Context, s *entity.SysSetting) error {
	return repository.Wrap(r.db.WithContext(ctx).
		Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "key"}},
			DoUpdates: clause.AssignmentColumns([]string{
				"value", "updated_at",
			}),
		}).
		Create(s).Error)
}

// SaveMap 批量保存键值配置
func (r *Repository) SaveMap(ctx context.Context, kvs map[string]string) error {
	if len(kvs) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for k, v := range kvs {
			var existing entity.SysSetting
			err := tx.Where("`key` = ?", k).First(&existing).Error
			if err == nil {
				if updateErr := tx.Model(&existing).Update("value", v).Error; updateErr != nil {
					return repository.Wrap(updateErr)
				}
			} else if errors.Is(err, gorm.ErrRecordNotFound) {
				newRow := &entity.SysSetting{
					Key:      k,
					Value:    v,
					Type:     entity.SettingTypeString,
					Category: entity.SettingCatGeneral,
				}
				if createErr := tx.Create(newRow).Error; createErr != nil {
					return repository.Wrap(createErr)
				}
			} else {
				return repository.Wrap(err)
			}
		}
		return nil
	})
}
