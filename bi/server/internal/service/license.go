package service

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"bi/internal/bizcode"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/license"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/quota"
)

const (
	licenseTokenKey = "license.token"
	licensePubKey   = "license.publicKey"
	// licensePublicKeysKey 附加公钥清单（JSON 数组，base64）：轮换重叠期登记归档旧公钥，
	// 与主公钥一起逐把验签，旧钥授权不中断（P3-2）。同属 license.* 敏感键，通用设置接口禁读写。
	licensePublicKeysKey = "license.publicKeys"
)

// BI 自有配额键，与 license-registry.json 的 quotaDefs 一一对应。
// 这些键属于 BI 产品而不是共享内核：内核（kama/backend/pkg/license）不内置任何产品的
// 白名单，产品差异全部由注册文件声明。展示侧裁剪（quota.ClipPage）直接按字符串键取生效配额。
const (
	quotaKeyScreen       = "screen"
	quotaKeyTemplate     = "template"
	quotaKeyComposite    = "composite"
	quotaKeyDatasource   = "datasource"
	quotaKeyDataset      = "dataset"
	quotaKeyAnnouncement = "announcement"
	// 以下三键不走创建侧门禁（quotaResources），由业务判定点执行（entitlement.go）。
	quotaKeyAssetStorageMB   = "assetStorageMB"
	quotaKeyWidgetsPerScreen = "widgetsPerScreen"
	quotaKeyMinRefreshSec    = "minRefreshSec"
)

// BI 自有功能键，与 license-registry.json 的 featureDefs 一一对应。
// watermark_free / custom_branding / open_api 当前无可执行面，注册文件已标注仅展示
// （无水印渲染、品牌设置走框架通用接口、开放 API 无独立面），不在此登记判定点。
const (
	featureScriptEngine   = "script_engine"
	featureHTTPDatasource = "http_datasource"
	featureScreenExport   = "screen_export"
	featureScreenImport   = "screen_import"
)

// LicenseStatus 是授权管理页所需的全量视图。
type LicenseStatus struct {
	Valid       bool           `json:"valid"`
	Edition     string         `json:"edition,omitempty"`
	EditionName string         `json:"editionName,omitempty"`
	LicenseID   string         `json:"licenseId,omitempty"`
	Licensee    string         `json:"licensee,omitempty"`
	IssuedAt    *time.Time     `json:"issuedAt,omitempty"`
	ExpiresAt   *time.Time     `json:"expiresAt,omitempty"`
	Expired     bool           `json:"expired"`
	Quotas      map[string]int `json:"quotas,omitempty"`
	Features    []string       `json:"features,omitempty"`
	Fingerprint string         `json:"fingerprint,omitempty"`
	// FingerprintMode 当前指纹校验模式：grace（宽限，默认）| enforce（强制）。
	FingerprintMode string `json:"fingerprintMode,omitempty"`
	// FingerprintMatched 授权绑定的指纹是否命中本机指纹（未导入授权时为 false）。
	FingerprintMatched bool `json:"fingerprintMatched"`
	// LicenseFingerprints 授权载荷绑定的指纹清单；为空表示未绑定。
	LicenseFingerprints []string `json:"licenseFingerprints,omitempty"`
	// FingerprintWarning 指纹不匹配/未绑定的原因说明（状态页明示）；
	// 宽限模式下授权仍有效，强制模式下 valid=false 且 Message 同步说明。
	FingerprintWarning string `json:"fingerprintWarning,omitempty"`
	PublicKey          string `json:"publicKey,omitempty"`
	KeyFP              string `json:"keyFingerprint,omitempty"`
	KeyExists          bool   `json:"keyExists"`
	// Kid/Seq 当前授权载荷的 V2 元数据（V1 存量为空/0）。
	Kid string `json:"kid,omitempty"`
	Seq int64  `json:"seq,omitempty"`
	// AdditionalPublicKeys 附加公钥清单（轮换归档旧钥，base64）；KeyFingerprints 为
	// 主+附加全部指纹；MatchedKeyFingerprint 为实际验签命中的公钥指纹。
	AdditionalPublicKeys  []string `json:"additionalPublicKeys,omitempty"`
	KeyFingerprints       []string `json:"keyFingerprints,omitempty"`
	MatchedKeyFingerprint string   `json:"matchedKeyFingerprint,omitempty"`
	// ClockHighWater 时钟高水位（过期判断用 max(now,高水位)，回拨不延长）；
	// Revoked 当前授权是否在本地吊销清单内。
	ClockHighWater *time.Time `json:"clockHighWater,omitempty"`
	Revoked        bool       `json:"revoked"`
	// 过期宽限（决策 D8=C）：GracePeriod=已过期但在宽限内（valid 仍 true）；
	// GraceRemainingDays 宽限剩余天数；DaysToExpiry 距到期天数（负=已过期天数，永久省略）；
	// ExpiryWarning 到期提前提醒/宽限告警文案。
	GracePeriod        bool   `json:"gracePeriod"`
	GraceDays          int    `json:"graceDays"`
	GraceRemainingDays int    `json:"graceRemainingDays,omitempty"`
	DaysToExpiry       *int   `json:"daysToExpiry,omitempty"`
	ExpiryWarning      string `json:"expiryWarning,omitempty"`
	Token              string `json:"token,omitempty"`
	Message            string `json:"message,omitempty"`
}

