package modules

import (
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"

	"bi/internal/handler"
	"bi/internal/migrator"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/service"
	transporthttp "bi/internal/transport/http"

	"kama/backend/pkg/adminserver"
)

// basicModule 是基础数据域模块：部门（部门树 + 用户归属校验）与数据字典。
// 两者框架均无内置对应，因此实体、仓储、服务、菜单权限点都由 BI 自带。
type basicModule struct {
	// validator 回填给 Options.UserOrgUnitValidator：框架用户接口校验 deptId 存在性时调用。
	validator *OrgUnitGate
}

// NewBasicModule 创建基础数据域模块；orgUnits 与 main 交给框架的是同一个实例。
func NewBasicModule(orgUnits *OrgUnitGate) adminserver.Module {
	return &basicModule{validator: orgUnits}
}

func (m *basicModule) Name() string { return "basic" }

func (m *basicModule) Models() []any {
	return []any{&entity.SysDept{}, &entity.SysDictType{}, &entity.SysDictData{}}
}

func (m *basicModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*repository.DeptRepo, error) {
		return repository.NewDeptRepo(db), nil
	})
	do.Provide(i, func(inj *do.Injector) (*repository.DictRepo, error) {
		return repository.NewDictRepo(db), nil
	})

	do.Provide(i, func(inj *do.Injector) (*service.DeptService, error) {
		return service.NewDeptService(do.MustInvoke[*repository.DeptRepo](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.DictService, error) {
		return service.NewDictService(do.MustInvoke[*repository.DictRepo](inj)), nil
	})

	do.Provide(i, func(inj *do.Injector) (*handler.DeptHandler, error) {
		return handler.NewDeptHandler(do.MustInvoke[*service.DeptService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.DictHandler, error) {
		return handler.NewDictHandler(do.MustInvoke[*service.DictService](inj)), nil
	})

	// 组织单元校验器：框架按 Options 拿到的同一个实例，这里补上仓储引用。
	if m.validator != nil {
		m.validator.bind(do.MustInvoke[*repository.DeptRepo](i))
	}
	return nil
}

func (m *basicModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterBasicRoutes(public, protected, i, perm)
}

// Seeds 写入字典类型/字典项、部门树，并把演示账号绑定到部门。
func (m *basicModule) Seeds(db *gorm.DB) error {
	if err := migrator.SeedBasic(db); err != nil {
		return fmt.Errorf("basic: %w", err)
	}
	return nil
}
