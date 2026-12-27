// Package repository 是 GORM 的唯一使用层（DOC-02 §2.1 硬约束 3）：只做查询、分页与唯一性统计，
// 不写业务规则，不接受 gin.Context。
//
// 大屏域约定：查询"不存在"统一返回 (nil, nil)，由 service 翻译成 B0520/A0400，
// 避免每层都判一次 gorm.ErrRecordNotFound。
package repository

import (
	"context"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// ScreenFilter 是列表接口的筛选条件（DOC-04 §3.1 #41）。空字段表示不参与过滤。
type ScreenFilter struct {
	Keyword  string // 命中 name 或 code
	Category string
	Status   string
}

// ScreenRepo 封装 bi_screen 的读写。软删除由 gorm.DeletedAt 自动过滤，无需在条件里重复写。
type ScreenRepo struct{ db *gorm.DB }

// NewScreenRepo 由 di 装配（DOC-02 §5.2）。
func NewScreenRepo(db *gorm.DB) *ScreenRepo { return &ScreenRepo{db: db} }

// Transaction 开启一个元数据库事务，供 service 把"改大屏 + 写组件"合并成一次原子提交（DOC-02 §5.9）。
// 回调内用 WithTx 取仓储的事务副本做读写，否则语句会落到事务外的连接上。
func (r *ScreenRepo) Transaction(ctx context.Context, fn func(tx *gorm.DB) error) error {
	return r.db.WithContext(ctx).Transaction(fn)
}

// WithTx 返回一个把语句固定跑在 tx 上的仓储副本。事务内外的方法签名完全一致，
// service 不需要为每个查询再写一份 xxxIn 变体。
func (r *ScreenRepo) WithTx(tx *gorm.DB) *ScreenRepo {
	if tx == nil {
		return r
	}
	return &ScreenRepo{db: tx}
}

func (r *ScreenRepo) FindByID(ctx context.Context, id uint) (*entity.BiScreen, error) {
	return r.first(ctx, "id = ?", id)
}

func (r *ScreenRepo) FindByCode(ctx context.Context, code string) (*entity.BiScreen, error) {
	return r.first(ctx, "code = ?", code)
}

func (r *ScreenRepo) first(ctx context.Context, query string, args ...any) (*entity.BiScreen, error) {
	var s entity.BiScreen
	err := r.db.WithContext(ctx).Where(query, args...).First(&s).Error
	switch {
	case err == nil:
		return &s, nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return nil, nil
	default:
		return nil, err
	}
}

// List 分页查询。total 与 list 用同一条条件、两次独立 builder，避免 GORM 复用 statement 造成 count 被 find 污染。
func (r *ScreenRepo) List(ctx context.Context, p pagex.Page, f ScreenFilter) ([]entity.BiScreen, int64, error) {
	p.Normalize()

	base := func() *gorm.DB {
		q := r.db.WithContext(ctx).Model(&entity.BiScreen{})
		if kw := strings.TrimSpace(f.Keyword); kw != "" {
			like := "%" + screenLikePattern(kw) + "%"
			q = q.Where("name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\'", like, like)
		}
		if c := strings.TrimSpace(f.Category); c != "" {
			q = q.Where("category = ?", c)
		}
		if s := strings.TrimSpace(f.Status); s != "" {
			q = q.Where("status = ?", s)
		}
		return q
	}

	var total int64
	if err := base().Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var list []entity.BiScreen
	if err := base().Order(screenOrderClause(p.Sort)).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

func (r *ScreenRepo) Create(ctx context.Context, s *entity.BiScreen) error {
	return r.db.WithContext(ctx).Create(s).Error
}

// Update 只写 fields 里显式给出的列。
// 不用整行 Save：bi_screen 的 status/width/height/fit_mode/theme 带 default 标签，
// 整行写会把 Go 侧零值列按"有值"落库，把数据写脏（DOC-02 §3.1 与实体注释）。
func (r *ScreenRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&entity.BiScreen{}).Where("id = ?", id).Updates(fields).Error
}

// UpdateStatus 状态机专用：status 必改，publishAt 非 nil 时才一并落 publish_at，
// 传 nil 表示保留上次发布时间（下线/回草稿不抹掉审计字段）。
// publishToken 非 nil 时才一并落 publish_token：令牌只在首次发布时铸造一次（DOC-04 §3.7），
// 传 nil 表示这次状态变更不动令牌。
func (r *ScreenRepo) UpdateStatus(ctx context.Context, id uint, status string, publishAt *time.Time, publishToken *string) error {
	fields := map[string]any{"status": status}
	if publishAt != nil {
		fields["publish_at"] = *publishAt
	}
	if publishToken != nil {
		fields["publish_token"] = *publishToken
	}
	return r.Update(ctx, id, fields)
}

// Delete 软删除大屏，返回是否真的删到行（未删到说明不存在或已被删）。
// 组件的物理删除由 service 在同一事务里调 WidgetRepo.Replace 完成（组件生命周期从属于大屏）。
func (r *ScreenRepo) Delete(ctx context.Context, id uint) (bool, error) {
	res := r.db.WithContext(ctx).Delete(&entity.BiScreen{}, id)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

// CountByCode code 是数据库唯一（uk_screen_code，软删也不释放），excludeID>0 时排除自身。
func (r *ScreenRepo) CountByCode(ctx context.Context, code string, excludeID uint) (int64, error) {
	return r.count(ctx, "code = ?", excludeID, code)
}

// CountByName name 只建普通索引（DOC-02 §3.3），唯一性必须由仓储显式校验。
func (r *ScreenRepo) CountByName(ctx context.Context, name string, excludeID uint) (int64, error) {
	return r.count(ctx, "name = ?", excludeID, name)
}

func (r *ScreenRepo) count(ctx context.Context, query string, excludeID uint, arg string) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Model(&entity.BiScreen{}).Where(query, arg)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, q.Count(&n).Error
}

// CategoryOptions 供前端"类别"下拉（DOC-04 §3.1 #41 的筛选条件），过滤空串并去重排序。
func (r *ScreenRepo) CategoryOptions(ctx context.Context) ([]string, error) {
	var cats []string
	err := r.db.WithContext(ctx).Model(&entity.BiScreen{}).
		Where("category <> ''").Distinct().Order("category asc").Pluck("category", &cats).Error
	if err != nil {
		return nil, err
	}
	if cats == nil {
		cats = []string{}
	}
	return cats, nil
}

// screenSortClause 只接受白名单列，sort 参数因此不可能注入 SQL；未识别的输入回落默认排序。
var screenSortColumns = map[string]string{
	"createdAt": "created_at",
	"updatedAt": "updated_at",
	"name":      "name",
	"status":    "status",
	"id":        "id",
}

func screenOrderClause(sort string) string {
	field, dir, _ := strings.Cut(strings.TrimSpace(sort), ":")
	col, ok := screenSortColumns[strings.TrimSpace(field)]
	if !ok {
		return "updated_at desc"
	}
	if strings.EqualFold(strings.TrimSpace(dir), "asc") {
		return col + " asc"
	}
	return col + " desc"
}

// ListIDsByStatus 返回指定状态的大屏主键（升序）。
// 投放取数白名单需要汇总「全部已发布大屏」引用的数据集，故只取主键、不取整行。
func (r *ScreenRepo) ListIDsByStatus(ctx context.Context, status string) ([]uint, error) {
	var ids []uint
	if err := r.db.WithContext(ctx).Model(&entity.BiScreen{}).
		Where("status = ?", status).Order("id ASC").Pluck("id", &ids).Error; err != nil {
		return nil, err
	}
	return ids, nil
}

// CountAll 返回所有大屏数量（用于授权配额校验）。
func (r *ScreenRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiScreen{}).Count(&n).Error
	return n, err
}

// 名字带域前缀：repository 包由三个域共用，私有辅助不复用彼此的实现。
// screenLikePattern 转义 LIKE 通配符，用户输入的 % 与 _ 按字面量匹配。
func screenLikePattern(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