// LicenseService 负责授权文件的验签、存储与状态查询，以及机器指纹生成。
type LicenseService struct {
	settings SettingStore
	pubKey   string // 内嵌默认公钥（base64），来自配置
	system   string // 本系统标识（来自 license-registry.json）；空 = 未加载注册文件，跳过 system 匹配
	audit    AuditLogger
	registry *quota.Registry // 配额预设来源（版本预设合并用）；nil = 注册文件未加载
	// quotaShadow=true 时回滚到旧行为（载荷配额原样、缺失键不限、只记影子差异日志）；
	// 默认 false = 强制合并。开关来自 license.quotaShadow，存量撞限应急回滚用。
	quotaShadow bool
	// fingerprintEnforce=false（默认）为宽限模式：指纹不匹配/授权未绑定只告警不拒绝；
	// true 为强制模式：不匹配与空指纹一律拒绝（决策 D1）。开关来自 license.fingerprintEnforce。
	fingerprintEnforce bool
	// fingerprintFn 本机指纹来源，默认 machineFingerprint；单测注入固定值。
	fingerprintFn func() string
	// additionalPubKeys 配置层附加公钥（license.publicKeys 配置段）；DB 设置存在时以 DB 为准。
	additionalPubKeys []string
	// graceDays 过期宽限天数（决策 D8，默认 30）；nowFn 时钟注入点（单测）。
	graceDays int
	nowFn     func() time.Time

	mu               sync.Mutex
	cached           *LicenseStatus
	cacheAt          time.Time
	shadowLogged     string // 上次影子日志签名（licenseId+diff），去重防刷屏
	fpWarnLogged     string // 上次指纹告警签名（licenseId+原因），去重防刷屏
	expiryWarnLogged string // 上次到期提醒签名（licenseId+天数档），去重防刷屏
}

// LicenseOption 是 LicenseService 的可选配置（附加公钥/宽限/时钟），保持既有构造签名兼容。
type LicenseOption func(*LicenseService)

// WithAdditionalPublicKeys 注入配置层附加公钥清单（轮换归档旧钥）。
func WithAdditionalPublicKeys(keys []string) LicenseOption {
	return func(s *LicenseService) { s.additionalPubKeys = keys }
}

// WithExpiryGraceDays 设置过期宽限天数（决策 D8；负数按 0 处理）。
func WithExpiryGraceDays(days int) LicenseOption {
	return func(s *LicenseService) {
		if days < 0 {
			days = 0
		}
		s.graceDays = days
	}
}

// WithNowFunc 注入时钟（单测模拟过期/回拨；生产勿用）。
func WithNowFunc(fn func() time.Time) LicenseOption {
	return func(s *LicenseService) { s.nowFn = fn }
}

func NewLicenseService(settings SettingStore, pubKey, system string, audit AuditLogger, registry *quota.Registry, quotaShadow, fingerprintEnforce bool, opts ...LicenseOption) *LicenseService {
	s := &LicenseService{
		settings: settings, pubKey: pubKey, system: system, audit: audit, registry: registry,
		quotaShadow: quotaShadow, fingerprintEnforce: fingerprintEnforce,
		fingerprintFn: machineFingerprint,
		graceDays:     30,
		nowFn:         time.Now,
	}
	for _, opt := range opts {
		opt(s)
	}
	return s
}

// now 返回当前时间（注入时钟优先）。
func (s *LicenseService) now() time.Time {
	if s.nowFn != nil {
		return s.nowFn()
	}
	return time.Now()
}

// fingerprintMode 返回当前指纹校验模式标识（状态页与契约口径）。
func (s *LicenseService) fingerprintMode() string {
	if s.fingerprintEnforce {
		return "enforce"
	}
	return "grace"
}

// localFingerprint 返回本机指纹（注入点优先，零值服务回落真实生成）。
func (s *LicenseService) localFingerprint() string {
	if s.fingerprintFn != nil {
		return s.fingerprintFn()
	}
	return machineFingerprint()
}

// GetStatus 返回当前授权状态（优先从缓存读取，60s 过期）。
func (s *LicenseService) GetStatus(ctx context.Context) (*LicenseStatus, error) {
	s.mu.Lock()
	if s.cached != nil && time.Since(s.cacheAt) < 60*time.Second {
		st := *s.cached
		s.mu.Unlock()
		return &st, nil
	}
	s.mu.Unlock()

	st, err := s.buildStatus(ctx)
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	s.cached = st
	s.cacheAt = time.Now()
	s.mu.Unlock()
	return st, nil
}

