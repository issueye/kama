/**
 * 工作台接口（GET /api/dashboard）。
 *
 * 迁移后该端点由框架 builtin rbac 模块提供：框架字段（stats 的 users / roles / audit / loginToday
 * 与 recentAudit）与各业务模块经 dashboard.Contributor 贡献的业务字段（stats 的 screens /
 * publishedScreens / datasources / datasets / templates / assets / announcements，
 * 以及 recentScreens / datasourceHealth）在**服务端合并为一次响应**。
 * 工作台页面因此不再分别调用 /screens、/datasets、/datasources 三次列表接口。
 *
 * 缺席语义（服务端是 map 并集，键由模块注册情况决定，不能假设存在）：
 * - 模块未注册或其统计失败时，stats 的对应键**不存在**，消费方按「—」展示，不得当成 0；
 * - recentAudit / recentScreens / datasourceHealth 可能字段缺失或为空数组，按空数组兜底。
 */
import type { EnableStatus, Rfc3339 } from '@/types/common';
import type { ScreenStatus } from '@/types/screen';
import { request, type RequestOptions } from './http';

/** 工作台规模指标：框架键与业务贡献键的并集，任一键都可能缺席 */
export interface DashboardStats {
  /** 用户总数（框架） */
  users?: number;
  /** 角色总数（框架） */
  roles?: number;
  /** 审计记录总数（框架） */
  audit?: number;
  /** 今日登录次数（框架，action=login 且当天） */
  loginToday?: number;
  /** 大屏总数（screen 模块贡献） */
  screens?: number;
  /** 已发布投放大屏数（screen 模块贡献） */
  publishedScreens?: number;
  /** 数据源总数（data 模块贡献） */
  datasources?: number;
  /** 数据集总数（data 模块贡献） */
  datasets?: number;
  /** 模板总数（template 模块贡献） */
  templates?: number;
  /** 素材总数（asset 模块贡献） */
  assets?: number;
  /** 公告总数（announcement 模块贡献） */
  announcements?: number;
}

/** 工作台「近期大屏」行：由 screen 模块贡献，只含工作台渲染所需字段 */
export interface DashboardRecentScreen {
  id: number;
  /** 大屏名称 */
  name?: string;
  /** 发行版唯一标识（UUIDv4），投放链路使用 */
  code?: string;
  /** draft / published / offline */
  status?: ScreenStatus;
  /** 最近更新时间 */
  updatedAt?: Rfc3339;
}

/** 工作台「数据源健康」行：由 data 模块贡献 */
export interface DashboardDatasourceHealth {
  id: number;
  /** 数据源名称 */
  name?: string;
  /** 数据源类型，取值同 DatasourceType（mysql / postgres / sqlserver / sqlite / http / script） */
  type?: string;
  /** 1=启用 0=禁用 */
  status?: EnableStatus;
}

/** 工作台「最近动态」行：框架审计的精简视图（不含耗时等仅审计页需要的字段） */
export interface DashboardAuditEntry {
  id: number;
  createdAt?: Rfc3339;
  updatedAt?: Rfc3339;
  /** 操作账号 */
  username?: string;
  /** 动作编码（如 login、user.create）；中文名映射在页面侧，未收录时直接显示原串 */
  action?: string;
  /** 动作详情 */
  detail?: string;
  /** 来源 IP */
  ip?: string;
}

/** GET /api/dashboard 响应体（框架字段与业务贡献的并集，全部可选） */
export interface DashboardResp {
  stats?: DashboardStats;
  /** 最近动态，服务端已按 8 条截断 */
  recentAudit?: DashboardAuditEntry[];
  /** 近期大屏，screen 模块缺席时字段缺失 */
  recentScreens?: DashboardRecentScreen[];
  /** 数据源健康，data 模块缺席时字段缺失 */
  datasourceHealth?: DashboardDatasourceHealth[];
}

/**
 * 工作台概览（需登录 + 权限码 dashboard）。
 * 一次请求取齐框架统计与全部业务贡献，替代旧版三次列表接口拼装首页的做法。
 */
export const getDashboard = (opts?: RequestOptions): Promise<DashboardResp> =>
  request<DashboardResp>({ url: '/dashboard', method: 'GET' }, opts);
