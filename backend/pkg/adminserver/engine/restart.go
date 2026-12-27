package engine

import (
	"os"
	"time"

	"kama/backend/pkg/logx"
	"kama/backend/pkg/process"
)

// TriggerRestart 异步延迟触发服务自重启，确保当前请求完整返回后以相同参数拉起新进程并退出当前进程。
func TriggerRestart(delay time.Duration) {
	go func() {
		if delay > 0 {
			time.Sleep(delay)
		}
		if err := process.SelfRestart(); err != nil {
			logx.L().Error("engine: 自重启失败，请手动重启服务", "error", err)
			return
		}
		os.Exit(0)
	}()
}
