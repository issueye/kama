/**
 * 权限判断出口：实现收敛在框架（@aluka/admin-web 的 usePermission / hasPermission）。
 *
 * 硬性约束：本文件及其所有消费方 **禁止** 按角色名判断权限，
 * 编码必须取自 types/permission.ts 的 PERM 常量；超管由后端下发 "*" 通配，
 * 前端按通配处理（PERM_WILDCARD），不得展开成本端静态码表。
 */
export { usePermission, hasPermission } from '@aluka/admin-web';
export type { PermissionChecker } from '@aluka/admin-web';
