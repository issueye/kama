package static

import (
	"encoding/json"
	"io"
	"io/fs"
	"regexp"
	"strings"
	"testing"

	"kama/backend/pkg/quota"
)

// TestRegistryJSONIsProductionParsable 覆盖内嵌注册文件（//go:embed license-registry.json）。
//
// 它没有"是否存在"的中间态：文件缺失是编译错误，内容坏了才是运行期事故——
// 框架的配额门禁在启动时用 quota.ParseRegistry 解析它，解析失败会警告并降级为
// "不限制"，也就是说注册文件写坏不会报错，只会静默失去配额保护。这条断言把它钉住。
func TestRegistryJSONIsProductionParsable(t *testing.T) {
	raw := RegistryJSON()
	if len(raw) == 0 {
		t.Fatal("RegistryJSON() 为空：license-registry.json 未随二进制内嵌")
	}

	var doc struct {
		System string `json:"system"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("license-registry.json 不是合法 JSON: %v", err)
	}
	// system 是注册文件与宿主系统的绑定键：签发端按它选版本预设，门禁按它认自己的资源。
	if doc.System != "bi" {
		t.Errorf("system = %q，期望 \"bi\"（注册文件与宿主系统不匹配会让配额/授权对不上）", doc.System)
	}

	reg, err := quota.ParseRegistry(raw)
	if err != nil {
		t.Fatalf("生产解析器拒绝内嵌注册文件（启动会静默降级为不限制）: %v", err)
	}
	if reg.System != "bi" {
		t.Errorf("解析后 System = %q，期望 \"bi\"", reg.System)
	}
	// 三个版本预设、配额键定义与受控资源路径是门禁与签发端的共同契约，缺一即功能退化。
	if len(reg.Editions) == 0 || len(reg.QuotaDefs) == 0 || len(reg.Resources) == 0 {
		t.Errorf("注册文件解析结果不完整：editions=%d quotaDefs=%d quotaResources=%d",
			len(reg.Editions), len(reg.QuotaDefs), len(reg.Resources))
	}
}

// TestDistFSMatchesCheckout 覆盖交给框架托管的静态产物（adminserver.Options.EmbedStatic）。
//
// dist/ 是构建产物、内容不入库（仓库里只有 .gitkeep），因此本用例按检出实际状态分两支断言，
// 两边都有意义：未构建时必须返回 nil（框架随即只提供控制面 API 与外部静态目录）；
// 已构建时必须能读出 index.html，且 index.html 引用的资源都得在同一个 FS 里——
// 这正是"过期 index.html 引用已不存在的资源名"这一历史事故的探针（AGENTS.md §2.5）。
func TestDistFSMatchesCheckout(t *testing.T) {
	_, statErr := fs.Stat(distFS, "dist/index.html")
	built := statErr == nil

	fsys := DistFS()
	if !built {
		if fsys != nil {
			t.Fatalf("dist/index.html 缺失时 DistFS() 应返回 nil，实际 %T", fsys)
		}
		t.Log("当前检出未构建前端（dist/index.html 缺失），已断言降级行为")
		return
	}
	if fsys == nil {
		t.Fatal("dist/index.html 存在时 DistFS() 不应返回 nil")
	}

	// 前缀已解开：FS 的根就是 dist/，dist/index.html 不再是根内的相对路径。
	if _, err := fs.Stat(fsys, "dist/index.html"); err == nil {
		t.Error("DistFS() 应已解开 dist/ 前缀（框架按 SPA 根目录托管）")
	}

	f, err := fsys.Open("index.html")
	if err != nil {
		t.Fatalf("无法从 DistFS() 打开 index.html: %v", err)
	}
	defer func() { _ = f.Close() }()

	content, err := io.ReadAll(f)
	if err != nil {
		t.Fatalf("读取 index.html 失败: %v", err)
	}
	if len(content) == 0 {
		t.Error("index.html 内容为空")
	}

	for _, asset := range referencedAssets(string(content)) {
		if _, err := fs.Stat(fsys, asset); err != nil {
			t.Errorf("index.html 引用了产物中不存在的资源 %s（产物过期，请重新构建前端）: %v", asset, err)
		}
	}
}

// assetRef 抓 index.html 里以 / 开头的本地资源引用（src/href 两类，构建后都是 /assets/xxx）。
// 外链（http/https/data）不以 / 开头，天然被排除。
var assetRef = regexp.MustCompile(`(?:src|href)="(/[^"]+)"`)

func referencedAssets(html string) []string {
	matches := assetRef.FindAllStringSubmatch(html, -1)
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		out = append(out, strings.TrimPrefix(m[1], "/"))
	}
	return out
}
