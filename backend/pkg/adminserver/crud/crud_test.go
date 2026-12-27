package crud_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/crud"
	"kama/backend/pkg/adminserver/database"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/errcode"
	"gorm.io/gorm"
)

func init() {
	gin.SetMode(gin.TestMode)
}

// Product 具有 uint 自增主键
type Product struct {
	entity.BaseModel
	Name        string  `gorm:"size:128;uniqueIndex" json:"name"`
	Category    string  `gorm:"size:64" json:"category"`
	Price       float64 `json:"price"`
	Status      int     `gorm:"default:1" json:"status"`
	Stock       int     `json:"stock"`
	Description string  `gorm:"size:256" json:"description"`
}

// Category 具有 string 字符串主键
type Category struct {
	Code        string `gorm:"primaryKey;size:64" json:"code"`
	Name        string `gorm:"size:64;uniqueIndex" json:"name"`
	Description string `gorm:"size:256" json:"description"`
	Status      int    `gorm:"default:1" json:"status"`
}

func setupTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := database.OpenMemorySQLite()
	if err != nil {
		t.Fatalf("OpenMemorySQLite failed: %v", err)
	}
	if err := db.AutoMigrate(&Product{}, &Category{}); err != nil {
		t.Fatalf("AutoMigrate failed: %v", err)
	}
	return db
}

func performJSONRequest(r *gin.Engine, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	var reqBody []byte
	if body != nil {
		reqBody, _ = json.Marshal(body)
	}
	req, _ := http.NewRequest(method, path, bytes.NewReader(reqBody))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func parseResponse(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var resp map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal response failed: %v, raw: %s", err, w.Body.String())
	}
	return resp
}

// -------------------------------------------------------------
// 1. Repository 单元测试
// -------------------------------------------------------------

func TestRepository_CRUD(t *testing.T) {
	db := setupTestDB(t)
	repo := crud.NewRepository[Product](db)
	ctx := context.Background()

	// 1. Create
	p1 := &Product{
		Name:        "MacBook Pro",
		Category:    "Computers",
		Price:       12999.0,
		Status:      1,
		Stock:       50,
		Description: "Apple M3 Pro Chip",
	}
	if err := repo.Create(ctx, p1); err != nil {
		t.Fatalf("repo.Create failed: %v", err)
	}
	if p1.ID == 0 {
		t.Fatalf("expected non-zero ID after create, got %d", p1.ID)
	}

	// 2. FindByID
	found, err := repo.FindByID(ctx, fmt.Sprintf("%d", p1.ID))
	if err != nil {
		t.Fatalf("repo.FindByID failed: %v", err)
	}
	if found.Name != "MacBook Pro" || found.Price != 12999.0 {
		t.Fatalf("unexpected found product: %+v", found)
	}

	// 3. FindByID Not Found
	_, err = repo.FindByID(ctx, "99999")
	if !errors.Is(err, crud.ErrNotFound) {
		t.Fatalf("expected ErrNotFound for non-existing ID, got %v", err)
	}

	// 4. Update
	found.Price = 11999.0
	if err := repo.Update(ctx, fmt.Sprintf("%d", p1.ID), found); err != nil {
		t.Fatalf("repo.Update failed: %v", err)
	}
	updated, err := repo.FindByID(ctx, fmt.Sprintf("%d", p1.ID))
	if err != nil || updated.Price != 11999.0 {
		t.Fatalf("expected price 11999.0, got %v (err: %v)", updated.Price, err)
	}

	// 5. Update Not Found
	err = repo.Update(ctx, "99999", &Product{Name: "Ghost"})
	if !errors.Is(err, crud.ErrNotFound) {
		t.Fatalf("expected ErrNotFound when updating non-existing ID, got %v", err)
	}

	// 6. UpdateField & UpdateFields
	if err := repo.UpdateField(ctx, fmt.Sprintf("%d", p1.ID), "stock", 88); err != nil {
		t.Fatalf("repo.UpdateField failed: %v", err)
	}
	afterField, _ := repo.FindByID(ctx, fmt.Sprintf("%d", p1.ID))
	if afterField.Stock != 88 {
		t.Fatalf("expected stock 88, got %d", afterField.Stock)
	}

	if err := repo.UpdateFields(ctx, fmt.Sprintf("%d", p1.ID), map[string]any{
		"category": "Laptops",
		"status":   2,
	}); err != nil {
		t.Fatalf("repo.UpdateFields failed: %v", err)
	}
	afterFields, _ := repo.FindByID(ctx, fmt.Sprintf("%d", p1.ID))
	if afterFields.Category != "Laptops" || afterFields.Status != 2 {
		t.Fatalf("expected category Laptops, status 2, got %+v", afterFields)
	}

	// 7. Delete
	if err := repo.Delete(ctx, fmt.Sprintf("%d", p1.ID)); err != nil {
		t.Fatalf("repo.Delete failed: %v", err)
	}
	_, err = repo.FindByID(ctx, fmt.Sprintf("%d", p1.ID))
	if !errors.Is(err, crud.ErrNotFound) {
		t.Fatalf("expected ErrNotFound after delete, got %v", err)
	}

	// 8. Delete Not Found
	err = repo.Delete(ctx, "99999")
	if !errors.Is(err, crud.ErrNotFound) {
		t.Fatalf("expected ErrNotFound when deleting non-existing ID, got %v", err)
	}
}

