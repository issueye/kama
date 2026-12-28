package service

import (
	"context"
	"strings"
	"testing"

	"bi/internal/model/entity"
)

// 投放令牌生命周期（P1-5，决策 D4=A 永不过期但可重置/撤销）：
// 重置后旧令牌 403、新令牌可用；撤销后 403；审计落记录且不含令牌明文。

type fakeAudit struct {
	rows []struct{ user, action, detail, ip string }
}

func (f *fakeAudit) Append(_ context.Context, username, action, detail, ip string) error {
	f.rows = append(f.rows, struct{ user, action, detail, ip string }{username, action, detail, ip})
	return nil
}

func TestPublishTokenResetAndRevoke(t *testing.T) {
	ctx, env := setupPublish(t)
	audit := &fakeAudit{}
	env.screens.audit = audit
	f := env.publishFixture(t, ctx)

	// 重置：新令牌与旧不同，旧令牌 B0541、新令牌可用。
	reset, err := env.screens.ResetPublishToken(ctx, f.screenID, "admin", "127.0.0.1")
	if err != nil {
		t.Fatalf("重置失败: %v", err)
	}
	if len(reset.PublishToken) != 48 || reset.PublishToken == f.token {
		t.Fatalf("重置应返回新令牌: %q", reset.PublishToken)
	}
	if _, err := env.publish.View(ctx, f.code, f.token); errCodeOf(t, err) != "B0541" {
		t.Errorf("重置后旧令牌应 B0541，实际 %v", err)
	}
	if _, err := env.publish.View(ctx, f.code, reset.PublishToken); err != nil {
		t.Errorf("重置后新令牌应可用: %v", err)
	}
	// 详情只回 hasPublishToken。
	if detail, err := env.screens.Get(ctx, f.screenID); err != nil || !detail.HasPublishToken {
		t.Errorf("重置后详情 hasPublishToken 应 true: %+v, %v", detail, err)
	}

	// 撤销：令牌清空，投放 403 B0541，详情 hasPublishToken=false。
	revoked, err := env.screens.RevokePublishToken(ctx, f.screenID, "admin", "127.0.0.1")
	if err != nil {
		t.Fatalf("撤销失败: %v", err)
	}
	if revoked.PublishToken != "" {
		t.Errorf("撤销响应 publishToken 应为空串: %q", revoked.PublishToken)
	}
	if _, err := env.publish.View(ctx, f.code, reset.PublishToken); errCodeOf(t, err) != "B0541" {
		t.Errorf("撤销后旧令牌应 B0541，实际 %v", err)
	}
	if detail, err := env.screens.Get(ctx, f.screenID); err != nil || detail.HasPublishToken {
		t.Errorf("撤销后详情 hasPublishToken 应 false: %+v, %v", detail, err)
	}
	// 撤销后重复提交 published 铸新令牌（补发路径），与被撤销令牌不同。
	again, err := env.screens.ChangeStatus(ctx, f.screenID, entity.ScreenPublished)
	if err != nil || again.PublishToken == "" || again.PublishToken == reset.PublishToken {
		t.Errorf("撤销后重新发布应铸新令牌: %+v, %v", again, err)
	}

	// 审计：重置/撤销各一条（P2-4 后另有 create/publish 业务审计，此处只筛令牌动作），
	// 操作者齐全，详情不含任一令牌明文。
	var tokenRows []struct{ user, action, detail, ip string }
	for _, r := range audit.rows {
		if r.action == ActScreenPublishTokenReset || r.action == ActScreenPublishTokenRevoke {
			tokenRows = append(tokenRows, r)
		}
	}
	if len(tokenRows) != 2 {
		t.Fatalf("令牌审计行数 = %d, rows = %+v", len(tokenRows), audit.rows)
	}
	wantActions := []string{ActScreenPublishTokenReset, ActScreenPublishTokenRevoke}
	for i, row := range tokenRows {
		if row.action != wantActions[i] || row.user != "admin" {
			t.Errorf("审计[%d] = %+v，期望 action=%s user=admin", i, row, wantActions[i])
		}
		for _, tok := range []string{f.token, reset.PublishToken} {
			if strings.Contains(row.detail, tok) {
				t.Errorf("审计详情泄漏令牌明文: %s", row.detail)
			}
		}
	}

	// 不存在的大屏重置/撤销 → B0520。
	if _, err := env.screens.ResetPublishToken(ctx, 999999, "admin", ""); errCodeOf(t, err) != "B0520" {
		t.Errorf("重置不存在大屏应 B0520，实际 %v", err)
	}
	if _, err := env.screens.RevokePublishToken(ctx, 999999, "admin", ""); errCodeOf(t, err) != "B0520" {
		t.Errorf("撤销不存在大屏应 B0520，实际 %v", err)
	}
}

// 下线/回草稿响应不回明文令牌（明文仅发布动作与重置响应返回一次）。
func TestChangeStatusTokenOnlyOnPublish(t *testing.T) {
	ctx, env := setupPublish(t)
	f := env.publishFixture(t, ctx)
	off, err := env.screens.ChangeStatus(ctx, f.screenID, entity.ScreenOffline)
	if err != nil {
		t.Fatalf("下线失败: %v", err)
	}
	if off.PublishToken != "" {
		t.Errorf("下线响应不应回明文令牌: %q", off.PublishToken)
	}
	// 重新发布返回原令牌（未重置/撤销时稳定）。
	on, err := env.screens.ChangeStatus(ctx, f.screenID, entity.ScreenPublished)
	if err != nil || on.PublishToken != f.token {
		t.Errorf("重新发布应返回原令牌: %+v, %v", on, err)
	}
	// 已发布重复提交 published：幂等取令牌，不刷新 publishAt。
	again, err := env.screens.ChangeStatus(ctx, f.screenID, entity.ScreenPublished)
	if err != nil || again.PublishToken != f.token {
		t.Fatalf("重复发布应幂等返回令牌: %+v, %v", again, err)
	}
	if on.PublishAt == nil || again.PublishAt == nil || !again.PublishAt.Equal(*on.PublishAt) {
		t.Errorf("重复发布不应刷新 publishAt: %v → %v", on.PublishAt, again.PublishAt)
	}
}
