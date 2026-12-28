/**
 * 业务域共享展示工具：审计动作字典、状态标签
 */

export const AUDIT_LABEL: Record<string, string> = {
  login: '登录',
  'login.failed': '登录失败',
  logout: '退出登录',
  'password.change': '修改口令',
  'user.create': '创建用户',
  'user.update': '更新用户',
  'user.delete': '删除用户',
  'user.status': '启停用户',
  'user.resetPwd': '重置口令',
  'user.assignRole': '分配角色',
  'role.create': '创建角色',
  'role.update': '更新角色',
  'role.delete': '删除角色',
  'role.grant': '角色授权',
  'setting.update': '更新系统设置',
  'preference.update': '更新外观偏好',
  'setup.init': '系统初始化',
  'setup.db': '配置数据库',
  'license.import': '导入授权',
  'license.publicKeyUpdate': '更新授权公钥',
  'screen.publishTokenReset': '重置投放令牌',
  'screen.publishTokenRevoke': '撤销投放令牌',
  'screen.importWithScript': '导入含脚本大屏',
  'screen.copyWithScript': '复制含脚本大屏',
};