func TestRepository_StringPK(t *testing.T) {
	db := setupTestDB(t)
	repo := crud.NewRepository[Category](db)
	ctx := context.Background()

	c1 := &Category{
		Code:        "ELEC",
		Name:        "Electronics",
		Description: "Electronic Gadgets",
		Status:      1,
	}
	if err := repo.Create(ctx, c1); err != nil {
		t.Fatalf("repo.Create failed: %v", err)
	}

	found, err := repo.FindByID(ctx, "ELEC")
	if err != nil || found.Name != "Electronics" {
		t.Fatalf("repo.FindByID failed: %v, found: %+v", err, found)
	}

	if err := repo.UpdateField(ctx, "ELEC", "name", "Consumer Electronics"); err != nil {
		t.Fatalf("repo.UpdateField failed: %v", err)
	}
	found2, _ := repo.FindByID(ctx, "ELEC")
	if found2.Name != "Consumer Electronics" {
		t.Fatalf("expected updated name, got %s", found2.Name)
	}

	if err := repo.Delete(ctx, "ELEC"); err != nil {
		t.Fatalf("repo.Delete failed: %v", err)
	}
	_, err = repo.FindByID(ctx, "ELEC")
	if !errors.Is(err, crud.ErrNotFound) {
		t.Fatalf("expected ErrNotFound, got %v", err)
	}
}

func TestRepository_PaginationAndSearch(t *testing.T) {
	db := setupTestDB(t)
	repo := crud.NewRepository[Product](db)
	ctx := context.Background()

	// 填充测试数据
	items := []Product{
		{Name: "iPhone 15", Category: "Phone", Price: 5999, Status: 1, Stock: 100},
		{Name: "iPhone 15 Pro", Category: "Phone", Price: 7999, Status: 1, Stock: 80},
		{Name: "iPad Air", Category: "Tablet", Price: 4799, Status: 1, Stock: 60},
		{Name: "iPad Pro", Category: "Tablet", Price: 6799, Status: 2, Stock: 40},
		{Name: "Apple Watch", Category: "Wearable", Price: 2999, Status: 1, Stock: 30},
	}
	for i := range items {
		_ = repo.Create(ctx, &items[i])
	}

	// 1. 基本分页查询
	res, err := repo.FindPage(ctx, 1, 2, nil, "price asc")
	if err != nil {
		t.Fatalf("repo.FindPage failed: %v", err)
	}
	if res.Total != 5 || len(res.List) != 2 || res.Page != 1 || res.PageSize != 2 {
		t.Fatalf("unexpected page result: %+v", res)
	}
	if res.List[0].Name != "Apple Watch" {
		t.Fatalf("expected first item Apple Watch (lowest price), got %s", res.List[0].Name)
	}

	// 2. 带模糊搜索与状态过滤
	statusFilter := 1
	filter := repo.BuildFilter("iPhone", []string{"name", "category"}, &statusFilter, nil)
	searchRes, err := repo.FindPage(ctx, 1, 10, filter, "price desc")
	if err != nil {
		t.Fatalf("repo.FindPage with filter failed: %v", err)
	}
	if searchRes.Total != 2 || len(searchRes.List) != 2 {
		t.Fatalf("expected 2 iPhones, got total %d", searchRes.Total)
	}

	// 3. BatchDelete
	ids := []string{
		fmt.Sprintf("%d", items[0].ID),
		fmt.Sprintf("%d", items[1].ID),
	}
	if err := repo.BatchDelete(ctx, ids); err != nil {
		t.Fatalf("repo.BatchDelete failed: %v", err)
	}
	afterBatch, _ := repo.FindPage(ctx, 1, 10, nil)
	if afterBatch.Total != 3 {
		t.Fatalf("expected total 3 after batch delete 2 items, got %d", afterBatch.Total)
	}
}

