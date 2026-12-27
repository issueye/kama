// Package repository 独占 gorm：只做查询与持久化，不含业务规则（DOC-02 §2.1）。
package repository

import (
	"context"
	"strings"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// DataSourceFilter 是数据源列表查询条件。Status 为 nil 表示不过滤。
type DataSourceFilter struct {
	Keyword string
	Type    string
	Status  *int
	Page    pagex.Page
}

// DataSourceRepo 管理 bi_datasource；软删过滤由 GORM 自动完成，
// 唯一名冲突用 CountByName(WHERE deleted_at IS NULL) 显式校验（DOC-02 §3.3）。
type DataSourceRepo struct{ db *gorm.DB }

func NewDataSourceRepo(db *gorm.DB) *DataSourceRepo { return &DataSourceRepo{db: db} }

func (r *DataSourceRepo) Create(ctx context.Context, ds *entity.BiDataSource) error {
	return r.db.WithContext(ctx).Create(ds).Error
}

// Update 显式列全集更新：status 带库默认值 1，GORM 结构体零值不落列会把 0 洗成 1，
// 因此禁用态必须走列值明确的 map（地基已知坑）。
func (r *DataSourceRepo) Update(ctx context.Context, ds *entity.BiDataSource) error {
	return r.db.WithContext(ctx).Model(&entity.BiDataSource{}).
		Where("id = ?", ds.ID).
		Updates(map[string]any{
			"name":            ds.Name,
			"type":            ds.Type,
			"host":            ds.Host,
			"port":            ds.Port,
			"username":        ds.Username,
			"password_cipher": ds.PasswordCipher,
			"database_name":   ds.DatabaseName,
			"schema_name":     ds.SchemaName,
			"file_path":       ds.FilePath,
			"extra_params":    ds.ExtraParams,
			"status":          ds.Status,
			"remark":          ds.Remark,
		}).Error
}

// SetStatus 启停专用：单列 map 更新，绕开 default:1 陷阱。
func (r *DataSourceRepo) SetStatus(ctx context.Context, id uint, status int) error {
	return r.db.WithContext(ctx).Model(&entity.BiDataSource{}).
		Where("id = ?", id).
		Update("status", status).Error
}

func (r *DataSourceRepo) Get(ctx context.Context, id uint) (*entity.BiDataSource, error) {
	var ds entity.BiDataSource
	if err := r.db.WithContext(ctx).First(&ds, "id = ?", id).Error; err != nil {
		return nil, err
	}
	return &ds, nil
}

func (r *DataSourceRepo) Delete(ctx context.Context, id uint) error {
	return r.db.WithContext(ctx).Delete(&entity.BiDataSource{}, "id = ?", id).Error
}

func (r *DataSourceRepo) List(ctx context.Context, f DataSourceFilter) ([]entity.BiDataSource, int64, error) {
	f.Page.Normalize()
	tx := r.db.WithContext(ctx).Model(&entity.BiDataSource{})
	if f.Keyword != "" {
		tx = tx.Where(`name LIKE ? ESCAPE '\'`, "%"+escapeLike(f.Keyword)+"%")
	}
	if f.Type != "" {
		tx = tx.Where("type = ?", f.Type)
	}
	if f.Status != nil {
		tx = tx.Where("status = ?", *f.Status)
	}
	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var list []entity.BiDataSource
	q := tx.Order(orderOr(f.Page.Order(), "id DESC")).
		Offset(f.Page.Offset()).Limit(f.Page.PageSize)
	if err := q.Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

// Options 返回下拉所需的精简列。
func (r *DataSourceRepo) Options(ctx context.Context) ([]entity.BiDataSource, error) {
	var list []entity.BiDataSource
	err := r.db.WithContext(ctx).Model(&entity.BiDataSource{}).
		Select("id", "name", "type").Order("name ASC").Find(&list).Error
	return list, err
}

func (r *DataSourceRepo) ListByIDs(ctx context.Context, ids []uint) ([]entity.BiDataSource, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var list []entity.BiDataSource
	err := r.db.WithContext(ctx).Where("id IN ?", ids).Find(&list).Error
	return list, err
}

// CountByName 软删过滤下的重名计数；excludeID > 0 时排除自身。
func (r *DataSourceRepo) CountByName(ctx context.Context, name string, excludeID uint) (int64, error) {
	tx := r.db.WithContext(ctx).Model(&entity.BiDataSource{}).Where("name = ?", name)
	if excludeID > 0 {
		tx = tx.Where("id <> ?", excludeID)
	}
	var n int64
	err := tx.Count(&n).Error
	return n, err
}

// CountDatasetsByDataSource 删除数据源前的引用检查（B0503）。
func (r *DataSourceRepo) CountDatasetsByDataSource(ctx context.Context, dsID uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiDataSet{}).
		Where("datasource_id = ?", dsID).Count(&n).Error
	return n, err
}

// CountDatasetsByIDs 批量统计列表页 datasetCount，避免 N+1（DOC-02 §10）。
func (r *DataSourceRepo) CountDatasetsByIDs(ctx context.Context, ids []uint) (map[uint]int64, error) {
	out := make(map[uint]int64, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	// 结果结构体必须显式标 column：GORM 默认命名会把 DataSourceID 猜成 data_source_id，
	// 与这里的 SELECT datasource_id 对不上，扫描结果会静默变成 0。
	type row struct {
		DataSourceID uint  `gorm:"column:datasource_id"`
		Cnt          int64 `gorm:"column:cnt"`
	}
	var rows []row
	err := r.db.WithContext(ctx).Model(&entity.BiDataSet{}).
		Select("datasource_id, COUNT(*) AS cnt").
		Where("datasource_id IN ?", ids).
		Group("datasource_id").Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, x := range rows {
		out[x.DataSourceID] = x.Cnt
	}
	return out, nil
}

// CountAll 返回所有数据源数量（用于授权配额校验）。
func (r *DataSourceRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiDataSource{}).Count(&n).Error
	return n, err
}

// escapeLike 收敛用户输入里的 LIKE 通配符；配合 ESCAPE '\' 使用，
// 反斜杠必须最先转义，否则会二次转义后面的 \% \_。
func escapeLike(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `%`, `\%`)
	s = strings.ReplaceAll(s, `_`, `\_`)
	return s
}

func orderOr(order, fallback string) string {
	if order == "" {
		return fallback
	}
	return order
}
