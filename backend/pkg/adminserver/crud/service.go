package crud

import (
	"context"
	"errors"
	"fmt"
	"strings"

	adminSvc "kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
)

// ListRequest 封装通用的分页、关键词搜索与业务过滤入参
type ListRequest struct {
	Page     int            `form:"page" json:"page"`
	PageSize int            `form:"pageSize" json:"pageSize"`
	Keyword  string         `form:"keyword" json:"keyword"`
	Status   *int           `form:"status" json:"status"`
	Sort     string         `form:"sort" json:"sort"`
	Filters  map[string]any `json:"filters,omitempty"`
}

// 钩子函数签名定义
type (
	HookBeforeFunc[T any]   func(ctx context.Context, entity *T) error
	HookAfterFunc[T any]    func(ctx context.Context, entity *T) error
	HookBeforeIDFunc[T any] func(ctx context.Context, id string, entity *T) error
	HookAfterIDFunc[T any]  func(ctx context.Context, id string, entity *T) error
	HookIDFunc              func(ctx context.Context, id string) error
)

// IService 定义泛型服务契约，供 Handler 或上层消费
type IService[T any] interface {
	List(ctx context.Context, req ListRequest) (*pagex.PageResult[T], error)
	Get(ctx context.Context, id string) (*T, error)
	Create(ctx context.Context, entity *T) error
	Update(ctx context.Context, id string, entity *T) error
	Delete(ctx context.Context, id string) error
	BatchDelete(ctx context.Context, ids []string) error
	UpdateStatus(ctx context.Context, id string, status int) error
	Repo() IRepository[T]
}

// ServiceOption 是 Service 的功能配置函数
type ServiceOption[T any] func(*Service[T])

// Service 是通用泛型业务服务实现
type Service[T any] struct {
	repo         IRepository[T]
	searchFields []string
	defaultOrder string

	beforeCreate HookBeforeFunc[T]
	afterCreate  HookAfterFunc[T]
	beforeUpdate HookBeforeIDFunc[T]
	afterUpdate  HookAfterIDFunc[T]
	beforeDelete HookIDFunc
	afterDelete  HookIDFunc
}

// NewService 创建泛型服务实例
func NewService[T any](repo IRepository[T], opts ...ServiceOption[T]) *Service[T] {
	s := &Service[T]{
		repo:         repo,
		searchFields: make([]string, 0),
		defaultOrder: "",
	}
	for _, opt := range opts {
		if opt != nil {
			opt(s)
		}
	}
	return s
}

// WithSearchFields 配置关键词模糊搜索匹配的字段列表
func WithSearchFields[T any](fields ...string) ServiceOption[T] {
	return func(s *Service[T]) {
		s.searchFields = append(s.searchFields, fields...)
	}
}

// WithDefaultOrder 配置列表默认排序规则（如 "created_at desc"）
func WithDefaultOrder[T any](order string) ServiceOption[T] {
	return func(s *Service[T]) {
		s.defaultOrder = strings.TrimSpace(order)
	}
}

// WithBeforeCreate 注册创建前生命周期钩子
func WithBeforeCreate[T any](fn HookBeforeFunc[T]) ServiceOption[T] {
	return func(s *Service[T]) {
		s.beforeCreate = fn
	}
}

// WithAfterCreate 注册创建后生命周期钩子
func WithAfterCreate[T any](fn HookAfterFunc[T]) ServiceOption[T] {
	return func(s *Service[T]) {
		s.afterCreate = fn
	}
}

// WithBeforeUpdate 注册更新前生命周期钩子
func WithBeforeUpdate[T any](fn HookBeforeIDFunc[T]) ServiceOption[T] {
	return func(s *Service[T]) {
		s.beforeUpdate = fn
	}
}

// WithAfterUpdate 注册更新后生命周期钩子
func WithAfterUpdate[T any](fn HookAfterIDFunc[T]) ServiceOption[T] {
	return func(s *Service[T]) {
		s.afterUpdate = fn
	}
}