func TestRepository_DuplicateError(t *testing.T) {
	db := setupTestDB(t)
	repo := crud.NewRepository[Product](db)
	ctx := context.Background()

	p1 := &Product{Name: "Duplicate Test"}
	if err := repo.Create(ctx, p1); err != nil {
		t.Fatalf("first create failed: %v", err)
	}

	p2 := &Product{Name: "Duplicate Test"}
	err := repo.Create(ctx, p2)
	if !errors.Is(err, crud.ErrDuplicate) {
		t.Fatalf("expected ErrDuplicate for unique constraint conflict, got %v", err)
	}
}

// -------------------------------------------------------------
// 2. Service 业务流与生命周期钩子单元测试
// -------------------------------------------------------------

func TestService_LifecycleHooks(t *testing.T) {
	db := setupTestDB(t)
	repo := crud.NewRepository[Product](db)

	var hookLog []string
	svc := crud.NewService[Product](
		repo,
		crud.WithSearchFields[Product]("name", "description"),
		crud.WithDefaultOrder[Product]("price asc"),
		crud.WithBeforeCreate[Product](func(ctx context.Context, entity *Product) error {
			if entity.Price < 0 {
				return errors.New("价格不能为负数")
			}
			hookLog = append(hookLog, "beforeCreate:"+entity.Name)
			return nil
		}),
		crud.WithAfterCreate[Product](func(ctx context.Context, entity *Product) error {
			hookLog = append(hookLog, fmt.Sprintf("afterCreate:%d", entity.ID))
			return nil
		}),
		crud.WithBeforeUpdate[Product](func(ctx context.Context, id string, entity *Product) error {
			hookLog = append(hookLog, "beforeUpdate:"+id)
			return nil
		}),
		crud.WithAfterUpdate[Product](func(ctx context.Context, id string, entity *Product) error {
			hookLog = append(hookLog, "afterUpdate:"+id)
			return nil
		}),
		crud.WithBeforeDelete[Product](func(ctx context.Context, id string) error {
			hookLog = append(hookLog, "beforeDelete:"+id)
			return nil
		}),
		crud.WithAfterDelete[Product](func(ctx context.Context, id string) error {
			hookLog = append(hookLog, "afterDelete:"+id)
			return nil
		}),
	)

	ctx := context.Background()

	// 1. Create with hook interception
	invalidProduct := &Product{Name: "Negative Price", Price: -100}
	err := svc.Create(ctx, invalidProduct)
	if err == nil {
		t.Fatalf("expected error for negative price in BeforeCreate hook")
	}

	// 2. Normal Create
	p := &Product{Name: "Valid Product", Price: 100}
	if err := svc.Create(ctx, p); err != nil {
		t.Fatalf("svc.Create failed: %v", err)
	}
	idStr := fmt.Sprintf("%d", p.ID)

	// 3. Update
	p.Price = 120
	if err := svc.Update(ctx, idStr, p); err != nil {
		t.Fatalf("svc.Update failed: %v", err)
	}

	// 4. UpdateStatus
	if err := svc.UpdateStatus(ctx, idStr, 2); err != nil {
		t.Fatalf("svc.UpdateStatus failed: %v", err)
	}
	fetched, _ := svc.Get(ctx, idStr)
	if fetched.Status != 2 {
		t.Fatalf("expected status 2, got %d", fetched.Status)
	}

	// 5. Delete
	if err := svc.Delete(ctx, idStr); err != nil {
		t.Fatalf("svc.Delete failed: %v", err)
	}

	// 验证 Hook 执行时序
	expectedLog := []string{
		"beforeCreate:Valid Product",
		"afterCreate:" + idStr,
		"beforeUpdate:" + idStr,
		"afterUpdate:" + idStr,
		"beforeDelete:" + idStr,
		"afterDelete:" + idStr,
	}
	if len(hookLog) != len(expectedLog) {
		t.Fatalf("expected %d hooks logged, got %d: %+v", len(expectedLog), len(hookLog), hookLog)
	}
	for i, expected := range expectedLog {
		if hookLog[i] != expected {
			t.Fatalf("hook step %d: expected %s, got %s", i, expected, hookLog[i])
		}
	}
}

