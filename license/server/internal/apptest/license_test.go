package apptest

import (
	"crypto/ed25519"
	"encoding/base64"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"kama/backend/pkg/license"
	"kama/backend/pkg/quota"

	lsconfig "license/internal/config"
	licmod "license/internal/modules/license"
)

// crmRegistry 是第二个产品的注册文件：用来证明签发端与内核都不内置任何产品定义——
// 导入即成为可签发产品，版本 / 配额 / 功能键与 bi 完全不同也能签。
const crmRegistry = `{
  "system": "crm",
  "systemName": "示例 CRM",
  "version": "2.1",
  "editions": {
    "starter": {
      "name": "入门版",
      "quotas": { "customer": 100, "pipeline_stage": 5 },
      "features": []
    },
    "professional": {
      "name": "专业版",
      "quotas": { "customer": 1000, "pipeline_stage": -1 },
      "features": ["workflow", "sso_login"]
    }
  },
  "quotaDefs": {
    "customer":       { "label": "客户数", "unit": "个" },
    "pipeline_stage": { "label": "_pipeline 阶段", "unit": "个" }
  },
  "featureDefs": {
    "workflow":  { "label": "工作流" },
    "sso_login": { "label": "单点登录" }
  },
  "quotaResources": [
    { "quotaKey": "customer", "pathPattern": "^POST /api/customers$" }
  ]
}`

// biSeed 读取模块内置的 bi 注册文件（须在 NewApp 切换工作目录之前读）。
func biSeed(t *testing.T) []byte {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "modules", "license", "seed", "bi-license-registry.json"))
	if err != nil {
		t.Fatalf("读取 bi 种子注册文件失败: %v", err)
	}
	return raw
}

// signedLicense 是签发接口的响应 data。
type signedLicense struct {
	License struct {
		ID          string `json:"id"`
		LicenseID   string `json:"licenseId"`
		System      string `json:"system"`
		ProductName string `json:"productName"`
		Customer    *struct {
			ID   uint   `json:"id"`
			Name string `json:"name"`
		} `json:"customer"`
		Licensee       string         `json:"licensee"`
		Edition        string         `json:"edition"`
		Quotas         map[string]int `json:"quotas"`
		Features       []string       `json:"features"`
		Status         string         `json:"status"`
		Fingerprints   []string       `json:"fingerprints"`
		Token          string         `json:"token"`
		KeyFingerprint string         `json:"keyFingerprint"`
		Expired        bool           `json:"expired"`
		ExpiresAt      *string        `json:"expiresAt"`
		Seq            int64          `json:"seq"`
	} `json:"license"`
	Warnings []string `json:"warnings"`
}

func signBody(system, edition, licensee string, extra map[string]any) map[string]any {
	body := map[string]any{"system": system, "edition": edition, "licensee": licensee}
	for k, v := range extra {
		body[k] = v
	}
	return body
}

