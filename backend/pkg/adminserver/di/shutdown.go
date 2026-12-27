package di

import (
	"sync"

	"github.com/samber/do"
)

// ShutdownRegistry 收集各模块的清理释放函数。在系统退出时按逆序（LIFO）执行，
// 保证后初始化的服务优先关闭，底层连接池（如数据库）最后关闭。
type ShutdownRegistry struct {
	mu  sync.Mutex
	fns []func()
}

// Add 注册清理函数
func (r *ShutdownRegistry) Add(fn func()) {
	if fn == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.fns = append(r.fns, fn)
}

// Run 逆序执行所有已注册的清理函数
func (r *ShutdownRegistry) Run() {
	r.mu.Lock()
	fns := r.fns
	r.fns = nil
	r.mu.Unlock()

	for idx := len(fns) - 1; idx >= 0; idx-- {
		fns[idx]()
	}
}

// RegisterShutdown 供模块在装配阶段登记清理函数
func RegisterShutdown(i *do.Injector, fn func()) {
	do.MustInvoke[*ShutdownRegistry](i).Add(fn)
}
