/**
 * 领域共享展示工具：审计字典、状态标签、注册文件驱动的格式化。
 *
 * 通用化口径：版本 / 配额 / 功能的字典**不再硬编码**在本文件——它们由各产品的注册文件声明，
 * 所有展示函数都接收一份 `Registry`（或从产品详情取）作为字典来源。
 */
import type { ReactNode } from 'react';
import { Tag } from 'chestnut';
import type { LicenseStatus, ProductStatus, Registry } from '@/types/admin';

export const AUDIT_LABEL: Record<string, string> = {
  login: '登录',
  'login.failed': '登录失败',
  logout: '退出登录',
  'password.change': '修改口令',
  'user.create': '创建用户',
  'user.update': '更新用户',
  'user.delete': '删除用户',
  'user.status': '启停用户',
  'user.reset_password': '重置口令',
  'user.resetPwd': '重置口令',
  'user.assignRole': '分配角色',
  'role.create': '创建角色',
  'role.update': '更新角色',
  'role.delete': '删除角色',
  'role.grant': '角色授权',
  'license.sign': '签发授权',
  'license.download': '下载授权',
  'license.delete': '删除授权记录',
  'license.revoke': '撤销授权',
  'license.restore': '恢复授权',
  'key.rotate': '更换密钥',
  'key.encrypt': '加密私钥',
  'product.create': '导入产品',
  'product.update': '更新产品',
  'product.status': '启停产品',
  'product.delete': '删除产品',
  'customer.create': '新建客户',
  'customer.update': '更新客户',
  'customer.delete': '删除客户',
};

/* ---------- 版本 / 配额 / 功能（注册文件驱动） ---------- */

/** 版本下拉项，顺序以注册文件对象键序为准（稳定可复核） */
export function editionOptions(registry: Registry): Array<{ value: string; label: string }> {
  return Object.entries(registry.editions).map(([value, ed]) => ({ value, label: ed.name || value }));
}

/** 内核通用版本名（与 pkg/license 的 editionNames 一致）；产品自定义版本以注册文件的 edition.name 为准 */
const EDITION_NAMES: Record<string, string> = { free: '免费版', professional: '专业版', enterprise: '企业版' };

/** 版本标签：优先用产品注册文件里的版本名，通用版本键回退内核中文名，其余原样显示键 */
export function EditionTag({ edition, registry }: { edition: string; registry?: Registry }): ReactNode {
  const tone: Record<string, 'neutral' | 'brand' | 'info'> = {
    free: 'neutral',
    professional: 'brand',
    enterprise: 'info',
  };
  const name = registry?.editions[edition]?.name ?? EDITION_NAMES[edition] ?? edition;
  return (
    <Tag tone={tone[edition] ?? 'neutral'} size="sm">
      {name}
    </Tag>
  );
}

/** 配额键列表（按键名排序，展示顺序稳定） */
export function quotaKeys(registry: Registry): string[] {
  return Object.keys(registry.quotaDefs).sort();
}

/** 功能键列表（按键名排序） */
export function featureKeys(registry: Registry): string[] {
  return Object.keys(registry.featureDefs).sort();
}

/** 配额键的展示名：label（unit） */
export function quotaLabel(registry: Registry, key: string): string {
  const def = registry.quotaDefs[key];
  if (!def) return key;
  return def.unit ? `${def.label}（${def.unit}）` : def.label;
}

/** 功能键的展示名：label */
export function featureLabel(registry: Registry, key: string): string {
  return registry.featureDefs[key]?.label ?? key;
}

/** 版本预设功能（注册文件 editions[edition].features） */
export function editionFeatures(registry: Registry, edition: string): string[] {
  return registry.editions[edition]?.features ?? [];
}

/** 版本预设配额（注册文件 editions[edition].quotas） */
export function editionPreset(registry: Registry, edition: string): Record<string, number> {
  return registry.editions[edition]?.quotas ?? {};
}

export function formatLimit(value: number): string {
  return value < 0 ? '无限' : String(value);
}

/** 配额覆盖展示：用注册文件的字典翻译键名；空对象显示 `-` */
export function formatQuotas(quotas: Record<string, number>, registry?: Registry): string {
  const entries = Object.entries(quotas);
  if (entries.length === 0) return '-';
  return entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${registry ? quotaLabel(registry, k) : k}=${formatLimit(v)}`)
    .join('、');
}

/** 功能清单展示：features 为 null（JSON 缺省）表示走版本预设 */
export function formatFeatures(features: string[] | null | undefined, edition: string, registry?: Registry): string {
  const name = (k: string): string => (registry ? featureLabel(registry, k) : k);
  if (features == null) {
    const preset = registry ? editionFeatures(registry, edition) : [];
    return `版本预设：${preset.length ? preset.map(name).join('、') : '无'}`;
  }
  return features.length ? `显式指定：${features.map(name).join('、')}` : '显式指定：全部关闭';
}

/* ---------- 状态标签 ---------- */

export function ProductStatusTag({ status }: { status: ProductStatus }): ReactNode {
  return status === 'enabled' ? (
    <Tag tone="success" size="sm">启用</Tag>
  ) : (
    <Tag tone="neutral" size="sm">停用</Tag>
  );
}

/** 授权台账状态：撤销 > 过期 > 有效（撤销是签发端的台账事实，优先展示） */
export function LicenseStatusTag({ row }: { row: { status: LicenseStatus; expired: boolean } }): ReactNode {
  if (row.status === 'revoked') return <Tag tone="danger" size="sm">已撤销</Tag>;
  if (row.expired) return <Tag tone="warning" size="sm">已到期</Tag>;
  return <Tag tone="success" size="sm">有效</Tag>;
}