// InvalidateCache 强制刷新缓存（导入/换钥后调用）。
func (s *LicenseService) InvalidateCache() {
	s.mu.Lock()
	s.cached = nil
	s.mu.Unlock()
}

// buildStatus 从 DB 读取授权令牌并验签，构造完整状态。
func (s *LicenseService) buildStatus(ctx context.Context) (*LicenseStatus, error) {
	st := &LicenseStatus{FingerprintMode: s.fingerprintMode()}

	// 读取公钥清单：主公钥（旧槽位）+ 附加公钥（轮换归档旧钥），逐把验签。
	pubRaw, additionalRaw, pubs, err := s.resolvePublicKeys(ctx)
	if err != nil {
		return nil, err
	}
	if pubRaw != "" {
		st.PublicKey = pubRaw
		if pubBytes, err := base64.StdEncoding.DecodeString(pubRaw); err == nil && len(pubBytes) == ed25519.PublicKeySize {
			st.KeyFP = shortFingerprint(pubBytes)
			st.KeyExists = true
		}
	}
	st.AdditionalPublicKeys = additionalRaw
	for _, pub := range pubs {
		st.KeyFingerprints = append(st.KeyFingerprints, shortFingerprint(pub))
	}

	// 读取授权令牌
	token, err := s.settings.GetByKey(ctx, licenseTokenKey)
	if err != nil || token == nil || token.Value == "" {
		st.Message = "未导入授权文件，请先激活授权"
		st.Fingerprint = s.localFingerprint()
		return st, nil
	}
	st.Token = token.Value

	// 验签（多钥：V2 按 kid 选钥，V1 逐把尝试；旧钥授权轮换后不中断）
	if len(pubs) == 0 {
		st.Message = "公钥配置异常，无法验签"
		st.Fingerprint = s.localFingerprint()
		return st, nil
	}
	payload, matchedPub, err := license.VerifyAny(pubs, token.Value)
	if err != nil {
		st.Message = "授权文件验签失败，请重新导入"
		st.Fingerprint = s.localFingerprint()
		return st, nil
	}
	st.MatchedKeyFingerprint = shortFingerprint(matchedPub)
	st.Kid = payload.Kid
	st.Seq = payload.Seq

	// 系统标识匹配：载荷显式指定了其他系统 → 本系统不可用（防误导入他系统授权）。
	if msg := s.systemMismatch(payload.System); msg != "" {
		st.Message = msg
		st.Fingerprint = s.localFingerprint()
		return st, nil
	}

	// 防降级/吊销（P3-1）：库中授权低于已见高水位或在吊销清单内 → 不可用。
	// 升级首启无高水位记录时由 recordSeen 以当前授权播种，后续降级即被拦。
	effectiveNow := s.effectiveNow(ctx)
	st.ClockHighWater = s.clockHighWater(ctx)
	if s.isRevoked(ctx, payload.LicenseID) {
		st.Revoked = true
		st.LicenseID = payload.LicenseID
		st.Message = "授权已被吊销（本地吊销清单），请联系供应商重新签发"
		st.Fingerprint = s.localFingerprint()
		return st, nil
	}
	if reason := checkDowngrade(payload, token.Value, s.loadSeen(ctx)); reason != "" {
		st.LicenseID = payload.LicenseID
		st.Message = "授权已被拒绝：" + reason
		st.Fingerprint = s.localFingerprint()
		return st, nil
	}
	s.recordSeen(ctx, payload, token.Value)

	// 填充状态
	st.Valid = true
	st.Edition = payload.Edition
	st.EditionName = license.EditionName(payload.Edition)
	st.LicenseID = payload.LicenseID
	st.Licensee = payload.Licensee
	st.IssuedAt = &payload.IssuedAt
	st.ExpiresAt = payload.ExpiresAt
	if s.quotaShadow {
		// 影子模式（回滚开关开启）：旧行为，载荷原样、缺失键不限，只记合并差异。
		st.Quotas = payload.Quotas
		s.logQuotaShadowDiff(payload)
		st.Features = payload.Features
	} else {
		// 强制合并（默认）：载荷 quotas 为覆盖值，缺失键跟随注册文件版本预设。
		merged, err := mergeQuotas(payload, s.registry)
		if err != nil {
			st.Valid = false
			st.Message = "授权配额无法生效：" + err.Error()
			st.Fingerprint = s.localFingerprint()
			return st, nil
		}
		st.Quotas = merged
		st.Features = effectiveFeatures(payload, s.registry)
	}
	st.Fingerprint = s.localFingerprint()
	st.LicenseFingerprints = payload.Fingerprints
	fpMatched, fpReason := evaluateFingerprint(payload.Fingerprints, st.Fingerprint)
	st.FingerprintMatched = fpMatched
	if !fpMatched {
		st.FingerprintWarning = fpReason
		if s.fingerprintEnforce {
			// 强制模式：指纹不匹配/未绑定即授权不可用（字段仍填充供状态页诊断）。
			st.Valid = false
			st.Message = fpReason + "；当前为指纹强制模式，授权已被拒绝，请收集本机指纹重签后重新导入"
			return st, nil
		}
		// 宽限模式：只告警不拒绝，存量授权在此期间收集指纹重签（决策 D1）。
		s.logFingerprintWarning(payload.LicenseID, fpReason)
	}

	// 过期宽限（决策 D8=C）：宽限内 valid+告警，宽限后拒绝并给续期引导。
	expiry := s.assessExpiry(payload, effectiveNow)
	st.Expired = expiry.expired
	st.GracePeriod = expiry.gracePeriod
	st.GraceDays = s.graceDays
	st.GraceRemainingDays = expiry.graceRemainingDays
	st.DaysToExpiry = expiry.daysToExpiry
	st.ExpiryWarning = expiry.warning
	s.logExpiryWarning(payload.LicenseID, expiry.warning)
	if expiry.expired && !expiry.gracePeriod {
		st.Valid = false
		st.Message = fmt.Sprintf("授权已过期且超过 %d 天宽限期，请联系供应商续期后重新导入授权文件", s.graceDays)
		return st, nil
	}

	st.Message = fmt.Sprintf("授权有效，%s | %s", license.EditionName(payload.Edition), payload.LicenseID)
	if expiry.warning != "" {
		st.Message += "；警告：" + expiry.warning
	}
	if st.FingerprintWarning != "" {
		st.Message += "；警告：" + st.FingerprintWarning + "（宽限模式仅告警，切强制前请重签绑定本机指纹）"
	}
	return st, nil
}

