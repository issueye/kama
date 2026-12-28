package quota

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/errcode"
)

// limitChecker 上限固定：current >= limit 拒绝。
type limitChecker struct{ limit int64 }

func (l limitChecker) CheckQuota(_ context.Context, _ string, current int64) error {
	if current >= l.limit {
		return errcode.New(errcode.B0100, errcode.WithMsg("超出配额"))
	}
	return nil
}

// TestMiddlewareWithOptions_ConcurrentCreateNotExceedLimit 并发创建不超限：
// 计数与创建同临界区串行化，10 个并发请求、上限 3，恰好 3 个创建成功。
// handler 内故意 sleep 放大 TOCTOU 窗口——无串行化时必然超限。
func TestMiddlewareWithOptions_ConcurrentCreateNotExceedLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	var count atomic.Int64
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(context.Context) (int64, error) { return count.Load(), nil },
	}
	r := gin.New()
	r.Use(MiddlewareWithOptions(limitChecker{limit: 3}, parseSample(t), counters, MiddlewareOptions{}))
	r.POST("/api/screens", func(c *gin.Context) {
		time.Sleep(5 * time.Millisecond) // 模拟创建耗时
		count.Add(1)
		c.String(http.StatusCreated, "created")
	})

	const n = 10
	codes := make([]int, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/screens", nil))
			codes[i] = w.Code
		}(i)
	}
	wg.Wait()

	created := 0
	for _, code := range codes {
		if code == http.StatusCreated {
			created++
		}
	}
	if created != 3 || count.Load() != 3 {
		t.Fatalf("并发创建成功 %d 个、计数 %d，期望恰好 3（codes=%v）", created, count.Load(), codes)
	}
}
