package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"bi/internal/config"
	"kama/backend/pkg/errcode"
)

type MapService struct {
	cfg      *config.Config
	settings SettingStore
}

func NewMapService(cfg *config.Config, settings SettingStore) *MapService {
	return &MapService{cfg: cfg, settings: settings}
}

type TiandituConfigResp struct {
	DefaultToken string            `json:"defaultToken"`
	TileURLs     map[string]string `json:"tileUrls"`
	Subdomains   []string          `json:"subdomains"`
}

type TiandituVerifyResp struct {
	Valid     bool   `json:"valid"`
	ElapsedMs int64  `json:"elapsedMs"`
	Message   string `json:"message"`
}

func (s *MapService) GetTiandituConfig(ctx context.Context) (*TiandituConfigResp, error) {
	token := ""
	if s.settings != nil {
		if setting, err := s.settings.GetByKey(ctx, "map.tianditu.token"); err == nil && setting != nil && strings.TrimSpace(setting.Value) != "" {
			token = strings.TrimSpace(setting.Value)
		}
	}
	if token == "" && s.cfg != nil {
		token = strings.TrimSpace(s.cfg.Map.TiandituToken)
	}
	if token == "" {
		token = "8a1e2f759600e236a2222272e023b477"
	}
	return &TiandituConfigResp{
		DefaultToken: token,
		TileURLs: map[string]string{
			"vec": "https://t{s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
			"cva": "https://t{s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
			"img": "https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
			"cia": "https://t{s}.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
			"ter": "https://t{s}.tianditu.gov.cn/ter_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ter&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
			"cta": "https://t{s}.tianditu.gov.cn/cta_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cta&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
		},
		Subdomains: []string{"0", "1", "2", "3", "4", "5", "6", "7"},
	}, nil
}

func (s *MapService) VerifyTiandituToken(ctx context.Context, token string) (*TiandituVerifyResp, error) {
	token = strings.TrimSpace(token)
	if token == "" && s.settings != nil {
		if setting, err := s.settings.GetByKey(ctx, "map.tianditu.token"); err == nil && setting != nil && strings.TrimSpace(setting.Value) != "" {
			token = strings.TrimSpace(setting.Value)
		}
	}
	if token == "" && s.cfg != nil {
		token = strings.TrimSpace(s.cfg.Map.TiandituToken)
	}
	if token == "" {
		return &TiandituVerifyResp{Valid: false, Message: "天地图 Token 不能为空"}, nil
	}

	testURL := fmt.Sprintf("https://t0.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX=1&TILEROW=0&TILECOL=0&tk=%s", token)

	client := &http.Client{Timeout: 5 * time.Second}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, testURL, nil)
	if err != nil {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("创建探活请求失败: "+err.Error()))
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")

	t0 := time.Now()
	resp, err := client.Do(req)
	elapsed := time.Since(t0).Milliseconds()
	if err != nil {
		return &TiandituVerifyResp{
			Valid:     false,
			ElapsedMs: elapsed,
			Message:   "网络请求超时或连接失败: " + err.Error(),
		}, nil
	}
	defer func() { _ = resp.Body.Close() }()

	bodyBytes := make([]byte, 1024)
	n, _ := resp.Body.Read(bodyBytes)
	bodySample := string(bodyBytes[:n])

	// 检查是否为有效瓦片图片（Content-Type 为 image/* 或包含 PNG/JPEG 魔数）
	contentType := strings.ToLower(resp.Header.Get("Content-Type"))
	isImage := strings.HasPrefix(contentType, "image/") ||
		(n >= 4 && (bodyBytes[0] == 0x89 && bodyBytes[1] == 0x50 && bodyBytes[2] == 0x4E && bodyBytes[3] == 0x47)) ||
		(n >= 2 && (bodyBytes[0] == 0xFF && bodyBytes[1] == 0xD8))

	if resp.StatusCode == http.StatusOK && isImage {
		return &TiandituVerifyResp{
			Valid:     true,
			ElapsedMs: elapsed,
			Message:   "天地图服务连接正常，瓦片验证通过",
		}, nil
	}

	// 解析天地图 JSON 错误响应
	var errJson struct {
		Msg     string `json:"msg"`
		Resolve string `json:"resolve"`
		Code    any    `json:"code"`
	}
	if jsonErr := json.Unmarshal([]byte(bodySample), &errJson); jsonErr == nil && errJson.Msg != "" {
		detail := errJson.Msg
		if errJson.Resolve != "" {
			detail += "（" + errJson.Resolve + "）"
		}
		return &TiandituVerifyResp{
			Valid:     false,
			ElapsedMs: elapsed,
			Message:   fmt.Sprintf("天地图鉴权失败: %s，请确认申请的是「浏览器端」Key", detail),
		}, nil
	}

	return &TiandituVerifyResp{
		Valid:     false,
		ElapsedMs: elapsed,
		Message:   fmt.Sprintf("天地图响应非图片瓦片(HTTP %d)，可能 Key 无效或未生效", resp.StatusCode),
	}, nil
}

func (s *MapService) GetGeoJSON(_ context.Context, adcode string) (any, error) {
	adcode = strings.TrimSpace(adcode)
	if adcode == "" {
		adcode = "100000" // 默认全国
	}

	// 简易基础全国行政轮廓（或外链/内置标准轮廓）
	simpleChina := map[string]any{
		"type": "FeatureCollection",
		"features": []map[string]any{
			{
				"type": "Feature",
				"properties": map[string]any{
					"adcode": adcode,
					"name":   "中华人民共和国",
				},
				"geometry": map[string]any{
					"type": "MultiPolygon",
					"coordinates": [][][][]float64{
						{
							{
								{73.5, 39.0}, {80.0, 31.0}, {90.0, 27.5}, {100.0, 21.5},
								{110.0, 20.0}, {117.0, 23.5}, {122.0, 30.0}, {126.0, 40.0},
								{135.0, 48.5}, {120.0, 53.5}, {105.0, 42.0}, {90.0, 48.0},
								{80.0, 45.0}, {73.5, 39.0},
							},
						},
					},
				},
			},
		},
	}

	var parsed any
	raw, _ := json.Marshal(simpleChina)
	_ = json.Unmarshal(raw, &parsed)
	return parsed, nil
}