// Import 验签并存储授权文件。
func (s *LicenseService) Import(ctx context.Context, token, operator, ip string) (*LicenseStatus, error) {
	// 先解析公钥清单（主 + 附加）
	pubRaw, _, pubs, err := s.resolvePublicKeys(ctx)
	if err != nil {
		return nil, err
	}
	if pubRaw == "" || len(pubs) == 0 {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("未配置 Ed25519 公钥，无法验签"))
	}

	// 验签（多钥）
	payload, _, err := license.VerifyAny(pubs, token)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("授权文件验签失败: "+err.Error()))
	}

	// 系统标识匹配：载荷显式指定了其他系统 → 拒绝导入（防误导入他系统授权）。
	if msg := s.systemMismatch(payload.System); msg != "" {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg(msg))
	}

	// 防降级/吊销预检（P3-1）：旧授权重放、已吊销授权一律拒绝且不落库。
	if s.isRevoked(ctx, payload.LicenseID) {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("授权已被吊销（本地吊销清单），拒绝导入"))
	}
	if reason := checkDowngrade(payload, token, s.loadSeen(ctx)); reason != "" {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg(reason))
	}

	// 检查过期（时钟高水位口径：回拨不延长；宽限内允许导入，宽限后拒绝）
	if expiry := s.assessExpiry(payload, s.effectiveNow(ctx)); expiry.expired && !expiry.gracePeriod {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg(
			fmt.Sprintf("授权文件已过期且超过 %d 天宽限期，无法导入，请联系供应商续期", s.graceDays)))
	}

	// 强制合并模式下导入前预检：未知版本/非法配额值在导入时就拒绝，
	// 不让「导入成功但授权不可用」的授权落库。
	if !s.quotaShadow {
		if _, err := mergeQuotas(payload, s.registry); err != nil {
			return nil, errcode.New(errcode.B0100, errcode.WithMsg("授权配额无法生效："+err.Error()))
		}
	}

	// 强制模式下导入前预检指纹：不匹配/未绑定直接拒绝且不落库，
	// 不让「导入成功但授权不可用」的授权覆盖现有授权。宽限模式放行并在状态中告警。
	if s.fingerprintEnforce {
		if matched, reason := evaluateFingerprint(payload.Fingerprints, s.localFingerprint()); !matched {
			return nil, errcode.New(errcode.B0100, errcode.WithMsg(reason+"；当前为指纹强制模式，拒绝导入，请收集本机指纹重签"))
		}
	}

	// 写入 DB
	err = s.settings.SaveMap(ctx, map[string]string{licenseTokenKey: token})
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("存储授权文件失败"), errcode.WithCause(err))
	}

	s.recordSeen(ctx, payload, token)
	s.InvalidateCache()
	auditLog(ctx, s.audit, operator, ActLicenseImport, licenseAuditDetail("导入授权", payload), ip)

	// 返回状态
	status, err := s.buildStatus(ctx)
	if err != nil {
		return nil, err
	}
	status.Fingerprint = s.localFingerprint()
	return status, nil
}

// resolvePublicKey 返回主公钥 base64：优先 DB 设置，降级到内嵌默认值（旧槽位语义不变）。
func (s *LicenseService) resolvePublicKey(ctx context.Context) (string, error) {
	if s.settings != nil {
		st, err := s.settings.GetByKey(ctx, licensePubKey)
		if err == nil && st != nil && st.Value != "" {
			return st.Value, nil
		}
	}
	if s.pubKey != "" {
		return s.pubKey, nil
	}
	return "", nil
}

