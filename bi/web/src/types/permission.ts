/**
 * 权限编码 —— 逐条来自 DOC-04 §1.4「权限编码总表（唯一事实源）」。
 * 编码规则 `<域>:<资源>:<动作>`。
 *
 * 冻结约定：前端所有权限判断（守卫、菜单过滤、按钮显隐）必须引用这里的常量，
 * 禁止书写字符串字面量，更禁止按角色名（admin / developer / viewer）判断。
 */
export const PERM = {
  /* ---------- catalog（DOC-04 §1.4 type=catalog） ---------- */
  /** 系统管理目录，路由 /system */
  SYSTEM: 'system',
  /** 大屏管理目录，路由 /bi */
  BI: 'bi',

  /* ---------- menu（type=menu） ---------- */
  /** 首页工作台，路由 /dashboard（DOC-04 §1.4，独立于业务域） */
  DASHBOARD: 'dashboard',
  /** 用户管理，路由 /system/user */
  SYSTEM_USER: 'system:user',
  /** 部门管理，路由 /system/dept（DOC-04 §1.4/§3.18） */
  SYSTEM_DEPT: 'system:dept',
  /** 字典管理，路由 /system/dict（DOC-04 §1.4/§3.17） */
  SYSTEM_DICT: 'system:dict',
  /** 角色管理，路由 /system/role */
  SYSTEM_ROLE: 'system:role',
  /** 权限管理，路由 /system/permission */
  SYSTEM_PERMISSION: 'system:permission',
  /** 数据源管理，路由 /bi/datasource */
  BI_DATASOURCE: 'bi:datasource',
  /** 数据集管理，路由 /bi/dataset */
  BI_DATASET: 'bi:dataset',
  /** 大屏列表，路由 /bi/screen */
  BI_SCREEN: 'bi:screen',

  /* ---------- action: system:user（DOC-04 §3.2） ---------- */
  /** 用户列表 / 详情 */
  USER_LIST: 'system:user:list',
  /** 新增用户 */
  USER_CREATE: 'system:user:create',
  /** 修改用户资料 */
  USER_UPDATE: 'system:user:update',
  /** 删除用户（软删除） */
  USER_DELETE: 'system:user:delete',
  /** 启用 / 禁用用户 */
  USER_STATUS: 'system:user:status',
  /** 重置用户密码 */
  USER_RESET_PWD: 'system:user:resetPwd',
  /** 为用户分配角色 */
  USER_ASSIGN_ROLE: 'system:user:assignRole',

  /* ---------- action: system:dept（DOC-04 §3.18） ---------- */
  /** 部门树查询 */
  DEPT_LIST: 'system:dept:list',
  /** 新增部门 */
  DEPT_CREATE: 'system:dept:create',
  /** 修改部门 */
  DEPT_UPDATE: 'system:dept:update',
  /** 删除部门 */
  DEPT_DELETE: 'system:dept:delete',

  /* ---------- action: system:role（DOC-04 §3.3） ---------- */
  /** 角色列表 / 详情 / 下拉选项 */
  ROLE_LIST: 'system:role:list',
  /** 新增角色 */
  ROLE_CREATE: 'system:role:create',
  /** 修改角色 */
  ROLE_UPDATE: 'system:role:update',
  /** 删除角色 */
  ROLE_DELETE: 'system:role:delete',
  /** 角色授权（全量提交权限集合） */
  ROLE_GRANT: 'system:role:grant',

  /* ---------- action: system:permission（DOC-04 §3.4） ---------- */
  /** 权限树查询 */
  PERMISSION_LIST: 'system:permission:list',
  /** 新增权限节点 */
  PERMISSION_CREATE: 'system:permission:create',
  /** 修改权限节点 */
  PERMISSION_UPDATE: 'system:permission:update',
  /** 删除权限节点 */
  PERMISSION_DELETE: 'system:permission:delete',

  /* ---------- action: system:dict（DOC-04 §3.17） ---------- */
  /** 字典类型 / 数据项查询 */
  DICT_LIST: 'system:dict:list',
  /** 新增字典类型或数据项 */
  DICT_CREATE: 'system:dict:create',
  /** 修改字典类型或数据项 */
  DICT_UPDATE: 'system:dict:update',
  /** 删除字典类型或数据项 */
  DICT_DELETE: 'system:dict:delete',

  /* ---------- action: system:setting（DOC-04 §3.10） ---------- */
  /** 系统设置菜单，路由 /system/setting */
  SYSTEM_SETTING: 'system:setting',
  /** 查看系统设置 */
  /** 修改系统设置 */
  SETTING_UPDATE: 'system:setting:update',
  /** 平台设置页（地图 / 大屏默认 / 授权）：菜单码即页面级权限 */
  PLATFORM: 'system:platform',
  /** 查看平台设置 */
  PLATFORM_LIST: 'system:platform:list',
  /** 授权管理：导入授权 / 更新验签公钥（种子仅授 admin） */
  PLATFORM_UPDATE: 'system:platform:update',

  /* ---------- action: bi:datasource（DOC-04 §3.5） ---------- */
  /** 数据源列表 / 详情 / 下拉 */
  DATASOURCE_LIST: 'bi:datasource:list',
  /** 新增数据源 */
  DATASOURCE_CREATE: 'bi:datasource:create',
  /** 修改数据源 */
  DATASOURCE_UPDATE: 'bi:datasource:update',
  /** 删除数据源 */
  DATASOURCE_DELETE: 'bi:datasource:delete',
  /** 启用 / 禁用数据源 */
  DATASOURCE_STATUS: 'bi:datasource:status',
  /** 连接测试（已存 / 未存表单两种） */
  DATASOURCE_TEST: 'bi:datasource:test',
  /** 读取数据源库表列表 */
  DATASOURCE_TABLE: 'bi:datasource:table',

  /* ---------- action: bi:dataset（DOC-04 §3.6） ---------- */
  /** 数据集列表 / 详情 / 下拉 */
  DATASET_LIST: 'bi:dataset:list',
  /** 新增数据集 */
  DATASET_CREATE: 'bi:dataset:create',
  /** 修改数据集 */
  DATASET_UPDATE: 'bi:dataset:update',
  /** 删除数据集 */
  DATASET_DELETE: 'bi:dataset:delete',
  /** SQL 字段推断与数据预览 */
  DATASET_PREVIEW: 'bi:dataset:preview',
  /** 组件取数（单条与批量） */
  DATASET_QUERY: 'bi:dataset:query',

  /* ---------- action: bi:screen（DOC-04 §3.7） ---------- */
  /** 大屏列表 */
  SCREEN_LIST: 'bi:screen:list',
  /** 大屏详情与投放视图 */
  SCREEN_VIEW: 'bi:screen:view',
  /** 新建大屏（复制同权，DOC-04 §3.1 #46） */
  SCREEN_CREATE: 'bi:screen:create',
  /** 修改画布与基本信息 */
  SCREEN_UPDATE: 'bi:screen:update',
  /** 删除大屏 */
  SCREEN_DELETE: 'bi:screen:delete',
  /** 复制大屏 */
  SCREEN_COPY: 'bi:screen:copy',
  /** 发布 / 下线 / 回草稿 */
  SCREEN_PUBLISH: 'bi:screen:publish',
  /** 进入设计器并保存组件 */
  SCREEN_DESIGN: 'bi:screen:design',

  /* ---------- menu: bi:template（DOC-04 §3.13） ---------- */
  /** 模板管理，路由 /bi/template */
  BI_TEMPLATE: 'bi:template',
  /** 模板列表 */
  TEMPLATE_LIST: 'bi:template:list',
  /** 模板详情 */
  TEMPLATE_VIEW: 'bi:template:view',
  /** 新建模板 / 从大屏另存 */
  TEMPLATE_CREATE: 'bi:template:create',
  /** 修改模板 */
  TEMPLATE_UPDATE: 'bi:template:update',
  /** 删除模板 */
  TEMPLATE_DELETE: 'bi:template:delete',
  /** 使用模板新建大屏 */
  TEMPLATE_USE: 'bi:template:use',

  /* ---------- menu: bi:composite（DOC-04 §3.14） ---------- */
  /** 组合管理，路由 /bi/composite */
  BI_COMPOSITE: 'bi:composite',
  /** 组合列表 */
  COMPOSITE_LIST: 'bi:composite:list',
  /** 组合详情 */
  COMPOSITE_VIEW: 'bi:composite:view',
  /** 新建组合 / 从组件另存 */
  COMPOSITE_CREATE: 'bi:composite:create',
  /** 修改组合 */
  COMPOSITE_UPDATE: 'bi:composite:update',
  /** 删除组合 */
  COMPOSITE_DELETE: 'bi:composite:delete',
  /** 使用组合（拖入画布） */
  COMPOSITE_USE: 'bi:composite:use',

  /* ---------- menu: bi:asset（DOC-04 §3.15） ---------- */
  /** 资源管理，路由 /bi/asset */
  BI_ASSET: 'bi:asset',
  /** 资源列表 */
  ASSET_LIST: 'bi:asset:list',
  /** 上传资源 */
  ASSET_CREATE: 'bi:asset:create',
  /** 重命名资源 */
  ASSET_UPDATE: 'bi:asset:update',
  /** 删除资源 */
  ASSET_DELETE: 'bi:asset:delete',

  /* ---------- menu: bi:announce（DOC-04 §3.16） ---------- */
  /** 公告管理，路由 /bi/announce */
  BI_ANNOUNCE: 'bi:announce',
  /** 公告列表 */
  ANNOUNCE_LIST: 'bi:announce:list',
  /** 新建公告 */
  ANNOUNCE_CREATE: 'bi:announce:create',
  /** 修改 / 启停公告 */
  ANNOUNCE_UPDATE: 'bi:announce:update',
  /** 删除公告 */
  ANNOUNCE_DELETE: 'bi:announce:delete',
} as const;

/** 权限编码联合类型，取值空间等于 DOC-04 §1.4 全集 */
export type PermCode = (typeof PERM)[keyof typeof PERM];

/** 任意权限编码：后端返回的 permissions[] 是字符串集合，无法穷举时用它兜底 */
export type PermCodeLike = PermCode | (string & {});
