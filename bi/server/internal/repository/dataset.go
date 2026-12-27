package repository

import (
	"context"
	"fmt"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// DatasetFilter 是数据集列表查询条件。
type DatasetFilter struct {
	Keyword      string
	DataSourceID *uint
	Status       *int
	Page         pagex.Page
}

// DatasetRepo 管理 bi_dataset。删除前的组件引用检查用 LIKE 扫描 data_config_json，
// 属尽力而为的兜底（组件域规范化 JSON 后仍兼容）。
type DatasetRepo struct{ db *gorm.DB }

func NewDatasetRepo(db *gorm.DB) *DatasetRepo { return &DatasetRepo{db: db} }

func (r *DatasetRepo) Create(ctx context.Context, d *entity.BiDataSet) error {
	return r.db.WithContext(ctx).Create(d).Error
}

// Update 全列 map 更新：status 的 default:1 陷阱同 DataSourceRepo.Update。
func (r *DatasetRepo) Update(ctx context.Context, d *entity.BiDataSet) error {
	return r.db.WithContext(ctx).Model(&entity.BiDataSet{}).
		Where("id = ?", d.ID).
		Updates(map[string]any{
			"name":          d.Name,
			"datasource_id": d.DataSourceID,
			"sql_text":      d.SQLText,
			"params_json":   d.ParamsJSON,
			"fields_json":   d.FieldsJSON,
			"status":        d.Status,
			"remark":        d.Remark,
			"creator_id":    d.CreatorID,
		}).Error
}

func (r *DatasetRepo) SetStatus(ctx context.Context, id uint, status int) error {
	return r.db.WithContext(ctx).Model(&entity.BiDataSet{}).
		Where("id = ?", id).
		Update("status", status).Error
}

func (r *DatasetRepo) Get(ctx context.Context, id uint) (*entity.BiDataSet, error) {
	var d entity.BiDataSet
	if err := r.db.WithContext(ctx).First(&d, "id = ?", id).Error; err != nil {
		return nil, err
	}
	return &d, nil
}

func (r *DatasetRepo) Delete(ctx context.Context, id uint) error {
	return r.db.WithContext(ctx).Delete(&entity.BiDataSet{}, "id = ?", id).Error
}

func (r *DatasetRepo) List(ctx context.Context, f DatasetFilter) ([]entity.BiDataSet, int64, error) {
	f.Page.Normalize()
	tx := r.db.WithContext(ctx).Model(&entity.BiDataSet{})
	if f.Keyword != "" {
		tx = tx.Where(`name LIKE ? ESCAPE '\'`, "%"+escapeLike(f.Keyword)+"%")
	}
	if f.DataSourceID != nil {
		tx = tx.Where("datasource_id = ?", *f.DataSourceID)
	}
	if f.Status != nil {
		tx = tx.Where("status = ?", *f.Status)
	}
	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var list []entity.BiDataSet
	q := tx.Order(orderOr(f.Page.Order(), "id DESC")).
		Offset(f.Page.Offset()).Limit(f.Page.PageSize)
	if err := q.Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

// Options 返回组件绑定下拉所需列（含 params/fields 元数据，DOC-04 §3.1 #32）。
func (r *DatasetRepo) Options(ctx context.Context) ([]entity.BiDataSet, error) {
	var list []entity.BiDataSet
	err := r.db.WithContext(ctx).Model(&entity.BiDataSet{}).
		Select("id", "name", "datasource_id", "params_json", "fields_json").
		Where("status = ?", entity.StatusEnabled).
		Order("name ASC").Find(&list).Error
	return list, err
}

// CountByName 软删过滤下的重名计数（DOC-02 §3.3）。
func (r *DatasetRepo) CountByName(ctx context.Context, name string, excludeID uint) (int64, error) {
	tx := r.db.WithContext(ctx).Model(&entity.BiDataSet{}).Where("name = ?", name)
	if excludeID > 0 {
		tx = tx.Where("id <> ?", excludeID)
	}
	var n int64
	err := tx.Count(&n).Error
	return n, err
}

// CountAll 返回所有数据集数量（用于授权配额校验）。
func (r *DatasetRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiDataSet{}).Count(&n).Error
	return n, err
}

// CountWidgetRefs 统计引用该数据集的组件数（删除保护，DOC-04 §3.6）。
// data_config_json 由前端透传存储，紧凑与半空格两种序列化形态都要覆盖；
// 值后缀 , 或 } 防止 datasetId 前缀误伤（1 不匹配 10）。
func (r *DatasetRepo) CountWidgetRefs(ctx context.Context, datasetID uint) (int64, error) {
	id := fmt.Sprintf("%d", datasetID)
	compact := `"datasetId":` + id
	spaced := `"datasetId": ` + id
	// 显式括号包住 OR 组，避免与 GORM 自动追加的 deleted_at 条件同级吞掉软删过滤。
	cond := "(data_config_json LIKE ? OR data_config_json LIKE ? OR data_config_json LIKE ? OR data_config_json LIKE ?)"
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiScreenWidget{}).
		Where(cond, "%"+compact+",%", "%"+compact+"}%", "%"+spaced+",%", "%"+spaced+"}%").
		Count(&n).Error
	return n, err
}
