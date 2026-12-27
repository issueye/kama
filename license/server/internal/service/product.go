package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
	"license/internal/bizcode"
	"license/internal/model/entity"
	"license/internal/repository"
)

// ProductService 承载产品域：注册文件的解析 / 导入 / 替换、启停、删除与查询。
//
// 产品是"通用型签发端"的核心抽象：每个可被签发的系统 = 一份注册文件 = 一个产品。
// 版本 / 配额 / 功能白名单全部以产品落库的注册文件为事实源，本服务与共享内核都不内置
// 任何产品的定义；签发侧按 ValidateAgainstRegistry 校验，防内部误签。
type ProductService struct {
	products *repository.ProductRepo
	licenses *repository.LicenseRepo
	audit    AuditLogger
	builtin  map[string][]byte // 内置种子：code → 注册文件（启动时 EnsureBuiltin 幂等写入）
}

func NewProductService(products *repository.ProductRepo, licenses *repository.LicenseRepo, audit AuditLogger) *ProductService {
	return &ProductService{products: products, licenses: licenses, audit: audit, builtin: map[string][]byte{}}
}

// RegisterBuiltin 登记一份内置产品种子（幂等：只在不存在时插入）。
func (s *ProductService) RegisterBuiltin(code string, registryJSON []byte) {
	s.builtin[code] = registryJSON
}

// EnsureBuiltin 幂等写入全部内置产品：已存在（不论启停、不论注册文件是否被替换）的编码一律跳过，
// 用户在页面上的修改不会被重启覆盖。
func (s *ProductService) EnsureBuiltin(ctx context.Context) error {
	for code, data := range s.builtin {
		if _, err := s.products.FindByCode(ctx, code); err == nil {
			continue
		} else if !errors.Is(err, repository.ErrNotFound) {
			return unexpected(err)
		}
		if _, _, err := s.Import(ctx, data, "内置产品", "system", ""); err != nil {
			return err
		}
	}
	return nil
}

