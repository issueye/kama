package rbac

import (
	"context"

	"kama/backend/pkg/adminserver/model/entity"
)

// filterPermissionsByScope 返回普通用户当前可见的权限节点。平台通用节点始终保留；
// 未注册 PermissionScope 时，非零归属节点一律不可见，保持通用宿主安全。
func filterPermissionsByScope(ctx context.Context, scope PermissionScope, list []entity.SysPermission) ([]entity.SysPermission, error) {
	out := make([]entity.SysPermission, 0, len(list))
	if scope == nil {
		for _, permission := range list {
			if permission.ServiceID == 0 {
				out = append(out, permission)
			}
		}
		return out, nil
	}

	existsByID := make(map[uint]bool)
	enabledByID := make(map[uint]bool)
	checked := make(map[uint]bool)
	for _, permission := range list {
		if permission.ServiceID == 0 {
			out = append(out, permission)
			continue
		}
		serviceID := permission.ServiceID
		if !checked[serviceID] {
			exists, err := scope.PermissionScopeExists(ctx, serviceID)
			if err != nil {
				return nil, err
			}
			enabled := false
			if exists {
				enabled, err = scope.PermissionScopeEnabled(ctx, serviceID)
				if err != nil {
					return nil, err
				}
			}
			existsByID[serviceID] = exists
			enabledByID[serviceID] = enabled
			checked[serviceID] = true
		}
		if existsByID[serviceID] && enabledByID[serviceID] {
			out = append(out, permission)
		}
	}
	return out, nil
}

func permissionScopeNames(ctx context.Context, scope PermissionScope, list []entity.SysPermission) (map[uint]string, error) {
	names := make(map[uint]string)
	if scope == nil {
		return names, nil
	}
	loaded := make(map[uint]struct{})
	for _, permission := range list {
		serviceID := permission.ServiceID
		if serviceID == 0 {
			continue
		}
		if _, ok := loaded[serviceID]; ok {
			continue
		}
		name, err := scope.PermissionScopeName(ctx, serviceID)
		if err != nil {
			return nil, err
		}
		names[serviceID] = name
		loaded[serviceID] = struct{}{}
	}
	return names, nil
}
