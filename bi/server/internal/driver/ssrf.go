package driver

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"

	"bi/internal/bizcode"
	"kama/backend/pkg/errcode"
)

// SSRF 守卫（P1-4，风险 #5）：免登录投放上下文里，http 数据集与 script 的
// http.get/post 目标一律禁止非公网地址。校验发生在拨号层：先解析主机名、
// 逐个校验解析结果，再拨号到已校验的 IP 本身——避免「校验时公网、连接时
// 被 DNS 重绑定切到内网」的 TOCTOU。TLS 的 ServerName 仍由 Transport 按
// URL 主机名设置（拨号地址换成 IP 不影响证书校验名）。
//
// 边界：守卫客户端禁用环境代理（Proxy=nil），否则拨号目标变成代理、校验失效；
// 依赖出站代理访问公网 API 的部署，投放 http 取数将直连失败（登录态不受影响）。

// ssrfBlockedPrefixes 是 netip 内置判定未覆盖的非公网段：文档段、基准测试段、
// 保留段、CGNAT 与广播地址。私网、回环、链路本地、组播、
// 未指定地址由 netip 方法判定。
var ssrfBlockedPrefixes = []netip.Prefix{
	netip.MustParsePrefix("100.64.0.0/10"),   // CGNAT 共享地址段（netip.IsPrivate 不含）
	netip.MustParsePrefix("192.0.0.0/24"),    // IETF 特殊用途（不含 192.0.0.9/10 等极少数例外，一律拒）
	netip.MustParsePrefix("192.0.2.0/24"),    // TEST-NET-1 文档段
	netip.MustParsePrefix("198.51.100.0/24"), // TEST-NET-2
	netip.MustParsePrefix("203.0.113.0/24"),  // TEST-NET-3
	netip.MustParsePrefix("198.18.0.0/15"),   // 基准测试段
	netip.MustParsePrefix("240.0.0.0/4"),     // 保留段（含 255.255.255.255 广播）
	netip.MustParsePrefix("2001:db8::/32"),   // IPv6 文档段
	netip.MustParsePrefix("100::/64"),        // IPv6 丢弃段
}

// IsPublicIP 判定地址是否为可投放访问的公网地址。
func IsPublicIP(ip netip.Addr) bool {
	ip = ip.Unmap() // ::ffff:127.0.0.1 一类映射地址按 IPv4 本体判定
	if !ip.IsValid() || ip.IsUnspecified() || ip.IsLoopback() ||
		ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsMulticast() || ip.IsInterfaceLocalMulticast() {
		return false
	}
	for _, p := range ssrfBlockedPrefixes {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

// errSSRFBlocked 是投放目标越界的统一错误（B0544）。
func errSSRFBlocked(detail string) error {
	return errcode.New(bizcode.B0544, errcode.WithMsg("投放取数目标超出该屏引用范围: "+detail))
}

// ValidatePublicURL 做请求前的快速校验：协议限 http/https，主机名非空，
// IP 字面量与 localhost 类名称直接拒。域名解析后的校验在拨号层完成。
func ValidatePublicURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return errSSRFBlocked("目标 URL 不合法")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return errSSRFBlocked("仅允许 http/https 目标")
	}
	host := strings.TrimSpace(u.Hostname())
	if host == "" {
		return errSSRFBlocked("目标 URL 缺少主机名")
	}
	if isLocalHostname(host) {
		return errSSRFBlocked("禁止访问本机地址 " + host)
	}
	if ip, err := netip.ParseAddr(host); err == nil && !IsPublicIP(ip) {
		return errSSRFBlocked("禁止访问非公网地址 " + host)
	}
	return nil
}

func isLocalHostname(host string) bool {
	h := strings.ToLower(strings.TrimSuffix(host, "."))
	return h == "localhost" || strings.HasSuffix(h, ".localhost") || strings.HasSuffix(h, ".local")
}

// GuardedHTTPClient 返回 SSRF 守卫客户端：拨号前解析并校验全部解析结果
// （任一非公网即整单拒绝，防混合解析绕过），只拨已校验 IP；重定向最多 5 跳，
// sameOriginRedirect=true 时重定向限与首跳同源（http 数据集「限于声明 URL」）。
func GuardedHTTPClient(timeout time.Duration, sameOriginRedirect bool) *http.Client {
	dialer := &net.Dialer{Timeout: 5 * time.Second}
	transport := &http.Transport{
		Proxy: nil, // 禁代理：否则拨号目标是代理，地址校验失效
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			if isLocalHostname(host) {
				return nil, errSSRFBlocked("禁止访问本机地址 " + host)
			}
			if ip, err := netip.ParseAddr(host); err == nil {
				if !IsPublicIP(ip) {
					return nil, errSSRFBlocked("禁止访问非公网地址 " + host)
				}
				return dialer.DialContext(ctx, network, addr)
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			if len(ips) == 0 {
				return nil, fmt.Errorf("DNS 解析无结果: %s", host)
			}
			var lastErr error
			for _, ipa := range ips {
				ip, ok := netip.AddrFromSlice(ipa.IP)
				if !ok || !IsPublicIP(ip) {
					return nil, errSSRFBlocked(fmt.Sprintf("主机 %s 解析到非公网地址 %s", host, ipa.IP))
				}
			}
			for _, ipa := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ipa.IP.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			return nil, lastErr
		},
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: timeout,
		MaxIdleConns:          10,
		IdleConnTimeout:       30 * time.Second,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errSSRFBlocked("重定向超过 5 跳")
			}
			if err := ValidatePublicURL(req.URL.String()); err != nil {
				return err
			}
			if sameOriginRedirect && !sameOrigin(via[0].URL, req.URL) {
				return errSSRFBlocked("重定向目标超出声明 URL 同源范围")
			}
			return nil
		},
	}
}

func sameOrigin(a, b *url.URL) bool {
	return strings.EqualFold(a.Scheme, b.Scheme) &&
		strings.EqualFold(a.Hostname(), b.Hostname()) &&
		effectivePort(a) == effectivePort(b)
}

func effectivePort(u *url.URL) string {
	if p := u.Port(); p != "" {
		return p
	}
	if u.Scheme == "https" {
		return "443"
	}
	return "80"
}
