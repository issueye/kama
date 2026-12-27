// registry_test.go 覆盖签发侧按注册文件（license-registry.json）的校验闸门：
// 系统标识匹配、版本存在性、配额/功能白名单、专业版预设下限。
package license

import (
	"strings"
	"testing"

	"kama/backend/pkg/quota"
)

const testRegistryJSON = `{
  "system": "bi",
  "systemName": "BI 大屏系统",
  "version": "1.0",
  "editions": {
    "free": {
      "name": "免费版",
      "quotas": {"screen": 5, "template": 3},
      "features": []
    },
    "professional": {
      "name": "专业版",
      "quotas": {"screen": 50, "template": 30},
      "features": ["script_engine"]
    }
  },
  "quotaDefs": {
    "screen":   {"label": "大屏数量", "unit": "个"},
    "template": {"label": "模板数量", "unit": "个"}
  },
  "featureDefs": {
    "script_engine": {"label": "脚本引擎"}
  },
  "quotaResources": [
    {"quotaKey": "screen", "pathPattern": "^POST /api/screens$"}
  ]
}
`

func testRegistry(t *testing.T) *quota.Registry {
	t.Helper()
	r, err := quota.ParseRegistry([]byte(testRegistryJSON))
	if err != nil {
		t.Fatalf("ParseRegistry: %v", err)
	}
	return r
}

const customRegistryJSON = `{
  "system": "agent",
  "systemName": "Agent",
  "version": "1.0",
  "editions": {
    "knowledge": {"name": "知识版", "quotas": {"document": 20}, "features": ["retrieval"]}
  },
  "quotaDefs": {"document": {"label": "文档数量", "unit": "份"}},
  "featureDefs": {"retrieval": {"label": "知识检索"}},
  "quotaResources": [{"quotaKey": "document", "pathPattern": "^PUT /api/documents$"}]
}`

func TestValidateAgainstRegistry_CustomEditionAndQuota(t *testing.T) {
	reg, err := quota.ParseRegistry([]byte(customRegistryJSON))
	if err != nil {
		t.Fatalf("ParseRegistry: %v", err)
	}
	p := basePayload()
	p.System = "agent"
	p.Edition = "knowledge"
	p.Quotas = map[string]int{"document": 20}
	p.Features = []string{"retrieval"}
	if err := ValidateAgainstRegistry(p, reg); err != nil {
		t.Fatalf("注册表声明的 edition/quota/feature 应通过: %v", err)
	}
}

func TestValidateAgainstRegistry_WildcardExplicit(t *testing.T) {
	data := strings.Replace(customRegistryJSON, `"system": "agent"`, `"system": "*"`, 1)
	reg, err := quota.ParseRegistry([]byte(data))
	if err != nil {
		t.Fatalf("通配注册表应可解析: %v", err)
	}
	p := basePayload()
	p.System = "another-system"
	p.Edition = "knowledge"
	p.Quotas = map[string]int{"document": 20}
	p.Features = []string{"retrieval"}
	if err := ValidateAgainstRegistry(p, reg); err != nil {
		t.Fatalf("显式通配注册表应允许跨系统: %v", err)
	}
}

// registryPayload 返回与 testRegistryJSON 白名单对齐的合法载荷
// （basePayload 的功能键含 http_datasource，不在本测试注册文件内）。
func registryPayload() *Payload {
	p := basePayload()
	p.Features = []string{"script_engine"}
	return p
}

func TestValidateAgainstRegistry_Valid(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = "bi"
	if err := ValidateAgainstRegistry(p, reg); err != nil {
		t.Fatalf("合法载荷应通过注册校验: %v", err)
	}
}

func TestValidateAgainstRegistry_SystemMismatch(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = "cc"
	if err := ValidateAgainstRegistry(p, reg); err == nil {
		t.Fatal("system 不匹配应拒绝")
	}
}

func TestValidateAgainstRegistry_UnknownEdition(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = "bi"
	p.Edition = "enterprise"
	if err := ValidateAgainstRegistry(p, reg); err == nil {
		t.Fatal("注册文件中不存在的版本应拒绝")
	}
}

func TestValidateAgainstRegistry_UnknownQuotaKey(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = "bi"
	p.Quotas = map[string]int{"ghost": 10}
	if err := ValidateAgainstRegistry(p, reg); err == nil {
		t.Fatal("注册白名单外的配额键应拒绝")
	}
}

func TestValidateAgainstRegistry_UnknownFeatureKey(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = "bi"
	p.Features = []string{"ghost"}
	if err := ValidateAgainstRegistry(p, reg); err == nil {
		t.Fatal("注册白名单外的功能键应拒绝")
	}
}

func TestValidateAgainstRegistry_ProfessionalFloor(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = "bi"
	// 专业版预设 screen=50，覆盖 30 属于降配 → 拒绝。
	p.Quotas = map[string]int{"screen": 30}
	if err := ValidateAgainstRegistry(p, reg); err == nil {
		t.Fatal("专业版配额低于注册预设应拒绝")
	}
	// -1 无限语义上等同上调，放行。
	p.Quotas = map[string]int{"screen": -1}
	if err := ValidateAgainstRegistry(p, reg); err != nil {
		t.Fatalf("-1（无限）不应视为降配: %v", err)
	}
	// 等于预设放行。
	p.Quotas = map[string]int{"screen": 50}
	if err := ValidateAgainstRegistry(p, reg); err != nil {
		t.Fatalf("等于预设应放行: %v", err)
	}
	// free 版本不设下限，覆盖 1 允许（free 无防降配语义）。
	p.Edition = EditionFree
	p.Quotas = map[string]int{"screen": 1}
	if err := ValidateAgainstRegistry(p, reg); err != nil {
		t.Fatalf("免费版覆盖任意值应放行: %v", err)
	}
}

func TestValidateAgainstRegistry_EmptySystemRejected(t *testing.T) {
	reg := testRegistry(t)
	p := registryPayload()
	p.System = ""
	if err := ValidateAgainstRegistry(p, reg); err == nil {
		t.Fatal("普通注册表不得允许空 system 绕过系统绑定")
	}
}

func TestValidateAgainstRegistry_NilReg(t *testing.T) {
	p := registryPayload()
	if err := ValidateAgainstRegistry(p, nil); err == nil {
		t.Fatal("nil 注册文件应报错")
	}
}
