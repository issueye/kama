package service

// license_guard.go 实现 P3-1（决策 D2=A+C 的验签端部分）：
//   - 防降级/防重放：记录已见最高 seq 与 licenseId/签发时间/原文哈希，
//     拒绝更旧 seq、旧格式或旧授权重放覆盖新授权；同 seq 同原文幂等允许；
//   - 时钟高水位：记录见过的最大时间，过期判断用 max(now, 高水位)，回拨不延长有效期；
//   - 本地吊销清单：license.revokedLicenseIds 设置键校验（导入与状态双查）。
//
// 真吊销在离线场景做不到：已分发文件在到期前仍可验签，短周期（签发端默认 90 天）
// 把风险窗口封顶；吊销清单只能由运维/更新通道下发到本机后生效，文档明示。
// 上述状态键同属 license.* 保留键，通用设置接口禁读写，只能经授权专用端点维护。

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/license"
	"kama/backend/pkg/logx"
)

const (
	// licenseSeenKey 已见授权高水位（JSON：seq/licenseId/issuedAt/tokenHash）。
	licenseSeenKey = "license.seen"
	// licenseClockHighWaterKey 时钟高水位（RFC3339）。
	licenseClockHighWaterKey = "license.clockHighWater"
	// licenseRevokedKey 本地吊销清单（JSON 数组 licenseId；容忍逗号/换行分隔）。
	licenseRevokedKey = "license.revokedLicenseIds"
)

// licenseSeen 是已见授权高水位记录。
type licenseSeen struct {
	Seq       int64     `json:"seq"`
	LicenseID string    `json:"licenseId"`
	IssuedAt  time.Time `json:"issuedAt"`
	TokenHash string    `json:"tokenHash"`
}

func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(token)))
	return hex.EncodeToString(sum[:])
}

// loadSeen 读取已见高水位；无记录/损坏返回 nil（损坏时告警并按无记录处理，
// 避免状态键损坏把存量授权锁死；下一次成功导入/状态构建会重写）。
func (s *LicenseService) loadSeen(ctx context.Context) *licenseSeen {
	if s.settings == nil {
		return nil
	}
	st, err := s.settings.GetByKey(ctx, licenseSeenKey)
	if err != nil || st == nil || strings.TrimSpace(st.Value) == "" {
		return nil
	}
	var seen licenseSeen
	if err := json.Unmarshal([]byte(st.Value), &seen); err != nil {
		logx.L().Warn("授权已见高水位记录损坏，已忽略并将在下次导入时重建", "error", err)
		return nil
	}
	return &seen
}

// recordSeen 在候选授权不低于已见高水位时更新记录（同 seq 同原文幂等重写无妨）。
func (s *LicenseService) recordSeen(ctx context.Context, payload *license.Payload, token string) {
	if s.settings == nil || payload == nil {
		return
	}
	seen := s.loadSeen(ctx)
	if seen != nil && checkDowngrade(payload, token, seen) != "" {
		return // 低于高水位：不回退记录（状态路径据此拒绝，导入路径已先行拒绝）
	}
	raw, err := json.Marshal(licenseSeen{
		Seq: payload.Seq, LicenseID: payload.LicenseID,
		IssuedAt: payload.IssuedAt, TokenHash: tokenHash(token),
	})
	if err != nil {
		return
	}
	if err := s.settings.SaveMap(ctx, map[string]string{licenseSeenKey: string(raw)}); err != nil {
		logx.L().Warn("写入授权已见高水位失败", "error", err)
	}
}

