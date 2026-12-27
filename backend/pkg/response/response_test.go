package response

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/errcode"
)

func init() { gin.SetMode(gin.TestMode) }

// call 用给定的 handler 处理一个假请求，返回记录后的响应。
func call(t *testing.T, h gin.HandlerFunc) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/anything", nil)
	h(c)
	return rec
}

func bodyOf(t *testing.T, rec *httptest.ResponseRecorder) Body {
	t.Helper()
	var b Body
	if err := json.Unmarshal(rec.Body.Bytes(), &b); err != nil {
		t.Fatalf("响应不是合法 JSON: %v / %s", err, rec.Body.String())
	}
	return b
}

func TestEnvelopeShape(t *testing.T) {
	rec := call(t, func(c *gin.Context) { OK(c, gin.H{"id": 1}) })

	b := bodyOf(t, rec)
	if rec.Code != 200 {
		t.Errorf("status = %d，应为 200", rec.Code)
	}
	if b.Code != "00000" || b.Message != "ok" {
		t.Errorf("code/message = %s/%s", b.Code, b.Message)
	}
	if b.TraceID == "" {
		t.Error("traceId 不能为空")
	}
	if rec.Header().Get("X-Request-Id") != b.TraceID {
		t.Error("X-Request-Id 与 traceId 必须一致")
	}
}

func TestDataNullWhenEmpty(t *testing.T) {
	rec := call(t, func(c *gin.Context) { OK(c, nil) })
	if !strings.Contains(rec.Body.String(), `"data":null`) {
		t.Errorf("空数据时 data 必须为 null，实际: %s", rec.Body.String())
	}
}

func TestCreatedUses201(t *testing.T) {
	rec := call(t, func(c *gin.Context) { Created(c, gin.H{"id": 7}) })
	if rec.Code != 201 {
		t.Errorf("status = %d，应为 201", rec.Code)
	}
}

// 验收点：未知错误只能得到 B0100，内部细节不得出现在响应里。
func TestFailErrHidesUnknownError(t *testing.T) {
	rec := call(t, func(c *gin.Context) {
		FailErr(c, errors.New("dial failed: host=10.0.0.8 dbname=bi password=s3cret"))
	})

	if rec.Code != 500 {
		t.Errorf("status = %d，应为 500", rec.Code)
	}
	if code := bodyOf(t, rec).Code; code != "B0100" {
		t.Errorf("code = %s，应为 B0100", code)
	}
	for _, leak := range []string{"s3cret", "10.0.0.8", "dial failed"} {
		if strings.Contains(rec.Body.String(), leak) {
			t.Errorf("响应泄漏内部细节 %q: %s", leak, rec.Body.String())
		}
	}
}

func TestFailErrPassesBizError(t *testing.T) {
	rec := call(t, func(c *gin.Context) {
		FailErr(c, errcode.With(errcode.A0100, "缺少必填查询参数", map[string]any{"missing": []string{"year"}}))
	})

	if rec.Code != 400 {
		t.Errorf("status = %d，应为 400", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"missing":["year"]`) {
		t.Errorf("BizError.Data 未透传: %s", rec.Body.String())
	}
}

func TestFailErrUnwrapsWrappedBizError(t *testing.T) {
	inner := errcode.New(errcode.A0400, errcode.WithMsg("大屏不存在"))
	rec := call(t, func(c *gin.Context) {
		FailErr(c, errors.Join(errors.New("repo noise"), inner))
	})

	if code := bodyOf(t, rec).Code; code != "A0400" {
		t.Errorf("被包装的 BizError 应还原原始码，实际: %s", rec.Body.String())
	}
	if rec.Code != 404 {
		t.Errorf("status = %d，应为 404", rec.Code)
	}
}

func TestFailWithCodeAndOptions(t *testing.T) {
	rec := call(t, func(c *gin.Context) {
		Fail(c, errcode.A0301, errcode.WithData(gin.H{"code": "bi:screen:create"}))
	})
	if rec.Code != 403 {
		t.Errorf("status = %d，应为 403", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"code":"A0301"`) {
		t.Errorf("响应缺少 A0301: %s", rec.Body.String())
	}
}

func TestTraceIDFromRequestIDKey(t *testing.T) {
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/x", nil)
	c.Set(KeyRequestID, "fixed-trace-id")

	OK(c, "v")
	if bodyOf(t, rec).TraceID != "fixed-trace-id" {
		t.Errorf("traceId 应取自 gin 上下文 %s，实际 %s", KeyRequestID, rec.Body.String())
	}
}
