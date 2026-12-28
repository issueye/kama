package service

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/idd"
	"kama/backend/pkg/license"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
	"license/internal/bizcode"
	"license/internal/model/entity"
	"license/internal/repository"
)

// LicenseService 承载授权签发域：签发、查询、详情、下载、验签复核、撤销 / 恢复与删除。
//
// 通用化口径：签发**必须选择产品**（SignReq.System），版本 / 配额 / 功能白名单与版本预设
// 全部来自该产品落库的注册文件，经共享内核 ValidateAgainstRegistry 校验；本服务不内置任何
// 产品的定义。签发链路完全复用共享内核（ValidateForIssue + ValidateAgainstRegistry → Sign）。
type LicenseService struct {
	licenses    *repository.LicenseRepo
	settings    *repository.SettingRepo
	productRepo *repository.ProductRepo
	audit       AuditLogger
	keys        *KeyService
	products    *ProductService
	customers   *CustomerService
	// 短周期策略（决策 D2）：默认有效期/单次上限天数，零值回落 90/90。
	defaultValidityDays int
	maxValidityDays     int
}

func NewLicenseService(
	licenses *repository.LicenseRepo, settings *repository.SettingRepo, productRepo *repository.ProductRepo,
	audit AuditLogger, keys *KeyService, products *ProductService, customers *CustomerService,
) *LicenseService {
	return &LicenseService{
		licenses: licenses, settings: settings, productRepo: productRepo,
		audit: audit, keys: keys, products: products, customers: customers,
		defaultValidityDays: 90, maxValidityDays: 90,
	}
}

// WithIssuancePolicy 注入短周期策略（装配期调用；非正值保留默认，上限小于默认时取默认）。
func (s *LicenseService) WithIssuancePolicy(defaultDays, maxDays int) *LicenseService {
	if defaultDays > 0 {
		s.defaultValidityDays = defaultDays
	}
	if maxDays > 0 {
		s.maxValidityDays = maxDays
	}
	if s.maxValidityDays < s.defaultValidityDays {
		s.maxValidityDays = s.defaultValidityDays
	}
	return s
}

// LicenseSummaryView 是列表/详情共用的授权视图；Expired 由服务端按当前时间计算。
type LicenseSummaryView struct {
	ID             string         `json:"id"`
	LicenseID      string         `json:"licenseId"`
	System         string         `json:"system"`
	ProductName    string         `json:"productName"`
	Edition        string         `json:"edition"`
	Licensee       string         `json:"licensee"`
	Customer       *CustomerRef   `json:"customer"`
	Quotas         map[string]int `json:"quotas"`
	Features       []string       `json:"features"`
	IssuedAt       time.Time      `json:"issuedAt"`
	ExpiresAt      *time.Time     `json:"expiresAt"`
	Fingerprints   []string       `json:"fingerprints"`
	Notes          string         `json:"notes"`
	KeyFingerprint string         `json:"keyFingerprint"`
	Kid            string         `json:"kid,omitempty"`
	Seq            int64          `json:"seq,omitempty"`
	Status         string         `json:"status"`
	RevokedAt      *time.Time     `json:"revokedAt"`
	RevokedBy      string         `json:"revokedBy"`
	RevokeReason   string         `json:"revokeReason"`
	CreatedBy      string         `json:"createdBy"`
	CreatedAt      time.Time      `json:"createdAt"`
	Expired        bool           `json:"expired"`
}

// LicenseDetailView 在摘要上追加授权文件原文（详情/签发响应用；列表不携带，控制包体）。
type LicenseDetailView struct {
	LicenseSummaryView
	Token string `json:"token"`
}

