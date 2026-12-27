// Package ccclient 是配置中心/注册中心（cc 服务）的 Go 客户端 SDK：
// 服务注册 + 心跳保活 + 优雅注销，以及配置拉取与 MD5 长轮询监听。
//
// # 接入示例
//
//	client, err := ccclient.New(ccclient.Config{
//		ServerURL:   "http://127.0.0.1:7802",
//		ServiceName: "bi-server",
//		Port:        7803,
//		Metadata:    map[string]string{"version": "v1.0.0"},
//	})
//	if err != nil {
//		return err
//	}
//	defer client.Close()
//
//	// 注册实例并自动心跳；ctx 取消或 Close 时自动注销。
//	if err := client.Register(ctx); err != nil {
//		return err
//	}
//
//	// 监听配置：变更时回调（首 IMMEDIATE 拉取当前值也会回调）。
//	stop := client.WatchConfig(ctx, "app.yaml", "", func(content string) {
//		log.Printf("配置更新: %s", content)
//	})
//	defer stop()
//
// 所有方法并发安全。服务器地址不可达时心跳静默重试（打点日志），
// 实例被服务端摘除（B0543）时自动重新注册。
package ccclient

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"sync"
	"time"

	"github.com/google/uuid"
)

// 默认参数。
const (
	DefaultHeartbeatInterval = 5 * time.Second
	DefaultHTTPTimeout       = 5 * time.Second
	// ListenGrace 是长轮询请求超时 = 服务端挂起时长 + 余量。
	ListenGrace = 10 * time.Second
	// retryBackoff 是监听请求失败后的重试等待。
	retryBackoff = 3 * time.Second
	// minPollInterval 是空轮询（服务端未挂起就返回无变更）时的最小间隔，防请求风暴。
	minPollInterval = time.Second
	// NamespaceDefault 与服务端 entity.NamespaceDefault 对齐。
	NamespaceDefault = "public"
)

// Config 是客户端配置。
type Config struct {
	// ServerURL 是配置中心基地址，如 http://127.0.0.1:7802。
	ServerURL string
	// Token 是开放接口共享令牌（X-CC-Token），与服务端 center.openAPIToken 一致；内网免令牌时可留空。
	Token string
	// ServiceName 是注册的服务名（1-64 位字母/数字/._-，字母或数字开头）。
	ServiceName string
	// InstanceID 是实例 ID；留空自动生成 UUID。
	InstanceID string
	// IP 是服务实例地址；留空自动探测本机出口 IP。
	IP string
	// Port 是服务实例端口；0 表示本进程只做配置客户端、不注册实例。
	Port int
	// Namespace 是配置命名空间，留空 public。
	Namespace string
	// Metadata 是实例元数据（版本号、权重等）。
	Metadata map[string]string
	// HeartbeatInterval 是心跳间隔（服务端按 3×间隔收敛 TTL）；默认 5s。
	HeartbeatInterval time.Duration
	// HTTPTimeout 是普通请求超时；默认 5s。
	HTTPTimeout time.Duration
	// Logger 接收运行事件（注册/掉线/重注册）；nil 用 slog.Default()。
	Logger *slog.Logger
}

// Client 是配置中心客户端。零值不可用，须经 New 构造。
type Client struct {
	cfg    Config
	hc     *http.Client
	log    *slog.Logger
	mu     sync.Mutex
	stopHB chan struct{}
	hbOnce sync.Once
	wg     sync.WaitGroup
}

// New 构造客户端；仅做参数校验与默认值填充，网络动作从 Register/GetConfig 开始。
func New(cfg Config) (*Client, error) {
	if cfg.ServerURL == "" {
		return nil, fmt.Errorf("ccclient: ServerURL 不能为空")
	}
	if cfg.ServiceName == "" {
		return nil, fmt.Errorf("ccclient: ServiceName 不能为空")
	}
	if cfg.HeartbeatInterval <= 0 {
		cfg.HeartbeatInterval = DefaultHeartbeatInterval
	}
	if cfg.HTTPTimeout <= 0 {
		cfg.HTTPTimeout = DefaultHTTPTimeout
	}
	if cfg.Namespace == "" {
		cfg.Namespace = NamespaceDefault
	}
	if cfg.InstanceID == "" {
		cfg.InstanceID = uuid.NewString()
	}
	if cfg.IP == "" {
		ip, err := detectLocalIP()
		if err != nil {
			return nil, fmt.Errorf("ccclient: 探测本机 IP 失败（请在 Config.IP 显式指定）: %w", err)
		}
		cfg.IP = ip
	}
	log := cfg.Logger
	if log == nil {
		log = slog.Default()
	}
	return &Client{
		cfg:    cfg,
		hc:     &http.Client{Timeout: cfg.HTTPTimeout},
		log:    log,
		stopHB: make(chan struct{}),
	}, nil
}

// ---- 服务注册 ----

