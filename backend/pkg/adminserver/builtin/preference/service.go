package preference

import (
	"context"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/service"
)

// Service 用户个人偏好业务服务
type Service struct {
	prefs *Repository
}

func NewService(prefs *Repository) *Service {
	return &Service{prefs: prefs}
}

// PreferenceResp 是 GET/PUT /api/preferences 的响应数据
type PreferenceResp struct {
	Palette      string `json:"palette"`
	Radius       string `json:"radius"`
	Font         string `json:"font"`
	Mode         string `json:"mode"`
	Brand        string `json:"brand"`
	Auto         string `json:"auto"`
	HeaderHeight int    `json:"headerHeight"`
	HeaderLayout string `json:"headerLayout"`
}

// PreferenceReq 是 PUT /api/preferences 的请求体
type PreferenceReq struct {
	Palette      string  `json:"palette"`
	Radius       string  `json:"radius"`
	Font         string  `json:"font"`
	Mode         string  `json:"mode"`
	Brand        string  `json:"brand"`
	Auto         string  `json:"auto"`
	HeaderHeight *int    `json:"headerHeight"`
	HeaderLayout *string `json:"headerLayout"`
}

var preferenceEnum = map[string]map[string]bool{
	"palette":      {"": true, "default": true, "violet": true, "teal": true, "rose": true, "amber": true, "cyan": true},
	"radius":       {"": true, "none": true, "subtle": true, "medium": true, "large": true},
	"font":         {"": true, "sans": true, "serif": true},
	"mode":         {"": true, "light": true, "dark": true, "eye": true},
	"brand":        {"": true, "blue": true, "orange": true, "pink": true},
	"auto":         {"": true, "true": true, "false": true},
	"headerLayout": {"segmented": true, "continuous": true},
}

func (req *PreferenceReq) validate() *service.FieldError {
	check := func(field, value string) *service.FieldError {
		if !preferenceEnum[field][value] {
			return &service.FieldError{Field: field, Message: "非法取值: " + value}
		}
		return nil
	}
	if err := check("palette", req.Palette); err != nil {
		return err
	}
	if err := check("radius", req.Radius); err != nil {
		return err
	}
	if err := check("font", req.Font); err != nil {
		return err
	}
	if err := check("mode", req.Mode); err != nil {
		return err
	}
	if err := check("brand", req.Brand); err != nil {
		return err
	}
	if err := check("auto", req.Auto); err != nil {
		return err
	}
	if req.HeaderLayout != nil && *req.HeaderLayout != "" {
		if err := check("headerLayout", *req.HeaderLayout); err != nil {
			return err
		}
	}
	if req.HeaderHeight != nil {
		if *req.HeaderHeight < 40 || *req.HeaderHeight > 80 {
			return &service.FieldError{Field: "headerHeight", Message: "顶栏高度须在 40~80 之间"}
		}
	}
	return nil
}

// Get 获取指定用户的外观偏好
func (s *Service) Get(ctx context.Context, uid uint) (*PreferenceResp, error) {
	p, err := s.prefs.FindByUserID(ctx, uid)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	return toPreferenceResp(p), nil
}

// Update 更新指定用户的外观偏好
func (s *Service) Update(ctx context.Context, uid uint, req *PreferenceReq) (*PreferenceResp, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if err := req.validate(); err != nil {
		return nil, service.ParamErr(*err)
	}
	hHeight := 56
	if req.HeaderHeight != nil {
		hHeight = *req.HeaderHeight
	}
	hLayout := "segmented"
	if req.HeaderLayout != nil && *req.HeaderLayout != "" {
		hLayout = *req.HeaderLayout
	}
	entityPref := &entity.SysUserPreference{
		UserID:       uid,
		Palette:      req.Palette,
		Radius:       req.Radius,
		Font:         req.Font,
		Mode:         req.Mode,
		Brand:        req.Brand,
		Auto:         req.Auto,
		HeaderHeight: hHeight,
		HeaderLayout: hLayout,
	}
	if err := s.prefs.Upsert(ctx, entityPref); err != nil {
		return nil, service.Unexpected(err)
	}
	return toPreferenceResp(entityPref), nil
}

func toPreferenceResp(p *entity.SysUserPreference) *PreferenceResp {
	hHeight := p.HeaderHeight
	if hHeight == 0 {
		hHeight = 56
	}
	hLayout := p.HeaderLayout
	if hLayout == "" {
		hLayout = "segmented"
	}
	return &PreferenceResp{
		Palette:      p.Palette,
		Radius:       p.Radius,
		Font:         p.Font,
		Mode:         p.Mode,
		Brand:        p.Brand,
		Auto:         p.Auto,
		HeaderHeight: hHeight,
		HeaderLayout: hLayout,
	}
}
