// Package process 提供进程级工具：服务自重启（初始化向导保存数据库配置后自动生效）。
package process

import (
	"os"
	"os/exec"
)

// SelfRestart 以相同参数重新拉起当前可执行文件；调用成功后父进程应尽快退出。
func SelfRestart() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, os.Args[1:]...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Start()
}