// TestFullChain 覆盖契约 §3~§7 的领域端点：产品 → 客户 → 签发 → 下载 → 撤销 / 恢复 → 工作台。
func TestFullChain(t *testing.T) {
	seedBI := biSeed(t)
	app := NewApp(t)
	token := app.AdminToken()

	t.Run("内置产品种子：bi 已存在且启用", func(t *testing.T) {
		var page struct {
			List  []map[string]any `json:"list"`
			Total int64            `json:"total"`
		}
		app.Do(http.MethodGet, "/api/products", nil, token).OK(t).Decode(t, &page)
		if page.Total != 1 {
			t.Fatalf("首启应恰有 1 个内置产品，实际 %d: %+v", page.Total, page.List)
		}
		if page.List[0]["code"] != "bi" || page.List[0]["status"] != "enabled" || page.List[0]["name"] != "BI 大屏系统" {
			t.Fatalf("内置产品字段不符: %+v", page.List[0])
		}
		if page.List[0]["editionCount"] != float64(3) || page.List[0]["quotaCount"] != float64(10) {
			t.Fatalf("内置产品计数不符: %+v", page.List[0])
		}
	})

	t.Run("导入第二个产品 crm：created=true，重复导入覆盖", func(t *testing.T) {
		var res struct {
			Product struct {
				ID uint `json:"id"`
			} `json:"product"`
			Created bool `json:"created"`
		}
		app.Do(http.MethodPost, "/api/products", map[string]any{"content": crmRegistry}, token).OK(t).Decode(t, &res)
		if !res.Created {
			t.Fatal("首次导入应 created=true")
		}
		app.Do(http.MethodPost, "/api/products", map[string]any{"content": crmRegistry}, token).OK(t).Decode(t, &res)
		if res.Created {
			t.Fatal("重复导入同编码应覆盖（created=false）")
		}
	})

	t.Run("注册文件不合法 / 通配 / 编码不一致 → B0517", func(t *testing.T) {
		app.Do(http.MethodPost, "/api/products", map[string]any{"content": `{"system": ""}`}, token).FailWith(t, "B0517")
		app.Do(http.MethodPost, "/api/products", map[string]any{"content": `not json`}, token).FailWith(t, "B0517")
		wild := strings.Replace(crmRegistry, `"system": "crm"`, `"system": "*"`, 1)
		app.Do(http.MethodPost, "/api/products", map[string]any{"content": wild}, token).FailWith(t, "B0517")
		// 用 crm 的注册文件去替换 bi 产品：编码不一致
		var bi struct {
			Product struct {
				ID uint `json:"id"`
			} `json:"product"`
		}
		app.Do(http.MethodGet, "/api/products?keyword=bi", nil, token).OK(t).Decode(t, &bi)
		var list struct {
			List []struct {
				ID uint `json:"id"`
			} `json:"list"`
		}
		app.Do(http.MethodGet, "/api/products?keyword=bi", nil, token).OK(t).Decode(t, &list)
		if len(list.List) != 1 {
			t.Fatalf("按关键字应命中 1 个产品，实际 %d", len(list.List))
		}
		app.Do(http.MethodPut, "/api/products/"+itoa(list.List[0].ID), map[string]any{"content": crmRegistry}, token).FailWith(t, "B0517")
	})

	var crmID uint
	t.Run("产品详情含解析后的注册文件", func(t *testing.T) {
		var page struct {
			List []struct {
				ID uint `json:"id"`
			} `json:"list"`
		}
		app.Do(http.MethodGet, "/api/products?keyword=crm", nil, token).OK(t).Decode(t, &page)
		if len(page.List) != 1 {
			t.Fatalf("应命中 crm，实际 %+v", page.List)
		}
		crmID = page.List[0].ID
		var detail struct {
			Code     string         `json:"code"`
			Version  string         `json:"version"`
			Registry map[string]any `json:"registry"`
		}
		app.Do(http.MethodGet, "/api/products/"+itoa(crmID), nil, token).OK(t).Decode(t, &detail)
		if detail.Code != "crm" || detail.Version != "2.1" || detail.Registry["system"] != "crm" {
			t.Fatalf("产品详情不符: %+v", detail)
		}
	})

	t.Run("客户 CRUD 与重名", func(t *testing.T) {
		var created struct {
			ID uint `json:"id"`
		}
		app.Do(http.MethodPost, "/api/customers", map[string]any{"name": "杭州云启科技有限公司", "contact": "张三", "email": "zhang@example.com"}, token).
			Created(t).Decode(t, &created)
		app.Do(http.MethodPost, "/api/customers", map[string]any{"name": "杭州云启科技有限公司"}, token).FailWith(t, "A0100")
		app.Do(http.MethodPost, "/api/customers", map[string]any{"name": "bad", "email": "not-an-email"}, token).FailWith(t, "A0100")
		app.Do(http.MethodPut, "/api/customers/"+itoa(created.ID), map[string]any{"name": "杭州云启科技有限公司", "phone": "0571-88888888"}, token).OK(t)
		var opts []struct {
			ID   uint   `json:"id"`
			Name string `json:"name"`
		}
		app.Do(http.MethodGet, "/api/customers/options", nil, token).OK(t).Decode(t, &opts)
		if len(opts) != 1 || opts[0].Name != "杭州云启科技有限公司" {
			t.Fatalf("客户简表不符: %+v", opts)
		}
		t.Run("空名称 → A0100", func(t *testing.T) {
			app.Do(http.MethodPost, "/api/customers", map[string]any{"name": "  "}, token).FailWith(t, "A0100")
		})
	})

	t.Run("签发前置校验：未选产品 / 产品不存在 / 无密钥", func(t *testing.T) {
		app.Do(http.MethodPost, "/api/licenses", signBody("", "professional", "X", nil), token).FailWith(t, "A0100")
		app.Do(http.MethodPost, "/api/licenses", signBody("ghost", "professional", "X", nil), token).FailWith(t, "B0510")
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", nil), token).FailWith(t, "B0500")
	})

	t.Run("生成密钥后为 bi 签发：编号前缀 BI-、无指纹给软提示", func(t *testing.T) {
		app.Do(http.MethodPost, "/api/key/rotate", map[string]any{"confirm": "REPLACE"}, token).OK(t)
		var res signedLicense
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "杭州云启科技有限公司", map[string]any{
			"quotas": map[string]int{"screen": 100, "assetStorageMB": 10240},
		}), token).Created(t).Decode(t, &res)
		if !strings.HasPrefix(res.License.LicenseID, "BI-") {
			t.Fatalf("bi 产品的编号应以 BI- 开头，实际 %s", res.License.LicenseID)
		}
		if res.License.ProductName != "BI 大屏系统" || res.License.Status != "active" || res.License.Customer != nil {
			t.Fatalf("签发结果不符: %+v", res.License)
		}
		if len(res.Warnings) == 0 || !strings.Contains(res.Warnings[len(res.Warnings)-1], "未绑定机器指纹") {
			t.Fatalf("无指纹应给软提示，实际 %v", res.Warnings)
		}
	})

	t.Run("签发闸门：未知配额键 / 未知功能键 / 专业版降配 / 版本不存在 → B0510", func(t *testing.T) {
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", map[string]any{"quotas": map[string]int{"ghost": 1}}), token).FailWith(t, "B0510")
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", map[string]any{"features": []string{"ghost"}}), token).FailWith(t, "B0510")
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", map[string]any{"quotas": map[string]int{"screen": 10}}), token).FailWith(t, "B0510")
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "ultimate", "X", nil), token).FailWith(t, "B0510")
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", map[string]any{"expiresAt": "2000-01-01T00:00:00Z"}), token).FailWith(t, "B0510")
	})

	t.Run("为第二个产品 crm 签发：前缀 CRM-、流水独立、关联客户带入授权对象", func(t *testing.T) {
		var opts []struct {
			ID uint `json:"id"`
		}
		app.Do(http.MethodGet, "/api/customers/options", nil, token).OK(t).Decode(t, &opts)
		var res signedLicense
		app.Do(http.MethodPost, "/api/licenses", map[string]any{
			"system": "crm", "edition": "professional", "customerId": opts[0].ID,
			"features": []string{"workflow"}, "fingerprints": []string{strings.Repeat("ab", 16)},
		}, token).Created(t).Decode(t, &res)
		if !strings.HasPrefix(res.License.LicenseID, "CRM-") {
			t.Fatalf("crm 产品的编号应以 CRM- 开头，实际 %s", res.License.LicenseID)
		}
		if !strings.HasSuffix(res.License.LicenseID, "-0001") {
			t.Fatalf("crm 流水应独立从 0001 起，实际 %s", res.License.LicenseID)
		}
		if res.License.Licensee != "杭州云启科技有限公司" || res.License.Customer == nil || res.License.Customer.ID != opts[0].ID {
			t.Fatalf("选择客户应带入授权对象: %+v", res.License)
		}
	})

	t.Run("签发的文件能被共享内核 + bi 自己的注册文件验签（跨系统对齐）", func(t *testing.T) {
		var key struct {
			PublicKey string `json:"publicKey"`
		}
		app.Do(http.MethodGet, "/api/key", nil, token).OK(t).Decode(t, &key)
		pub, err := base64.StdEncoding.DecodeString(key.PublicKey)
		if err != nil || len(pub) != ed25519.PublicKeySize {
			t.Fatalf("公钥不合法: %v", err)
		}
		var page struct {
			List []struct {
				ID        string `json:"id"`
				System    string `json:"system"`
				LicenseID string `json:"licenseId"`
			} `json:"list"`
		}
		app.Do(http.MethodGet, "/api/licenses?system=bi", nil, token).OK(t).Decode(t, &page)
		if len(page.List) != 1 {
			t.Fatalf("bi 应有 1 条授权，实际 %+v", page.List)
		}
		var detail struct {
			Token string `json:"token"`
		}
		app.Do(http.MethodGet, "/api/licenses/"+page.List[0].ID, nil, token).OK(t).Decode(t, &detail)
		if !strings.HasPrefix(detail.Token, license.MagicV2+".") {
			t.Fatalf("新签发授权文件应以 %s 开头，实际 %s", license.MagicV2, detail.Token[:40])
		}
		payload, err := license.Verify(ed25519.PublicKey(pub), detail.Token)
		if err != nil {
			t.Fatalf("共享内核验签失败: %v", err)
		}
		if payload.Kid != license.KeyID(ed25519.PublicKey(pub)) || payload.Seq <= 0 {
			t.Fatalf("V2 载荷应带 kid/seq: kid=%s seq=%d", payload.Kid, payload.Seq)
		}
		if payload.System != "bi" || payload.LicenseID != page.List[0].LicenseID || payload.Edition != "professional" {
			t.Fatalf("载荷不符: %+v", payload)
		}
		// bi 验签端的产品白名单 = bi 自己的注册文件；签发结果必须也能通过它。
		reg, err := quota.ParseRegistry(seedBI)
		if err != nil {
			t.Fatal(err)
		}
		if err := license.ValidateAgainstRegistry(payload, reg); err != nil {
			t.Fatalf("签发结果未通过 bi 注册文件校验: %v", err)
		}
	})

	t.Run("列表筛选：按产品 / 状态 / 客户", func(t *testing.T) {
		var bySystem, byCustomer struct {
			Total int64 `json:"total"`
		}
		app.Do(http.MethodGet, "/api/licenses?system=crm", nil, token).OK(t).Decode(t, &bySystem)
		if bySystem.Total != 1 {
			t.Fatalf("crm 应有 1 条，实际 %d", bySystem.Total)
		}
		app.Do(http.MethodGet, "/api/licenses?customerId=1", nil, token).OK(t).Decode(t, &byCustomer)
		if byCustomer.Total != 1 {
			t.Fatalf("客户 1 应有 1 条，实际 %d", byCustomer.Total)
		}
	})

	var crmLicenseID string
	t.Run("下载 → 撤销 → 下载被拒 → 重复撤销被拒 → 恢复 → 再恢复被拒", func(t *testing.T) {
		var page struct {
			List []struct {
				ID string `json:"id"`
			} `json:"list"`
		}
		app.Do(http.MethodGet, "/api/licenses?system=crm", nil, token).OK(t).Decode(t, &page)
		crmLicenseID = page.List[0].ID

		if body, status := app.Download("/api/licenses/"+crmLicenseID+"/download", token); status != http.StatusOK || !strings.HasPrefix(body, license.MagicV2+".") {
			t.Fatalf("有效授权应可下载，status=%d body=%.40s", status, body)
		}
		var revoked struct {
			Status       string `json:"status"`
			RevokedBy    string `json:"revokedBy"`
			RevokeReason string `json:"revokeReason"`
		}
		app.Do(http.MethodPost, "/api/licenses/"+crmLicenseID+"/revoke", map[string]any{"reason": "合同终止"}, token).OK(t).Decode(t, &revoked)
		if revoked.Status != "revoked" || revoked.RevokedBy != "admin" || revoked.RevokeReason != "合同终止" {
			t.Fatalf("撤销结果不符: %+v", revoked)
		}
		if body, status := app.Download("/api/licenses/"+crmLicenseID+"/download", token); status != http.StatusConflict || !strings.Contains(body, "B0516") {
			t.Fatalf("已撤销授权下载应 409 B0516，实际 status=%d body=%s", status, body)
		}
		app.Do(http.MethodPost, "/api/licenses/"+crmLicenseID+"/revoke", nil, token).FailWith(t, "B0518")

		var byStatus struct {
			Total int64 `json:"total"`
		}
		app.Do(http.MethodGet, "/api/licenses?status=revoked", nil, token).OK(t).Decode(t, &byStatus)
		if byStatus.Total != 1 {
			t.Fatalf("已撤销应有 1 条，实际 %d", byStatus.Total)
		}

		var restored struct {
			Status    string `json:"status"`
			RevokedAt any    `json:"revokedAt"`
			RevokedBy string `json:"revokedBy"`
		}
		app.Do(http.MethodPost, "/api/licenses/"+crmLicenseID+"/restore", nil, token).OK(t).Decode(t, &restored)
		if restored.Status != "active" || restored.RevokedAt != nil || restored.RevokedBy != "" {
			t.Fatalf("恢复应清空撤销信息: %+v", restored)
		}
		if _, status := app.Download("/api/licenses/"+crmLicenseID+"/download", token); status != http.StatusOK {
			t.Fatalf("恢复后应可下载，status=%d", status)
		}
		app.Do(http.MethodPost, "/api/licenses/"+crmLicenseID+"/restore", nil, token).FailWith(t, "B0518")
	})

	t.Run("复核验签端点", func(t *testing.T) {
		var detail struct {
			Token string `json:"token"`
		}
		app.Do(http.MethodGet, "/api/licenses/"+crmLicenseID, nil, token).OK(t).Decode(t, &detail)
		var res struct {
			Valid   bool `json:"valid"`
			Payload struct {
				System string `json:"system"`
			} `json:"payload"`
		}
		app.Do(http.MethodPost, "/api/licenses/verify", map[string]any{"token": detail.Token}, token).OK(t).Decode(t, &res)
		if !res.Valid || res.Payload.System != "crm" {
			t.Fatalf("复核验签结果不符: %+v", res)
		}
		app.Do(http.MethodPost, "/api/licenses/verify", map[string]any{"token": "KAMA-LICENSE-V1.@@@.###"}, token).FailWith(t, "B0511")
	})

	t.Run("引用保护：有授权的产品 / 客户不能删（B0514 / B0515）", func(t *testing.T) {
		app.Do(http.MethodDelete, "/api/products/"+itoa(crmID), nil, token).FailWith(t, "B0514")
		app.Do(http.MethodDelete, "/api/customers/1", nil, token).FailWith(t, "B0515")
	})

	t.Run("停用产品后不可签发；启用后恢复", func(t *testing.T) {
		app.Do(http.MethodPut, "/api/products/"+itoa(crmID)+"/status", map[string]any{"status": "disabled"}, token).OK(t)
		app.Do(http.MethodPost, "/api/licenses", signBody("crm", "starter", "X", nil), token).FailWith(t, "B0510")
		// 简表含停用产品（供授权筛选与版本名翻译），并带注册文件供签发表单渲染；状态由调用方判断。
		var opts []struct {
			Code     string `json:"code"`
			Status   string `json:"status"`
			Registry struct {
				System   string         `json:"system"`
				Editions map[string]any `json:"editions"`
			} `json:"registry"`
		}
		app.Do(http.MethodGet, "/api/products/options", nil, token).OK(t).Decode(t, &opts)
		if len(opts) != 2 || opts[0].Code != "bi" || opts[0].Status != "enabled" || opts[1].Code != "crm" || opts[1].Status != "disabled" {
			t.Fatalf("产品简表不符（应按编码升序、含停用）: %+v", opts)
		}
		if opts[1].Registry.System != "crm" || len(opts[1].Registry.Editions) == 0 {
			t.Fatalf("产品简表应带注册文件: %+v", opts[1])
		}
		app.Do(http.MethodPut, "/api/products/"+itoa(crmID)+"/status", map[string]any{"status": "enabled"}, token).OK(t)
		app.Do(http.MethodPut, "/api/products/"+itoa(crmID)+"/status", map[string]any{"status": "weird"}, token).FailWith(t, "A0100")
	})

	t.Run("替换产品注册文件（同编码）后按新预设签发", func(t *testing.T) {
		updated := strings.Replace(crmRegistry, `"quotas": { "customer": 100, "pipeline_stage": 5 }`, `"quotas": { "customer": 50, "pipeline_stage": 5 }`, 1)
		app.Do(http.MethodPut, "/api/products/"+itoa(crmID), map[string]any{"content": updated, "remark": "示例"}, token).OK(t)
		var detail struct {
			Remark string `json:"remark"`
		}
		app.Do(http.MethodGet, "/api/products/"+itoa(crmID), nil, token).OK(t).Decode(t, &detail)
		if detail.Remark != "示例" {
			t.Fatalf("替换时应更新备注: %+v", detail)
		}
		// 删除未引用的产品：新建一个 nobody 产品再删
		nobody := strings.Replace(strings.Replace(crmRegistry, `"system": "crm"`, `"system": "nobody"`, 1), `"systemName": "示例 CRM"`, `"systemName": "无人用"`, 1)
		var res struct {
			Product struct {
				ID uint `json:"id"`
			} `json:"product"`
		}
		app.Do(http.MethodPost, "/api/products", map[string]any{"content": nobody}, token).OK(t).Decode(t, &res)
		app.Do(http.MethodDelete, "/api/products/"+itoa(res.Product.ID), nil, token).OK(t)
	})

	t.Run("工作台贡献：产品数 / 客户数 / 按产品统计", func(t *testing.T) {
		var dash struct {
			Stats struct {
				LicenseTotal   int64 `json:"licenseTotal"`
				LicenseActive  int64 `json:"licenseActive"`
				LicenseRevoked int64 `json:"licenseRevoked"`
				Products       int64 `json:"products"`
				Customers      int64 `json:"customers"`
				Users          int64 `json:"users"`
			} `json:"stats"`
			ByProduct map[string]int `json:"licenseByProduct"`
			Key       struct {
				KeyExists bool `json:"keyExists"`
			} `json:"key"`
			RecentAudit []any `json:"recentAudit"`
		}
		app.Do(http.MethodGet, "/api/dashboard", nil, token).OK(t).Decode(t, &dash)
		if dash.Stats.LicenseTotal != 2 || dash.Stats.LicenseActive != 2 || dash.Stats.LicenseRevoked != 0 {
			t.Fatalf("授权统计不符: %+v", dash.Stats)
		}
		if dash.Stats.Products != 2 || dash.Stats.Customers != 1 || dash.Stats.Users != 1 {
			t.Fatalf("产品 / 客户 / 用户统计不符: %+v", dash.Stats)
		}
		if dash.ByProduct["bi"] != 1 || dash.ByProduct["crm"] != 1 {
			t.Fatalf("按产品统计不符: %+v", dash.ByProduct)
		}
		if !dash.Key.KeyExists || dash.RecentAudit == nil {
			t.Fatalf("密钥状态或框架最近动态缺失: %+v / %v", dash.Key, dash.RecentAudit)
		}
	})

	t.Run("短周期签发：默认90天/超上限拒绝/永久须显式确认", func(t *testing.T) {
		// 未填到期：默认 90 天（非永久），warnings 明示。
		var res signedLicense
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "短周期客户", nil), token).Created(t).Decode(t, &res)
		if res.License.ExpiresAt == nil || res.License.Seq <= 0 {
			t.Fatalf("默认签发应带到期与 seq: %+v", res.License)
		}
		// 超上限（一年）拒绝。
		far := time.Now().AddDate(1, 0, 0).UTC().Format(time.RFC3339)
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", map[string]any{"expiresAt": far}), token).FailWith(t, "B0510")
		// 显式确认永久：expiresAt 为空。
		var perm signedLicense
		app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "永久客户", map[string]any{"permanentConfirmed": true}), token).Created(t).Decode(t, &perm)
		if perm.License.ExpiresAt != nil {
			t.Fatalf("显式确认后应为永久授权: %+v", perm.License)
		}
	})

	t.Run("删除授权记录后产品可删", func(t *testing.T) {
		var page struct {
			List []struct {
				ID string `json:"id"`
			} `json:"list"`
		}
		app.Do(http.MethodGet, "/api/licenses?system=crm", nil, token).OK(t).Decode(t, &page)
		for _, row := range page.List {
			app.Do(http.MethodDelete, "/api/licenses/"+row.ID, nil, token).OK(t)
		}
		app.Do(http.MethodDelete, "/api/products/"+itoa(crmID), nil, token).OK(t)
		app.Do(http.MethodDelete, "/api/customers/1", nil, token).OK(t)
	})
}

