package handler

import (
	"github.com/gin-gonic/gin"

	"bi/internal/bizcode"
	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

type DatasetHandler struct {
	svc   *service.DatasetService
	query *service.QueryService
}

func NewDatasetHandler(svc *service.DatasetService, query *service.QueryService) *DatasetHandler {
	return &DatasetHandler{svc: svc, query: query}
}

type datasetListQuery struct {
	pagex.Page
	Name     string `form:"name"`
	Keyword  string `form:"keyword"`
	SourceID string `form:"datasourceId"`
	Type     string `form:"type"` // 预留：按数据源类型过滤（当前 service 层不支持，忽略）
	Status   string `form:"status"`
}

// List GET /api/datasets
func (h *DatasetHandler) List(c *gin.Context) {
	var q datasetListQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	svcQ := service.DatasetQuery{Keyword: firstNonEmpty(q.Keyword, q.Name), Page: q.Page}
	if n, err := parseUint(q.SourceID); err == nil {
		svcQ.DataSourceID = &n
	}
	if s, ok := parseStatus(q.Status); ok {
		svcQ.Status = &s
	}
	res, err := h.svc.Page(c.Request.Context(), svcQ)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Options GET /api/datasets/options —— 组件绑定下拉（含 fields）。
func (h *DatasetHandler) Options(c *gin.Context) {
	list, err := h.svc.Options(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, list)
}

// Detail GET /api/datasets/{id}
func (h *DatasetHandler) Detail(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	res, err := h.svc.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Create POST /api/datasets
func (h *DatasetHandler) Create(c *gin.Context) {
	var req service.DatasetReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	res, err := h.svc.Create(c.Request.Context(), currentUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, res)
}

// Update PUT /api/datasets/{id}
func (h *DatasetHandler) Update(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.DatasetReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	res, err := h.svc.Update(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Delete DELETE /api/datasets/{id} —— 被组件引用返回 409 B0503 + refCount。
func (h *DatasetHandler) Delete(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := h.svc.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Analyze POST /api/datasets/analyze —— SQL 字段推断。
func (h *DatasetHandler) Analyze(c *gin.Context) {
	var req service.AnalyzeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	fields, err := h.svc.Analyze(c.Request.Context(), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"fields": fields})
}

// Preview POST /api/datasets/{id}/preview
func (h *DatasetHandler) Preview(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.QueryReq
	_ = c.ShouldBindJSON(&req) // 允许空体：默认参数 + 默认行数
	res, err := h.svc.Preview(c.Request.Context(), id, req.Params, req.Limit)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Query POST /api/datasets/{id}/query —— 组件取数（DOC-04 §4.1）。
func (h *DatasetHandler) Query(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.QueryReq
	_ = c.ShouldBindJSON(&req)
	ctx := c.Request.Context()
	// 范围受限账号（只读访客）的单条取数同样按白名单收敛（DOC-04 §3.1 #39）。
	if allowed, scoped := service.DatasetScopeFrom(ctx); scoped {
		if _, ok := allowed[id]; !ok {
			response.Fail(c, bizcode.B0542)
			return
		}
	}
	res, err := h.query.QueryDataset(ctx, id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Execute POST /api/datasets/{id}/execute —— 动态执行数据集（供大屏与外部 HTTP 接口调用）。
func (h *DatasetHandler) Execute(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.QueryReq
	_ = c.ShouldBindJSON(&req)
	res, err := h.svc.Execute(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// TestScript POST /api/datasets/test-script —— 脚本在线调试（DOC-04 §3.6）。
func (h *DatasetHandler) TestScript(c *gin.Context) {
	var req service.TestScriptReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	res, err := h.svc.TestScript(c.Request.Context(), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Batch POST /api/datasets/query/batch —— 批量取数，单项失败降级为 error 占位（§4.3）。
func (h *DatasetHandler) Batch(c *gin.Context) {
	var req service.BatchReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	if len(req.Queries) == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg("queries 不能为空"))
		return
	}
	if len(req.Queries) > 200 {
		response.Fail(c, errcode.A0100, errcode.WithMsg("单次批量取数不得超过 200 项"))
		return
	}
	// 范围受限的账号（只有 bi:screen:view 的只读访客打开投放页）只允许查询
	// 「已发布大屏实际引用的数据集」，越界项由 QueryBatchScoped 降级为 B0542（DOC-04 §3.1 #40）。
	ctx := c.Request.Context()
	if allowed, scoped := service.DatasetScopeFrom(ctx); scoped {
		response.OK(c, gin.H{"results": h.query.QueryBatchScoped(ctx, req.Queries, allowed)})
		return
	}
	response.OK(c, gin.H{"results": h.query.QueryBatch(ctx, req.Queries)})
}