func newSummary(rec *entity.SysLicense) LicenseSummaryView {
	expired := rec.ExpiresAt != nil && time.Now().After(*rec.ExpiresAt)
	return LicenseSummaryView{
		ID: rec.ID, LicenseID: rec.LicenseID, System: rec.System, Edition: rec.Edition, Licensee: rec.Licensee,
		Quotas: nonNilMap(rec.Quotas), Features: nonNilSlice(rec.Features), IssuedAt: rec.IssuedAt, ExpiresAt: rec.ExpiresAt,
		Fingerprints: nonNilSlice(rec.Fingerprints), Notes: rec.Notes, KeyFingerprint: rec.KeyFingerprint,
		Kid: rec.Kid, Seq: rec.Seq,
		Status: rec.Status, RevokedAt: rec.RevokedAt, RevokedBy: rec.RevokedBy, RevokeReason: rec.RevokeReason,
		CreatedBy: rec.CreatedBy, CreatedAt: rec.CreatedAt, Expired: expired,
	}
}

// SignReq 是签发入参。expiresAt 用指针区分"未填（永久）"与具体时刻。
// System 必填：产品编码（注册文件的 system），签发按该产品的注册文件校验白名单与版本预设。
type SignReq struct {
	System       string         `json:"system"`
	CustomerID   uint           `json:"customerId"`
	LicenseID    string         `json:"licenseId"`
	Edition      string         `json:"edition"`
	Licensee     string         `json:"licensee"`
	Quotas       map[string]int `json:"quotas"`
	Features     []string       `json:"features"`
	IssuedAt     string         `json:"issuedAt"`
	ExpiresAt    *string        `json:"expiresAt"`
	Fingerprints []string       `json:"fingerprints"`
	Notes        string         `json:"notes"`
	// PermanentConfirmed 永久授权显式确认开关：expiresAt 为空且未确认时
	// 按短周期默认有效期签发（决策 D2），确认后才签永久授权。
	PermanentConfirmed bool `json:"permanentConfirmed"`
}

// SignResult 是签发响应：新授权 + 软提示。
type SignResult struct {
	License  *LicenseDetailView `json:"license"`
	Warnings []string           `json:"warnings"`
}

// List 分页查询；每行回填产品名与客户摘要。
func (s *LicenseService) List(ctx context.Context, p pagex.Page, f repository.LicenseFilter) (*pagex.PageResult[LicenseSummaryView], error) {
	list, total, err := s.licenses.List(ctx, p, f)
	if err != nil {
		return nil, unexpected(err)
	}
	views, err := s.decorate(ctx, list)
	if err != nil {
		return nil, err
	}
	result := pagex.NewPageResult(views, total, p)
	return &result, nil
}

// decorate 把记录切片转成视图并回填 productName / customer（各一次批量查询，不做 N+1）。
// 产品与客户都按 Unscoped 回填：被删除的产品 / 客户不影响历史授权的展示；产品缺失时退回编码。
func (s *LicenseService) decorate(ctx context.Context, list []entity.SysLicense) ([]LicenseSummaryView, error) {
	if len(list) == 0 {
		return []LicenseSummaryView{}, nil
	}
	productIDs := make([]uint, 0, len(list))
	customerIDs := make([]uint, 0, len(list))
	seenP, seenC := map[uint]struct{}{}, map[uint]struct{}{}
	for i := range list {
		if list[i].ProductID != 0 {
			if _, ok := seenP[list[i].ProductID]; !ok {
				seenP[list[i].ProductID] = struct{}{}
				productIDs = append(productIDs, list[i].ProductID)
			}
		}
		if list[i].CustomerID != 0 {
			if _, ok := seenC[list[i].CustomerID]; !ok {
				seenC[list[i].CustomerID] = struct{}{}
				customerIDs = append(customerIDs, list[i].CustomerID)
			}
		}
	}
	products, err := s.productRepo.FindByIDs(ctx, productIDs)
	if err != nil {
		return nil, unexpected(err)
	}
	customers, err := s.licenses.FindCustomers(ctx, customerIDs)
	if err != nil {
		return nil, unexpected(err)
	}
	views := make([]LicenseSummaryView, 0, len(list))
	for i := range list {
		rec := &list[i]
		v := newSummary(rec)
		v.ProductName = rec.System
		if p, ok := products[rec.ProductID]; ok && p.Name != "" {
			v.ProductName = p.Name
		}
		if c, ok := customers[rec.CustomerID]; ok && rec.CustomerID != 0 {
			v.Customer = &CustomerRef{ID: c.ID, Name: c.Name}
		}
		views = append(views, v)
	}
	return views, nil
}

