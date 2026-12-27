package modules

import (
	"context"
	"sync"

	"bi/internal/repository"

	"kama/backend/pkg/adminserver/builtin/rbac"
)

// OrgUnitGate 把 BI 的部门仓储适配成框架的 rbac.UserOrgUnitValidator。
//
// 时序说明：框架的 Options.UserOrgUnitValidator 在启动前就要给出（此时还没有数据库），
// 因此这里先给出实例，由 basic 模块在 RegisterDI 阶段回填仓储；任何请求都发生在
// RegisterDI 之后，回填因此总是先于使用。未回填时按「不存在」处理（失败关闭），
// 避免写入一个无法解析的悬空归属。
type OrgUnitGate struct {
	mu   sync.RWMutex
	repo *repository.DeptRepo
}

// NewOrgUnitGate 创建组织单元校验器（实现 rbac.UserOrgUnitValidator）。
func NewOrgUnitGate() *OrgUnitGate { return &OrgUnitGate{} }

func (g *OrgUnitGate) bind(repo *repository.DeptRepo) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.repo = repo
}

// UserOrgUnitExists 供框架的用户创建/修改接口校验 deptId 是否存在。
func (g *OrgUnitGate) UserOrgUnitExists(ctx context.Context, deptID uint) (bool, error) {
	g.mu.RLock()
	repo := g.repo
	g.mu.RUnlock()
	if repo == nil {
		return false, nil
	}
	dept, err := repo.FindByID(ctx, deptID)
	if err != nil {
		return false, err
	}
	return dept != nil, nil
}

// 编译期断言：必须实现框架的组织单元校验契约，否则 deptId 会被框架一律拒绝（静默失效）。
var _ rbac.UserOrgUnitValidator = (*OrgUnitGate)(nil)
