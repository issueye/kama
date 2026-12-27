package ccclient

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

// fakeCC 模拟 cc 服务的开放接口：记录调用并可控地返回配置/变更。
// 互斥锁只保护字段读写（快照模式）：body 解析、响应写出、挂起等待一律在锁外，
// 避免慢连接把锁拖死导致假死锁。
type fakeCC struct {
	mu sync.Mutex

	registers    []map[string]any
	heartbeats   int
	deregisters  int
	reRegisterOK bool // 收到第二次 register 时返回成功（自动重注册路径）

	content    string
	md5        string
	changed    chan struct{} // 关闭即表示"有变更"（一次性信号）
	changedSet bool          // changed 是否可用（未触发过）

	// heartbeatMissing=true 时心跳返回 B0543（实例不存在），用于验证自动重注册。
	heartbeatMissing bool
}

func (f *fakeCC) snapshot() (content, md5 string, changed bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.changedSet {
		select {
		case <-f.changed:
			changed = true
		default:
		}
	}
	return f.content, f.md5, changed
}

// publish 模拟发布新配置；若 md5 不变则只发"变更信号"（对应手动重新发布）。
func (f *fakeCC) publish(content, md5 string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.content = content
	f.md5 = md5
	f.setChangedLocked()
}

func (f *fakeCC) delete() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.content = ""
	f.md5 = ""
	f.setChangedLocked()
}

func (f *fakeCC) setChangedLocked() {
	if f.changedSet {
		select {
		case <-f.changed:
		default:
			close(f.changed)
		}
	}
	f.changed = make(chan struct{})
	f.changedSet = true
}

func (f *fakeCC) handler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		write := func(code string, data any) {
			raw, _ := json.Marshal(map[string]any{"code": code, "message": "ok", "data": data})
			_, _ = w.Write(raw)
		}

		switch r.URL.Path {
		case "/ccapi/register":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			f.mu.Lock()
			f.registers = append(f.registers, body)
			allow := len(f.registers) == 1 || f.reRegisterOK
			f.mu.Unlock()
			if !allow {
				write("B0544", nil) // 未开启重注册时，第二次注册返回冲突
				return
			}
			write("00000", map[string]any{"instanceId": body["instanceId"], "ttlMs": 15000})
		case "/ccapi/heartbeat":
			f.mu.Lock()
			f.heartbeats++
			missing := f.heartbeatMissing
			f.mu.Unlock()
			if missing {
				write("B0543", nil)
				return
			}
			write("00000", map[string]any{"ttlMs": 15000})
		case "/ccapi/deregister":
			f.mu.Lock()
			f.deregisters++
			f.mu.Unlock()
			write("00000", nil)
		case "/ccapi/config":
			content, md5, _ := f.snapshot()
			if md5 == "" {
				write("B0540", nil)
				return
			}
			write("00000", map[string]any{"content": content, "md5": md5})
		case "/ccapi/listen":
			var body []map[string]string
			_ = json.NewDecoder(r.Body).Decode(&body)
			if len(body) == 0 {
				write("00000", []map[string]any{})
				return
			}
			_, md5, changed := f.snapshot()
			if body[0]["md5"] != md5 || changed {
				write("00000", []map[string]string{{"dataId": body[0]["dataId"], "md5": md5}})
				return
			}
			// 模拟真实服务端：无变更时挂起再复查一次（不持任何锁）。
			time.Sleep(150 * time.Millisecond)
			_, md5, changed = f.snapshot()
			if body[0]["md5"] != md5 || changed {
				write("00000", []map[string]string{{"dataId": body[0]["dataId"], "md5": md5}})
				return
			}
			write("00000", []map[string]any{})
		default:
			write("A0400", nil)
		}
	}
}

func newTestClient(t *testing.T, f *fakeCC) *Client {
	t.Helper()
	ts := httptest.NewServer(f.handler())
	t.Cleanup(ts.Close)
	c, err := New(Config{
		ServerURL:         ts.URL,
		ServiceName:       "demo",
		Port:              7803,
		IP:                "127.0.0.1",
		HeartbeatInterval: 20 * time.Millisecond,
	})
	if err != nil {
		t.Fatalf("构造客户端失败: %v", err)
	}
	t.Cleanup(c.Close)
	return c
}