// TestRbacGates 证明权限码两处登记生效：匿名被拒；无权限的角色拿不到领域接口。
func TestRbacGates(t *testing.T) {
	app := NewApp(t)
	admin := app.AdminToken()

	// 匿名：全部领域接口 401（框架 A0200）。
	for _, path := range []string{"/api/products", "/api/customers", "/api/licenses", "/api/key"} {
		if resp := app.Do(http.MethodGet, path, nil, ""); resp.Status != http.StatusUnauthorized {
			t.Errorf("匿名访问 %s 应 401，实际 %d", path, resp.Status)
		}
	}

	// 建一个只读账号（viewer）：能看，不能签发 / 导入产品 / 换钥。
	// 框架建用户要求至少分配一个角色，因此先取内置 viewer 角色再建。
	var roles struct {
		List []struct {
			ID   uint   `json:"id"`
			Code string `json:"code"`
		} `json:"list"`
	}
	app.Do(http.MethodGet, "/api/roles", nil, admin).OK(t).Decode(t, &roles)
	var viewerRole uint
	for _, r := range roles.List {
		if r.Code == "viewer" {
			viewerRole = r.ID
		}
	}
	if viewerRole == 0 {
		t.Fatalf("未找到内置 viewer 角色: %+v", roles.List)
	}
	var created struct {
		ID uint `json:"id"`
	}
	app.Do(http.MethodPost, "/api/users", map[string]any{
		"username": "viewer1", "password": "Viewer@123", "nickname": "只读", "roleIds": []int{int(viewerRole)},
	}, admin).Created(t).Decode(t, &created)
	// 角色未带 license:* 的写权限时，菜单树只含四个只读目录；写接口按 A0301 拒绝。
	viewer := app.Login("viewer1", "Viewer@123")

	app.Do(http.MethodGet, "/api/products", nil, viewer).OK(t)
	app.Do(http.MethodGet, "/api/customers", nil, viewer).OK(t)
	app.Do(http.MethodGet, "/api/licenses", nil, viewer).OK(t)
	app.Do(http.MethodGet, "/api/key", nil, viewer).OK(t)
	app.Do(http.MethodPost, "/api/licenses", signBody("bi", "professional", "X", nil), viewer).FailWith(t, "A0301")
	app.Do(http.MethodPost, "/api/products", map[string]any{"content": crmRegistry}, viewer).FailWith(t, "A0301")
	app.Do(http.MethodPost, "/api/customers", map[string]any{"name": "x"}, viewer).FailWith(t, "A0301")
	app.Do(http.MethodPost, "/api/key/rotate", map[string]any{"confirm": "REPLACE"}, viewer).FailWith(t, "A0301")

	// 菜单由后端驱动：viewer 的菜单树里有产品 / 客户 / 授权 / 密钥四个目录。
	var menus []struct {
		Code string `json:"code"`
	}
	app.Do(http.MethodGet, "/api/auth/menus", nil, viewer).OK(t).Decode(t, &menus)
	got := map[string]bool{}
	for _, m := range menus {
		got[m.Code] = true
	}
	for _, want := range []string{"product", "customer", "license", "key"} {
		if !got[want] {
			t.Errorf("viewer 菜单缺少目录 %s: %+v", want, menus)
		}
	}

	// 只有签发权限、没有 product:list 的角色（契约 §4：签发表单靠 /products/options 取注册文件）：
	// 简表必须可用，产品列表 / 详情仍按 A0301 拒绝。
	var role struct {
		ID uint `json:"id"`
	}
	app.Do(http.MethodPost, "/api/roles", map[string]any{"code": "signer", "name": "签发员"}, admin).Created(t).Decode(t, &role)
	type permNode struct {
		ID       uint       `json:"id"`
		Code     string     `json:"code"`
		Children []permNode `json:"children"`
	}
	var tree struct {
		Tree []permNode `json:"tree"`
	}
	app.Do(http.MethodGet, "/api/permissions/tree", nil, admin).OK(t).Decode(t, &tree)
	var ids []int
	var walk func(permNode)
	walk = func(n permNode) {
		if n.Code == "license:list" || n.Code == "license:sign" {
			ids = append(ids, int(n.ID))
		}
		for _, c := range n.Children {
			walk(c)
		}
	}
	for _, n := range tree.Tree {
		walk(n)
	}
	if len(ids) != 2 {
		t.Fatalf("权限树里没找齐 license:list / license:sign: %+v", tree)
	}
	app.Do(http.MethodPut, "/api/roles/"+itoa(role.ID)+"/permissions", map[string]any{"permissionIds": ids}, admin).OK(t)
	app.Do(http.MethodPost, "/api/users", map[string]any{
		"username": "signer1", "password": "Signer@123", "nickname": "签发员", "roleIds": []int{int(role.ID)},
	}, admin).Created(t).Decode(t, &created)
	signer := app.Login("signer1", "Signer@123")

	var opts []struct {
		Code     string `json:"code"`
		Registry struct {
			System string `json:"system"`
		} `json:"registry"`
	}
	app.Do(http.MethodGet, "/api/products/options", nil, signer).OK(t).Decode(t, &opts)
	if len(opts) != 1 || opts[0].Code != "bi" || opts[0].Registry.System != "bi" {
		t.Fatalf("仅持签发权限也应能取到产品简表与注册文件: %+v", opts)
	}
	app.Do(http.MethodGet, "/api/products", nil, signer).FailWith(t, "A0301")
	app.Do(http.MethodGet, "/api/products/1", nil, signer).FailWith(t, "A0301")
}

