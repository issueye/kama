// golden_test.go 用仓库里的真实签发样本钉死授权文件的载荷字节布局。
package license

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestGoldenSamplePayloadBytesUnchanged 校验「文件内载荷字节 == 本包规范序列化结果」。
//
// 样本是签发端用一次性密钥签出的真实文件（`license/examples/customer.license` 同源），
// 复制到 testdata 以保证本包测试自包含——共享包不应反向依赖某个宿主的目录。
//
// 断言的价值：这一条同时钉死字段顺序、map 键排序、时间格式与转义方式。
// 其中任何一项变动都会让**历史上已签发的授权无法验签**，而这类问题在运行期只表现为
// 「验签失败」，很难回溯到序列化；放在这里可以在提交前拦下。
//
// 私钥未随仓库分发，故本用例只校验载荷与结构、不校验签名；
// 签名链路由 license_test.go 的签发-验签往返用例覆盖。
func TestGoldenSamplePayloadBytesUnchanged(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "customer.license"))
	if err != nil {
		t.Fatalf("读取黄金样本失败: %v", err)
	}
	if !strings.HasPrefix(strings.TrimSpace(string(raw)), Magic+".") {
		t.Fatalf("黄金样本首段应为 %s", Magic)
	}

	payload, payloadBytes, err := Parse(strings.TrimSpace(string(raw)))
	if err != nil {
		t.Fatalf("黄金样本解析失败（文件格式或载荷结构被改动）: %v", err)
	}

	reencoded, err := Marshal(payload)
	if err != nil {
		t.Fatalf("规范序列化失败: %v", err)
	}
	if !bytes.Equal(payloadBytes, reencoded) {
		t.Fatalf("载荷字节布局已改变——历史已签发的授权将无法验签\n文件内: %s\n本包序列化: %s", payloadBytes, reencoded)
	}

	// 关键字段与样本内容一致，防止样本被替换却仍然"自洽"
	if payload.V != FormatVersion {
		t.Fatalf("样本格式版本 = %d，期望 %d", payload.V, FormatVersion)
	}
	if payload.System != "bi" || payload.LicenseID != "BI-7K2M-4XQ9-2026-0001" || payload.Edition != "professional" {
		t.Fatalf("样本关键字段不符: system=%s licenseId=%s edition=%s", payload.System, payload.LicenseID, payload.Edition)
	}
	if payload.ExpiresAt == nil || payload.IssuedAt.IsZero() {
		t.Fatalf("样本时间字段丢失——时间格式也是签名字节的一部分，不能省略断言")
	}
}

// TestGoldenSampleJSONExampleAccepted 校验文档示例 customer.json 能被本包接受。
//
// 该文件是给人阅读的示例（缩进排版、省略 v 字段），签发时由工具强制写入 v，
// 因此这里补上 FormatVersion 后再做结构校验。
func TestGoldenSampleJSONExampleAccepted(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "customer.json"))
	if err != nil {
		t.Fatalf("读取示例失败: %v", err)
	}

	var payload Payload
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("示例 JSON 解析失败: %v", err)
	}
	payload.V = FormatVersion
	if err := Validate(&payload); err != nil {
		t.Fatalf("示例载荷未通过结构校验: %v", err)
	}
	if payload.LicenseID == "" || payload.Edition == "" || len(payload.Quotas) == 0 {
		t.Fatalf("示例载荷关键字段缺失: %+v", payload)
	}
}
