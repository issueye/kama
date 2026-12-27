// editions.go 只承载与具体产品无关的版本常量与展示名。
//
// 配额键、功能键与各版本的预设数值**不属于内核**：它们由每个产品自己的注册文件
// （license-registry.json）声明，签发时经 ValidateAgainstRegistry 按注册文件校验。
// 内核只负责格式、签名与跨产品通用的结构约束，不内置任何产品的白名单。
package license

// 版本常量（跨产品的通用版本键）。
const (
	EditionFree         = "free"
	EditionProfessional = "professional"
	EditionEnterprise   = "enterprise"
)

var editionNames = map[string]string{
	EditionFree:         "免费版",
	EditionProfessional: "专业版",
	EditionEnterprise:   "企业版",
}

// EditionName 返回版本的通用中文名；产品自定义版本（注册文件里声明的其它键）
// 原样返回英文键，展示层应优先使用注册文件里的 edition.name。
func EditionName(edition string) string {
	if name, ok := editionNames[edition]; ok {
		return name
	}
	return edition
}
