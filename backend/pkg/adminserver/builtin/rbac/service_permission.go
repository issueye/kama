package rbac

import (
	"context"
	"errors"
	"strings"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
)

// PermissionNode 是菜单/授权树节点。Children 恒为非 nil 切片，序列化成 []。
type PermissionNode struct {
	ID          uint             `json:"id"`
	ParentID    uint             `json:"parentId"`
	ServiceID   uint             `json:"serviceId"`
	ServiceName string           `json:"serviceName"`
	Name        string           `json:"name"`
	Code        string           `json:"code"`
	Type        string           `json:"type"`
	Route       string           `json:"route"`
	Icon        string           `json:"icon"`
	Sort        int              `json:"sort"`
	Status      int              `json:"status"`
	Children    []PermissionNode `json:"children"`
}

// PermissionService 负责权限树输出与权限节点维护。
type PermissionService struct {
	permRepo *PermissionRepo
	cache    *PermCache
	scope    PermissionScope
	audit    service.AuditLogger
}

func NewPermissionService(permRepo *PermissionRepo, cache *PermCache, scope PermissionScope, audit service.AuditLogger) *PermissionService {
	return &PermissionService{permRepo: permRepo, cache: cache, scope: scope, audit: audit}
}

// PermissionTreeResp 对应 GET /api/permissions/tree 的 data。
type PermissionTreeResp struct {
	Tree []PermissionNode `json:"tree"`
}

// Tree 返回完整权限树（含 action）。serviceID=nil 表示全部，0 表示仅平台通用。
// 管理树不按启用状态过滤，停用服务的权限节点仍可维护。
func (s *PermissionService) Tree(ctx context.Context, serviceID *uint) (*PermissionTreeResp, error) {
	list, err := s.permRepo.ListAllByService(ctx, serviceID)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	names, err := permissionScopeNames(ctx, s.scope, list)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	return &PermissionTreeResp{Tree: buildPermissionNodes(list, names)}, nil
}

// SavePermissionReq 是新增 / 修改权限节点的请求体。
type SavePermissionReq struct {
	ParentID  uint   `json:"parentId"`
	ServiceID uint   `json:"serviceId"`
	Name      string `json:"name"`
	Code      string `json:"code"`
	Type      string `json:"type"`
	Route     string `json:"route"`
	Icon      string `json:"icon"`
	Sort      int    `json:"sort"`
	Status    *int   `json:"status"`
}

// Create 新增权限节点。
func (s *PermissionService) Create(ctx context.Context, req *SavePermissionReq, operator string) (*PermissionNode, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if fields := validatePermission(req); len(fields) > 0 {
		return nil, service.ParamErr(fields...)
	}
	code := strings.TrimSpace(req.Code)
	if err := s.assertUniqueCode(ctx, code, 0); err != nil {
		return nil, err
	}
	if err := s.assertParent(ctx, 0, req.ParentID); err != nil {
		return nil, err
	}
	if err := s.assertService(ctx, req.ServiceID); err != nil {
		return nil, err
	}

	row := &entity.SysPermission{
		ParentID:  req.ParentID,
		ServiceID: req.ServiceID,
		Name:      strings.TrimSpace(req.Name),
		Code:      code,
		Type:      req.Type,
		Route:     strings.TrimSpace(req.Route),
		Icon:      strings.TrimSpace(req.Icon),
		Sort:      req.Sort,
		Status:    statusOrDefault(req.Status),
	}
	if err := s.permRepo.Create(ctx, row); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, errcode.New(errcode.A0440, errcode.WithMsg("权限编码 "+code+" 已存在"))
		}
		return nil, service.Unexpected(err)
	}
	s.invalidateCache()
	service.AuditLog(ctx, s.audit, operator, service.ActPermissionCreate, "创建权限节点 "+code, "")
	return s.toNode(ctx, *row)
}

