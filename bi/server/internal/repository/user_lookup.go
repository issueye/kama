// 本文件是账号显示名的只读查询：大屏/模板/组合列表要显示归属人，但 BI 的账号表
// 已由框架 RBAC 接管（adminserver/model/entity.SysUser），因此这里只保留一个
// 极窄的查询能力，供 service.OwnerNames 消费，不把框架的用户仓储拖进业务域。
package repository

import (
	"context"
	"strings"

	"gorm.io/gorm"

	"kama/backend/pkg/adminserver/model/entity"
)

// UserLookup 只读账号显示名。
type UserLookup struct{ db *gorm.DB }

// NewUserLookup 由模块装配。
func NewUserLookup(db *gorm.DB) *UserLookup { return &UserLookup{db: db} }

// ListNicknames 批量取显示名（昵称为空时回落用户名），返回 map[userID]name，未命中的 key 不入 map。
// Unscoped 是刻意的：归属人账号后来被停用时，列表仍要显示得出名字而不是留空。
func (r *UserLookup) ListNicknames(ctx context.Context, uids []uint) (map[uint]string, error) {
	out := make(map[uint]string, len(uids))
	if len(uids) == 0 {
		return out, nil
	}

	var rows []entity.SysUser
	if err := r.db.WithContext(ctx).Unscoped().
		Select("id", "username", "nickname").
		Where("id IN ?", uids).
		Find(&rows).Error; err != nil {
		return nil, wrap(err)
	}
	for _, u := range rows {
		name := strings.TrimSpace(u.Nickname)
		if name == "" {
			name = u.Username
		}
		out[u.ID] = name
	}
	return out, nil
}