// WithBeforeDelete 注册删除前生命周期钩子
func WithBeforeDelete[T any](fn HookIDFunc) ServiceOption[T] {
	return func(s *Service[T]) {
		s.beforeDelete = fn
	}
}

// WithAfterDelete 注册删除后生命周期钩子
func WithAfterDelete[T any](fn HookIDFunc) ServiceOption[T] {
	return func(s *Service[T]) {
		s.afterDelete = fn
	}
}

// Repo 返回内部使用的仓储实例
func (s *Service[T]) Repo() IRepository[T] {
	return s.repo
}

// SetSearchFields 动态重设模糊搜索字段列表
func (s *Service[T]) SetSearchFields(fields ...string) {
	s.searchFields = fields
}

// SetDefaultOrder 动态重设默认排序规则
func (s *Service[T]) SetDefaultOrder(order string) {
	s.defaultOrder = strings.TrimSpace(order)
}

// SetBeforeCreate 注册或覆盖创建前钩子
func (s *Service[T]) SetBeforeCreate(fn HookBeforeFunc[T]) {
	s.beforeCreate = fn
}

// SetAfterCreate 注册或覆盖创建后钩子
func (s *Service[T]) SetAfterCreate(fn HookAfterFunc[T]) {
	s.afterCreate = fn
}

// SetBeforeUpdate 注册或覆盖更新前钩子
func (s *Service[T]) SetBeforeUpdate(fn HookBeforeIDFunc[T]) {
	s.beforeUpdate = fn
}

// SetAfterUpdate 注册或覆盖更新后钩子
func (s *Service[T]) SetAfterUpdate(fn HookAfterIDFunc[T]) {
	s.afterUpdate = fn
}

// SetBeforeDelete 注册或覆盖删除前钩子
func (s *Service[T]) SetBeforeDelete(fn HookIDFunc) {
	s.beforeDelete = fn
}

// SetAfterDelete 注册或覆盖删除后钩子
func (s *Service[T]) SetAfterDelete(fn HookIDFunc) {
	s.afterDelete = fn
}

// List 分页查询记录列表
func (s *Service[T]) List(ctx context.Context, req ListRequest) (*pagex.PageResult[T], error) {
	page := req.Page
	if page < 1 {
		page = 1
	}
	size := req.PageSize
	if size <= 0 {
		size = pagex.DefaultPageSize
	}
	if size > pagex.MaxPageSize {
		size = pagex.MaxPageSize
	}

	order := ""
	if req.Sort != "" {
		p := pagex.Page{Sort: req.Sort}
		order = p.Order()
	}
	if order == "" {
		order = s.defaultOrder
	}

	filter := s.repo.BuildFilter(req.Keyword, s.searchFields, req.Status, req.Filters)

	var orders []string
	if order != "" {
		orders = append(orders, order)
	}

	res, err := s.repo.FindPage(ctx, page, size, filter, orders...)
	if err != nil {
		return nil, s.wrapError(err, "")
	}
	return res, nil
}

// Get 根据主键查询记录详情
func (s *Service[T]) Get(ctx context.Context, id string) (*T, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("id 不能为空"))
	}

	item, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return nil, s.wrapError(err, id)
	}
	return item, nil
}

// Create 创建实体，执行 BeforeCreate 与 AfterCreate 生命周期钩子
func (s *Service[T]) Create(ctx context.Context, entity *T) error {
	if entity == nil {
		return errcode.New(errcode.A0100, errcode.WithMsg("创建对象不能为空"))
	}

	if s.beforeCreate != nil {
		if err := s.beforeCreate(ctx, entity); err != nil {
			return s.wrapHookError(err)
		}
	}

	if err := s.repo.Create(ctx, entity); err != nil {
		return s.wrapError(err, "")
	}

	if s.afterCreate != nil {
		if err := s.afterCreate(ctx, entity); err != nil {
			return s.wrapHookError(err)
		}
	}

	return nil
}

