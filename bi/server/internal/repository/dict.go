package repository

import (
	"context"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// DictFilter 是字典类型列表的可选过滤条件；nil 指针表示"该维度不过滤"。
type DictFilter struct {
	Keyword string
	Status  *int
}

// DictRepo 负责 sys_dict_type 与 sys_dict_data 的全部读写。
type DictRepo struct{ db *gorm.DB }

func NewDictRepo(db *gorm.DB) *DictRepo { return &DictRepo{db: db} }

// ListTypes 分页查询字典类型。
func (r *DictRepo) ListTypes(ctx context.Context, p pagex.Page, f DictFilter) ([]entity.SysDictType, int64, error) {
	p.Normalize()

	scope := func() *gorm.DB {
		q := r.db.WithContext(ctx).Model(&entity.SysDictType{})
		if f.Keyword != "" {
			q = q.Where("name LIKE ? OR code LIKE ?", like(f.Keyword), like(f.Keyword))
		}
		if f.Status != nil {
			q = q.Where("status = ?", *f.Status)
		}
		return q
	}

	var total int64
	if err := scope().Count(&total).Error; err != nil {
		return nil, 0, wrap(err)
	}

	var list []entity.SysDictType
	if err := scope().Order(orderOrDefault(p, "id asc")).
		Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, wrap(err)
	}
	return list, total, nil
}

func (r *DictRepo) FindTypeByID(ctx context.Context, id uint) (*entity.SysDictType, error) {
	var t entity.SysDictType
	if err := r.db.WithContext(ctx).First(&t, id).Error; err != nil {
		return nil, wrap(err)
	}
	return &t, nil
}

// FindTypeByCode 按编码取字典类型（数据项管理 / 业务下拉读取用）。
func (r *DictRepo) FindTypeByCode(ctx context.Context, code string) (*entity.SysDictType, error) {
	var t entity.SysDictType
	if err := r.db.WithContext(ctx).Where("code = ?", code).First(&t).Error; err != nil {
		return nil, wrap(err)
	}
	return &t, nil
}

// CountTypeByCode 统计同编码类型。uk_dict_type_code 不随软删释放（同 uk_perm_code），必须 Unscoped 预检。
func (r *DictRepo) CountTypeByCode(ctx context.Context, code string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Unscoped().Model(&entity.SysDictType{}).Where("code = ?", code)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, wrap(q.Count(&n).Error)
}

// CreateType 写入字典类型。status 列带 default:1，禁用态须在插入前后快照补写
// （详见 UserRepo.Create 的 GORM 零值说明）。
func (r *DictRepo) CreateType(ctx context.Context, t *entity.SysDictType) error {
	return wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		requested := t.Status
		if err := tx.Create(t).Error; err != nil {
			return err
		}
		if t.Status != requested {
			if err := tx.Model(&entity.SysDictType{}).Where("id = ?", t.ID).
				Update("status", requested).Error; err != nil {
				return err
			}
			t.Status = requested
		}
		return nil
	}))
}

// UpdateTypeStatus 单列启停，理由同 UserRepo.UpdateStatus。
func (r *DictRepo) UpdateType(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return wrap(r.db.WithContext(ctx).Model(&entity.SysDictType{}).
		Where("id = ?", id).Updates(fields).Error)
}

// DeleteType 软删类型并在同一事务内级联软删其全部数据项：
// 留下孤儿数据项会让「按类型查数据」出现看不见却仍参与唯一性预检的幽灵行。
func (r *DictRepo) DeleteType(ctx context.Context, id uint) error {
	return wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var t entity.SysDictType
		if err := tx.First(&t, id).Error; err != nil {
			return err
		}
		if err := tx.Where("dict_type = ?", t.Code).Delete(&entity.SysDictData{}).Error; err != nil {
			return err
		}
		return tx.Delete(&entity.SysDictType{}, id).Error
	}))
}

// ListDataByType 返回某类型的全部数据项（管理视图，含禁用），sort 升序、同值按 id 稳定。
func (r *DictRepo) ListDataByType(ctx context.Context, dictType string) ([]entity.SysDictData, error) {
	var list []entity.SysDictData
	err := r.db.WithContext(ctx).
		Where("dict_type = ?", dictType).
		Order("sort asc, id asc").Find(&list).Error
	return list, wrap(err)
}

// ListEnabledDataByType 返回某类型启用中的数据项（业务下拉用），排序同上。
func (r *DictRepo) ListEnabledDataByType(ctx context.Context, dictType string) ([]entity.SysDictData, error) {
	var list []entity.SysDictData
	err := r.db.WithContext(ctx).
		Where("dict_type = ? AND status = ?", dictType, entity.StatusEnabled).
		Order("sort asc, id asc").Find(&list).Error
	return list, wrap(err)
}

func (r *DictRepo) FindDataByID(ctx context.Context, id uint) (*entity.SysDictData, error) {
	var d entity.SysDictData
	if err := r.db.WithContext(ctx).First(&d, id).Error; err != nil {
		return nil, wrap(err)
	}
	return &d, nil
}

// CountDataByValue 统计同类型内同 value 的数据项数（value 唯一性只在类型内生效）。
// 普通查询即可：业务名允许软删后复用（DOC-02 §3.3 与 bi_datasource.name 同规）。
func (r *DictRepo) CountDataByValue(ctx context.Context, dictType, value string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Model(&entity.SysDictData{}).
		Where("dict_type = ? AND value = ?", dictType, value)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, wrap(q.Count(&n).Error)
}

func (r *DictRepo) CreateData(ctx context.Context, d *entity.SysDictData) error {
	return wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		requested := d.Status
		if err := tx.Create(d).Error; err != nil {
			return err
		}
		if d.Status != requested {
			if err := tx.Model(&entity.SysDictData{}).Where("id = ?", d.ID).
				Update("status", requested).Error; err != nil {
				return err
			}
			d.Status = requested
		}
		return nil
	}))
}

func (r *DictRepo) UpdateData(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return wrap(r.db.WithContext(ctx).Model(&entity.SysDictData{}).
		Where("id = ?", id).Updates(fields).Error)
}

func (r *DictRepo) DeleteData(ctx context.Context, id uint) error {
	return wrap(r.db.WithContext(ctx).Delete(&entity.SysDictData{}, id).Error)
}
