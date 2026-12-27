package crud

import (
	"context"
	"errors"
	"strconv"
	"strings"

	adminRepo "kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/pagex"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

// 导出通用仓储层哨兵错误，业务调用方无需重复引入底层包
var (
	ErrNotFound  = adminRepo.ErrNotFound
	ErrDuplicate = adminRepo.ErrDuplicate
)

// FilterFunc 是 GORM 查询作用域/过滤函数
type FilterFunc func(db *gorm.DB) *gorm.DB

// IRepository 定义通用泛型仓储接口契约
type IRepository[T any] interface {
	FindPage(ctx context.Context, page, size int, filter FilterFunc, orders ...string) (*pagex.PageResult[T], error)
	FindByID(ctx context.Context, id string) (*T, error)
	Create(ctx context.Context, entity *T) error
	Update(ctx context.Context, id string, entity *T) error
	Delete(ctx context.Context, id string) error
	BatchDelete(ctx context.Context, ids []string) error
	UpdateField(ctx context.Context, id string, field string, value any) error
	BuildFilter(keyword string, searchFields []string, status *int, filters map[string]any) FilterFunc
	DB(ctx context.Context) *gorm.DB
}

// Repository 是基于 GORM 的通用泛型数据访问仓储实现
type Repository[T any] struct {
	db *gorm.DB
}

// NewRepository 创建泛型仓储实例
func NewRepository[T any](db *gorm.DB) *Repository[T] {
	return &Repository[T]{db: db}
}

// DB 获取绑定了上下文的底层 GORM 实例
func (r *Repository[T]) DB(ctx context.Context) *gorm.DB {
	return r.db.WithContext(ctx)
}

// FindPage 分页查询记录列表与总量，完全参数化防止 SQL 注入
func (r *Repository[T]) FindPage(ctx context.Context, page, size int, filter FilterFunc, orders ...string) (*pagex.PageResult[T], error) {
	if page < 1 {
		page = 1
	}
	if size <= 0 {
		size = pagex.DefaultPageSize
	}
	if size > pagex.MaxPageSize {
		size = pagex.MaxPageSize
	}

	var total int64
	countTx := r.db.WithContext(ctx).Model(new(T))
	if filter != nil {
		countTx = filter(countTx)
	}
	if err := countTx.Count(&total).Error; err != nil {
		return nil, adminRepo.Wrap(err)
	}

	list := make([]T, 0)
	listTx := r.db.WithContext(ctx).Model(new(T))
	if filter != nil {
		listTx = filter(listTx)
	}

	hasValidOrder := false
	for _, ord := range orders {
		ord = strings.TrimSpace(ord)
		if ord != "" && isSafeOrder(ord) {
			listTx = listTx.Order(ord)
			hasValidOrder = true
		}
	}
	if !hasValidOrder {
		pkCol := r.pkColumn()
		listTx = listTx.Order(pkCol + " desc")
	}

	offset := (page - 1) * size
	if err := listTx.Offset(offset).Limit(size).Find(&list).Error; err != nil {
		return nil, adminRepo.Wrap(err)
	}

	res := pagex.NewPageResult(list, total, pagex.Page{
		Page:     page,
		PageSize: size,
	})
	return &res, nil
}

// FindByID 根据主键查询单条记录，不存在时返回 ErrNotFound
func (r *Repository[T]) FindByID(ctx context.Context, id string) (*T, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, ErrNotFound
	}

	var item T
	pk := r.formatPK(id)
	pkCol := r.pkColumn()

	err := r.db.WithContext(ctx).Model(new(T)).Where(pkCol+" = ?", pk).First(&item).Error
	if err != nil {
		return nil, adminRepo.Wrap(err)
	}
	return &item, nil
}

// Create 插入单条实体
func (r *Repository[T]) Create(ctx context.Context, entity *T) error {
	if entity == nil {
		return errors.New("crud: cannot create nil entity")
	}
	return adminRepo.Wrap(r.db.WithContext(ctx).Create(entity).Error)
}

// Update 根据主键更新实体非零值字段，未命中返回 ErrNotFound
func (r *Repository[T]) Update(ctx context.Context, id string, entity *T) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return ErrNotFound
	}
	if entity == nil {
		return errors.New("crud: cannot update nil entity")
	}

	// 先验证记录存在性
	if _, err := r.FindByID(ctx, id); err != nil {
		return err
	}

	pk := r.formatPK(id)
	pkCol := r.pkColumn()

	res := r.db.WithContext(ctx).Model(new(T)).Where(pkCol+" = ?", pk).Updates(entity)
	return adminRepo.Wrap(res.Error)
}

// Delete 根据主键删除记录（支持 GORM 软删除或硬删除），未命中返回 ErrNotFound
func (r *Repository[T]) Delete(ctx context.Context, id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return ErrNotFound
	}

	// 先验证记录存在性
	if _, err := r.FindByID(ctx, id); err != nil {
		return err
	}

	pk := r.formatPK(id)
	pkCol := r.pkColumn()

	res := r.db.WithContext(ctx).Where(pkCol+" = ?", pk).Delete(new(T))
	return adminRepo.Wrap(res.Error)
}