// Update 修改权限节点。父节点不可指向自身或后代。
func (s *PermissionService) Update(ctx context.Context, id uint, req *SavePermissionReq, operator string) (*PermissionNode, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if _, err := s.permRepo.FindByID(ctx, id); err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "权限节点", id); hit {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}
	if fields := validatePermission(req); len(fields) > 0 {
		return nil, service.ParamErr(fields...)
	}
	code := strings.TrimSpace(req.Code)
	if req.ParentID == id {
		return nil, service.ParamErr(service.FieldError{Field: "parentId", Message: "父节点不能是自己"})
	}
	if err := s.assertParent(ctx, id, req.ParentID); err != nil {
		return nil, err
	}
	if err := s.assertService(ctx, req.ServiceID); err != nil {
		return nil, err
	}
	if err := s.assertUniqueCode(ctx, code, id); err != nil {
		return nil, err
	}

	fields := map[string]any{
		"parent_id":  req.ParentID,
		"service_id": req.ServiceID,
		"name":       strings.TrimSpace(req.Name),
		"code":       code,
		"type":       req.Type,
		"route":      strings.TrimSpace(req.Route),
		"icon":       strings.TrimSpace(req.Icon),
		"sort":       req.Sort,
	}
	if req.Status != nil {
		fields["status"] = *req.Status
	}
	if err := s.permRepo.Update(ctx, id, fields); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, errcode.New(errcode.A0440, errcode.WithMsg("权限编码 "+code+" 已存在"))
		}
		return nil, service.Unexpected(err)
	}
	s.invalidateCache()
	service.AuditLog(ctx, s.audit, operator, service.ActPermissionUpdate, "更新权限节点 "+code, "")
	row, err := s.permRepo.FindByID(ctx, id)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	return s.toNode(ctx, *row)
}

// Delete 删除权限节点；存在子节点时拒绝，角色授权随事务级联清理。
func (s *PermissionService) Delete(ctx context.Context, id uint, operator string) error {
	row, err := s.permRepo.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "权限节点", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	children, err := s.permRepo.CountChildren(ctx, id)
	if err != nil {
		return service.Unexpected(err)
	}
	if children > 0 {
		return errcode.With(errcode.A0430, "该节点下仍有子权限节点，请先删除下级", nil)
	}
	if err := s.permRepo.Delete(ctx, id); err != nil {
		return service.Unexpected(err)
	}
	s.invalidateCache()
	service.AuditLog(ctx, s.audit, operator, service.ActPermissionDelete, "删除权限节点 "+row.Code, "")
	return nil
}

func (s *PermissionService) assertUniqueCode(ctx context.Context, code string, excludeID uint) error {
	count, err := s.permRepo.CountByCode(ctx, code, excludeID)
	if err != nil {
		return service.Unexpected(err)
	}
	if count > 0 {
		return errcode.New(errcode.A0440, errcode.WithMsg("权限编码 "+code+" 已存在"))
	}
	return nil
}

// assertService 校验归属服务。未注册扩展时拒绝非零 serviceId，避免通用宿主写入悬空归属。
func (s *PermissionService) assertService(ctx context.Context, serviceID uint) error {
	if serviceID == 0 {
		return nil
	}
	if s.scope == nil {
		return service.ParamErr(service.FieldError{Field: "serviceId", Message: "当前宿主未注册权限归属校验器"})
	}
	exists, err := s.scope.PermissionScopeExists(ctx, serviceID)
	if err != nil {
		return service.Unexpected(err)
	}
	if !exists {
		return service.ParamErr(service.FieldError{Field: "serviceId", Message: "业务服务不存在"})
	}
	return nil
}

// assertParent 校验父节点存在，并沿父链上溯阻止选择自身或后代。
func (s *PermissionService) assertParent(ctx context.Context, self, parentID uint) error {
	if parentID == 0 {
		return nil
	}
	parent, err := s.permRepo.FindByID(ctx, parentID)
	if err != nil {
		if _, hit := service.CheckNotFoundErr(err, "权限节点", parentID); hit {
			return service.ParamErr(service.FieldError{Field: "parentId", Message: "上级节点不存在"})
		}
		return service.Unexpected(err)
	}
	visited := 0
	for parent != nil && parent.ParentID != 0 {
		if parent.ID == self {
			return service.ParamErr(service.FieldError{Field: "parentId", Message: "上级节点不能选择自身或其后代"})
		}
		visited++
		if visited > maxTreeDepth {
			return service.ParamErr(service.FieldError{Field: "parentId", Message: "上级节点层级异常"})
		}
		parent, err = s.permRepo.FindByID(ctx, parent.ParentID)
		if err != nil {
			return service.Unexpected(err)
		}
	}
	if parent != nil && parent.ID == self {
		return service.ParamErr(service.FieldError{Field: "parentId", Message: "上级节点不能选择自身或其后代"})
	}
	return nil
}

