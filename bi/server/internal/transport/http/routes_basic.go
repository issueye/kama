package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"kama/backend/pkg/adminserver"
)

// RegisterBasicRoutes 注册 DOC-04 §3.17 字典（#90~#98）与 §3.18 部门（#85~#89）接口。
//
// 这两域在框架里没有内置对应（框架只管用户/角色/权限/审计/设置/偏好），
// 因此由 BI 的 basic 模块自带实体、仓储、服务与菜单权限点。
// public 参数留空不用：部门与字典全部接口都要求登录。
func RegisterBasicRoutes(_, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	deptH := do.MustInvoke[*handler.DeptHandler](i)
	dictH := do.MustInvoke[*handler.DictHandler](i)

	// 部门（#85~#89）。options 供用户表单 / 筛选下拉使用，按总表只需登录（同 roles/options）。
	protected.GET("/depts/tree", perm("system:dept:list"), deptH.Tree)
	protected.GET("/depts/options", deptH.Options)
	protected.POST("/depts", perm("system:dept:create"), deptH.Create)
	protected.PUT("/depts/:id", perm("system:dept:update"), deptH.Update)
	protected.DELETE("/depts/:id", perm("system:dept:delete"), deptH.Delete)

	// 字典（#90~#98）。data/options 供任意业务下拉消费，只需登录。
	protected.GET("/dicts/types", perm("system:dict:list"), dictH.ListTypes)
	protected.POST("/dicts/types", perm("system:dict:create"), dictH.CreateType)
	protected.PUT("/dicts/types/:id", perm("system:dict:update"), dictH.UpdateType)
	protected.DELETE("/dicts/types/:id", perm("system:dict:delete"), dictH.DeleteType)
	protected.GET("/dicts/data", perm("system:dict:list"), dictH.ListData)
	protected.POST("/dicts/data", perm("system:dict:create"), dictH.CreateData)
	protected.PUT("/dicts/data/:id", perm("system:dict:update"), dictH.UpdateData)
	protected.DELETE("/dicts/data/:id", perm("system:dict:delete"), dictH.DeleteData)
	protected.GET("/dicts/data/options", dictH.DataOptions)
}