// checkDowngrade 判断候选授权是否低于已见高水位；返回空串=放行，否则为拒绝原因。
// 规则：
//   - 双方均有 seq：seq 更小拒绝；seq 相等须同 licenseId 且同原文（幂等重导入），否则拒绝；
//   - 已见 V2（seq>0）后出现 V1（seq=0）：旧格式重放，拒绝；
//   - 已见 V1 后出现 V2：升级，放行；
//   - 双方均 V1：签发时间更早拒绝；同时刻不同原文拒绝（同刻不同授权不可区分新旧）。
func checkDowngrade(payload *license.Payload, token string, seen *licenseSeen) string {
	if payload == nil || seen == nil {
		return ""
	}
	hash := tokenHash(token)
	switch {
	case payload.Seq > 0 && seen.Seq > 0:
		if payload.Seq < seen.Seq {
			return fmt.Sprintf("授权序号 seq=%d 低于已见最高 seq=%d（%s），拒绝旧授权重放覆盖新授权", payload.Seq, seen.Seq, seen.LicenseID)
		}
		if payload.Seq == seen.Seq && (payload.LicenseID != seen.LicenseID || hash != seen.TokenHash) {
			return fmt.Sprintf("授权序号 seq=%d 与已见授权 %s 相同但内容不同，拒绝覆盖", payload.Seq, seen.LicenseID)
		}
	case payload.Seq == 0 && seen.Seq > 0:
		return fmt.Sprintf("已导入 V2 授权（seq=%d，%s），拒绝旧格式 V1 授权重放降级", seen.Seq, seen.LicenseID)
	case payload.Seq == 0 && seen.Seq == 0:
		if payload.IssuedAt.Before(seen.IssuedAt) {
			return fmt.Sprintf("授权签发时间 %s 早于已见授权 %s（%s），拒绝旧授权重放覆盖",
				payload.IssuedAt.Format(time.RFC3339), seen.LicenseID, seen.IssuedAt.Format(time.RFC3339))
		}
		if payload.IssuedAt.Equal(seen.IssuedAt) && hash != seen.TokenHash {
			return fmt.Sprintf("授权签发时间与已见授权 %s 相同但内容不同，拒绝覆盖", seen.LicenseID)
		}
	}
	return ""
}

// effectiveNow 返回过期判断用的有效时间 max(now, 时钟高水位)，并推进高水位。
// 回拨时钟不能延长有效期；高水位推进按分钟节流写库，状态缓存期内的回拨同样被高水位覆盖。
func (s *LicenseService) effectiveNow(ctx context.Context) time.Time {
	now := s.now()
	if s.settings == nil {
		return now
	}
	var highWater time.Time
	if st, err := s.settings.GetByKey(ctx, licenseClockHighWaterKey); err == nil && st != nil && st.Value != "" {
		if parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(st.Value)); err == nil {
			highWater = parsed
		}
	}
	effective := now
	if highWater.After(effective) {
		effective = highWater
	}
	if effective.After(highWater) && (highWater.IsZero() || effective.Sub(highWater) >= time.Minute) {
		if err := s.settings.SaveMap(ctx, map[string]string{
			licenseClockHighWaterKey: effective.UTC().Format(time.RFC3339),
		}); err != nil {
			logx.L().Warn("写入时钟高水位失败", "error", err)
		}
	}
	return effective
}

// clockHighWater 读取已记录的时钟高水位（状态页展示；无记录返回 nil）。
func (s *LicenseService) clockHighWater(ctx context.Context) *time.Time {
	if s.settings == nil {
		return nil
	}
	st, err := s.settings.GetByKey(ctx, licenseClockHighWaterKey)
	if err != nil || st == nil || st.Value == "" {
		return nil
	}
	parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(st.Value))
	if err != nil {
		return nil
	}
	return &parsed
}

// revokedLicenseIDs 读取本地吊销清单（JSON 数组；容忍逗号/换行分隔）。
func (s *LicenseService) revokedLicenseIDs(ctx context.Context) []string {
	if s.settings == nil {
		return nil
	}
	st, err := s.settings.GetByKey(ctx, licenseRevokedKey)
	if err != nil || st == nil || strings.TrimSpace(st.Value) == "" {
		return nil
	}
	return parsePublicKeyList(st.Value) // 同为字符串清单解析（JSON 数组/分隔符）
}

