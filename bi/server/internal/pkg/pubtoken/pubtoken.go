// Package pubtoken 铸造成大屏的「投放令牌」（DOC-04 §3.7 / §3.19）。
//
// 投放令牌是免登录投放通道的唯一凭据：随机、不可枚举、每条大屏一枚。
// 单独成包是为了让 service 层（发布状态机）与 migrator 层（演示大屏种子）共用同一
// 铸造逻辑 —— service 已依赖 migrator，种子反向依赖 service 会构成循环。
package pubtoken

import (
	"crypto/rand"
	"encoding/hex"
)

// Bytes 是投放令牌的随机字节数：24 字节 → 48 位小写十六进制（192 bit 熵）。
// 与 DOC-04 §3.7 的「48 位十六进制」口径一致，前端不做长度校验、仅原样回传。
const Bytes = 24

// New 用 crypto/rand 铸造一枚投放令牌；随机源失败时返回错误，
// 绝不降级成时间戳/伪随机，否则投放链接可被枚举。
func New() (string, error) {
	buf := make([]byte, Bytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}
