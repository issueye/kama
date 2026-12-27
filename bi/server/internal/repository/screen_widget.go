package repository

import (
	"context"
	"errors"

	"gorm.io/gorm"

	"bi/internal/model/entity"
)

// WidgetBatchSize 单条 INSERT 的组件数上限：128 个组件 × 约 14 列会逼近部分驱动的
// 变量数上限（SQLite 经典限制 999），分批后每批不超过 ~700 个绑定参数。
const WidgetBatchSize = 50

// WidgetRepo 封装 bi_screen_widget。组件生命周期完全从属于大屏（DOC-02 §5.9）：
// 全量保存走"物理删旧 + 批量插新"，因此这里不提供软删方法。
type WidgetRepo struct{ db *gorm.DB }

// NewWidgetRepo 由 di 装配。
func NewWidgetRepo(db *gorm.DB) *WidgetRepo { return &WidgetRepo{db: db} }

// WithTx 返回把语句固定跑在 tx 上的仓储副本，供 service 在组件全量保存的事务内读现有组件。
func (r *WidgetRepo) WithTx(tx *gorm.DB) *WidgetRepo {
	if tx == nil {
		return r
	}
	return &WidgetRepo{db: tx}
}

// ListByScreen 按 z 升序取全部组件；z 相同再按 id 升序，保证"保存后顺序稳定"（DOC-02 §5.9 第 4 条）。
func (r *WidgetRepo) ListByScreen(ctx context.Context, screenID uint) ([]entity.BiScreenWidget, error) {
	var list []entity.BiScreenWidget
	err := r.db.WithContext(ctx).
		Where("screen_id = ?", screenID).
		Order("z asc, id asc").
		Find(&list).Error
	return list, err
}

// FindByID 只返回属于该大屏的组件，跨屏访问按不存在处理（DOC-02 §5.9 第 2 条）。
func (r *WidgetRepo) FindByID(ctx context.Context, screenID, widgetID uint) (*entity.BiScreenWidget, error) {
	var w entity.BiScreenWidget
	err := r.db.WithContext(ctx).Where("screen_id = ? AND id = ?", screenID, widgetID).First(&w).Error
	switch {
	case err == nil:
		return &w, nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return nil, nil
	default:
		return nil, err
	}
}

func (r *WidgetRepo) Create(ctx context.Context, w *entity.BiScreenWidget) error {
	return r.db.WithContext(ctx).Create(w).Error
}

// Update 显式列更新，理由同 ScreenRepo.Update：避免整行 Save 把带 default 标签的零值列写坏。
func (r *WidgetRepo) Update(ctx context.Context, screenID, widgetID uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&entity.BiScreenWidget{}).
		Where("screen_id = ? AND id = ?", screenID, widgetID).Updates(fields).Error
}

// Delete 物理删除单个组件（与 Replace 语义一致，不留软删墓碑）。
func (r *WidgetRepo) Delete(ctx context.Context, screenID, widgetID uint) (bool, error) {
	res := r.db.WithContext(ctx).Unscoped().
		Where("screen_id = ? AND id = ?", screenID, widgetID).
		Delete(&entity.BiScreenWidget{})
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

// NextZ 返回追加组件时应使用的 z（当前最大值 +1，空屏为 1），与全量保存"z 从 1 连续"一致。
func (r *WidgetRepo) NextZ(ctx context.Context, screenID uint) (int, error) {
	var maxZ *int
	err := r.db.WithContext(ctx).Model(&entity.BiScreenWidget{}).
		Where("screen_id = ?", screenID).
		Select("MAX(z)").Scan(&maxZ).Error
	if err != nil {
		return 0, err
	}
	if maxZ == nil {
		return 1, nil
	}
	return *maxZ + 1, nil
}

// Replace 在调用方给定的事务内，把该大屏的组件整体替换为 widgets：先物理删除全部旧组件，
// 再按切片顺序批量插入，插入后把自增 id 回写到 widgets（顺序不变，供 service 生成 tempId 映射）。
//
// 落库按主键是否已知拆成两批：带 id 的（更新项，显式主键插入，前端无需重新认领 id）
// 与不带 id 的（新增项，由数据库发号）。混在一条 INSERT 里，部分驱动会把显式的 0 当成真实主键值。
func (r *WidgetRepo) Replace(tx *gorm.DB, screenID uint, widgets []entity.BiScreenWidget) error {
	if tx == nil {
		return gorm.ErrInvalidDB
	}

	// 物理删除：组件不做软删，残留墓碑会让计数与渲染重复。
	if err := tx.Unscoped().Where("screen_id = ?", screenID).Delete(&entity.BiScreenWidget{}).Error; err != nil {
		return err
	}

	var keep, fresh []int
	for i := range widgets {
		if widgets[i].ID == 0 {
			fresh = append(fresh, i)
			continue
		}
		keep = append(keep, i)
	}
	// 先插新增项：数据库刚发过号，紧随其后的显式主键插入不受影响。
	for _, idxs := range [][]int{fresh, keep} {
		if err := insertWidgets(tx, widgets, idxs); err != nil {
			return err
		}
	}
	return nil
}

func insertWidgets(tx *gorm.DB, widgets []entity.BiScreenWidget, idxs []int) error {
	if len(idxs) == 0 {
		return nil
	}
	rows := make([]entity.BiScreenWidget, len(idxs))
	for k, i := range idxs {
		rows[k] = widgets[i]
	}
	if err := tx.CreateInBatches(&rows, WidgetBatchSize).Error; err != nil {
		return err
	}
	for k, i := range idxs {
		widgets[i].ID = rows[k].ID
	}
	return nil
}

// CountByScreen 用于列表页 widgetCount 与发布前的可读信息。
func (r *WidgetRepo) CountByScreen(ctx context.Context, screenID uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiScreenWidget{}).Where("screen_id = ?", screenID).Count(&n).Error
	return n, err
}

// CountByScreens 一次 GROUP BY 取多个大屏的组件数，避免列表接口 N+1（DOC-02 §10）。
// 返回的 map 只包含有组件的大屏，缺失即 0。
func (r *WidgetRepo) CountByScreens(ctx context.Context, screenIDs []uint) (map[uint]int64, error) {
	counts := make(map[uint]int64, len(screenIDs))
	if len(screenIDs) == 0 {
		return counts, nil
	}

	type row struct {
		ScreenID uint
		Num      int64
	}
	var rows []row
	err := r.db.WithContext(ctx).Model(&entity.BiScreenWidget{}).
		Select("screen_id", "COUNT(1) AS num").
		Where("screen_id IN ?", screenIDs).
		Group("screen_id").
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, item := range rows {
		counts[item.ScreenID] = item.Num
	}
	return counts, nil
}

// ExistingDatasetIDs 返回给定数据集中"存在且未软删"的 id 集合，
// 用于 DOC-02 §5.9 第 5 条：dataConfig.kind=dataset 时只校验存在性，不校验权限（取数时才校验）。
func (r *WidgetRepo) ExistingDatasetIDs(ctx context.Context, ids []uint) (map[uint]bool, error) {
	found := make(map[uint]bool, len(ids))
	if len(ids) == 0 {
		return found, nil
	}
	var kept []uint
	err := r.db.WithContext(ctx).Model(&entity.BiDataSet{}).
		Where("id IN ?", ids).
		Pluck("id", &kept).Error
	if err != nil {
		return nil, err
	}
	for _, id := range kept {
		found[id] = true
	}
	return found, nil
}
