// 本文件提供演示数据的归属人解析：演示大屏/模板/数据源要写入 ownerId/creatorId，
// 而账号表已由框架 RBAC 接管（超管由初始化向导创建，其自增 ID 不保证为 1），
// 因此按用户名解析，取不到时回落 0（外键约束不存在，仅影响"归属人"显示）。
package migrator

import (
	"gorm.io/gorm"

	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// demoOwnerUsername 是种子数据的默认归属账号（由 platform 模块的权限/账号种子创建）。
const demoOwnerUsername = "admin"

// demoOwnerID 返回演示数据归属人 ID；账号不存在时返回 0。
func demoOwnerID(db *gorm.DB) uint {
	var user adminentity.SysUser
	if err := db.Unscoped().Select("id").Where("username = ?", demoOwnerUsername).First(&user).Error; err != nil {
		return 0
	}
	return user.ID
}
