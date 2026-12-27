package setting

import (
	"context"
	"fmt"
	"strings"

	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/service"
)

// Service 全站系统设置与动态参数维护服务
type Service struct {
	repo         *Repository
	featManager  *feature.Manager
	audit        service.AuditLogger
	defaultTitle string
}

func NewService(repo *Repository, featManager *feature.Manager, audit service.AuditLogger, defaultTitle string) *Service {
	if defaultTitle == "" {
		defaultTitle = "AdminServer"
	}
	return &Service{
		repo:         repo,
		featManager:  featManager,
		audit:        audit,
		defaultTitle: defaultTitle,
	}
}

// SettingResp 是 GET/PUT /api/settings 的统一响应体
type SettingResp struct {
	List        []entity.SysSetting `json:"list"`
	Map         map[string]string   `json:"map"`
	SiteName    string              `json:"siteName"`
	BaseURL     string              `json:"baseUrl"`
	Description string              `json:"description"`
	Contact     string              `json:"contact"`
	DocURL      string              `json:"docUrl"`
}

// isReservedSettingKey 判定保留键：license.* 承载授权原文与验签公钥（信任根），
// 禁止经通用设置接口读写，只能走授权管理专用端点（权限码+验签+审计）。
// 注意只收口本 service（HTTP 面）；仓储层不滤，授权服务自身的读写不受影响。
func isReservedSettingKey(key string) bool {
	return strings.HasPrefix(strings.TrimSpace(key), "license.")
}

// Get 读取系统全局配置与特性列表
func (s *Service) Get(ctx context.Context, category string) (*SettingResp, error) {
	list, err := s.repo.GetAll(ctx, category)
	if err != nil {
		return nil, service.Unexpected(err)
	}

	filtered := make([]entity.SysSetting, 0, len(list))
	settingMap := make(map[string]string, len(list))
	for _, item := range list {
		if isReservedSettingKey(item.Key) {
			continue
		}
		filtered = append(filtered, item)
		settingMap[item.Key] = item.Value
	}
	list = filtered

	// 查 site 信息
	siteName := s.featManager.GetString(feature.KeySiteName, s.defaultTitle)
	if siteName == "" {
		siteName = s.defaultTitle
	}

	return &SettingResp{
		List:        list,
		Map:         settingMap,
		SiteName:    siteName,
		BaseURL:     s.featManager.GetString(feature.KeySiteBaseURL, ""),
		Description: s.featManager.GetString(feature.KeySiteDescription, ""),
		Contact:     s.featManager.GetString(feature.KeySiteContact, ""),
		DocURL:      s.featManager.GetString(feature.KeySiteDocURL, ""),
	}, nil
}

// Features 读取当前已开启的特性字典（供 GET /api/features 使用）
func (s *Service) Features(ctx context.Context) map[string]bool {
	if s.featManager != nil {
		return s.featManager.Features()
	}
	return make(map[string]bool)
}

// Update 更新系统全局配置与动态参数
func (s *Service) Update(ctx context.Context, rawMap map[string]any, operator, ip string) (*SettingResp, error) {
	if len(rawMap) == 0 {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}

	kvs := make(map[string]string)

	for k, v := range rawMap {
		switch k {
		case "siteName":
			val := strings.TrimSpace(fmt.Sprint(v))
			if len([]rune(val)) > 64 {
				return nil, service.ParamErr(service.FieldError{Field: "siteName", Message: "站点名称不能超过 64 个字符"})
			}
			kvs[feature.KeySiteName] = val
		case "baseUrl":
			val := strings.TrimSpace(fmt.Sprint(v))
			if val != "" && !strings.HasPrefix(val, "http://") && !strings.HasPrefix(val, "https://") {
				return nil, service.ParamErr(service.FieldError{Field: "baseUrl", Message: "对外地址必须以 http:// 或 https:// 开头"})
			}
			kvs[feature.KeySiteBaseURL] = val
		case "description":
			kvs[feature.KeySiteDescription] = strings.TrimSpace(fmt.Sprint(v))
		case "contact":
			kvs[feature.KeySiteContact] = strings.TrimSpace(fmt.Sprint(v))
		case "docUrl":
			kvs[feature.KeySiteDocURL] = strings.TrimSpace(fmt.Sprint(v))
		case "settings":
			if subMap, ok := v.(map[string]any); ok {
				for sk, sv := range subMap {
					kvs[sk] = fmt.Sprint(sv)
				}
			}
		case "items", "list":
			if list, ok := v.([]any); ok {
				for _, elem := range list {
					if itemMap, ok := elem.(map[string]any); ok {
						if ik, ok := itemMap["key"].(string); ok {
							kvs[ik] = fmt.Sprint(itemMap["value"])
						}
					}
				}
			}
		default:
			// 直接作为配置参数键值传入（如 "feature.audit_enabled": true）
			kvs[k] = fmt.Sprint(v)
		}
	}

	for key := range kvs {
		if isReservedSettingKey(key) {
			return nil, service.ParamErr(service.FieldError{Field: key, Message: "授权相关设置请通过授权管理接口修改"})
		}
	}

	if err := s.featManager.BatchSet(ctx, kvs); err != nil {
		return nil, service.Unexpected(err)
	}

	service.AuditLog(ctx, s.audit, operator, service.ActSettingUpdate, "更新全站基础配置与特性参数", ip)

	return s.Get(ctx, "")
}