func (s *LicenseService) Get(ctx context.Context, id string) (*LicenseDetailView, error) {
	rec, err := s.licenses.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "授权记录"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	views, err := s.decorate(ctx, []entity.SysLicense{*rec})
	if err != nil {
		return nil, err
	}
	return &LicenseDetailView{LicenseSummaryView: views[0], Token: rec.Token}, nil
}

// Sign 执行"选产品 → 构建载荷 → 签发闸门 → 签名 → 落库 → 审计"的完整链路。
func (s *LicenseService) Sign(ctx context.Context, req *SignReq, operator, ip string) (*SignResult, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	req.System = strings.TrimSpace(req.System)
	if req.System == "" {
		return nil, ParamErr(FieldError{Field: "system", Message: "请选择产品"})
	}
	if strings.TrimSpace(req.Edition) == "" {
		return nil, ParamErr(FieldError{Field: "edition", Message: "请选择版本"})
	}

	// 产品必须存在且启用；版本 / 配额 / 功能按其注册文件校验。
	product, reg, err := s.products.RegistryFor(ctx, req.System)
	if err != nil {
		return nil, err
	}

	// 客户可选：选中且未填授权对象时带入客户名称。
	licensee := strings.TrimSpace(req.Licensee)
	if req.CustomerID != 0 {
		c, err := s.customers.Resolve(ctx, req.CustomerID)
		if err != nil {
			return nil, err
		}
		if licensee == "" {
			licensee = c.Name
		}
	}
	if licensee == "" {
		return nil, ParamErr(FieldError{Field: "licensee", Message: "请填写授权对象或选择客户"})
	}

	priv, err := s.keys.LoadPrivate()
	if err != nil {
		return nil, errcode.New(bizcode.B0500,
			errcode.WithMsg("加载签名私钥失败，请先在密钥管理中生成密钥对"), errcode.WithCause(err))
	}

	p := license.Payload{
		V:            license.FormatVersionV2,
		System:       req.System,
		LicenseID:    strings.TrimSpace(req.LicenseID),
		Edition:      strings.TrimSpace(req.Edition),
		Licensee:     licensee,
		Quotas:       req.Quotas,
		Features:     req.Features,
		Fingerprints: trimNonEmpty(req.Fingerprints),
		Notes:        req.Notes,
	}
	if p.LicenseID == "" {
		if p.LicenseID, err = s.generateLicenseID(ctx, req.System); err != nil {
			return nil, errcode.New(errcode.B0100, errcode.WithMsg("生成授权编号失败"), errcode.WithCause(err))
		}
	}
	if p.IssuedAt, err = parseTimeOpt(req.IssuedAt); err != nil {
		return nil, ParamErr(FieldError{Field: "issuedAt", Message: "issuedAt 应为 RFC3339 格式（如 2026-09-01T00:00:00Z）"})
	}
	if p.IssuedAt.IsZero() {
		p.IssuedAt = time.Now()
	}
	if req.ExpiresAt != nil && strings.TrimSpace(*req.ExpiresAt) != "" {
		exp, err := parseTimeOpt(*req.ExpiresAt)
		if err != nil {
			return nil, ParamErr(FieldError{Field: "expiresAt", Message: "expiresAt 应为 RFC3339 格式（如 2027-09-30T23:59:59Z）"})
		}
		p.ExpiresAt = &exp
	}
	// 短周期策略（决策 D2=A+C）：未填到期且未显式确认永久 → 默认有效期；
	// 显式到期超过单次上限拒绝（续期靠重签新 seq，防降级保证旧文件不能覆盖）。
	validityWarning := ""
	if p.ExpiresAt == nil && !req.PermanentConfirmed {
		exp := p.IssuedAt.AddDate(0, 0, s.defaultValidityDays)
		p.ExpiresAt = &exp
		validityWarning = fmt.Sprintf("未填到期时间，已按短周期默认 %d 天签发（到期 %s）；永久授权须显式确认",
			s.defaultValidityDays, exp.Format("2006-01-02"))
	} else if p.ExpiresAt == nil && req.PermanentConfirmed {
		validityWarning = "已按显式确认签发永久授权：离线无法吊销，请确认销售策略允许"
	} else if p.ExpiresAt != nil && p.ExpiresAt.Sub(p.IssuedAt) > time.Duration(s.maxValidityDays)*24*time.Hour {
		return nil, errcode.New(bizcode.B0510, errcode.WithMsg(fmt.Sprintf(
			"单次有效期超过短周期上限 %d 天（issuance.maxValidityDays 可配）；请缩短有效期到期续期，或清空到期并显式确认永久授权",
			s.maxValidityDays)))
	}
	license.NormalizeTimes(&p)
	// V2 kid 在校验前写入（Validate 要求 V2 载荷 kid 合法）；seq 签发时由 SignV2 写入。
	p.Kid = license.KeyID(priv.Public().(ed25519.PublicKey))

	if err := license.ValidateAgainstRegistry(&p, reg); err != nil {
		return nil, errcode.New(bizcode.B0510, errcode.WithMsg(err.Error()))
	}
	if err := license.ValidateForIssue(&p, time.Now()); err != nil {
		return nil, errcode.New(bizcode.B0510, errcode.WithMsg(err.Error()))
	}
	warnings := licenseWarnings(&p, reg)
	if validityWarning != "" {
		warnings = append([]string{validityWarning}, warnings...)
	}

	// V2 单调 seq：全局递增（跳号无妨），验签端据此防降级/防旧授权重放（P3-1）。
	seq, err := s.settings.NextIssueSeq(ctx)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("分配签发序号失败"), errcode.WithCause(err))
	}
	token, _, err := license.SignV2(priv, &p, seq)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("签名失败"), errcode.WithCause(err))
	}

	pub, _ := priv.Public().(ed25519.PublicKey)
	rec := &entity.SysLicense{
		ID:             idd.NewSortable(),
		LicenseID:      p.LicenseID,
		System:         p.System,
		ProductID:      product.ID,
		CustomerID:     req.CustomerID,
		Edition:        p.Edition,
		Licensee:       p.Licensee,
		Quotas:         p.Quotas,
		Features:       p.Features,
		IssuedAt:       p.IssuedAt,
		ExpiresAt:      p.ExpiresAt,
		Fingerprints:   p.Fingerprints,
		Notes:          p.Notes,
		Token:          token,
		KeyFingerprint: ShortFingerprint(pub),
		Kid:            p.Kid,
		Seq:            p.Seq,
		Status:         entity.LicenseStatusActive,
		CreatedBy:      operator,
	}
	if err := s.licenses.Create(ctx, rec); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, errcode.New(bizcode.B0512, errcode.WithMsg(fmt.Sprintf("授权编号 %s 已存在", rec.LicenseID)))
		}
		return nil, unexpected(err)
	}
	auditLog(ctx, s.audit, operator, ActLicenseSign, signAuditDetail(rec, &p), ip)
	detail, err := s.Get(ctx, rec.ID)
	if err != nil {
		return nil, err
	}
	return &SignResult{License: detail, Warnings: warnings}, nil
}