// -------------------------------------------------------------
// 3. Handler & HTTP 路由集成端到端测试
// -------------------------------------------------------------

func TestHandler_RESTful_Endpoints(t *testing.T) {
	db := setupTestDB(t)
	suite := crud.NewSuite[Product](db,
		crud.WithSearchFields[Product]("name", "description"),
		crud.WithDefaultOrder[Product]("id desc"),
	)

	r := gin.New()
	api := r.Group("/api")

	// 模拟权限拦截中间件
	mockPerm := func(codes ...string) gin.HandlerFunc {
		return func(c *gin.Context) {
			token := c.GetHeader("X-Role")
			if token == "forbidden" {
				c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"code": "A0301", "message": "无权限"})
				return
			}
			c.Next()
		}
	}

	crud.RegisterRoutes(api, "/products", suite.Handler, "shop:product", mockPerm)

	// 1. POST /api/products (Create)
	pReq := map[string]any{
		"name":        "AirPods Pro",
		"category":    "Audio",
		"price":       1999.0,
		"status":      1,
		"stock":       200,
		"description": "Active Noise Cancellation",
	}
	wCreate := performJSONRequest(r, http.MethodPost, "/api/products", pReq, nil)
	if wCreate.Code != http.StatusCreated {
		t.Fatalf("expected 201 Created, got %d: %s", wCreate.Code, wCreate.Body.String())
	}
	respCreate := parseResponse(t, wCreate)
	if respCreate["code"] != "00000" {
		t.Fatalf("expected 00000 code, got %+v", respCreate)
	}
	dataCreate := respCreate["data"].(map[string]any)
	prodID := fmt.Sprintf("%.0f", dataCreate["id"].(float64))

	// 2. GET /api/products/:id (Get)
	wGet := performJSONRequest(r, http.MethodGet, "/api/products/"+prodID, nil, nil)
	if wGet.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for GET, got %d", wGet.Code)
	}
	respGet := parseResponse(t, wGet)
	dataGet := respGet["data"].(map[string]any)
	if dataGet["name"] != "AirPods Pro" {
		t.Fatalf("expected AirPods Pro, got %v", dataGet["name"])
	}

	// 3. GET /api/products (List)
	wList := performJSONRequest(r, http.MethodGet, "/api/products?keyword=AirPods&page=1&pageSize=10", nil, nil)
	if wList.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for List, got %d", wList.Code)
	}
	respList := parseResponse(t, wList)
	dataList := respList["data"].(map[string]any)
	if dataList["total"].(float64) != 1 {
		t.Fatalf("expected total 1, got %v", dataList["total"])
	}

	// 4. PUT /api/products/:id (Update)
	pUpdate := map[string]any{
		"price": 1899.0,
		"stock": 180,
	}
	wUpdate := performJSONRequest(r, http.MethodPut, "/api/products/"+prodID, pUpdate, nil)
	if wUpdate.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for Update, got %d", wUpdate.Code)
	}

	// 5. PUT /api/products/:id/status (UpdateStatus)
	wStatus := performJSONRequest(r, http.MethodPut, "/api/products/"+prodID+"/status", map[string]any{"status": 2}, nil)
	if wStatus.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for UpdateStatus, got %d", wStatus.Code)
	}
	wVerifyStatus := performJSONRequest(r, http.MethodGet, "/api/products/"+prodID, nil, nil)
	respVerify := parseResponse(t, wVerifyStatus)
	if respVerify["data"].(map[string]any)["status"].(float64) != 2 {
		t.Fatalf("expected status 2, got %v", respVerify["data"].(map[string]any)["status"])
	}

	// 6. DELETE /api/products/:id (Delete)
	wDelete := performJSONRequest(r, http.MethodDelete, "/api/products/"+prodID, nil, nil)
	if wDelete.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for Delete, got %d", wDelete.Code)
	}

	// 7. GET after delete -> 404 A0400 Not Found
	wGetAfter := performJSONRequest(r, http.MethodGet, "/api/products/"+prodID, nil, nil)
	if wGetAfter.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for not found, got %d", wGetAfter.Code)
	}
	respAfter := parseResponse(t, wGetAfter)
	if respAfter["code"] != string(errcode.A0400.Code) {
		t.Fatalf("expected A0400 code, got %v", respAfter["code"])
	}

	// 8. 权限拦截验证 (forbidden header)
	wForbidden := performJSONRequest(r, http.MethodGet, "/api/products", nil, map[string]string{"X-Role": "forbidden"})
	if wForbidden.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden, got %d", wForbidden.Code)
	}
}

