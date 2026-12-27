/**
 * 平台设置 API 客户端（DOC-04 §3.10 + 平台设置段）。
 *
 * 迁移后 sys_setting 的唯一 owner 是框架的 setting 模块：
 *   - 读取平台键（map.* / general.* / screen.*）走 GET /settings/platform（服务端合并内置默认值）；
 *   - 写入统一走 PUT /settings（框架会把 settings 子对象展平，权限码 system:setting:update）；
 *   - 免登录站点信息走 GET /settings/public（只回 general.*）。
 */
import { request, type RequestOptions } from './http';

export interface PlatformSettingsResp {
  /** 键 → 值：内置默认值与库内覆盖合并后的全量平台设置 */
  settings: Record<string, string>;
}

export interface UpdateSettingsReq {
  settings: Record<string, string>;
}

/** 框架 PUT /settings 的响应（站点信息 + 全量设置行，BI 只用其中 data 的存在性判断成功）。 */
export interface UpdateSettingsResp {
  list?: unknown[];
  map?: Record<string, string>;
}

/** 获取平台设置（地图 / 通用 / 大屏默认），已合并服务端内置默认值 */
export const getSettings = (opts?: RequestOptions) =>
  request<PlatformSettingsResp>({ url: '/settings/platform', method: 'GET' }, opts);

/** 批量保存平台设置 */
export const updateSettings = (payload: UpdateSettingsReq, opts?: RequestOptions) =>
  request<UpdateSettingsResp>({ url: '/settings', method: 'PUT', data: payload }, opts);

/** 获取系统公开配置字典（只回 general.*，登录前可读） */
export const getPublicSettings = (opts?: RequestOptions) =>
  request<Record<string, string>>({ url: '/settings/public', method: 'GET' }, opts);