// resolveAdditionalPublicKeys 返回附加公钥 base64 清单：DB 设置 license.publicKeys
// （JSON 数组；亦容忍逗号/换行分隔供运维手工维护）存在时以 DB 为准，否则用配置层清单。
func (s *LicenseService) resolveAdditionalPublicKeys(ctx context.Context) []string {
	if s.settings != nil {
		if st, err := s.settings.GetByKey(ctx, licensePublicKeysKey); err == nil && st != nil && strings.TrimSpace(st.Value) != "" {
			return parsePublicKeyList(st.Value)
		}
	}
	return append([]string(nil), s.additionalPubKeys...)
}

// parsePublicKeyList 解析附加公钥清单文本：JSON 数组优先，失败回落分隔符切分。
func parsePublicKeyList(raw string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	var list []string
	if err := json.Unmarshal([]byte(raw), &list); err == nil {
		return list
	}
	fields := strings.FieldsFunc(raw, func(r rune) bool { return r == ',' || r == '\n' || r == ';' || r == ' ' || r == '\t' || r == '\r' })
	return fields
}

// resolvePublicKeys 返回主公钥、附加公钥清单与解码后的全部验签公钥（主在前，去重）。
// 附加清单中非法条目跳过并告警（不拖垮主公钥存量验签）；主公钥非法则不入清单。
func (s *LicenseService) resolvePublicKeys(ctx context.Context) (string, []string, []ed25519.PublicKey, error) {
	primary, err := s.resolvePublicKey(ctx)
	if err != nil {
		return "", nil, nil, err
	}
	additional := s.resolveAdditionalPublicKeys(ctx)
	var pubs []ed25519.PublicKey
	seen := map[string]struct{}{}
	add := func(raw string, isPrimary bool) {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			return
		}
		decoded, err := base64.StdEncoding.DecodeString(raw)
		if err != nil || len(decoded) != ed25519.PublicKeySize {
			if !isPrimary {
				logx.L().Warn("附加公钥条目非法，已跳过（不影响主公钥验签）", "keyFingerprint", "")
			}
			return
		}
		if _, dup := seen[raw]; dup {
			return
		}
		seen[raw] = struct{}{}
		pubs = append(pubs, ed25519.PublicKey(decoded))
	}
	add(primary, true)
	// 附加清单对外只回合法且非主公钥的条目。
	var cleanAdditional []string
	for _, raw := range additional {
		raw = strings.TrimSpace(raw)
		if raw == "" || raw == primary {
			continue
		}
		if decoded, err := base64.StdEncoding.DecodeString(raw); err != nil || len(decoded) != ed25519.PublicKeySize {
			continue
		}
		dup := false
		for _, existing := range cleanAdditional {
			if existing == raw {
				dup = true
				break
			}
		}
		if !dup {
			cleanAdditional = append(cleanAdditional, raw)
		}
		add(raw, false)
	}
	return primary, cleanAdditional, pubs, nil
}

// PublicKeys 返回当前主+附加公钥清单（handler GET /api/license/public-key 用）。
func (s *LicenseService) PublicKeys(ctx context.Context) (string, []string, []string, error) {
	primary, additional, pubs, err := s.resolvePublicKeys(ctx)
	if err != nil {
		return "", nil, nil, err
	}
	fps := make([]string, 0, len(pubs))
	for _, pub := range pubs {
		fps = append(fps, shortFingerprint(pub))
	}
	return primary, additional, fps, nil
}

// UpdatePublicKey 更新主公钥（兼容旧签名）：旧主公钥自动保留进附加清单，轮换不中断旧授权。
func (s *LicenseService) UpdatePublicKey(ctx context.Context, key, operator, ip string) error {
	return s.UpdatePublicKeys(ctx, key, nil, operator, ip)
}

