package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"license/internal/bizcode"
	"license/internal/model/entity"
	"license/internal/repository"
)

// CustomerService 承载客户域：被授权方主数据的增删改查。
//
// 客户是可选的主数据：签发时选中客户只是把名称带入「授权对象」快照，
// 授权记录不依赖客户存活（改名不回写、删除受引用保护）。
type CustomerService struct {
	customers *repository.CustomerRepo
	licenses  *repository.LicenseRepo
	audit     AuditLogger
}

func NewCustomerService(customers *repository.CustomerRepo, licenses *repository.LicenseRepo, audit AuditLogger) *CustomerService {
	return &CustomerService{customers: customers, licenses: licenses, audit: audit}
}

// CustomerView 是客户视图；LicenseCount 为该客户的授权记录数。
type CustomerView struct {
	ID           uint      `json:"id"`
	Name         string    `json:"name"`
	Contact      string    `json:"contact"`
	Phone        string    `json:"phone"`
	Email        string    `json:"email"`
	Remark       string    `json:"remark"`
	LicenseCount int64     `json:"licenseCount"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

// CustomerRef 是授权视图里的客户摘要。
type CustomerRef struct {
	ID   uint   `json:"id"`
	Name string `json:"name"`
}

// CustomerReq 是新建 / 修改客户的入参。
type CustomerReq struct {
	Name    string `json:"name"`
	Contact string `json:"contact"`
	Phone   string `json:"phone"`
	Email   string `json:"email"`
	Remark  string `json:"remark"`
}

func (r *CustomerReq) normalize() *errcode.BizError {
	r.Name = strings.TrimSpace(r.Name)
	r.Contact = strings.TrimSpace(r.Contact)
	r.Phone = strings.TrimSpace(r.Phone)
	r.Email = strings.TrimSpace(r.Email)
	r.Remark = strings.TrimSpace(r.Remark)
	if r.Name == "" {
		return ParamErr(FieldError{Field: "name", Message: "客户名称不能为空"})
	}
	if len([]rune(r.Name)) > 128 {
		return ParamErr(FieldError{Field: "name", Message: "客户名称不能超过 128 个字符"})
	}
	if r.Email != "" && !emailRe.MatchString(r.Email) {
		return ParamErr(FieldError{Field: "email", Message: "邮箱格式不正确"})
	}
	return nil
}

// Create 新建客户；名称重复按字段错误拒绝。
func (s *CustomerService) Create(ctx context.Context, req CustomerReq, operator, ip string) (*CustomerView, error) {
	if biz := req.normalize(); biz != nil {
		return nil, biz
	}
	if n, err := s.customers.CountByName(ctx, req.Name, 0); err != nil {
		return nil, unexpected(err)
	} else if n > 0 {
		return nil, ParamErr(FieldError{Field: "name", Message: "客户名称已存在"})
	}
	row := &entity.LicenseCustomer{Name: req.Name, Contact: req.Contact, Phone: req.Phone, Email: req.Email, Remark: req.Remark}
	if err := s.customers.Create(ctx, row); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, ParamErr(FieldError{Field: "name", Message: "客户名称已存在"})
		}
		return nil, unexpected(err)
	}
	auditLog(ctx, s.audit, operator, ActCustomerCreate, "新建客户 "+row.Name, ip)
	view := toCustomerView(row, 0)
	return &view, nil
}

// Update 修改客户资料；名称改成别人已用的按字段错误拒绝。
func (s *CustomerService) Update(ctx context.Context, id uint, req CustomerReq, operator, ip string) (*CustomerView, error) {
	if biz := req.normalize(); biz != nil {
		return nil, biz
	}
	row, err := s.customers.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "客户"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	if n, err := s.customers.CountByName(ctx, req.Name, id); err != nil {
		return nil, unexpected(err)
	} else if n > 0 {
		return nil, ParamErr(FieldError{Field: "name", Message: "客户名称已存在"})
	}
	row.Name, row.Contact, row.Phone, row.Email, row.Remark = req.Name, req.Contact, req.Phone, req.Email, req.Remark
	if err := s.customers.Update(ctx, row); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, ParamErr(FieldError{Field: "name", Message: "客户名称已存在"})
		}
		return nil, unexpected(err)
	}
	auditLog(ctx, s.audit, operator, ActCustomerUpdate, "更新客户 "+row.Name, ip)
	return s.Get(ctx, id)
}

// Delete 删除客户；已有授权记录引用时拒绝（B0515）。
func (s *CustomerService) Delete(ctx context.Context, id uint, operator, ip string) error {
	row, err := s.customers.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "客户"); hit {
			return biz
		}
		return unexpected(err)
	}
	n, err := s.licenses.CountByCustomer(ctx, id)
	if err != nil {
		return unexpected(err)
	}
	if n > 0 {
		return errcode.New(bizcode.B0515, errcode.WithMsg(fmt.Sprintf("客户 %s 已被 %d 条授权记录引用，不能删除", row.Name, n)))
	}
	if err := s.customers.Delete(ctx, id); err != nil {
		return unexpected(err)
	}
	auditLog(ctx, s.audit, operator, ActCustomerDelete, "删除客户 "+row.Name, ip)
	return nil
}

// List 分页查询客户。
func (s *CustomerService) List(ctx context.Context, p pagex.Page, keyword string) (*pagex.PageResult[CustomerView], error) {
	list, total, err := s.customers.List(ctx, p, strings.TrimSpace(keyword))
	if err != nil {
		return nil, unexpected(err)
	}
	ids := make([]uint, 0, len(list))
	for i := range list {
		ids = append(ids, list[i].ID)
	}
	counts, err := s.licenses.CountByCustomers(ctx, ids)
	if err != nil {
		return nil, unexpected(err)
	}
	views := make([]CustomerView, 0, len(list))
	for i := range list {
		views = append(views, toCustomerView(&list[i], counts[list[i].ID]))
	}
	result := pagex.NewPageResult(views, total, p)
	return &result, nil
}

// Get 客户详情。
func (s *CustomerService) Get(ctx context.Context, id uint) (*CustomerView, error) {
	row, err := s.customers.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "客户"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	n, err := s.licenses.CountByCustomer(ctx, id)
	if err != nil {
		return nil, unexpected(err)
	}
	view := toCustomerView(row, n)
	return &view, nil
}

// Options 返回客户简表（签发下拉数据源，按名称排序）。
func (s *CustomerService) Options(ctx context.Context) ([]CustomerRef, error) {
	list, err := s.customers.ListAll(ctx)
	if err != nil {
		return nil, unexpected(err)
	}
	out := make([]CustomerRef, 0, len(list))
	for i := range list {
		out = append(out, CustomerRef{ID: list[i].ID, Name: list[i].Name})
	}
	return out, nil
}

// Resolve 供签发链路：按 ID 取客户；不存在按签发闸门拒绝（B0510）。
func (s *CustomerService) Resolve(ctx context.Context, id uint) (*entity.LicenseCustomer, error) {
	row, err := s.customers.FindByID(ctx, id)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, errcode.With(errcode.A0100, "客户不存在",
				FieldErrorsData{FieldErrors: map[string]string{"customerId": "客户不存在"}})
		}
		return nil, unexpected(err)
	}
	return row, nil
}

func toCustomerView(c *entity.LicenseCustomer, licenseCount int64) CustomerView {
	return CustomerView{
		ID: c.ID, Name: c.Name, Contact: c.Contact, Phone: c.Phone, Email: c.Email, Remark: c.Remark,
		LicenseCount: licenseCount, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}