// TestSeedsIdempotent 证明模块种子幂等：重复执行不报错、不重复插入。
func TestSeedsIdempotent(t *testing.T) {
	app := NewApp(t)
	m := licmodFor(t)
	if err := m.Seeds(app.DB()); err != nil {
		t.Fatalf("二次执行种子失败: %v", err)
	}
	var n int64
	if err := app.DB().Table("license_product").Where("code = ?", "bi").Count(&n).Error; err != nil || n != 1 {
		t.Fatalf("内置产品应恰有 1 条，实际 %d（%v）", n, err)
	}
	if err := app.DB().Table("sys_permission").Where("code = ?", "product:list").Count(&n).Error; err != nil || n != 1 {
		t.Fatalf("权限 product:list 应恰有 1 条，实际 %d（%v）", n, err)
	}
	// 用户在页面上替换过的内置产品不被重启覆盖。
	if err := app.DB().Table("license_product").Where("code = ?", "bi").Update("remark", "用户改过").Error; err != nil {
		t.Fatal(err)
	}
	if err := m.Seeds(app.DB()); err != nil {
		t.Fatal(err)
	}
	var remark string
	app.DB().Table("license_product").Select("remark").Where("code = ?", "bi").Scan(&remark)
	if remark != "用户改过" {
		t.Fatalf("重启不应覆盖用户修改，实际 remark=%q", remark)
	}
}

func itoa(v uint) string { return strconv.FormatUint(uint64(v), 10) }

func licmodFor(t *testing.T) *licmod.Module {
	t.Helper()
	return licmod.NewModule(lsconfig.Default())
}
