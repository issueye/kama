# AdminServer 范式 CRUD 框架套件（Generic CRUD Suite）

`backend/pkg/adminserver/crud` 是 Aluka Cloud 体系下针对中后台业务数据管理提供的**生产级、类型安全、开箱即用且高度可扩展**的通用 CRUD 范式框架。

---

## 一、 设计背景与核心优势

在管理端系统开发中，大量业务模块（如文章、分类、公告、商品、字典、字典项等）具备几乎完全一致的 RESTful 数据流。传统开发手写样板代码容易引入：
1. **安全隐患**：缺少参数化查询导致 SQL 注入风险、排序入参未校验直接拼接；
2. **规范偏差**：错误码不统一（未翻译 `ErrNotFound`、`ErrDuplicate`）、缺少统一字段级校验结构；
3. **维护成本高**：每个模块重复编写数十行甚至上百行重复的 CRUD 样板代码。

本套件遵循 `AGENTS.md` 架构红线与分层规范设计：
- **分层单向依赖**：`Handler` 严禁接触 GORM，`Service` 严禁接触 Gin，`Repository` 是唯一触碰 GORM 的层；
- **类型安全**：基于 Go 1.18+ 泛型，支持 `uint`、`string`（如 UUID / 业务编码）等任意主键模型；
- **开箱即用**：提供 `Suite[T]` 与 `RegisterRoutes[T]`，**两行代码**即可装配完整生产级 CRUD；
- **精细扩展**：支持 6 类生命周期钩子（Hooks）、多字段模糊搜索、默认排序、只读模式及局部方法灵活重写。

---

## 二、 架构总览

```mermaid
flowchart TD
    Client["前端 / HTTP 客户端"]
    
    subgraph GinRouting["Gin 路由层 (RegisterRoutes)"]
        Routes["自动路由映射与权限拦截<br/>(:list, :create, :update, :delete)"]
    end
    
    subgraph HandlerLayer["Handler[T any] 表现层"]
        H["List / Get / Create / Update / Delete / BatchDelete / UpdateStatus"]
        H_Res["统一响应包 (response.OK / Created / FailErr)"]
    end
    
    subgraph ServiceLayer["Service[T any] 业务流与钩子"]
        Hooks["生命周期钩子 (Before/After Create/Update/Delete)"]
        S_Logic["业务流控制、错误翻译为 *errcode.BizError"]
    end
    
    subgraph RepoLayer["Repository[T any] 泛型仓储"]
        R_ORM["GORM 参数化查询、智能主键类型转换、SQL 防注入"]
        R_Filter["BuildFilter (多字段 LIKE、状态、扩展过滤)"]
    end

    DB[("数据库 (SQLite / MySQL / PG)")]

    Client --> Routes
    Routes --> H
    H --> H_Res
    H --> S_Logic
    S_Logic --> Hooks
    S_Logic --> R_ORM
    R_ORM --> R_Filter
    R_ORM --> DB
```

---

## 三、 标准 API 契约与 HTTP 语义

通过 `RegisterRoutes[T](rg, "/articles", suite.Handler, "content:article", perm)` 注册后，将自动映射以下标准接口：

| 方法 | 路径 | 对应动作 | 自动权限码 | 功能说明 |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/articles` | `ActionList` | `content:article:list` | 分页列表查询，支持 `page`, `pageSize`, `keyword`, `status`, `sort` |
| `GET` | `/articles/:id` | `ActionGet` | `content:article:list` | 按主键获取单条记录详情 |
| `POST` | `/articles` | `ActionCreate` | `content:article:create` | 新增单条记录，成功返回 `201 Created` |
| `PUT` | `/articles/:id` | `ActionUpdate` | `content:article:update` | 按主键全量/增量修改记录 |
| `DELETE` | `/articles/:id` | `ActionDelete` | `content:article:delete` | 按主键删除单条记录（支持 GORM 软删） |
| `POST` / `DELETE` | `/articles/batch-delete` | `ActionBatchDelete` | `content:article:delete` | 批量删除记录，入参支持 `{"ids": [...]}` 或 `[...]` |
| `PUT` | `/articles/:id/status` | `ActionStatus` | `content:article:update` | 快速修改记录状态字段 `status` |

---

## 四、 使用范式与示例

### 1. 极速开箱即用（2 行代码交付完整模块）

适用于常规标准增删改查业务模块：

```go
package announcement

import (
	"github.com/gin-gonic/gin"
	"github.com/issueye/aluka_cloud/backend/pkg/adminserver"
	"github.com/issueye/aluka_cloud/backend/pkg/adminserver/crud"
	"github.com/issueye/aluka_cloud/backend/pkg/adminserver/model/entity"
	"gorm.io/gorm"
)

// 1. 定义数据实体
type Announcement struct {
	entity.BaseModel
	Title   string `gorm:"size:128;not null" json:"title"`
	Content string `gorm:"type:text" json:"content"`
	Status  int    `gorm:"default:1" json:"status"`
}

