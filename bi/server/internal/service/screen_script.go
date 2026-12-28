package service

import (
	"encoding/json"
	"fmt"
	"strings"
)

// 设计者脚本检测（P1-6，风险 #7）：customScript 动作与事件管线 conditionScript
// 会在投放页以页面权限执行（new Function），导入/复制含脚本的屏等于引入
// 可执行代码，须提示并落审计。检测走 option JSON 递归扫描，不依赖具体组件结构：
//   - 对象 {"type":"customScript","script":"<非空>"} 计 1 处；
//   - 任意非空字符串字段 conditionScript 计 1 处。
func countCustomScripts(options []json.RawMessage) int {
	total := 0
	for _, raw := range options {
		if len(raw) == 0 {
			continue
		}
		var v any
		if err := json.Unmarshal(raw, &v); err != nil {
			continue
		}
		total += countScriptsInValue(v)
	}
	return total
}

func countScriptsInValue(v any) int {
	switch node := v.(type) {
	case map[string]any:
		n := 0
		if node["type"] == "customScript" {
			if script, ok := node["script"].(string); ok && strings.TrimSpace(script) != "" {
				n++
			}
		}
		if cond, ok := node["conditionScript"].(string); ok && strings.TrimSpace(cond) != "" {
			n++
		}
		for _, child := range node {
			n += countScriptsInValue(child)
		}
		return n
	case []any:
		n := 0
		for _, child := range node {
			n += countScriptsInValue(child)
		}
		return n
	default:
		return 0
	}
}

// scriptWarnings 含脚本时的提示文案（导入/复制响应 warnings，前端显著展示）。
func scriptWarnings(count int) []string {
	if count <= 0 {
		return nil
	}
	return []string{fmt.Sprintf(
		"该屏包含 %d 处自定义脚本（customScript/条件脚本），将在投放页以页面权限执行，请审计脚本内容后再发布。", count)}
}