// Update 更新实体，执行 BeforeUpdate 与 AfterUpdate 生命周期钩子
func (s *Service[T]) Update(ctx context.Context, id string, entity *T) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return errcode.New(errcode.A0100, errcode.WithMsg("id 不能为空"))
	}
	if entity == nil {
		return errcode.New(errcode.A0100, errcode.WithMsg("更新对象不能为空"))
	}

	if s.beforeUpdate != nil {
		if err := s.beforeUpdate(ctx, id, entity); err != nil {
			return s.wrapHookError(err)
		}
	}

	if err := s.repo.Update(ctx, id, entity); err != nil {
		return s.wrapError(err, id)
	}

	if s.afterUpdate != nil {
		if err := s.afterUpdate(ctx, id, entity); err != nil {
			return s.wrapHookError(err)
		}
	}

	return nil
}

// Delete 删除记录，执行 BeforeDelete 与 AfterDelete 生命周期钩子
func (s *Service[T]) Delete(ctx context.Context, id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return errcode.New(errcode.A0100, errcode.WithMsg("id 不能为空"))
	}

	if s.beforeDelete != nil {
		if err := s.beforeDelete(ctx, id); err != nil {
			return s.wrapHookError(err)
		}
	}

	if err := s.repo.Delete(ctx, id); err != nil {
		return s.wrapError(err, id)
	}

	if s.afterDelete != nil {
		if err := s.afterDelete(ctx, id); err != nil {
			return s.wrapHookError(err)
		}
	}

	return nil
}

// BatchDelete 批量删除记录，对每个 ID 依次触发 BeforeDelete 与 AfterDelete 钩子
func (s *Service[T]) BatchDelete(ctx context.Context, ids []string) error {
	if len(ids) == 0 {
		return errcode.New(errcode.A0100, errcode.WithMsg("删除 id 列表不能为空"))
	}

	cleanIDs := make([]string, 0, len(ids))
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id != "" {
			cleanIDs = append(cleanIDs, id)
		}
	}
	if len(cleanIDs) == 0 {
		return errcode.New(errcode.A0100, errcode.WithMsg("删除 id 列表不能为空"))
	}

	if s.beforeDelete != nil {
		for _, id := range cleanIDs {
			if err := s.beforeDelete(ctx, id); err != nil {
				return s.wrapHookError(err)
			}
		}
	}

	if err := s.repo.BatchDelete(ctx, cleanIDs); err != nil {
		return s.wrapError(err, "")
	}

	if s.afterDelete != nil {
		for _, id := range cleanIDs {
			if err := s.afterDelete(ctx, id); err != nil {
				return s.wrapHookError(err)
			}
		}
	}

	return nil
}

// UpdateStatus 快速切换记录状态
func (s *Service[T]) UpdateStatus(ctx context.Context, id string, status int) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return errcode.New(errcode.A0100, errcode.WithMsg("id 不能为空"))
	}

	if err := s.repo.UpdateField(ctx, id, "status", status); err != nil {
		return s.wrapError(err, id)
	}
	return nil
}

// wrapError 把底层哨兵或未知错误翻译为统一业务错误 BizError
func (s *Service[T]) wrapError(err error, id string) error {
	if err == nil {
		return nil
	}
	if biz := adminSvc.AsBizError(err); biz != nil {
		return biz
	}
	if errors.Is(err, ErrNotFound) {
		msg := "记录不存在"
		if id != "" {
			msg = fmt.Sprintf("记录不存在（id=%s）", id)
		}
		return errcode.New(errcode.A0400, errcode.WithMsg(msg))
	}
	if errors.Is(err, ErrDuplicate) {
		return errcode.New(errcode.A0100, errcode.WithMsg("记录已存在或唯一键冲突"))
	}
	return adminSvc.Unexpected(err)
}

// wrapHookError 将钩子返回的业务错误或一般错误统一为 BizError
func (s *Service[T]) wrapHookError(err error) error {
	if err == nil {
		return nil
	}
	if biz := adminSvc.AsBizError(err); biz != nil {
		return biz
	}
	return errcode.New(errcode.A0100, errcode.WithMsg(err.Error()))
}
