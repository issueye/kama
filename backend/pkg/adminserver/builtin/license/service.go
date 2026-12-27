package license

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/errcode"
	core "kama/backend/pkg/license"
	"kama/backend/pkg/quota"
)

// LicenseStatus 是授权管理页可安全展示的状态。Token 与公钥原文不会进入响应。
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

	PublicKeyConfigured bool   `json:"publicKeyConfigured"`
	KeyFingerprint      string `json:"keyFingerprint,omitempty"`
	QuotaStatus         string `json:"quotaStatus"`
	QuotaError          string `json:"quotaError,omitempty"`
	Message             string `json:"message,omitempty"`
}

var errLicenseExpired = errors.New("adminserver/license: license expired")

// LicenseService 负责授权 token 的持久化、严格验签、注册表校验、状态缓存和配额判定。
// 它永远不持有或接收 Ed25519 私钥。
type LicenseService struct {
	store     SettingStore
	config    Config
	registry  *quota.Registry
	publicKey ed25519.PublicKey

	mu            sync.Mutex
	cached        *LicenseStatus
	cacheAt       time.Time
	quotaDegraded bool
	quotaError    string
}

// NewService 构造并校验授权服务。Config 会在此规范化；启用状态下的 systemCode、
// strict registry、公钥配置和失败策略均无效时直接返回错误。
func NewService(config Config, store SettingStore) (*LicenseService, error) {
	normalized, err := config.normalized()
	if err != nil {
		return nil, err
	}
	raw, registry, err := parseConfigRegistry(normalized)
	if err != nil {
		return nil, err
	}
	normalized.RegistryJSON = string(raw)
	normalized.RegistryRawMessage = nil
	var publicKey ed25519.PublicKey
	if normalized.PublicKey != "" {
		publicKey, err = decodePublicKey(normalized.PublicKey)
		if err != nil {
			return nil, fmt.Errorf("adminserver/license: invalid configured public key: %w", err)
		}
	}
	return &LicenseService{
		store: store, config: normalized, registry: registry, publicKey: publicKey,
	}, nil
}

// Config 返回规范化后的模块配置副本。
func (s *LicenseService) Config() Config {
	if s == nil {
		return Config{}
	}
	return s.config
}

// GetStatus 返回缓存状态。缓存命中的边界会再次检查 expiresAt，避免 TTL 跨过到期点后
// 继续短暂放行；到点即失效（expiresAt == now 视为过期）。
func (s *LicenseService) GetStatus(ctx context.Context) (*LicenseStatus, error) {
	if s == nil {
		return nil, errors.New("adminserver/license: service is nil")
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	now := s.config.Now().UTC()
	if s.cached != nil && !now.Before(s.cacheAt) && now.Sub(s.cacheAt) < s.config.CacheTTL && !licenseExpired(s.cached, now) {
		return s.snapshotLocked(s.cached), nil
	}
	status, err := s.buildStatusLocked(ctx, now)
	if err != nil {
		return nil, err
	}
	s.cached = cloneStatus(status)
	s.cacheAt = now
	return s.snapshotLocked(status), nil
}

// InvalidateCache 使授权状态在下一次读取时重新从存储加载。
func (s *LicenseService) InvalidateCache() {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.cached = nil
	s.cacheAt = time.Time{}
	s.mu.Unlock()
}

// Import 严格验签并校验目标系统、注册表、edition、配额、功能和到期时间后保存 token。
func (s *LicenseService) Import(ctx context.Context, token string) (*LicenseStatus, error) {
	if s == nil {
		return nil, errors.New("adminserver/license: service is nil")
	}
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("授权文件内容不能为空"))
	}
	if s.store == nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("授权设置存储未注册"))
	}
	now := s.config.Now().UTC()
	publicKey, err := s.resolvePublicKey(ctx)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("读取验签公钥失败"), errcode.WithCause(err))
	}
	if publicKey == nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("未配置 Ed25519 公钥，无法验签"))
	}
	payload, err := s.verifyToken(publicKey, token, now)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg(err.Error()))
	}
	if err := s.store.SaveMap(ctx, map[string]string{s.config.TokenSettingKey: token}); err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("存储授权文件失败"), errcode.WithCause(err))
	}
	s.InvalidateCache()
	status, err := s.GetStatus(ctx)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("授权文件已保存，但读取状态失败"), errcode.WithCause(err))
	}
	_ = payload // 载荷只用于校验，不回传 token 或私钥材料。
	return status, nil
}

