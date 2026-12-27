package crud

import (
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver"
)

// Action 表示标准的 CRUD 路由动作类型
type Action string

const (
	ActionList        Action = "list"
	ActionGet         Action = "get"
	ActionCreate      Action = "create"
	ActionUpdate      Action = "update"
	ActionDelete      Action = "delete"
	ActionBatchDelete Action = "batchDelete"
	ActionStatus      Action = "status"
)

type routeConfig struct {
	disabledActions  map[Action]bool
	customPerms      map[Action]string
	middlewares      map[Action][]gin.HandlerFunc
	groupMiddlewares []gin.HandlerFunc
}

func newRouteConfig() *routeConfig {
	return &routeConfig{
		disabledActions:  make(map[Action]bool),
		customPerms:      make(map[Action]string),
		middlewares:      make(map[Action][]gin.HandlerFunc),
		groupMiddlewares: make([]gin.HandlerFunc, 0),
	}
}

// Option 定义路由配置函数选项
type Option func(*routeConfig)

// ReadOnly 将路由配置为只读模式（禁用 Create, Update, Delete, BatchDelete, UpdateStatus）
func ReadOnly() Option {
	return func(c *routeConfig) {
		c.disabledActions[ActionCreate] = true
		c.disabledActions[ActionUpdate] = true
		c.disabledActions[ActionDelete] = true
		c.disabledActions[ActionBatchDelete] = true
		c.disabledActions[ActionStatus] = true
	}
}

// DisableAction 禁用一个或多个指定动作接口
func DisableAction(actions ...Action) Option {
	return func(c *routeConfig) {
		for _, a := range actions {
			c.disabledActions[a] = true
		}
	}
}

// DisableCreate 禁用创建接口
func DisableCreate() Option {
	return DisableAction(ActionCreate)
}

// DisableUpdate 禁用更新接口
func DisableUpdate() Option {
	return DisableAction(ActionUpdate)
}

// DisableDelete 禁用单个删除接口
func DisableDelete() Option {
	return DisableAction(ActionDelete)
}

// DisableBatchDelete 禁用批量删除接口
func DisableBatchDelete() Option {
	return DisableAction(ActionBatchDelete)
}

// DisableStatus 禁用状态更新接口
func DisableStatus() Option {
	return DisableAction(ActionStatus)
}

// WithPerm 为特定动作指定自定义权限码
func WithPerm(action Action, permCode string) Option {
	return func(c *routeConfig) {
		c.customPerms[action] = permCode
	}
}

// WithActionMiddleware 为特定动作接口增加中间件
func WithActionMiddleware(action Action, mws ...gin.HandlerFunc) Option {
	return func(c *routeConfig) {
		c.middlewares[action] = append(c.middlewares[action], mws...)
	}
}

// WithGroupMiddleware 为当前业务路由组增加前置中间件
func WithGroupMiddleware(mws ...gin.HandlerFunc) Option {
	return func(c *routeConfig) {
		c.groupMiddlewares = append(c.groupMiddlewares, mws...)
	}
}

// RegisterRoutes 在给定的 RouterGroup 下自动装配标准 RESTful 增删改查路由
//
// 默认路由与权限映射：
// - GET    {pathPrefix}              -> List          [permPrefix:list]
// - GET    {pathPrefix}/:id          -> Get           [permPrefix:list]
// - POST   {pathPrefix}              -> Create        [permPrefix:create]
// - PUT    {pathPrefix}/:id          -> Update        [permPrefix:update]
// - DELETE {pathPrefix}/:id          -> Delete        [permPrefix:delete]
// - POST   {pathPrefix}/batch-delete -> BatchDelete   [permPrefix:delete]
// - DELETE {pathPrefix}/batch-delete -> BatchDelete   [permPrefix:delete]
// - PUT    {pathPrefix}/:id/status   -> UpdateStatus  [permPrefix:update]
func RegisterRoutes[T any](
	rg *gin.RouterGroup,
	pathPrefix string,
	h *Handler[T],
	permPrefix string,
	perm adminserver.PermChecker,
	opts ...Option,
) {
	cfg := newRouteConfig()
	for _, opt := range opts {
		if opt != nil {
			opt(cfg)
		}
	}

	pathPrefix = "/" + strings.Trim(pathPrefix, "/")
	group := rg.Group(pathPrefix, cfg.groupMiddlewares...)

	// 辅助解析每个动作对应的完整中间件列表
	buildHandlers := func(act Action, hdl gin.HandlerFunc) []gin.HandlerFunc {
		chain := make([]gin.HandlerFunc, 0)
		permCode := ""
		if custom, ok := cfg.customPerms[act]; ok && custom != "" {
			permCode = custom
		} else if permPrefix != "" {
			switch act {
			case ActionList, ActionGet:
				permCode = permPrefix + ":list"
			case ActionCreate:
				permCode = permPrefix + ":create"
			case ActionUpdate, ActionStatus:
				permCode = permPrefix + ":update"
			case ActionDelete, ActionBatchDelete:
				permCode = permPrefix + ":delete"
			}
		}

		if perm != nil && permCode != "" {
			chain = append(chain, perm(permCode))
		}
		if extra, ok := cfg.middlewares[act]; ok && len(extra) > 0 {
			chain = append(chain, extra...)
		}
		chain = append(chain, hdl)
		return chain
	}

	// 1. List
	if !cfg.disabledActions[ActionList] {
		group.GET("", buildHandlers(ActionList, h.List)...)
	}

	// 2. Get
	if !cfg.disabledActions[ActionGet] {
		group.GET("/:id", buildHandlers(ActionGet, h.Get)...)
	}

	// 3. Create
	if !cfg.disabledActions[ActionCreate] {
		group.POST("", buildHandlers(ActionCreate, h.Create)...)
	}

	// 4. Update
	if !cfg.disabledActions[ActionUpdate] {
		group.PUT("/:id", buildHandlers(ActionUpdate, h.Update)...)
	}

	// 5. Delete
	if !cfg.disabledActions[ActionDelete] {
		group.DELETE("/:id", buildHandlers(ActionDelete, h.Delete)...)
	}

	// 6. BatchDelete (同时支持 POST /batch-delete 与 DELETE /batch-delete)
	if !cfg.disabledActions[ActionBatchDelete] {
		group.POST("/batch-delete", buildHandlers(ActionBatchDelete, h.BatchDelete)...)
		group.DELETE("/batch-delete", buildHandlers(ActionBatchDelete, h.BatchDelete)...)
	}

	// 7. UpdateStatus
	if !cfg.disabledActions[ActionStatus] {
		group.PUT("/:id/status", buildHandlers(ActionStatus, h.UpdateStatus)...)
	}
}