func (s *PermissionService) invalidateCache() {
	if s.cache != nil {
		s.cache.InvalidateAll()
	}
}

func (s *PermissionService) toNode(ctx context.Context, row entity.SysPermission) (*PermissionNode, error) {
	node := ToPermissionNode(row)
	if row.ServiceID != 0 && s.scope != nil {
		name, err := s.scope.PermissionScopeName(ctx, row.ServiceID)
		if err != nil {
			return nil, service.Unexpected(err)
		}
		node.ServiceName = name
	}
	return &node, nil
}

func validatePermission(req *SavePermissionReq) []service.FieldError {
	var fields []service.FieldError
	name := strings.TrimSpace(req.Name)
	if name == "" {
		fields = append(fields, service.FieldError{Field: "name", Message: "名称不能为空"})
	} else if len([]rune(name)) > 64 {
		fields = append(fields, service.FieldError{Field: "name", Message: "名称长度不能超过 64"})
	}
	code := strings.TrimSpace(req.Code)
	if code == "" {
		fields = append(fields, service.FieldError{Field: "code", Message: "编码不能为空"})
	} else if len([]rune(code)) > 128 {
		fields = append(fields, service.FieldError{Field: "code", Message: "编码长度不能超过 128"})
	}
	switch req.Type {
	case entity.PermTypeCatalog, entity.PermTypeMenu, entity.PermTypeAction:
	default:
		fields = append(fields, service.FieldError{Field: "type", Message: "type 仅接受 catalog / menu / action"})
	}
	route := strings.TrimSpace(req.Route)
	if req.Type == entity.PermTypeMenu && route == "" {
		fields = append(fields, service.FieldError{Field: "route", Message: "菜单节点必须填写路由"})
	}
	if len([]rune(route)) > 128 {
		fields = append(fields, service.FieldError{Field: "route", Message: "路由长度不能超过 128"})
	}
	if len([]rune(strings.TrimSpace(req.Icon))) > 64 {
		fields = append(fields, service.FieldError{Field: "icon", Message: "图标长度不能超过 64"})
	}
	if req.Status != nil && *req.Status != entity.StatusEnabled && *req.Status != entity.StatusDisabled {
		fields = append(fields, service.FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	return fields
}

func statusOrDefault(status *int) int {
	if status == nil {
		return entity.StatusEnabled
	}
	return *status
}

func buildPermissionNodes(list []entity.SysPermission, serviceNames map[uint]string) []PermissionNode {
	tree := BuildPermissionTree(list)
	return mapPermissionTree(tree, serviceNames)
}

func mapPermissionTree(tree []PermissionTreeNode, serviceNames map[uint]string) []PermissionNode {
	out := make([]PermissionNode, 0, len(tree))
	for _, branch := range tree {
		node := ToPermissionNode(branch.Permission)
		node.ServiceName = serviceNames[branch.Permission.ServiceID]
		node.Children = mapPermissionTree(branch.Children, serviceNames)
		out = append(out, node)
	}
	return out
}

// BuildPermissionNodes 组装不带归属名称的树，供普通菜单输出使用。
func BuildPermissionNodes(list []entity.SysPermission) []PermissionNode {
	return buildPermissionNodes(list, nil)
}

func ToPermissionNode(p entity.SysPermission) PermissionNode {
	return PermissionNode{
		ID: p.ID, ParentID: p.ParentID, ServiceID: p.ServiceID,
		Name: p.Name, Code: p.Code, Type: p.Type,
		Route: p.Route, Icon: p.Icon, Sort: p.Sort, Status: p.Status,
		Children: []PermissionNode{},
	}
}