// UpdatePublicKey 将经过长度与 base64 校验的公钥保存到 sys_setting。
func (s *LicenseService) UpdatePublicKey(ctx context.Context, value string) error {
	if s == nil || s.store == nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("授权设置存储未注册"))
	}
	key, err := decodePublicKey(value)
	if err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("公钥配置非法: "+err.Error()))
	}
	if err := s.store.SaveMap(ctx, map[string]string{s.config.PublicKeySettingKey: strings.TrimSpace(value)}); err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("存储公钥失败"), errcode.WithCause(err))
	}
	s.mu.Lock()
	s.publicKey = key
	s.cached = nil
	s.mu.Unlock()
	return nil
}

// CheckQuota 实现 quota.QuotaChecker。有效授权使用 edition 预设并叠加 token 覆盖值。
func (s *LicenseService) CheckQuota(ctx context.Context, key string, current int64) error {
	// CheckQuota 只会在资源计数成功后调用，因此到达这里即表示降级状态已恢复。
	s.markQuotaHealthy()
	status, err := s.GetStatus(ctx)
	if err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("授权配额状态暂不可用"), errcode.WithCause(err))
	}
	if !status.Valid {
		return errcode.New(errcode.B0520, errcode.WithMsg("没有有效的授权，无法操作"))
	}
	if !s.registry.KnownQuotaKey(key) {
		return errcode.New(errcode.B0100, errcode.WithMsg("配额键未在授权注册表中登记"))
	}
	limit, ok := status.Quotas[key]
	if !ok {
		return errcode.New(errcode.B0100, errcode.WithMsg("当前授权未提供配额键"))
	}
	if limit == -1 || current < int64(limit) {
		return nil
	}
	return errcode.New(errcode.B0100, errcode.WithMsg(fmt.Sprintf("超出授权配额限制：%s 上限为 %d，当前 %d", key, limit, current)))
}

// HasFeature reports whether the verified payload explicitly grants feature.
func (s *LicenseService) HasFeature(ctx context.Context, feature string) (bool, error) {
	status, err := s.GetStatus(ctx)
	if err != nil || status == nil || !status.Valid {
		return false, err
	}
	for _, item := range status.Features {
		if item == feature {
			return true, nil
		}
	}
	return false, nil
}

// MachineFingerprint returns the local 32-hex machine fingerprint used by optional license binding.
func (s *LicenseService) MachineFingerprint() string { return machineFingerprint() }

func (s *LicenseService) verifyToken(publicKey ed25519.PublicKey, token string, now time.Time) (*core.Payload, error) {
	payload, err := core.Verify(publicKey, token)
	if err != nil {
		return nil, fmt.Errorf("授权文件验签失败: %w", err)
	}
	if err := core.ValidateAgainstRegistry(payload, s.registry); err != nil {
		return nil, fmt.Errorf("授权文件不符合注册表: %w", err)
	}
	if payload.System != s.config.SystemCode {
		return nil, fmt.Errorf("授权目标系统 %q 与本系统 %q 不匹配", payload.System, s.config.SystemCode)
	}
	if payload.ExpiresAt != nil && !payload.ExpiresAt.After(now) {
		return payload, fmt.Errorf("%w: 授权文件已于 %s 到期", errLicenseExpired, payload.ExpiresAt.UTC().Format(time.RFC3339))
	}
	if len(payload.Fingerprints) > 0 {
		fingerprint := machineFingerprint()
		matched := false
		for _, expected := range payload.Fingerprints {
			if strings.EqualFold(expected, fingerprint) {
				matched = true
				break
			}
		}
		if !matched {
			return nil, fmt.Errorf("授权文件与本机指纹不匹配")
		}
	}
	return payload, nil
}