// Verify 用当前 + 归档旧公钥复核任意授权文件文本（交付前自检，轮换重叠期旧钥可验）。
func (s *LicenseService) Verify(ctx context.Context, token string) (map[string]any, error) {
	pubs, err := s.keys.LoadPublicKeys()
	if err != nil {
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg("加载公钥失败"), errcode.WithCause(err))
	}
	p, matched, err := license.VerifyAny(pubs, token)
	if err != nil {
		return nil, errcode.New(bizcode.B0511, errcode.WithMsg(err.Error()))
	}
	return map[string]any{
		"valid":   true,
		"payload": p,
		"summary": map[string]any{
			"system": p.System, "licenseId": p.LicenseID, "edition": p.Edition, "licensee": p.Licensee,
			"quotas": p.Quotas, "features": p.Features,
			"issuedAt": p.IssuedAt, "expiresAt": p.ExpiresAt,
			"fingerprints": p.Fingerprints,
			"kid":          p.Kid, "seq": p.Seq, "keyFingerprint": ShortFingerprint(matched),
		},
	}, nil
}

// Download 取授权记录原文（handler 负责以附件形式输出）并留审计；已撤销的记录拒绝下载（B0516）。
func (s *LicenseService) Download(ctx context.Context, id, operator, ip string) (*entity.SysLicense, error) {
	rec, err := s.licenses.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "授权记录"); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	if rec.Status == entity.LicenseStatusRevoked {
		return nil, errcode.New(bizcode.B0516, errcode.WithMsg(fmt.Sprintf("授权 %s 已撤销，不能下载；如需恢复请先执行「恢复」", rec.LicenseID)))
	}
	auditLog(ctx, s.audit, operator, ActLicenseDownload, "下载授权文件 "+rec.LicenseID, ip)
	return rec, nil
}