// isRevoked 判断 licenseId 是否在本地吊销清单内。
func (s *LicenseService) isRevoked(ctx context.Context, licenseID string) bool {
	for _, id := range s.revokedLicenseIDs(ctx) {
		if strings.TrimSpace(id) == licenseID {
			return true
		}
	}
	return false
}

// UpdateRevokedLicenseIDs 全量更新本地吊销清单（写操作落审计，只记条数与清单摘要）。
// 清单只能由运维经此端点下发；离线真吊销做不到，见文件头说明。
func (s *LicenseService) UpdateRevokedLicenseIDs(ctx context.Context, ids []string, operator, ip string) error {
	clean := make([]string, 0, len(ids))
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		dup := false
		for _, existing := range clean {
			if existing == id {
				dup = true
				break
			}
		}
		if !dup {
			clean = append(clean, id)
		}
	}
	raw, err := json.Marshal(clean)
	if err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("吊销清单序列化失败"), errcode.WithCause(err))
	}
	if err := s.settings.SaveMap(ctx, map[string]string{licenseRevokedKey: string(raw)}); err != nil {
		return errcode.New(errcode.B0100, errcode.WithMsg("存储吊销清单失败"), errcode.WithCause(err))
	}
	s.InvalidateCache()
	auditLog(ctx, s.audit, operator, ActLicenseRevokedList,
		fmt.Sprintf("更新本地授权吊销清单（%d 条）", len(clean)), ip)
	return nil
}

// expiryAssessment 是过期/宽限判定结果（决策 D8=C）。
type expiryAssessment struct {
	expired            bool
	gracePeriod        bool
	graceRemainingDays int
	daysToExpiry       *int
	warning            string
}

// assessExpiry 按有效时间（时钟高水位口径）判定到期状态：
// 未到期且 ≤30 天给提前提醒；已过期在宽限内仍有效并告警；宽限后拒绝。
func (s *LicenseService) assessExpiry(payload *license.Payload, effectiveNow time.Time) expiryAssessment {
	var out expiryAssessment
	if payload == nil || payload.ExpiresAt == nil {
		return out // 永久授权
	}
	days := int(payload.ExpiresAt.Sub(effectiveNow).Hours() / 24)
	if payload.ExpiresAt.After(effectiveNow) && payload.ExpiresAt.Sub(effectiveNow)%(24*time.Hour) != 0 {
		days++ // 向上取整：不足一天按 1 天计
	}
	out.daysToExpiry = &days
	if !payload.ExpiresAt.Before(effectiveNow) {
		if days <= 30 {
			out.warning = fmt.Sprintf("授权将于 %d 天后到期（%s），请提前联系供应商续期", days, payload.ExpiresAt.Format("2006-01-02"))
		}
		return out
	}
	out.expired = true
	graceEnd := payload.ExpiresAt.AddDate(0, 0, s.graceDays)
	if s.graceDays > 0 && !effectiveNow.After(graceEnd) {
		out.gracePeriod = true
		remaining := int(graceEnd.Sub(effectiveNow).Hours() / 24)
		if graceEnd.Sub(effectiveNow)%(24*time.Hour) != 0 {
			remaining++
		}
		out.graceRemainingDays = remaining
		out.warning = fmt.Sprintf("授权已过期，处于 %d 天宽限期（剩余 %d 天），请尽快联系供应商续期，宽限后将拒绝访问",
			s.graceDays, remaining)
	}
	return out
}

// logExpiryWarning 到期提醒/宽限告警日志（同授权同档位只记一次）。
func (s *LicenseService) logExpiryWarning(licenseID, warning string) {
	if warning == "" {
		return
	}
	sig := licenseID + "|" + warning
	s.mu.Lock()
	if s.expiryWarnLogged == sig {
		s.mu.Unlock()
		return
	}
	s.expiryWarnLogged = sig
	s.mu.Unlock()
	logx.L().Warn("授权到期提醒", "licenseId", licenseID, "warning", warning)
}