func (s *LicenseService) buildStatusLocked(ctx context.Context, now time.Time) (*LicenseStatus, error) {
	status := &LicenseStatus{QuotaStatus: "healthy", Fingerprint: machineFingerprint()}
	publicKey, err := s.resolvePublicKey(ctx)
	if err != nil {
		return nil, fmt.Errorf("读取验签公钥失败: %w", err)
	}
	if publicKey != nil {
		status.PublicKeyConfigured = true
		sum := sha256.Sum256(publicKey)
		status.KeyFingerprint = hex.EncodeToString(sum[:8])
	}

	var token string
	if s.store != nil && s.config.TokenSettingKey != "" {
		setting, getErr := s.store.GetByKey(ctx, s.config.TokenSettingKey)
		switch {
		case getErr == nil && setting != nil:
			token = strings.TrimSpace(setting.Value)
		case getErr != nil && !errors.Is(getErr, repository.ErrNotFound):
			return nil, fmt.Errorf("读取授权设置失败: %w", getErr)
		}
	}
	if token == "" {
		if s.config.AllowUnsignedDevelopment {
			edition, _ := s.registry.Edition(s.config.DevelopmentEdition)
			status.Valid = true
			status.Edition = s.config.DevelopmentEdition
			status.EditionName = edition.Name
			status.Quotas = cloneMap(edition.Quotas)
			status.Message = "开发模式：未签发授权，使用开发版本默认配额"
			return status, nil
		}
		status.Message = "未导入授权文件，请先激活授权"
		return status, nil
	}
	if publicKey == nil {
		status.Message = "未配置 Ed25519 公钥，无法验签"
		return status, nil
	}
	payload, verifyErr := s.verifyToken(publicKey, token, now)
	if verifyErr != nil {
		if errors.Is(verifyErr, errLicenseExpired) {
			status.Expired = true
			if payload != nil && payload.ExpiresAt != nil {
				expiresAt := payload.ExpiresAt.UTC()
				status.ExpiresAt = &expiresAt
			}
		}
		status.Message = verifyErr.Error()
		return status, nil
	}
	edition, _ := s.registry.Edition(payload.Edition)
	quotas := cloneMap(edition.Quotas)
	for key, value := range payload.Quotas {
		quotas[key] = value
	}
	features := append([]string(nil), payload.Features...)
	sort.Strings(features)
	status.Valid = true
	status.Edition = payload.Edition
	status.EditionName = edition.Name
	status.LicenseID = payload.LicenseID
	status.Licensee = payload.Licensee
	issuedAt := payload.IssuedAt
	status.IssuedAt = &issuedAt
	if payload.ExpiresAt != nil {
		expiresAt := payload.ExpiresAt.UTC()
		status.ExpiresAt = &expiresAt
	}
	status.Quotas = quotas
	status.Features = features
	status.Message = fmt.Sprintf("授权有效，%s | %s", edition.Name, payload.LicenseID)
	return status, nil
}

func (s *LicenseService) resolvePublicKey(ctx context.Context) (ed25519.PublicKey, error) {
	if s.store != nil && s.config.PublicKeySettingKey != "" {
		setting, err := s.store.GetByKey(ctx, s.config.PublicKeySettingKey)
		if err == nil && setting != nil && strings.TrimSpace(setting.Value) != "" {
			return decodePublicKey(setting.Value)
		}
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return nil, err
		}
	}
	return s.publicKey, nil
}

func (s *LicenseService) markQuotaDegraded(err error) {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.quotaDegraded = true
	if err != nil {
		s.quotaError = "无法确认资源配额状态"
	} else {
		s.quotaError = ""
	}
	s.mu.Unlock()
}

func (s *LicenseService) markQuotaHealthy() {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.quotaDegraded = false
	s.quotaError = ""
	s.mu.Unlock()
}

func (s *LicenseService) snapshotLocked(status *LicenseStatus) *LicenseStatus {
	out := cloneStatus(status)
	if s.quotaDegraded {
		out.QuotaStatus = "degraded"
		out.QuotaError = s.quotaError
	} else {
		out.QuotaStatus = "healthy"
		out.QuotaError = ""
	}
	return out
}

func cloneStatus(in *LicenseStatus) *LicenseStatus {
	if in == nil {
		return nil
	}
	out := *in
	out.Quotas = cloneMap(in.Quotas)
	out.Features = append([]string(nil), in.Features...)
	if in.IssuedAt != nil {
		value := *in.IssuedAt
		out.IssuedAt = &value
	}
	if in.ExpiresAt != nil {
		value := *in.ExpiresAt
		out.ExpiresAt = &value
	}
	return &out
}

func cloneMap(in map[string]int) map[string]int {
	if in == nil {
		return nil
	}
	out := make(map[string]int, len(in))
	for key, value := range in {
		out[key] = value
	}
	return out
}

func licenseExpired(status *LicenseStatus, now time.Time) bool {
	return status != nil && status.ExpiresAt != nil && !status.ExpiresAt.After(now)
}

func machineFingerprint() string {
	hostname, _ := os.Hostname()
	mac := "unknown"
	if interfaces, err := net.Interfaces(); err == nil {
		for _, iface := range interfaces {
			if iface.Flags&net.FlagLoopback == 0 && len(iface.HardwareAddr) > 0 {
				mac = iface.HardwareAddr.String()
				break
			}
		}
	}
	sum := sha256.Sum256([]byte(mac + "|" + hostname))
	return hex.EncodeToString(sum[:16])
}