// UpdatePublicKeys 更新主公钥与附加公钥清单（P3-2 轮换重叠期）。
// additional 为 nil = 保留现有附加清单；非 nil = 以传入清单为准（空数组清空）。
// 无论哪种，替换掉的旧主公钥都会自动并入附加清单（防换钥即断旧授权）；
// 如需彻底移除某把旧钥，先以同一主公钥再次提交并传不含它的 additional 清单。
// 写操作落审计，详情只记指纹。
func (s *LicenseService) UpdatePublicKeys(ctx context.Context, key string, additional *[]string, operator, ip string) error {
	key = strings.TrimSpace(key)
	raw, err := base64.StdEncoding.DecodeString(key)
	if err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("公钥不是合法 base64 编码"))
	}
	if len(raw) != ed25519.PublicKeySize {
		return errcode.New(errcode.B0100, errcode.WithMsg(fmt.Sprintf("公钥长度 %d 字节，Ed25519 需要 %d 字节", len(raw), ed25519.PublicKeySize)))
	}
	var finalAdditional []string
	if additional != nil {
		finalAdditional = append(finalAdditional, (*additional)...)
	} else {
		finalAdditional = append(finalAdditional, s.resolveAdditionalPublicKeys(ctx)...)
	}
	// 校验附加清单并去重（非法条目整请求拒绝，避免静默丢钥）。
	clean := make([]string, 0, len(finalAdditional))
	for _, item := range finalAdditional {
		item = strings.TrimSpace(item)
		if item == "" || item == key {
			continue
		}
		decoded, err := base64.StdEncoding.DecodeString(item)
		if err != nil || len(decoded) != ed25519.PublicKeySize {
			return errcode.New(errcode.B0100, errcode.WithMsg("附加公钥清单含非法条目（须为 base64 的 32 字节 Ed25519 公钥）"))
		}
		dup := false
		for _, existing := range clean {
			if existing == item {
				dup = true
				break
			}
		}
		if !dup {
			clean = append(clean, item)
		}
	}
	// 旧主公钥自动保留进附加清单（轮换重叠期）。
	oldPrimary, _ := s.resolvePublicKey(ctx)
	preservedOld := false
	if oldPrimary != "" && oldPrimary != key {
		if decoded, err := base64.StdEncoding.DecodeString(oldPrimary); err == nil && len(decoded) == ed25519.PublicKeySize {
			found := false
			for _, existing := range clean {
				if existing == oldPrimary {
					found = true
					break
				}
			}
			if !found {
				clean = append(clean, oldPrimary)
				preservedOld = true
			}
		}
	}
	additionalJSON, err := json.Marshal(clean)
	if err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("附加公钥清单序列化失败"), errcode.WithCause(err))
	}
	if err := s.settings.SaveMap(ctx, map[string]string{
		licensePubKey: key, licensePublicKeysKey: string(additionalJSON),
	}); err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("存储公钥失败"), errcode.WithCause(err))
	}
	s.InvalidateCache()
	detail := "更新授权验签公钥（主指纹 " + shortFingerprint(raw) + fmt.Sprintf("，附加公钥 %d 把", len(clean))
	if preservedOld {
		detail += "，旧主公钥已保留进附加清单"
	}
	detail += "）"
	auditLog(ctx, s.audit, operator, ActLicensePublicKey, detail, ip)
	return nil
}

// licenseAuditDetail 拼授权审计详情：licenseId/版本/配额/到期/指纹个数，
// 不含授权原文与私钥。payload 为共享内核载荷类型。
func licenseAuditDetail(verb string, payload *license.Payload) string {
	expires := "永久"
	if payload.ExpiresAt != nil {
		expires = payload.ExpiresAt.Format("2006-01-02")
	}
	return fmt.Sprintf("%s %s（版本 %s，配额 %v，到期 %s，机器指纹 %d 个，kid %s，seq %d）",
		verb, payload.LicenseID, payload.Edition, payload.Quotas, expires, len(payload.Fingerprints), payload.Kid, payload.Seq)
}

// systemMismatch 校验载荷 system 字段与本系统标识是否匹配：
//   - 载荷省略 system = 通用授权，任何系统可导入；
//   - 本系统未加载注册文件（system 为空）= 降级模式，跳过匹配；
//   - 两者均非空且不一致 → 返回提示消息，否则返回空串。
func (s *LicenseService) systemMismatch(payloadSystem string) string {
	if payloadSystem == "" || s.system == "" || payloadSystem == s.system {
		return ""
	}
	return fmt.Sprintf("授权文件目标系统 %q 与本系统 %q 不匹配，禁止导入", payloadSystem, s.system)
}

// MachineFingerprint 返回本机机器指纹（32 位 hex）。
func (s *LicenseService) MachineFingerprint() string {
	return s.localFingerprint()
}

// FingerprintEnforce 报告是否处于指纹强制模式，供装配期日志与诊断使用。
func (s *LicenseService) FingerprintEnforce() bool { return s.fingerprintEnforce }

// evaluateFingerprint 比对授权绑定指纹与本机指纹（大小写不敏感，与签发端校验口径一致）。
// 命中返回 (true, "")；未绑定或不匹配返回 (false, 原因)，原因含本机指纹与绑定个数供状态页诊断。
// 载荷无「永久不绑机」标记：空清单与未绑定不可区分，处置由宽限/强制模式决定（决策 D1）。
func evaluateFingerprint(bound []string, local string) (bool, string) {
	if len(bound) == 0 {
		return false, fmt.Sprintf("授权未绑定机器指纹（fingerprints 为空），本机指纹为 %s", local)
	}
	for _, fp := range bound {
		if strings.EqualFold(strings.TrimSpace(fp), local) {
			return true, ""
		}
	}
	return false, fmt.Sprintf("授权绑定的机器指纹与本机不匹配（授权绑定 %d 个，本机指纹为 %s）", len(bound), local)
}