// Register 注册实例并启动心跳保活循环。重复调用幂等（心跳循环只会启动一份）。
// ctx 取消或调用 Close 后，实例自动从注册中心注销。
func (c *Client) Register(ctx context.Context) error {
	if c.cfg.Port <= 0 {
		return fmt.Errorf("ccclient: Config.Port<=0 时不注册实例")
	}
	if err := c.registerOnce(ctx); err != nil {
		return err
	}
	c.startHeartbeat()
	return nil
}

// InstanceID 返回生效的实例 ID（构造时生成）。
func (c *Client) InstanceID() string { return c.cfg.InstanceID }

func (c *Client) registerOnce(ctx context.Context) error {
	body := map[string]any{
		"serviceName":         c.cfg.ServiceName,
		"instanceId":          c.cfg.InstanceID,
		"ip":                  c.cfg.IP,
		"port":                c.cfg.Port,
		"metadata":            c.cfg.Metadata,
		"heartbeatIntervalMs": c.cfg.HeartbeatInterval.Milliseconds(),
	}
	var out struct {
		InstanceID string `json:"instanceId"`
		TTLms      int64  `json:"ttlMs"`
	}
	if err := c.do(ctx, http.MethodPost, "/ccapi/register", body, &out); err != nil {
		return fmt.Errorf("ccclient: 注册实例失败: %w", err)
	}
	c.log.Info("实例已注册", "service", c.cfg.ServiceName, "instance", c.cfg.InstanceID,
		"endpoint", net.JoinHostPort(c.cfg.IP, fmt.Sprint(c.cfg.Port)), "ttlMs", out.TTLms)
	return nil
}

// startHeartbeat 启动心跳循环：按间隔续约；实例被摘除（B0543）时自动重新注册。
func (c *Client) startHeartbeat() {
	c.hbOnce.Do(func() {
		c.wg.Add(1)
		go func() {
			defer c.wg.Done()
			ticker := time.NewTicker(c.cfg.HeartbeatInterval)
			defer ticker.Stop()
			for {
				select {
				case <-c.stopHB:
					return
				case <-ticker.C:
				}
				ctx, cancel := context.WithTimeout(context.Background(), c.cfg.HTTPTimeout)
				err := c.beat(ctx)
				cancel()
				if err == nil {
					continue
				}
				if isInstanceMissing(err) {
					// 实例被服务端摘除（数据丢失/巡检清理）：重新注册回归。
					c.log.Warn("实例已被注册中心摘除，自动重新注册", "service", c.cfg.ServiceName, "instance", c.cfg.InstanceID)
					rctx, rcancel := context.WithTimeout(context.Background(), c.cfg.HTTPTimeout)
					if rerr := c.registerOnce(rctx); rerr != nil {
						c.log.Error("自动重新注册失败，将在下个心跳周期重试", "error", rerr)
					}
					rcancel()
					continue
				}
				c.log.Warn("心跳失败，将在下个周期重试", "service", c.cfg.ServiceName, "error", err)
			}
		}()
	})
}

func (c *Client) beat(ctx context.Context) error {
	body := map[string]any{"serviceName": c.cfg.ServiceName, "instanceId": c.cfg.InstanceID}
	return c.do(ctx, http.MethodPost, "/ccapi/heartbeat", body, nil)
}

// Deregister 注销实例（幂等；未注册也返回成功）。
func (c *Client) Deregister(ctx context.Context) error {
	body := map[string]any{"serviceName": c.cfg.ServiceName, "instanceId": c.cfg.InstanceID}
	return c.do(ctx, http.MethodPost, "/ccapi/deregister", body, nil)
}

// Close 停止心跳循环并尽力注销实例。进程退出前应调用（配合 defer）。
func (c *Client) Close() {
	// stopHB 只关一次；Close 可重复调用。
	select {
	case <-c.stopHB:
	default:
		close(c.stopHB)
	}
	ctx, cancel := context.WithTimeout(context.Background(), c.cfg.HTTPTimeout)
	defer cancel()
	if err := c.Deregister(ctx); err != nil {
		c.log.Warn("注销实例失败", "service", c.cfg.ServiceName, "error", err)
	}
	c.wg.Wait()
}

// ---- 配置读取与监听 ----

// GetConfig 拉取一次配置内容。group 留空走服务端默认分组。
func (c *Client) GetConfig(ctx context.Context, dataID, group string) (string, error) {
	q := fmt.Sprintf("/ccapi/config?dataId=%s&group=%s&namespace=%s",
		urlQuery(dataID), urlQuery(group), urlQuery(c.cfg.Namespace))
	var out struct {
		Content string `json:"content"`
	}
	if err := c.do(ctx, http.MethodGet, q, nil, &out); err != nil {
		return "", err
	}
	return out.Content, nil
}