// Revoke 撤销授权记录（台账标记）。离线文件无法真正吊销，撤销只影响签发端台账与下载。
func (s *LicenseService) Revoke(ctx context.Context, id, reason, operator, ip string) (*LicenseDetailView, error) {
	return s.transition(ctx, id, entity.LicenseStatusActive, entity.LicenseStatusRevoked, strings.TrimSpace(reason), operator, ip)
}

// Restore 把已撤销的记录恢复为有效。
func (s *LicenseService) Restore(ctx context.Context, id, operator, ip string) (*LicenseDetailView, error) {
	return s.transition(ctx, id, entity.LicenseStatusRevoked, entity.LicenseStatusActive, "", operator, ip)
}

func (s *LicenseService) transition(ctx context.Context, id, from, to, reason, operator, ip string) (*LicenseDetailView, error) {
	if to == entity.LicenseStatusRevoked && len([]rune(reason)) > 255 {
		return nil, ParamErr(FieldError{Field: "reason", Message: "撤销原因不能超过 255 个字符"})
	}
	now := time.Now()
	ok, err := s.licenses.UpdateStatus(ctx, id, from, to, &now, operator, reason)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, notFound("授权记录")
		}
		return nil, unexpected(err)
	}
	if !ok {
		// 带状态前置条件的 UPDATE 未命中：要么记录不存在，要么状态已是目标态。
		rec, ferr := s.licenses.FindByID(ctx, id)
		if ferr != nil {
			if biz, hit := notFoundErr(ferr, "授权记录"); hit {
				return nil, biz
			}
			return nil, unexpected(ferr)
		}
		label := "有效"
		if rec.Status == entity.LicenseStatusRevoked {
			label = "已撤销"
		}
		return nil, errcode.New(bizcode.B0518, errcode.WithMsg(fmt.Sprintf("授权 %s 当前为「%s」，无需重复操作", rec.LicenseID, label)))
	}
	rec, err := s.licenses.FindByID(ctx, id)
	if err != nil {
		return nil, unexpected(err)
	}
	action, verb := ActLicenseRevoke, "撤销授权 "
	if to == entity.LicenseStatusActive {
		action, verb = ActLicenseRestore, "恢复授权 "
	}
	detail := verb + rec.LicenseID
	if reason != "" {
		detail += "（" + reason + "）"
	}
	auditLog(ctx, s.audit, operator, action, detail, ip)
	return s.Get(ctx, id)
}