// logFingerprintWarning 宽限模式指纹告警：同一授权同一原因只记一次，防状态缓存刷新刷屏。
func (s *LicenseService) logFingerprintWarning(licenseID, reason string) {
	sig := licenseID + "|" + reason
	s.mu.Lock()
	if s.fpWarnLogged == sig {
		s.mu.Unlock()
		return
	}
	s.fpWarnLogged = sig
	s.mu.Unlock()
	logx.L().Warn("机器指纹宽限告警：授权未绑定本机指纹，切强制前请重签",
		"licenseId", licenseID, "reason", reason)
}

// CheckQuota 检查指定配额键是否已达上限。
// key 为配额键名（如 "screen"、"template"），current 为当前已使用数量。
// 配额 -1 表示无限。强制合并模式下生效配额恒覆盖注册表全部键，
// 键缺失只可能是未登记的键或注册表异常，按 fail-closed 拒绝；
// 影子模式（quotaShadow）保留旧行为：未覆盖的键不限制。
func (s *LicenseService) CheckQuota(ctx context.Context, key string, current int64) error {
	status, err := s.GetStatus(ctx)
	if err != nil {
		return err
	}
	if !status.Valid {
		return errcode.New(errcode.B0520, errcode.WithMsg("没有有效的授权，无法操作"))
	}
	limit, ok := status.Quotas[key]
	if !ok {
		if s.quotaShadow {
			return nil // 影子模式旧行为：未覆盖的配额键不限制
		}
		return errcode.New(errcode.B0100, errcode.WithMsg("配额键未在授权注册表中登记："+key))
	}
	if limit == -1 {
		return nil // -1 表示无限
	}
	if limit <= 0 {
		// 0 与小于 -1 在签发/验签侧均非法；走到这里说明配额状态异常，拒绝而非放行。
		return errcode.New(errcode.B0100, errcode.WithMsg(fmt.Sprintf("授权配额 %s 取值非法：%d", key, limit)))
	}
	if current >= int64(limit) {
		return errcode.New(bizcode.B0540, errcode.WithMsg(fmt.Sprintf("超出授权配额限制：%s 上限为 %d，当前 %d", key, limit, current)))
	}
	return nil
}

// QuotaShadow 报告是否处于影子回滚模式，供门禁中间件决定是否强制执行功能/配额判定点。
func (s *LicenseService) QuotaShadow() bool { return s.quotaShadow }

// effectiveFeatures 按签发语义计算生效功能键：载荷 features 非空为显式清单（全量），
// 为空表示跟随版本预设（签发表单的预设模式传 null，omitempty 后与显式全关不可区分，
// 因此显式全关无法表达——与签发 UI 的既有口径一致）。未知功能键丢弃不授权。
func effectiveFeatures(payload *license.Payload, registry *quota.Registry) []string {
	if payload == nil || registry == nil {
		return nil
	}
	source := payload.Features
	if len(source) == 0 {
		if edition, ok := registry.Edition(payload.Edition); ok {
			source = edition.Features
		}
	}
	out := make([]string, 0, len(source))
	for _, f := range source {
		if _, known := registry.FeatureDefs[f]; known {
			out = append(out, f)
		}
	}
	return out
}

// mergeQuotas 按签发语义计算生效配额：以注册文件版本预设为底，
// 载荷 quotas 逐键覆盖；缺失键跟随预设（而非不限），-1 为无限。
// 注册表缺失、版本未知、配额值非法（0 或小于 -1，与签发端一致）返回 error，
// 调用方据此把授权置为不可用（fail-closed），绝不退化为不限。
// 载荷中的未知配额键不授予任何额度，直接丢弃（签发端本就拒绝未知键，
// 出现只可能是注册表版本漂移；影子差异日志会记录该键）。
func mergeQuotas(payload *license.Payload, registry *quota.Registry) (map[string]int, error) {
	if payload == nil {
		return nil, fmt.Errorf("授权载荷为空")
	}
	if registry == nil {
		return nil, fmt.Errorf("配额注册表未加载，无法合并版本预设")
	}
	edition, ok := registry.Edition(payload.Edition)
	if !ok {
		return nil, fmt.Errorf("授权版本 %q 不在注册文件中", payload.Edition)
	}
	merged := make(map[string]int, len(edition.Quotas))
	for key, preset := range edition.Quotas {
		merged[key] = preset
	}
	for key, value := range payload.Quotas {
		if _, known := registry.QuotaDefs[key]; !known {
			continue
		}
		if value == 0 || value < -1 {
			return nil, fmt.Errorf("配额 %q 取值非法（须为正数或 -1 无限）", key)
		}
		merged[key] = value
	}
	return merged, nil
}

// machineFingerprint 生成机器指纹：对 MAC 地址 + 主机名做 SHA-256，取前 16 字节。
func machineFingerprint() string {
	hostname, _ := os.Hostname()
	mac := machineMAC()
	h := sha256.Sum256([]byte(mac + "|" + hostname))
	return hex.EncodeToString(h[:16])
}