// 2. 路由快速装配
func RegisterRoutes(api *gin.RouterGroup, db *gorm.DB, perm adminserver.PermChecker) {
	// 一行构造 Suite，配置模糊搜索匹配 title 与 content 字段
	suite := crud.NewSuite[Announcement](db,
		crud.WithSearchFields[Announcement]("title", "content"),
		crud.WithDefaultOrder[Announcement]("id desc"),
	)

	// 一行装配 RESTful 路由与 RBAC 权限码
	crud.RegisterRoutes(api, "/announcements", suite.Handler, "example:announce", perm)
}
```

---

### 2. 声明生命周期钩子（数据校验、默认值与业务约束）

可在数据变更前/后执行拦截校验或副作用处理：

```go
suite := crud.NewSuite[Product](db,
	crud.WithSearchFields[Product]("name", "description"),
	crud.WithDefaultOrder[Product]("price asc"),
	// 创建前校验
	crud.WithBeforeCreate[Product](func(ctx context.Context, p *Product) error {
		if p.Price <= 0 {
			return errors.New("商品单价必须大于 0")
		}
		if p.Stock < 0 {
			p.Stock = 0
		}
		return nil
	}),
	// 创建后触发审计或缓存更新
	crud.WithAfterCreate[Product](func(ctx context.Context, p *Product) error {
		log.Printf("商品创建成功: id=%d name=%s", p.ID, p.Name)
		return nil
	}),
	// 删除前拦截判断
	crud.WithBeforeDelete[Product](func(ctx context.Context, id string) error {
		// 可从 DB 查询关联订单，若存在进行中订单则抛错拒绝删除
		return nil
	}),
)
```

---

### 3. 自定义扩展与局部重写（结构体嵌套）

当通用 CRUD 逻辑满足 90% 需求，仅需定制某一个方法（如自定义 `Create` 加密字段或额外关联）时，可利用 Go 结构体嵌入继承：

```go
// 自定义仓储层
type ProductRepository struct {
	*crud.Repository[Product]
}

// 自定义服务层
type ProductService struct {
	*crud.Service[Product]
	repo *ProductRepository
}

func NewProductService(repo *ProductRepository) *ProductService {
	return &ProductService{
		Service: crud.NewService[Product](repo),
		repo:    repo,
	}
}

// 重写 Create 方法，注入专有业务逻辑
func (s *ProductService) Create(ctx context.Context, p *Product) error {
	// 1. 执行额外业务计算
	p.Price = math.Round(p.Price*100) / 100

	// 2. 调用通用仓储或泛型服务底层方法
	return s.Service.Create(ctx, p)
}

// 自定义处理器
type ProductHandler struct {
	*crud.Handler[Product]
	svc *ProductService
}

func NewProductHandler(svc *ProductService) *ProductHandler {
	return &ProductHandler{
		Handler: crud.NewHandler[Product](svc),
		svc:     svc,
	}
}
```

---

### 4. 路由配置选项（只读与接口禁用）

对于只读字典、只读数据报表，或需要关闭批量删除的敏感模块：

```go
// 场景 A：只读模块（仅暴露 List 与 Get，自动禁用 POST/PUT/DELETE）
crud.RegisterRoutes(api, "/dict-types", suite.Handler, "sys:dict", perm,
	crud.ReadOnly(),
)

// 场景 B：禁用特定接口（如不允许批量删除与直接删除）
crud.RegisterRoutes(api, "/assets", suite.Handler, "asset:device", perm,
	crud.DisableBatchDelete(),
	crud.DisableDelete(),
)

// 场景 C：覆盖特定接口权限码并增加动作专属中间件
crud.RegisterRoutes(api, "/orders", suite.Handler, "order:info", perm,
	crud.WithPerm(crud.ActionStatus, "order:admin:audit"),
	crud.WithActionMiddleware(crud.ActionCreate, RateLimiterMiddleware()),
)
```

---

## 五、 质量与安全防线

1. **SQL 注入免疫**：
   - 过滤条件全部走 GORM 参数化绑定；
   - 模糊搜索使用 `adminRepo.Like` 与字段白名单参数化下发；
   - 排序子句使用 `isSafeOrder` 严格校验字段字符，非法语句自动丢弃并安全回退。
2. **统一错误语义**：
   - 自动识别并包装 `ErrNotFound`（`A0400` 资源不存在）与 `ErrDuplicate`（`A0100` 唯一键冲突）；
   - 阻断底层 GORM 内部异常向 HTTP 响应泄露，统一收敛至 `response.FailErr`。
3. **主键无感适配**：
   - 动态解析模型 Schema，自动识别主键类型（`uint`、`int`、`string`、`uuid`）；
   - 数字主键安全转换为 `uint64` 参数，字符串主键安全保留，兼容各种数据库方言。
