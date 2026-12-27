// 本文件是 BI 自有权限节点、平台菜单与演示账号的种子。
//
// 分工（迁移后）：框架内置 rbac 模块负责 dashboard 与 system 目录下的
// 用户/角色/权限/审计/设置菜单及其角色授权；本文件只写 BI 自有的节点——
// bi:* 业务域、system:dept、system:dict、system:platform——并把演示账号
// 绑定到框架内置角色（admin / operator / viewer）。
//
// 幂等基线（DOC-02 B07 验收）：重复启动不重复插入、不报错，按 username / code 判存在。
// 唯一索引 uk_user_username / uk_role_code / uk_perm_code 都不随软删释放（DOC-02 §3.3），
// 所以存在性检查一律 Unscoped：只看未删除行会让重启时 INSERT 撞索引、把启动直接拖挂。
package migrator

import (
	"fmt"
	"strings"

	"gorm.io/gorm"

	adminentity "kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/hashx"
	"kama/backend/pkg/logx"
)

// permSpec 是一条权限编码定义，顺序即写入顺序：父必须先于子，子节点靠 code 找父 ID。
type permSpec struct {
	code   string
	name   string
	typ    string
	route  string
	icon   string
	sort   int
	parent string
}

// userSpec 是联调账号（DOC-04 §7）。
type userSpec struct {
	username string
	password string
	nickname string
	email    string
	phone    string
	roleCode string
}

