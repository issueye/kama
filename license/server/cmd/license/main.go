// Command license 是授权管理系统（通用型签发端）的唯一入口。
//
// 形态只有 Web：启动管理后台（登录 / 用户 / 角色 / 权限 / 审计 / 产品 / 客户 / 授权签发 / 密钥），
// 默认仅监听 127.0.0.1——签发端持有 Ed25519 私钥，不对外暴露。
// 历史上的离线 CLI 子命令（keygen / import / sign / verify …）已由 Web 页面覆盖并移除。
//
// 用法：
//
//	license [--config configs/config.yaml] [--addr 127.0.0.1:7800]
//	        [--data ./data/license-admin.db] [--key ./keys/ed25519.key] [--pub ./keys/ed25519.pub]
package main

import (
	"fmt"
	"os"
)

func main() {
	if err := runWeb(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "license:", err)
		os.Exit(1)
	}
}