func TestHandler_BatchDelete_Formats(t *testing.T) {
	db := setupTestDB(t)
	suite := crud.NewSuite[Product](db)
	ctx := context.Background()

	p1 := &Product{Name: "Item 1"}
	p2 := &Product{Name: "Item 2"}
	_ = suite.Repo.Create(ctx, p1)
	_ = suite.Repo.Create(ctx, p2)

	r := gin.New()
	api := r.Group("/api")
	crud.RegisterRoutes(api, "/products", suite.Handler, "", nil)

	// 1. JSON Array 格式: ["1", "2"]
	wArray := performJSONRequest(r, http.MethodPost, "/api/products/batch-delete", []string{
		fmt.Sprintf("%d", p1.ID),
	}, nil)
	if wArray.Code != http.StatusOK {
		t.Fatalf("batch delete with array body failed: %d: %s", wArray.Code, wArray.Body.String())
	}

	// 2. JSON Object 格式: {"ids": ["2"]}
	wObj := performJSONRequest(r, http.MethodPost, "/api/products/batch-delete", map[string]any{
		"ids": []string{fmt.Sprintf("%d", p2.ID)},
	}, nil)
	if wObj.Code != http.StatusOK {
		t.Fatalf("batch delete with object body failed: %d: %s", wObj.Code, wObj.Body.String())
	}

	// 验证全部被删除
	res, _ := suite.Repo.FindPage(ctx, 1, 10, nil)
	if res.Total != 0 {
		t.Fatalf("expected total 0 after batch deletes, got %d", res.Total)
	}
}

func TestRoutes_Options(t *testing.T) {
	db := setupTestDB(t)
	suite := crud.NewSuite[Category](db)

	r := gin.New()
	api := r.Group("/api")

	// 注册为只读模块 (ReadOnly)
	crud.RegisterRoutes(api, "/categories", suite.Handler, "sys:category", nil, crud.ReadOnly())

	// GET 允许
	wGet := performJSONRequest(r, http.MethodGet, "/api/categories", nil, nil)
	if wGet.Code != http.StatusOK {
		t.Fatalf("expected 200 for ReadOnly GET, got %d", wGet.Code)
	}

	// POST 禁止（未挂载该路由，返回 404）
	wPost := performJSONRequest(r, http.MethodPost, "/api/categories", map[string]any{"code": "C1", "name": "Cat1"}, nil)
	if wPost.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for disabled POST on ReadOnly, got %d", wPost.Code)
	}

	// PUT 禁止
	wPut := performJSONRequest(r, http.MethodPut, "/api/categories/C1", map[string]any{"name": "Cat2"}, nil)
	if wPut.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for disabled PUT on ReadOnly, got %d", wPut.Code)
	}

	// DELETE 禁止
	wDelete := performJSONRequest(r, http.MethodDelete, "/api/categories/C1", nil, nil)
	if wDelete.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for disabled DELETE on ReadOnly, got %d", wDelete.Code)
	}
}