// BatchDelete 根据主键列表批量删除记录
func (r *Repository[T]) BatchDelete(ctx context.Context, ids []string) error {
	if len(ids) == 0 {
		return nil
	}

	pkCol := r.pkColumn()
	pks := make([]any, 0, len(ids))
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id != "" {
			pks = append(pks, r.formatPK(id))
		}
	}
	if len(pks) == 0 {
		return nil
	}

	res := r.db.WithContext(ctx).Where(pkCol+" IN ?", pks).Delete(new(T))
	return adminRepo.Wrap(res.Error)
}

// UpdateField 更新指定字段单个值，安全校验列名，未命中返回 ErrNotFound
func (r *Repository[T]) UpdateField(ctx context.Context, id string, field string, value any) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return ErrNotFound
	}
	if _, err := r.FindByID(ctx, id); err != nil {
		return err
	}

	field = strings.TrimSpace(field)
	if !isSafeIdent(field) {
		return errors.New("crud: illegal field name")
	}

	colName := pagex.SnakeCase(field)
	pk := r.formatPK(id)
	pkCol := r.pkColumn()

	res := r.db.WithContext(ctx).Model(new(T)).Where(pkCol+" = ?", pk).Update(colName, value)
	return adminRepo.Wrap(res.Error)
}

// UpdateFields 批量更新多个字段
func (r *Repository[T]) UpdateFields(ctx context.Context, id string, fields map[string]any) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return ErrNotFound
	}
	if len(fields) == 0 {
		return nil
	}
	if _, err := r.FindByID(ctx, id); err != nil {
		return err
	}

	sanitized := make(map[string]any, len(fields))
	for k, v := range fields {
		k = strings.TrimSpace(k)
		if !isSafeIdent(k) {
			return errors.New("crud: illegal field name: " + k)
		}
		sanitized[pagex.SnakeCase(k)] = v
	}

	pk := r.formatPK(id)
	pkCol := r.pkColumn()

	res := r.db.WithContext(ctx).Model(new(T)).Where(pkCol+" = ?", pk).Updates(sanitized)
	return adminRepo.Wrap(res.Error)
}

// BuildFilter 构建标准通用组合过滤器（模糊搜索 + 状态过滤 + 额外字段过滤）
func (r *Repository[T]) BuildFilter(keyword string, searchFields []string, status *int, filters map[string]any) FilterFunc {
	return func(db *gorm.DB) *gorm.DB {
		// 1. 关键词多字段模糊匹配 (field1 LIKE ? OR field2 LIKE ?)
		kw := strings.TrimSpace(keyword)
		if kw != "" && len(searchFields) > 0 {
			likeVal := adminRepo.Like(kw)
			var subExpr *gorm.DB
			for _, f := range searchFields {
				f = strings.TrimSpace(f)
				if !isSafeIdent(f) {
					continue
				}
				col := pagex.SnakeCase(f)
				cond := col + " LIKE ?"
				if subExpr == nil {
					subExpr = r.db.Where(cond, likeVal)
				} else {
					subExpr = subExpr.Or(cond, likeVal)
				}
			}
			if subExpr != nil {
				db = db.Where(subExpr)
			}
		}

		// 2. 状态过滤
		if status != nil {
			db = db.Where("status = ?", *status)
		}

		// 3. 额外过滤条件
		for k, v := range filters {
			k = strings.TrimSpace(k)
			if !isSafeIdent(k) || v == nil {
				continue
			}
			col := pagex.SnakeCase(k)
			db = db.Where(col+" = ?", v)
		}

		return db
	}
}

// pkColumn 智能识别实体的主键列名（默认回退为 id）
func (r *Repository[T]) pkColumn() string {
	stmt := &gorm.Statement{DB: r.db}
	if err := stmt.Parse(new(T)); err == nil && stmt.Schema != nil {
		if pri := stmt.Schema.PrioritizedPrimaryField; pri != nil && pri.DBName != "" {
			return pri.DBName
		}
	}
	return "id"
}

// formatPK 智能转换主键参数类型（数值主键转为 uint64，字符串主键保留字符串）
func (r *Repository[T]) formatPK(id string) any {
	id = strings.TrimSpace(id)
	stmt := &gorm.Statement{DB: r.db}
	if err := stmt.Parse(new(T)); err == nil && stmt.Schema != nil {
		if pri := stmt.Schema.PrioritizedPrimaryField; pri != nil {
			switch pri.DataType {
			case schema.Uint, schema.Int:
				if n, err := strconv.ParseUint(id, 10, 64); err == nil {
					return n
				}
			}
			return id
		}
	}
	if n, err := strconv.ParseUint(id, 10, 64); err == nil {
		return n
	}
	return id
}

// isSafeIdent 检查标识符是否仅包含字母、数字、下划线与点，杜绝 SQL 注入
func isSafeIdent(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		switch {
		case r == '_' || r == '.':
		case r >= '0' && r <= '9', r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
		default:
			return false
		}
	}
	return true
}

// isSafeOrder 检查排序语句是否合法安全（如 "id desc", "sort_num asc, id desc"）
func isSafeOrder(ord string) bool {
	parts := strings.Split(ord, ",")
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		tokens := strings.Fields(part)
		if len(tokens) == 0 || len(tokens) > 2 {
			return false
		}
		if !isSafeIdent(tokens[0]) {
			return false
		}
		if len(tokens) == 2 {
			dir := strings.ToLower(tokens[1])
			if dir != "asc" && dir != "desc" {
				return false
			}
		}
	}
	return true
}