// permissionSpecs 是 BI 自有权限节点，与 DOC-04 §1.4 权限编码总表的「BI 域」段落逐条对应。
// 改这张表必须先改文档（§1.4 是唯一事实源）。
var permissionSpecs = []permSpec{
	{code: "bi", name: "大屏管理", typ: adminentity.PermTypeCatalog, route: "/bi", icon: "dashboard", sort: 10},
	{code: "bi:datasource", name: "数据源管理", typ: adminentity.PermTypeMenu, route: "/bi/datasource", icon: "database", sort: 10, parent: "bi"},
	{code: "bi:datasource:list", name: "查询数据源", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:datasource"},
	{code: "bi:datasource:create", name: "新增数据源", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:datasource"},
	{code: "bi:datasource:update", name: "修改数据源", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:datasource"},
	{code: "bi:datasource:delete", name: "删除数据源", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:datasource"},
	{code: "bi:datasource:status", name: "启停数据源", typ: adminentity.PermTypeAction, sort: 5, parent: "bi:datasource"},
	{code: "bi:datasource:test", name: "测试连接", typ: adminentity.PermTypeAction, sort: 6, parent: "bi:datasource"},
	{code: "bi:datasource:table", name: "查看库表", typ: adminentity.PermTypeAction, sort: 7, parent: "bi:datasource"},
	{code: "bi:dataset", name: "数据集管理", typ: adminentity.PermTypeMenu, route: "/bi/dataset", icon: "table", sort: 20, parent: "bi"},
	{code: "bi:dataset:list", name: "查询数据集", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:dataset"},
	{code: "bi:dataset:create", name: "新增数据集", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:dataset"},
	{code: "bi:dataset:update", name: "修改数据集", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:dataset"},
	{code: "bi:dataset:delete", name: "删除数据集", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:dataset"},
	{code: "bi:dataset:preview", name: "预览数据", typ: adminentity.PermTypeAction, sort: 5, parent: "bi:dataset"},
	{code: "bi:dataset:query", name: "组件取数", typ: adminentity.PermTypeAction, sort: 6, parent: "bi:dataset"},
	{code: "bi:screen", name: "大屏列表", typ: adminentity.PermTypeMenu, route: "/bi/screen", icon: "screen", sort: 30, parent: "bi"},
	{code: "bi:screen:list", name: "查询大屏", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:screen"},
	{code: "bi:screen:view", name: "查看大屏", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:screen"},
	{code: "bi:screen:create", name: "新建大屏", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:screen"},
	{code: "bi:screen:update", name: "修改大屏", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:screen"},
	{code: "bi:screen:delete", name: "删除大屏", typ: adminentity.PermTypeAction, sort: 5, parent: "bi:screen"},
	{code: "bi:screen:copy", name: "复制大屏", typ: adminentity.PermTypeAction, sort: 6, parent: "bi:screen"},
	{code: "bi:screen:publish", name: "发布下线", typ: adminentity.PermTypeAction, sort: 7, parent: "bi:screen"},
	{code: "bi:screen:design", name: "设计器编辑", typ: adminentity.PermTypeAction, sort: 8, parent: "bi:screen"},
	{code: "bi:template", name: "模板管理", typ: adminentity.PermTypeMenu, route: "/bi/template", icon: "template", sort: 40, parent: "bi"},
	{code: "bi:template:list", name: "查询模板", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:template"},
	{code: "bi:template:view", name: "查看模板", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:template"},
	{code: "bi:template:create", name: "新增模板", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:template"},
	{code: "bi:template:update", name: "修改模板", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:template"},
	{code: "bi:template:delete", name: "删除模板", typ: adminentity.PermTypeAction, sort: 5, parent: "bi:template"},
	{code: "bi:template:use", name: "使用模板建屏", typ: adminentity.PermTypeAction, sort: 6, parent: "bi:template"},
	{code: "bi:composite", name: "组合管理", typ: adminentity.PermTypeMenu, route: "/bi/composite", icon: "layers", sort: 50, parent: "bi"},
	{code: "bi:composite:list", name: "查询组合", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:composite"},
	{code: "bi:composite:view", name: "查看组合", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:composite"},
	{code: "bi:composite:create", name: "新增组合", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:composite"},
	{code: "bi:composite:update", name: "修改组合", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:composite"},
	{code: "bi:composite:delete", name: "删除组合", typ: adminentity.PermTypeAction, sort: 5, parent: "bi:composite"},
	{code: "bi:composite:use", name: "使用组合", typ: adminentity.PermTypeAction, sort: 6, parent: "bi:composite"},
	{code: "bi:asset", name: "资源管理", typ: adminentity.PermTypeMenu, route: "/bi/asset", icon: "image", sort: 60, parent: "bi"},
	{code: "bi:asset:list", name: "查询资源", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:asset"},
	{code: "bi:asset:create", name: "上传资源", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:asset"},
	{code: "bi:asset:update", name: "重命名资源", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:asset"},
	{code: "bi:asset:delete", name: "删除资源", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:asset"},
	{code: "bi:announce", name: "公告管理", typ: adminentity.PermTypeMenu, route: "/bi/announce", icon: "horn", sort: 70, parent: "bi"},
	{code: "bi:announce:list", name: "查询公告", typ: adminentity.PermTypeAction, sort: 1, parent: "bi:announce"},
	{code: "bi:announce:create", name: "新建公告", typ: adminentity.PermTypeAction, sort: 2, parent: "bi:announce"},
	{code: "bi:announce:update", name: "修改公告", typ: adminentity.PermTypeAction, sort: 3, parent: "bi:announce"},
	{code: "bi:announce:delete", name: "删除公告", typ: adminentity.PermTypeAction, sort: 4, parent: "bi:announce"},

	// 系统管理下属于 BI 的节点（system 目录与其余子节点由框架种子写入）。
	{code: "system:dept", name: "部门管理", typ: adminentity.PermTypeMenu, route: "/system/dept", icon: "users", sort: 15, parent: "system"},
	{code: "system:dept:list", name: "查询部门", typ: adminentity.PermTypeAction, sort: 1, parent: "system:dept"},
	{code: "system:dept:create", name: "新增部门", typ: adminentity.PermTypeAction, sort: 2, parent: "system:dept"},
	{code: "system:dept:update", name: "修改部门", typ: adminentity.PermTypeAction, sort: 3, parent: "system:dept"},
	{code: "system:dept:delete", name: "删除部门", typ: adminentity.PermTypeAction, sort: 4, parent: "system:dept"},
	{code: "system:dict", name: "字典管理", typ: adminentity.PermTypeMenu, route: "/system/dict", icon: "list", sort: 35, parent: "system"},
	{code: "system:dict:list", name: "查询字典", typ: adminentity.PermTypeAction, sort: 1, parent: "system:dict"},
	{code: "system:dict:create", name: "新增字典", typ: adminentity.PermTypeAction, sort: 2, parent: "system:dict"},
	{code: "system:dict:update", name: "修改字典", typ: adminentity.PermTypeAction, sort: 3, parent: "system:dict"},
	{code: "system:dict:delete", name: "删除字典", typ: adminentity.PermTypeAction, sort: 4, parent: "system:dict"},
	// 平台设置：地图令牌、大屏默认参数与授权导入（框架的 system:setting 管站点信息与功能开关）。
	{code: "system:platform", name: "平台设置", typ: adminentity.PermTypeMenu, route: "/system/platform", icon: "param", sort: 45, parent: "system"},
	{code: "system:platform:list", name: "查看平台设置", typ: adminentity.PermTypeAction, sort: 1, parent: "system:platform"},
	{code: "system:platform:update", name: "授权管理", typ: adminentity.PermTypeAction, sort: 2, parent: "system:platform"},
}

// biPermCodes 是「数据开发」类角色的权限集合：bi 域全部节点（含目录与菜单，
// 否则前端菜单渲染不出来）。工作台入口由框架种子授权，这里不重复列。
func biPermCodes() []string {
	out := make([]string, 0, 48)
	for _, spec := range permissionSpecs {
		if spec.code == "bi" || strings.HasPrefix(spec.code, "bi:") {
			out = append(out, spec.code)
		}
	}
	return out
}

// viewerPermCodes 是只读访客的权限集合：DOC-04 §7 的 bi:screen:list / bi:screen:view，
// 外加两者赖以显示的 bi 目录与 bi:screen 菜单节点。
// 模板、组合与资源只给查看（list/view）：viewer 可预览复用，不可新建/修改/删除。
func viewerPermCodes() []string {
	return []string{"bi", "bi:screen", "bi:screen:list", "bi:screen:view",
		"bi:template", "bi:template:list", "bi:template:view",
		"bi:composite", "bi:composite:list", "bi:composite:view",
		"bi:asset", "bi:asset:list"}
}

// systemPermCodes 是运营/开发类角色在系统管理下额外需要的节点（部门与字典只读维护）。
// 只列本文件 permissionSpecs 里已声明的编码：引用未定义编码时 grantMissingPermissions 会显式报错、
// 把启动直接带崩（system:dict:data 是迁移前的旧节点，前端只用到 list/create/update/delete，已随之删除）。
func systemPermCodes() []string {
	return []string{"system:dept", "system:dept:list", "system:dict", "system:dict:list"}
}

// roleGrants 是「框架内置角色 → BI 权限编码」的补齐表。
// 框架的 SeedRbac 已把框架域节点授予 admin/operator/viewer，这里只补 BI 域的部分；
// 授权是纯追加的（grantMissingPermissions 不删除既有关联）。
var roleGrants = map[string][]string{
	adminentity.RoleAdmin:    append(allBiPermCodes(), systemPermCodes()...),
	adminentity.RoleOperator: append(biPermCodes(), "system:dept", "system:dept:list", "system:dict", "system:dict:list"),
	adminentity.RoleViewer:   viewerPermCodes(),
}

// allBiPermCodes 是本文件声明的全部编码。
func allBiPermCodes() []string {
	out := make([]string, 0, len(permissionSpecs))
	for _, spec := range permissionSpecs {
		out = append(out, spec.code)
	}
	return out
}

var userSpecs = []userSpec{
	{username: "admin", password: "Admin@123", nickname: "超级管理员", email: "admin@bi.local", phone: "13800000000", roleCode: adminentity.RoleAdmin},
	{username: "dev", password: "Dev@123", nickname: "数据开发", email: "dev@bi.local", roleCode: adminentity.RoleOperator},
	{username: "viewer", password: "Viewer@123", nickname: "只读访客", email: "viewer@bi.local", roleCode: adminentity.RoleViewer},
}

// SeedBusinessRbac 由 platform 模块的 Seeds 调用（框架内置 rbac 种子此时已执行完毕）。
// seedDemoUsers 默认关：演示账号（公开默认口令）仅显式开启时播种；
// 存量库里已播种的账号不会被自动删除，只在仍为默认口令时启动告警。
func SeedBusinessRbac(db *gorm.DB, seedDemoUsers bool) error {
	permIDs, created, err := seedPermissions(db)
	if err != nil {
		return err
	}
	roleIDs, err := seedRoleGrants(db, permIDs, created)
	if err != nil {
		return err
	}
	if seedDemoUsers {
		if err := seedUsers(db, roleIDs); err != nil {
			return err
		}
	}
	warnDefaultPasswordAccounts(db)
	return nil
}

// warnDefaultPasswordAccounts 对仍使用公开默认口令的演示账号打启动告警（不记口令本身）。
func warnDefaultPasswordAccounts(db *gorm.DB) {
	for _, spec := range userSpecs {
		var user adminentity.SysUser
		if err := db.Where("username = ?", spec.username).First(&user).Error; err != nil {
			continue
		}
		if hashx.Match(user.Password, spec.password) == nil {
			logx.L().Warn("演示账号仍为公开默认口令，请立即改密或禁用", "username", spec.username)
		}
	}
}

// seedPermissions 写入 BI 自有权限节点，返回 code → id 映射与本次新建的 code 集合。
// 新建集合供角色授权区分「新权限待授」与「人工回收不可复活」。
func seedPermissions(db *gorm.DB) (map[string]uint, map[string]bool, error) {
	existing, err := loadPermissionIDs(db)
	if err != nil {
		return nil, nil, err
	}
	created := make(map[string]bool)

	// 按声明顺序写入，保证写子节点时父节点 ID 已可知。
	for _, spec := range permissionSpecs {
		if _, ok := existing[spec.code]; ok {
			continue
		}
		parentID := existing[spec.parent] // 父节点（框架或本文件）已存在；缺省即 0（根）

		row := adminentity.SysPermission{
			ParentID: parentID,
			Name:     spec.name,
			Code:     spec.code,
			Type:     spec.typ,
			Route:    spec.route,
			Icon:     spec.icon,
			Sort:     spec.sort,
			// status 列带 gorm default:1，零值会被库默认值改掉，必须显式给启用态。
			Status: adminentity.StatusEnabled,
		}
		if err := db.Create(&row).Error; err != nil {
			return nil, nil, fmt.Errorf("写入权限 %s 失败: %w", spec.code, err)
		}
		existing[spec.code] = row.ID
		created[spec.code] = true
	}
	return existing, created, nil
}

// loadPermissionIDs 读全部 code → id。Unscoped 是为了把软删残留也算进来：
// uk_perm_code 不释放，残留行会让同 code 的重新写入直接报唯一键冲突。
func loadPermissionIDs(db *gorm.DB) (map[string]uint, error) {
	type row struct {
		ID   uint
		Code string
	}
	var rows []row
	if err := db.Unscoped().Model(&adminentity.SysPermission{}).Select("id, code").Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("读取权限清单失败: %w", err)
	}
	out := make(map[string]uint, len(rows))
	for _, r := range rows {
		out[r.Code] = r.ID
	}
	return out, nil
}

// seedRoleGrants 找到框架内置角色并授予 BI 权限，返回 code → id 映射。
// 授权口径：角色尚无任何 BI 授权（新装）时全量授予；存量角色只补本次新建的权限码，
// 管理员在界面回收的既有权限重启后不复活。
func seedRoleGrants(db *gorm.DB, permIDs map[string]uint, created map[string]bool) (map[string]uint, error) {
	out := make(map[string]uint, len(roleGrants))
	for roleCode, codes := range roleGrants {
		var role adminentity.SysRole
		err := db.Unscoped().Where("code = ?", roleCode).First(&role).Error
		switch {
		case err == nil:
		case err == gorm.ErrRecordNotFound:
			// 框架种子一定先创建了三种内置角色；缺失说明种子链被裁剪过，显式失败好过静默少授权。
			return nil, fmt.Errorf("内置角色 %s 不存在（框架 rbac 种子未执行？）", roleCode)
		default:
			return nil, fmt.Errorf("读取角色 %s 失败: %w", roleCode, err)
		}
		out[roleCode] = role.ID

		grant := codes
		has, err := roleHasAnyGrant(db, role.ID, codes, permIDs)
		if err != nil {
			return nil, err
		}
		if has {
			grant = grant[:0:0]
			for _, code := range codes {
				if created[code] {
					grant = append(grant, code)
				}
			}
		}
		if err := grantMissingPermissions(db, role.ID, grant, permIDs); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// roleHasAnyGrant 判定角色是否已持有任一 BI 种子权限（区分新装与存量）。
func roleHasAnyGrant(db *gorm.DB, roleID uint, codes []string, permIDs map[string]uint) (bool, error) {
	ids := make([]uint, 0, len(codes))
	for _, code := range codes {
		if id, ok := permIDs[code]; ok {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return false, nil
	}
	var count int64
	if err := db.Model(&adminentity.SysRolePermission{}).
		Where("role_id = ? AND permission_id IN ?", roleID, ids).Count(&count).Error; err != nil {
		return false, fmt.Errorf("读取角色 %d 授权失败: %w", roleID, err)
	}
	return count > 0, nil
}

// grantMissingPermissions 只补"应有的权限里没有的"，不删除既有关联：
// 管理员可能在界面上给内置角色额外加过授权，重启不该把它抹掉。
func grantMissingPermissions(db *gorm.DB, roleID uint, codes []string, permIDs map[string]uint) error {
	granted := make(map[uint]struct{}, len(codes))
	var existing []uint
	if err := db.Model(&adminentity.SysRolePermission{}).
		Where("role_id = ?", roleID).Pluck("permission_id", &existing).Error; err != nil {
		return fmt.Errorf("读取角色 %d 授权失败: %w", roleID, err)
	}
	for _, id := range existing {
		granted[id] = struct{}{}
	}

	links := make([]adminentity.SysRolePermission, 0, len(codes))
	for _, code := range codes {
		permID, ok := permIDs[code]
		if !ok {
			// §1.4 与种子表不一致属于开发期错误，宁可显式失败也不要静默少授权。
			return fmt.Errorf("角色授权引用了未定义的权限编码 %s", code)
		}
		if _, dup := granted[permID]; dup {
			continue
		}
		granted[permID] = struct{}{}
		links = append(links, adminentity.SysRolePermission{RoleID: roleID, PermissionID: permID})
	}
	if len(links) == 0 {
		return nil
	}
	if err := db.CreateInBatches(&links, 200).Error; err != nil {
		return fmt.Errorf("写入角色 %d 授权失败: %w", roleID, err)
	}
	return nil
}

// seedUsers 写入联调账号并完成角色绑定。口令在这里才散列，源码里不出现摘要字面量。
func seedUsers(db *gorm.DB, roleIDs map[string]uint) error {
	for _, spec := range userSpecs {
		if err := ensureUser(db, spec, roleIDs); err != nil {
			return err
		}
	}
	return nil
}

func ensureUser(db *gorm.DB, spec userSpec, roleIDs map[string]uint) error {
	var user adminentity.SysUser
	err := db.Unscoped().Where("username = ?", spec.username).First(&user).Error
	switch {
	case err == nil:
		// 存量账号不重绑角色：管理员摘掉的角色重启后不复活。
		return nil
	case err != gorm.ErrRecordNotFound:
		return fmt.Errorf("读取账号 %s 失败: %w", spec.username, err)
	}

	hash, err := hashx.Hash(spec.password)
	if err != nil {
		return fmt.Errorf("生成账号 %s 的口令摘要失败: %w", spec.username, err)
	}
	user = adminentity.SysUser{
		Username: spec.username,
		Password: hash,
		Nickname: spec.nickname,
		Email:    spec.email,
		Phone:    spec.phone,
		Status:   adminentity.StatusEnabled,
		Remark:   "种子账号，用于联调与演示",
	}
	if err := db.Create(&user).Error; err != nil {
		return fmt.Errorf("写入账号 %s 失败: %w", spec.username, err)
	}
	return bindUserRole(db, user.ID, spec, roleIDs)
}

// bindUserRole 幂等地补一条用户-角色关联。超管账号必须拿到 admin 角色，
// 否则网络层的超管短路失效、整个后台都进不去。
func bindUserRole(db *gorm.DB, userID uint, spec userSpec, roleIDs map[string]uint) error {
	roleID, ok := roleIDs[spec.roleCode]
	if !ok {
		return fmt.Errorf("账号 %s 引用了未定义的角色 %s", spec.username, spec.roleCode)
	}

	var count int64
	if err := db.Model(&adminentity.SysUserRole{}).
		Where("user_id = ? AND role_id = ?", userID, roleID).Count(&count).Error; err != nil {
		return fmt.Errorf("读取账号 %s 的角色失败: %w", spec.username, err)
	}
	if count > 0 {
		return nil
	}
	if err := db.Create(&adminentity.SysUserRole{UserID: userID, RoleID: roleID}).Error; err != nil {
		return fmt.Errorf("绑定账号 %s 与角色 %s 失败: %w", spec.username, spec.roleCode, err)
	}
	return nil
}