// virtualIfacePrefixes 是常见虚拟网卡名（小写）前缀：容器/虚拟化桥接网卡的 MAC
// 随环境重建漂移，且枚举顺序不稳定，指纹生成时有物理网卡可选则一律避开（ANALYSIS §3.4）。
var virtualIfacePrefixes = []string{
	"docker", "veth", "virbr", "vmnet", "vboxnet", "tun", "tap", "bridge", "br-", "vethernet",
}

// machineMAC 返回指纹用的 MAC 地址字符串。选取口径（确定性优先于枚举顺序）：
// 非回环且有硬件地址的网卡中，先取已启用（FlagUp）者（无启用者回落全部），
// 再优先非虚拟网卡（无物理网卡时回落虚拟），最后按 MAC 字符串排序取首个——
// 网卡增减/枚举顺序变化不再改变指纹；单物理网卡机器与旧口径结果一致。
func machineMAC() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return "unknown"
	}
	if mac := pickMachineMAC(ifaces); mac != "" {
		return mac
	}
	return "unknown"
}

// pickMachineMAC 是 machineMAC 的纯函数核心，供单测钉死选取口径。
func pickMachineMAC(ifaces []net.Interface) string {
	var candidates []net.Interface
	for _, iface := range ifaces {
		if iface.Flags&net.FlagLoopback != 0 || len(iface.HardwareAddr) == 0 {
			continue
		}
		if isZeroMAC(iface.HardwareAddr) {
			continue
		}
		candidates = append(candidates, iface)
	}
	if len(candidates) == 0 {
		return ""
	}
	// 已启用优先：停用网卡（如未插线的第二块网卡）不应抢占指纹。
	var up []net.Interface
	for _, iface := range candidates {
		if iface.Flags&net.FlagUp != 0 {
			up = append(up, iface)
		}
	}
	if len(up) > 0 {
		candidates = up
	}
	// 物理网卡优先：虚拟网卡 MAC 随容器/虚拟机重建漂移。
	var physical []net.Interface
	for _, iface := range candidates {
		if !isVirtualIface(iface.Name) {
			physical = append(physical, iface)
		}
	}
	if len(physical) > 0 {
		candidates = physical
	}
	macs := make([]string, 0, len(candidates))
	for _, iface := range candidates {
		macs = append(macs, iface.HardwareAddr.String())
	}
	sort.Strings(macs)
	return macs[0]
}

func isZeroMAC(addr net.HardwareAddr) bool {
	for _, b := range addr {
		if b != 0 {
			return false
		}
	}
	return true
}

func isVirtualIface(name string) bool {
	lower := strings.ToLower(name)
	for _, prefix := range virtualIfacePrefixes {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}
	return false
}

// shortFingerprint 计算公钥 SHA-256 前 8 字节的 hex 指纹（与 license 签发端口径一致）。
func shortFingerprint(pub []byte) string {
	sum := sha256.Sum256(pub)
	return hex.EncodeToString(sum[:8])
}

// quotaShadowDiff 计算「按签发语义合并版本预设」与影子模式生效配额（载荷原样、缺键=不限）
// 的差异：预设补齐键（当前不限→合并后有限）、未知配额键、未知版本。无差异返回 nil。
// 纯函数，供影子日志与单测共用；强制模式的生效配额由 mergeQuotas 计算。
func quotaShadowDiff(payload *license.Payload, registry *quota.Registry) map[string]string {
	if payload == nil || registry == nil {
		return nil
	}
	diff := make(map[string]string)
	edition, ok := registry.Edition(payload.Edition)
	if !ok {
		diff["edition"] = "未知版本 " + payload.Edition + "（注册文件无此预设）"
		return diff
	}
	for key, preset := range edition.Quotas {
		if _, covered := payload.Quotas[key]; !covered {
			diff[key] = fmt.Sprintf("当前不限 → 合并后 %d", preset)
		}
	}
	for key := range payload.Quotas {
		if _, known := registry.QuotaDefs[key]; !known {
			diff[key] = "未知配额键（注册文件未声明）"
		}
	}
	if len(diff) == 0 {
		return nil
	}
	return diff
}

// logQuotaShadowDiff 影子模式：只记录配额合并差异，不改变生效配额。
// 为 P1-1 切强制摸清存量影响面；同一授权同一差异只记一次。
func (s *LicenseService) logQuotaShadowDiff(payload *license.Payload) {
	diff := quotaShadowDiff(payload, s.registry)
	if diff == nil {
		return
	}
	sig := payload.LicenseID + fmt.Sprintf("%v", diff)
	s.mu.Lock()
	if s.shadowLogged == sig {
		s.mu.Unlock()
		return
	}
	s.shadowLogged = sig
	s.mu.Unlock()
	logx.L().Warn("配额预设合并影子：切强制后生效配额将变化",
		"licenseId", payload.LicenseID, "edition", payload.Edition, "diff", diff)
}
