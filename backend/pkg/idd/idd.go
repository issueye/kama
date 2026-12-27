// Package idd 生成全局唯一标识：请求 ID 与可排序记录 ID。
//
// New 返回 UUID v4，适合请求 ID / 追踪号等只要求唯一的场景；
// NewSortable 返回时间戳 hex + 随机 hex 的可排序 ID，适合直接做字符串主键，
// 让列表天然按生成顺序稳定输出。
package idd

import (
	"crypto/rand"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

// New 返回一个 UUID v4 字符串。
func New() string { return uuid.NewString() }

// Temp 返回前端新建组件用的临时 ID，形如 "{prefix}-a1b2c3d4"。
func Temp(prefix string) string {
	var sb strings.Builder
	if prefix != "" {
		sb.WriteString(prefix)
		sb.WriteByte('-')
	}
	sb.WriteString(strings.ReplaceAll(uuid.NewString(), "-", "")[:8])
	return sb.String()
}

// NewSortable 生成可按时间排序的记录 ID：时间戳 hex + 4 字节随机 hex。
func NewSortable() string {
	buf := make([]byte, 4)
	if _, err := rand.Read(buf); err != nil {
		// 随机源失败属系统级故障；退化为纳秒时间戳仍可用。
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return fmt.Sprintf("%x%04x", time.Now().UnixNano()>>16, buf)
}