// Delete 删除一笔授权记录。
func (s *LicenseService) Delete(ctx context.Context, id, operator, ip string) error {
	rec, err := s.licenses.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "授权记录"); hit {
			return biz
		}
		return unexpected(err)
	}
	if err := s.licenses.Delete(ctx, id); err != nil {
		return unexpected(err)
	}
	auditLog(ctx, s.audit, operator, ActLicenseDelete, "删除授权记录 "+rec.LicenseID, ip)
	return nil
}

// generateLicenseID 生成形如 BI-XXXX-XXXX-2026-0001 的编号：
// 前缀取产品编码（去非字母数字后大写，截 8 位），中段取易辨识字母表随机，
// 尾段是该产品独立的流水号；重复概率可忽略但仍做入库前查重。
func (s *LicenseService) generateLicenseID(ctx context.Context, productCode string) (string, error) {
	prefix := LicenseIDPrefix(productCode)
	const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
	rand4 := func() string {
		buf := make([]byte, 4)
		if _, err := rand.Read(buf); err != nil {
			return "0000"
		}
		out := make([]byte, 4)
		for i, b := range buf {
			out[i] = alphabet[int(b)%len(alphabet)]
		}
		return string(out)
	}
	seq, err := s.settings.NextLicenseSeq(ctx, productCode)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s-%s-%s-%d-%04d", prefix, rand4(), rand4(), time.Now().Year(), seq), nil
}

// LicenseIDPrefix 把产品编码映射为授权编号前缀：只保留字母数字、大写、截 8 位。
// 编码以字母开头（注册文件校验保证），因此结果非空；兜底 "LIC" 只防御人为破坏的数据。
func LicenseIDPrefix(productCode string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(productCode) {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	prefix := strings.ToUpper(b.String())
	if len(prefix) > 8 {
		prefix = prefix[:8]
	}
	if prefix == "" {
		prefix = "LIC"
	}
	return prefix
}

// licenseWarnings 生成签发软提示（不阻断）：显式配额与所选版本预设不同的项逐条列出，
// 提醒签发人核对是否有意偏离预设。返回值保证非 nil（无提示时输出 [] 而不是 null）。
// 专业版低于预设下限已被 ValidateAgainstRegistry 硬拒，这里只会看到"高于预设"或其它版本。
func licenseWarnings(p *license.Payload, reg *quota.Registry) []string {
	out := []string{}
	if ed, ok := reg.Edition(p.Edition); ok {
		keys := make([]string, 0, len(p.Quotas))
		for k := range p.Quotas {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			preset, has := ed.Quotas[k]
			if !has || preset == p.Quotas[k] {
				continue
			}
			out = append(out, fmt.Sprintf("配额 %s=%d 与 %s 版预设 %d 不同，请确认是否符合销售策略",
				quotaLabel(reg, k), p.Quotas[k], ed.Name, preset))
		}
	}
	if len(p.Fingerprints) == 0 {
		out = append(out, "未绑定机器指纹：该授权可在任意机器激活，仅建议用于演示或联调")
	}
	return out
}

func quotaLabel(reg *quota.Registry, key string) string {
	if def, ok := reg.QuotaDefs[key]; ok && def.Label != "" {
		return def.Label
	}
	return key
}

// parseTimeOpt 解析可选 RFC3339 时间；空串返回零值由调用方兜底。
func parseTimeOpt(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, nil
	}
	return time.Parse(time.RFC3339, raw)
}

func nonNilMap(m map[string]int) map[string]int {
	if m == nil {
		return map[string]int{}
	}
	return m
}

func nonNilSlice(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