// WatchConfig 监听配置变更：立即回调一次当前内容，此后经 MD5 长轮询感知发布，
// 内容变化时再次回调 onUpdate。回调在后台 goroutine 串行执行，不得阻塞过久。
// 返回 stop 函数结束监听（ctx 取消同样生效）。
func (c *Client) WatchConfig(ctx context.Context, dataID, group string, onUpdate func(content string)) (stop func()) {
	stopCtx, cancel := context.WithCancel(ctx)
	c.wg.Add(1)
	go func() {
		defer c.wg.Done()
		defer cancel()
		md5 := ""
		first := true
		for {
			if stopCtx.Err() != nil {
				return
			}
			content, current, err := c.fetchIfChanged(stopCtx, dataID, group, md5)
			if err != nil {
				if stopCtx.Err() != nil {
					return
				}
				c.log.Warn("配置监听请求失败，稍后重试", "dataId", dataID, "error", err)
				if !sleep(stopCtx, retryBackoff) {
					return
				}
				continue
			}
			if first || content != nil {
				onUpdate(deref(content))
				first = false
			}
			md5 = current
			// 服务端长轮询会挂起到有变更或超时，天然限频；
			// 最小间隔只兜底"服务端未挂起就立即返回空"的异常场景，避免请求风暴。
			if content == nil {
				if !sleep(stopCtx, minPollInterval) {
					return
				}
			}
		}
	}()
	return cancel
}

// fetchIfChanged 拉一轮：带当前指纹长轮询，返回 (新内容或 nil=无变化, 最新指纹)。
func (c *Client) fetchIfChanged(ctx context.Context, dataID, group, md5 string) (*string, string, error) {
	body := []map[string]string{{
		"namespace": c.cfg.Namespace,
		"group":     group,
		"dataId":    dataID,
		"md5":       md5,
	}}
	var changed []struct {
		DataID string `json:"dataId"`
		Md5    string `json:"md5"`
	}
	// 长轮询的服务端挂起可达 30s+：请求超时须大于挂起时长。
	hc := &http.Client{Timeout: c.cfg.HTTPTimeout + ListenGrace}
	if err := c.doWith(hc, ctx, http.MethodPost, "/ccapi/listen", body, &changed); err != nil {
		return nil, md5, err
	}
	if len(changed) == 0 {
		return nil, md5, nil
	}
	// 有变更：拉取最新内容。配置被删除（B0540）时回调空串并清零指纹，等待重现。
	var out struct {
		Content string `json:"content"`
		Md5     string `json:"md5"`
	}
	err := c.do(ctx, http.MethodGet,
		fmt.Sprintf("/ccapi/config?dataId=%s&group=%s&namespace=%s",
			urlQuery(dataID), urlQuery(group), urlQuery(c.cfg.Namespace)), nil, &out)
	switch {
	case err == nil:
		return &out.Content, out.Md5, nil
	case isConfigMissing(err):
		empty := ""
		return &empty, "", nil
	default:
		return nil, md5, err
	}
}

// ---- HTTP 底座 ----

// envelope 是服务端统一响应包。
type envelope struct {
	Code    string          `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

// APIError 是服务端返回的非 00000 业务码。
type APIError struct {
	Code    string
	Message string
}

func (e *APIError) Error() string { return fmt.Sprintf("[%s] %s", e.Code, e.Message) }

// isInstanceMissing 判断是否为"实例不存在"（B0543）→ 触发自动重注册。
func isInstanceMissing(err error) bool {
	return bizCode(err) == "B0543"
}

// isConfigMissing 判断是否为"配置不存在"（B0540）→ 监听侧视为配置被删除。
func isConfigMissing(err error) bool {
	return bizCode(err) == "B0540"
}

func bizCode(err error) string {
	if api, ok := err.(*APIError); ok {
		return api.Code
	}
	return ""
}

func (c *Client) do(ctx context.Context, method, path string, body any, out any) error {
	return c.doWith(c.hc, ctx, method, path, body, out)
}

func (c *Client) doWith(hc *http.Client, ctx context.Context, method, path string, body any, out any) error {
	var rd io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("ccclient: 序列化请求失败: %w", err)
		}
		rd = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.cfg.ServerURL+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if c.cfg.Token != "" {
		req.Header.Set("X-CC-Token", c.cfg.Token)
	}
	res, err := hc.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()

	var env envelope
	raw, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil {
		return fmt.Errorf("ccclient: 读取响应失败: %w", err)
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return fmt.Errorf("ccclient: 解析响应失败（HTTP %d）: %w", res.StatusCode, err)
	}
	if env.Code != "00000" {
		return &APIError{Code: env.Code, Message: env.Message}
	}
	if out != nil && len(env.Data) > 0 && string(env.Data) != "null" {
		if err := json.Unmarshal(env.Data, out); err != nil {
			return fmt.Errorf("ccclient: 解析响应数据失败: %w", err)
		}
	}
	return nil
}

// detectLocalIP 探测本机出口 IP（UDP connect 不实际发包）。
func detectLocalIP() (string, error) {
	conn, err := net.Dial("udp", "8.8.8.8:80")
	if err != nil {
		return "", err
	}
	defer conn.Close()
	addr, ok := conn.LocalAddr().(*net.UDPAddr)
	if !ok {
		return "", fmt.Errorf("ccclient: 非UDP本地地址")
	}
	return addr.IP.String(), nil
}

// urlQuery 转义 query 值。
func urlQuery(s string) string { return url.QueryEscape(s) }

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// sleep 等待 d 或 ctx 结束；返回 false 表示 ctx 已结束。
func sleep(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}