func waitCond(t *testing.T, timeout time.Duration, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("等待条件超时")
}

func TestRegisterHeartbeatDeregister(t *testing.T) {
	f := &fakeCC{content: "a: 1\n", md5: "m1"}
	c := newTestClient(t, f)
	ctx, cancel := context.WithCancel(context.Background())

	if err := c.Register(ctx); err != nil {
		t.Fatalf("注册失败: %v", err)
	}
	// 心跳循环应持续续约。
	waitCond(t, 2*time.Second, func() bool {
		f.mu.Lock()
		defer f.mu.Unlock()
		return f.heartbeats >= 3
	})

	cancel() // ctx 取消不自动注销（注销走 Close），心跳应停止
	time.Sleep(50 * time.Millisecond)

	c.Close() // Close 注销实例并等待心跳循环退出
	f.mu.Lock()
	regs, beats, dereg := len(f.registers), f.heartbeats, f.deregisters
	f.mu.Unlock()
	if regs != 1 {
		t.Fatalf("应只注册一次: %d", regs)
	}
	if dereg != 1 {
		t.Fatalf("Close 应注销实例: %d", dereg)
	}
	beatsBeforeClose := beats
	time.Sleep(60 * time.Millisecond)
	f.mu.Lock()
	beatsAfter := f.heartbeats
	f.mu.Unlock()
	if beatsAfter != beatsBeforeClose {
		t.Fatalf("Close 后心跳应停止: %d -> %d", beatsBeforeClose, beatsAfter)
	}
}

func TestHeartbeatReRegisterAfterEvict(t *testing.T) {
	f := &fakeCC{reRegisterOK: true}
	c := newTestClient(t, f)
	if err := c.Register(context.Background()); err != nil {
		t.Fatalf("注册失败: %v", err)
	}
	waitCond(t, 2*time.Second, func() bool {
		f.mu.Lock()
		defer f.mu.Unlock()
		return f.heartbeats >= 1
	})

	// 服务端把实例摘了：心跳返回 B0543 → 客户端应自动重新注册。
	f.mu.Lock()
	f.heartbeatMissing = true
	f.mu.Unlock()
	waitCond(t, 3*time.Second, func() bool {
		f.mu.Lock()
		defer f.mu.Unlock()
		return len(f.registers) >= 2
	})
	c.Close()
}

func TestWatchConfigImmediateAndChange(t *testing.T) {
	f := &fakeCC{content: "v1", md5: "m1"}
	c := newTestClient(t, f)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	updates := make(chan string, 4)
	stop := c.WatchConfig(ctx, "app.yaml", "", func(content string) {
		updates <- content
	})
	defer stop()

	// 首次立即回调当前值。
	select {
	case got := <-updates:
		if got != "v1" {
			t.Fatalf("首轮回调应为 v1: %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("首次回调超时")
	}

	// 服务端发布新版本：listen 释放变更 → 回调 v2。
	f.publish("v2", "m2")

	select {
	case got := <-updates:
		if got != "v2" {
			t.Fatalf("变更回调应为 v2: %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("变更回调超时")
	}

	stop()
}

func TestWatchConfigDeleted(t *testing.T) {
	f := &fakeCC{content: "v1", md5: "m1"}
	c := newTestClient(t, f)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	updates := make(chan string, 4)
	stop := c.WatchConfig(ctx, "app.yaml", "", func(content string) { updates <- content })
	defer stop()
	<-updates // v1

	// 删除配置：GET 返回 B0540 → 回调空串。
	f.delete()

	select {
	case got := <-updates:
		if got != "" {
			t.Fatalf("删除后应回调空串: %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("删除回调超时")
	}
}

func TestGetConfig(t *testing.T) {
	f := &fakeCC{content: "hello", md5: "m"}
	c := newTestClient(t, f)
	got, err := c.GetConfig(context.Background(), "app.yaml", "")
	if err != nil {
		t.Fatalf("拉取失败: %v", err)
	}
	if got != "hello" {
		t.Fatalf("内容不符: %q", got)
	}
}

func TestNewValidation(t *testing.T) {
	if _, err := New(Config{}); err == nil {
		t.Fatal("缺 ServerURL 应报错")
	}
	if _, err := New(Config{ServerURL: "http://x"}); err == nil {
		t.Fatal("缺 ServiceName 应报错")
	}
}