// ProductSummaryView 是产品列表 / 详情共用的摘要视图；各 count 由注册文件解析得出。
type ProductSummaryView struct {
	ID            uint      `json:"id"`
	Code          string    `json:"code"`
	Name          string    `json:"name"`
	Version       string    `json:"version"`
	Status        string    `json:"status"`
	EditionCount  int       `json:"editionCount"`
	QuotaCount    int       `json:"quotaCount"`
	FeatureCount  int       `json:"featureCount"`
	ResourceCount int       `json:"resourceCount"`
	LicenseCount  int64     `json:"licenseCount"`
	Remark        string    `json:"remark"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

// ProductDetailView 在摘要上追加解析后的完整注册文件（签发表单按它动态渲染）。
type ProductDetailView struct {
	ProductSummaryView
	Registry *quota.Registry `json:"registry"`
}

// ImportProductReq 是导入 / 替换注册文件的入参：content 与 registry 二选一。
type ImportProductReq struct {
	Content  string          `json:"content"`
	Registry json.RawMessage `json:"registry"`
	Remark   string          `json:"remark"`
}

// Import 解析并校验注册文件，按编码 upsert：不存在则创建（created=true），存在则整份覆盖。
// 通配注册文件（system="*"）不允许作为产品导入——签发必须绑定具体产品。
func (s *ProductService) Import(ctx context.Context, data []byte, remark, operator, ip string) (*ProductDetailView, bool, error) {
	reg, err := ParseRegistry(data)
	if err != nil {
		return nil, false, err
	}
	if reg.System == "*" {
		return nil, false, errcode.New(bizcode.B0517, errcode.WithMsg("通配注册文件（system=\"*\"）不能作为产品导入：签发必须绑定具体产品"))
	}
	canonical, err := CanonicalRegistry(reg)
	if err != nil {
		return nil, false, unexpected(err)
	}

	created := false
	existing, err := s.products.FindByCode(ctx, reg.System)
	switch {
	case err == nil:
		existing.Name, existing.Version, existing.Registry = reg.SystemName, reg.Version, string(canonical)
		if strings.TrimSpace(remark) != "" {
			existing.Remark = strings.TrimSpace(remark)
		}
		if err := s.products.Update(ctx, existing); err != nil {
			return nil, false, unexpected(err)
		}
	case errors.Is(err, repository.ErrNotFound):
		existing = &entity.LicenseProduct{
			Code: reg.System, Name: reg.SystemName, Version: reg.Version,
			Status: entity.ProductStatusEnabled, Registry: string(canonical), Remark: strings.TrimSpace(remark),
		}
		if err := s.products.Create(ctx, existing); err != nil {
			if errors.Is(err, repository.ErrDuplicate) {
				return nil, false, errcode.New(errcode.A0100, errcode.WithMsg(fmt.Sprintf("产品编码 %s 已存在", reg.System)))
			}
			return nil, false, unexpected(err)
		}
		created = true
	default:
		return nil, false, unexpected(err)
	}
	if s.audit != nil {
		action := ActProductUpdate
		if created {
			action = ActProductCreate
		}
		auditLog(ctx, s.audit, operator, action, "导入产品 "+reg.System+"（"+reg.SystemName+" "+reg.Version+"）", ip)
	}
	view, err := s.toDetail(ctx, existing)
	return view, created, err
}

// Replace 替换指定产品的注册文件；新文件的 system 必须与原编码一致（编码是产品身份，不可改）。
func (s *ProductService) Replace(ctx context.Context, id uint, data []byte, remark, operator, ip string) (*ProductDetailView, error) {
	existing, err := s.products.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "产品"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	reg, err := ParseRegistry(data)
	if err != nil {
		return nil, err
	}
	if reg.System != existing.Code {
		return nil, errcode.New(bizcode.B0517, errcode.WithMsg(fmt.Sprintf("注册文件 system=%q 与产品编码 %q 不一致；编码是产品身份，不可更改", reg.System, existing.Code)))
	}
	view, _, err := s.Import(ctx, data, remark, operator, ip)
	return view, err
}

// SetStatus 启用 / 停用产品；停用后不可签发、不出现在签发下拉。
func (s *ProductService) SetStatus(ctx context.Context, id uint, status, operator, ip string) (*ProductDetailView, error) {
	if status != entity.ProductStatusEnabled && status != entity.ProductStatusDisabled {
		return nil, ParamErr(FieldError{Field: "status", Message: "status 只能为 enabled 或 disabled"})
	}
	existing, err := s.products.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "产品"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	if existing.Status == status {
		return s.toDetail(ctx, existing)
	}
	if err := s.products.UpdateStatus(ctx, id, status); err != nil {
		return nil, unexpected(err)
	}
	existing.Status = status
	action := "停用产品 "
	if status == entity.ProductStatusEnabled {
		action = "启用产品 "
	}
	auditLog(ctx, s.audit, operator, ActProductStatus, action+existing.Code, ip)
	return s.toDetail(ctx, existing)
}

// Delete 删除产品；已有授权记录引用时拒绝（B0514），保证台账可追溯。
func (s *ProductService) Delete(ctx context.Context, id uint, operator, ip string) error {
	existing, err := s.products.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "产品"); hit {
			return biz
		}
		return unexpected(err)
	}
	n, err := s.licenses.CountByProduct(ctx, id)
	if err != nil {
		return unexpected(err)
	}
	if n > 0 {
		return errcode.New(bizcode.B0514, errcode.WithMsg(fmt.Sprintf("产品 %s 已被 %d 条授权记录引用，不能删除；可改为停用", existing.Code, n)))
	}
	if err := s.products.Delete(ctx, id); err != nil {
		return unexpected(err)
	}
	auditLog(ctx, s.audit, operator, ActProductDelete, "删除产品 "+existing.Code, ip)
	return nil
}

// List 分页查询产品。
func (s *ProductService) List(ctx context.Context, p pagex.Page, keyword, status string) (*pagex.PageResult[ProductSummaryView], error) {
	list, total, err := s.products.List(ctx, p, strings.TrimSpace(keyword), strings.TrimSpace(status))
	if err != nil {
		return nil, unexpected(err)
	}
	ids := make([]uint, 0, len(list))
	for i := range list {
		ids = append(ids, list[i].ID)
	}
	counts, err := s.licenses.CountByProducts(ctx, ids)
	if err != nil {
		return nil, unexpected(err)
	}
	views := make([]ProductSummaryView, 0, len(list))
	for i := range list {
		views = append(views, toProductSummary(&list[i], counts))
	}
	result := pagex.NewPageResult(views, total, p)
	return &result, nil
}

// Get 产品详情（含解析后的注册文件）。
func (s *ProductService) Get(ctx context.Context, id uint) (*ProductDetailView, error) {
	p, err := s.products.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "产品"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	return s.toDetail(ctx, p)
}

// ProductOption 是产品简表项：签发表单按 Registry 动态渲染版本 / 配额 / 功能，授权列表按它翻译版本名。
type ProductOption struct {
	Code     string          `json:"code"`
	Name     string          `json:"name"`
	Version  string          `json:"version"`
	Status   string          `json:"status"`
	Registry *quota.Registry `json:"registry"`
}

// Options 返回全部产品（含停用）的简表，按编码升序。仅需登录、不要求 product:list：
// 持 license:sign 的操作员必须能拿到注册文件才能签发。停用产品也在列，供授权列表筛选与
// 历史授权的版本名翻译——签发是否放行由 RegistryFor 与前端下拉各自按 Status 判断。
func (s *ProductService) Options(ctx context.Context) ([]ProductOption, error) {
	list, err := s.products.ListAll(ctx)
	if err != nil {
		return nil, unexpected(err)
	}
	out := make([]ProductOption, 0, len(list))
	for i := range list {
		opt := ProductOption{Code: list[i].Code, Name: list[i].Name, Version: list[i].Version, Status: list[i].Status}
		// 单个产品的注册文件损坏只让该项 registry 为空，不拖垮整个下拉；详情接口会给出明确错误。
		if reg, err := ParseRegistry([]byte(list[i].Registry)); err == nil {
			opt.Registry = reg
		}
		out = append(out, opt)
	}
	return out, nil
}

// RegistryFor 供签发链路：按编码取启用中产品的注册文件；不存在 / 已停用都按签发闸门拒绝（B0510）。
func (s *ProductService) RegistryFor(ctx context.Context, code string) (*entity.LicenseProduct, *quota.Registry, error) {
	p, err := s.products.FindByCode(ctx, code)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, nil, errcode.New(bizcode.B0510, errcode.WithMsg(fmt.Sprintf("产品 %q 不存在，请先在产品管理导入其注册文件", code)))
		}
		return nil, nil, unexpected(err)
	}
	if p.Status != entity.ProductStatusEnabled {
		return nil, nil, errcode.New(bizcode.B0510, errcode.WithMsg(fmt.Sprintf("产品 %q 已停用，不能签发", code)))
	}
	reg, err := ParseRegistry([]byte(p.Registry))
	if err != nil {
		return nil, nil, errcode.New(bizcode.B0517, errcode.WithMsg(fmt.Sprintf("产品 %q 的注册文件已损坏，请在产品管理重新导入", code)), errcode.WithCause(err))
	}
	return p, reg, nil
}

func (s *ProductService) toDetail(ctx context.Context, p *entity.LicenseProduct) (*ProductDetailView, error) {
	reg, err := ParseRegistry([]byte(p.Registry))
	if err != nil {
		return nil, errcode.New(bizcode.B0517, errcode.WithMsg(fmt.Sprintf("产品 %q 的注册文件已损坏，请在产品管理重新导入", p.Code)), errcode.WithCause(err))
	}
	n, err := s.licenses.CountByProduct(ctx, p.ID)
	if err != nil {
		return nil, unexpected(err)
	}
	counts := map[uint]int64{p.ID: n}
	return &ProductDetailView{ProductSummaryView: toProductSummary(p, counts), Registry: reg}, nil
}

func toProductSummary(p *entity.LicenseProduct, counts map[uint]int64) ProductSummaryView {
	v := ProductSummaryView{
		ID: p.ID, Code: p.Code, Name: p.Name, Version: p.Version, Status: p.Status,
		LicenseCount: counts[p.ID], Remark: p.Remark,
		CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}
	// 列表里解析失败的注册文件只影响计数列，不影响行展示；详情接口会给出明确错误。
	if reg, err := ParseRegistry([]byte(p.Registry)); err == nil {
		v.EditionCount, v.QuotaCount, v.FeatureCount, v.ResourceCount = len(reg.Editions), len(reg.QuotaDefs), len(reg.FeatureDefs), len(reg.Resources)
	}
	return v
}

// ParseRegistry 严格解析注册文件；任何不合法都按 B0517 拒绝并透出可读原因。
func ParseRegistry(data []byte) (*quota.Registry, error) {
	reg, err := quota.ParseRegistry(data)
	if err != nil {
		return nil, errcode.New(bizcode.B0517, errcode.WithMsg(err.Error()))
	}
	return reg, nil
}

// CanonicalRegistry 返回注册文件的规范化 JSON（落库用）：缩进排版便于人工比对，键序稳定。
func CanonicalRegistry(reg *quota.Registry) ([]byte, error) {
	return json.MarshalIndent(reg, "", "  ")
}
