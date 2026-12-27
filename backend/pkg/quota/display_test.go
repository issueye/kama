package quota

import (
	"context"
	"testing"

	"kama/backend/pkg/pagex"
)

// rows 造 n 条占位数据（值即序号），用于断言裁剪后的条数。
func rows(n int) []int {
	out := make([]int, n)
	for i := range out {
		out[i] = i + 1
	}
	return out
}

func newPage(list []int, total int64, page, pageSize int) *pagex.PageResult[int] {
	res := pagex.NewPageResult(list, total, pagex.Page{Page: page, PageSize: pageSize})
	return &res
}

func TestClipPageWithoutLimits(t *testing.T) {
	res := newPage(rows(20), 30, 1, 20)
	ClipPage(context.Background(), "screen", res, pagex.Page{Page: 1, PageSize: 20})

	if len(res.List) != 20 || res.Total != 30 {
		t.Fatalf("无授权上下文时不应裁剪，得到 len=%d total=%d", len(res.List), res.Total)
	}
}

func TestClipPageSkipsUnlimitedAndUnknownKeys(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": -1, "dataset": 5})

	unlimited := newPage(rows(20), 30, 1, 20)
	ClipPage(ctx, "screen", unlimited, pagex.Page{Page: 1, PageSize: 20})
	if len(unlimited.List) != 20 || unlimited.Total != 30 {
		t.Errorf("-1（无限）不应裁剪，得到 len=%d total=%d", len(unlimited.List), unlimited.Total)
	}

	unknown := newPage(rows(20), 30, 1, 20)
	ClipPage(ctx, "template", unknown, pagex.Page{Page: 1, PageSize: 20})
	if len(unknown.List) != 20 || unknown.Total != 30 {
		t.Errorf("配额未覆盖该键时不应裁剪，得到 len=%d total=%d", len(unknown.List), unknown.Total)
	}
}

func TestClipPageKeepsResultsWithinQuota(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 5})

	res := newPage(rows(3), 3, 1, 20)
	ClipPage(ctx, "screen", res, pagex.Page{Page: 1, PageSize: 20})

	if len(res.List) != 3 || res.Total != 3 {
		t.Fatalf("库内条数未超上限时不应改动，得到 len=%d total=%d", len(res.List), res.Total)
	}
}

func TestClipPageTruncatesFirstPage(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 5})

	res := newPage(rows(20), 30, 1, 20)
	ClipPage(ctx, "screen", res, pagex.Page{Page: 1, PageSize: 20})

	if res.Total != 5 {
		t.Errorf("total 应收敛为授权上限 5，得到 %d", res.Total)
	}
	if len(res.List) != 5 {
		t.Errorf("首页应只保留授权窗口内的 5 条，得到 %d 条", len(res.List))
	}
	if res.List[0] != 1 || res.List[4] != 5 {
		t.Errorf("保留的应是窗口内前 5 条，得到 %v", res.List)
	}
}

func TestClipPageTruncatesAcrossWindowEdge(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 25})

	// 上限 25、第 2 页（20~39）：只有窗口内的 20~24 共 5 条可见
	res := newPage(rows(20), 30, 2, 20)
	ClipPage(ctx, "screen", res, pagex.Page{Page: 2, PageSize: 20})

	if res.Total != 25 || len(res.List) != 5 {
		t.Fatalf("跨窗口页应截断到剩余 5 条且 total=25，得到 len=%d total=%d", len(res.List), res.Total)
	}
}

func TestClipPageOnlyConvergesTotalMidWindow(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 100})

	// 上限 100、第 3 页（40~59）：整页都在窗口内，条数不动，只收敛 total
	res := newPage(rows(20), 120, 3, 20)
	ClipPage(ctx, "screen", res, pagex.Page{Page: 3, PageSize: 20})

	if len(res.List) != 20 {
		t.Errorf("整页都在授权窗口内时不应截断，得到 %d 条", len(res.List))
	}
	if res.Total != 100 {
		t.Errorf("total 应收敛为 100，得到 %d", res.Total)
	}
}

func TestClipPageEmptiesOutOfWindowPage(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 5})

	res := newPage(rows(20), 30, 2, 20)
	ClipPage(ctx, "screen", res, pagex.Page{Page: 2, PageSize: 20})

	if len(res.List) != 0 || res.List == nil {
		t.Errorf("越界页应返回空列表（不能是 null），得到 %v", res.List)
	}
	if res.Total != 5 {
		t.Errorf("越界页的 total 仍应是授权上限 5，得到 %d", res.Total)
	}
}

func TestClipPageNormalizesPageParams(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 5})

	// 调用方可能把未归一化的 page/pageSize 直接透传上来（page=0 / pageSize=0 视为第 1 页）
	res := newPage(rows(20), 30, 0, 0)
	ClipPage(ctx, "screen", res, pagex.Page{})

	if len(res.List) != 5 || res.Total != 5 {
		t.Fatalf("未归一化的分页参数也应按首页裁剪，得到 len=%d total=%d", len(res.List), res.Total)
	}
}

// QuotaLimit 是给前端的"我这次被裁了、上限是 N"信号：只有真的裁掉内容才置位，
// 否则库内 3 条、上限 5 个也会提示"已按授权上限显示前 5 条"，那是假信息。
func TestClipPageMarksQuotaLimitOnlyWhenClipped(t *testing.T) {
	ctx := WithLimits(context.Background(), Limits{"screen": 5})

	clipped := newPage(rows(20), 30, 1, 20)
	ClipPage(ctx, "screen", clipped, pagex.Page{Page: 1, PageSize: 20})
	if clipped.QuotaLimit != 5 {
		t.Errorf("被裁剪时应标记授权上限 5，得到 %d", clipped.QuotaLimit)
	}

	within := newPage(rows(3), 3, 1, 20)
	ClipPage(ctx, "screen", within, pagex.Page{Page: 1, PageSize: 20})
	if within.QuotaLimit != 0 {
		t.Errorf("库内条数未超上限时不应标记，得到 %d", within.QuotaLimit)
	}

	unlimited := newPage(rows(20), 30, 1, 20)
	ClipPage(WithLimits(context.Background(), Limits{"screen": -1}), "screen", unlimited, pagex.Page{Page: 1, PageSize: 20})
	if unlimited.QuotaLimit != 0 {
		t.Errorf("-1（无限）时不应标记，得到 %d", unlimited.QuotaLimit)
	}

	// 越界页：list 为空但确实被裁过，标记同样要在（前端提示与页码无关）
	beyond := newPage(rows(20), 30, 3, 20)
	ClipPage(ctx, "screen", beyond, pagex.Page{Page: 3, PageSize: 20})
	if len(beyond.List) != 0 || beyond.Total != 5 || beyond.QuotaLimit != 5 {
		t.Errorf("越界页应 len=0 total=5 quotaLimit=5，得到 len=%d total=%d quotaLimit=%d",
			len(beyond.List), beyond.Total, beyond.QuotaLimit)
	}
}
