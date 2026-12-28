/**
 * 大屏接口（DOC-04 §3.1 #41~#52、§3.7、§3.8）。
 * 详情与投放视图在 API 边界完成 WidgetJson → Widget 转换（id 转字符串、保留 serverId），
 * 因此调用方拿到的 widgets 恒为可直接进 store 的运行时形态。
 */
import type { PageResult } from '@/types/common';
import type {
  CopyScreenReq,
  ScreenCreateReq,
  ScreenDetail,
  ScreenExportFile,
  ScreenListItem,
  ScreenListReq,
  ScreenPublishResp,
  ScreenStatusReq,
  ScreenUpdateReq,
  ScreenViewData,
} from '@/types/screen';
import type {
  SavedWidget,
  SaveWidgetsReq,
  SaveWidgetsResp,
  Widget,
  WidgetJson,
  WidgetUpsertReq,
} from '@/types/widget';
import { toWidget, toWidgetPayload } from '@/types/widget';
import { request, type RequestOptions } from './http';

/** #41 大屏分页列表（列表项不含 widgets，额外含 widgetCount） */
export const listScreens = (params: ScreenListReq = {}, opts?: RequestOptions) =>
  request<PageResult<ScreenListItem>>({ url: '/screens', method: 'GET', params }, opts);

/** #42 新建大屏（POST /api/screens，DOC-04 §3.7 请求体） */
export const createScreen = (payload: ScreenCreateReq, opts?: RequestOptions) =>
  request<ScreenListItem>({ url: '/screens', method: 'POST', data: payload }, opts);

/** #43 大屏详情（含全部组件，设计器与预览共用；组件已转为运行时 Widget） */
export const getScreen = async (id: number | string, opts?: RequestOptions): Promise<ScreenDetail> => {
  const data = await request<Omit<ScreenDetail, 'widgets'> & { widgets?: WidgetJson[] }>(
    { url: `/screens/${id}`, method: 'GET' },
    opts,
  );
  return { ...data, widgets: (data.widgets ?? []).map(toWidget) };
};

/** #44 修改画布属性与基本信息（DOC-03 §6.5：仅在画布属性变化时才调用） */
export const updateScreen = (id: number, payload: ScreenUpdateReq, opts?: RequestOptions) =>
  request<ScreenListItem>({ url: `/screens/${id}`, method: 'PUT', data: payload }, opts);

/**
 * #53 上传简介图（POST /api/screens/{id}/thumb，multipart/form-data）。
 * data 为 FormData 时 axios 自动移交 Content-Type（含 boundary）给浏览器设置。
 * 成功后服务端已持久化 thumb 并清理旧图，返回的 URL 即最新简介图。
 */
export const uploadScreenThumb = (id: number, file: File, opts?: RequestOptions) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ thumb: string }>({ url: `/screens/${id}/thumb`, method: 'POST', data: form }, opts);
};

/** #45 删除大屏（软删除，级联软删其组件） */
export const deleteScreen = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/screens/${id}`, method: 'DELETE' }, opts);

/** #46 复制大屏（含全部组件，新名称自动追加「-副本」，权限沿用 screen:create） */
export const copyScreen = (id: number, payload: CopyScreenReq = {}, opts?: RequestOptions) =>
  request<ScreenListItem & { warnings?: string[] }>({ url: `/screens/${id}/copy`, method: 'POST', data: payload }, opts);

/** #55 导出大屏（DOC-04 §3.11）：元数据 + 全量组件，前端据此生成 JSON 文件下载 */
export const exportScreen = (id: number, opts?: RequestOptions) =>
  request<ScreenExportFile>({ url: `/screens/${id}/export`, method: 'GET' }, opts);

/** #56 导入大屏（DOC-04 §3.12）：JSON 载荷导入为新建大屏（草稿），返回新大屏 id 与名称 */
export const importScreen = (payload: ScreenExportFile, opts?: RequestOptions) =>
  request<{ id: number; name: string; warnings?: string[] }>({ url: '/screens/import', method: 'POST', data: payload }, opts);

/** #108 重置投放令牌：旧链接立即失效，响应返回新令牌一次（bi:screen:publish） */
export const resetPublishToken = (id: number, opts?: RequestOptions) =>
  request<ScreenPublishResp>({ url: `/screens/${id}/publish-token/reset`, method: 'POST' }, opts);

/** #109 撤销投放令牌：清空令牌，旧链接立即 403（bi:screen:publish） */
export const revokePublishToken = (id: number, opts?: RequestOptions) =>
  request<ScreenPublishResp>({ url: `/screens/${id}/publish-token/revoke`, method: 'POST' }, opts);

/** #47 发布 / 下线 / 回草稿，返回投放路径 previewPath */
export const updateScreenStatus = (id: number, payload: ScreenStatusReq, opts?: RequestOptions) =>
  request<ScreenPublishResp>({ url: `/screens/${id}/status`, method: 'PUT', data: payload }, opts);

/**
 * #48 组件全量保存（DOC-04 §3.8）。
 * 语义：携带 id 更新、仅 tempId 新建、本次未提交的库中组件删除；整批同事务，
 * 任一组件校验失败整批回滚并返回 A0100。
 * 返回的 widgets 已回填数字 id 并保留 tempId，调用方必须据此更新 store，避免下次保存重复创建。
 */
export const saveScreenWidgets = (id: number, widgets: Widget[], opts?: RequestOptions) =>
  request<SaveWidgetsResp>({
    url: `/screens/${id}/widgets`,
    method: 'PUT',
    data: { widgets: widgets.map(toWidgetPayload) } satisfies SaveWidgetsReq,
  }, opts);

/**
 * #49 新增单个组件（DOC-04 §5.1，FR-SCR-09 P1）。
 * 本期设计器统一走 #48 全量保存；本接口仅为契约完整性保留，响应体契约未细化（按已回填 id 的组件返回处理）。
 */
export const createScreenWidget = (id: number, payload: WidgetUpsertReq, opts?: RequestOptions) =>
  request<SavedWidget>({ url: `/screens/${id}/widgets`, method: 'POST', data: payload }, opts);

/** #50 更新单个组件（widgetId 为后端整型 id） */
export const updateScreenWidget = (
  id: number,
  widgetId: number,
  payload: WidgetUpsertReq,
  opts?: RequestOptions,
) =>
  request<SavedWidget>({
    url: `/screens/${id}/widgets/${widgetId}`,
    method: 'PUT',
    data: payload,
  }, opts);

/** #51 删除单个组件 */
export const deleteScreenWidget = (id: number, widgetId: number, opts?: RequestOptions) =>
  request<null>({ url: `/screens/${id}/widgets/${widgetId}`, method: 'DELETE' }, opts);

/**
 * #52 投放视图（仅 published，未发布/已下线返回 B0521）。
 * 与详情接口分离：投放链路不暴露 remark、创建人等管理字段，且不产生任何写操作（FR-DSN-13）。
 */
export const getScreenView = async (id: number | string, opts?: RequestOptions): Promise<ScreenViewData> => {
  const data = await request<Omit<ScreenViewData, 'widgets'> & { widgets?: WidgetJson[] }>(
    { url: `/screens/${id}/view`, method: 'GET' },
    opts,
  );
  return { ...data, widgets: (data.widgets ?? []).map(toWidget) };
};

/**
 * #99 免登录投放视图（DOC-04 §3.19）：`codeOrId` 为大屏 code（发行版唯一 UUIDv4）或数字 id。
 * 响应体与 #52 逐字段一致；请求不带 JWT，失败口径见 §3.19（B0520 / B0521 / B0541）。
 */
export const getPublishScreenView = async (
  codeOrId: number | string,
  token: string,
  opts?: RequestOptions,
): Promise<ScreenViewData> => {
  const data = await request<Omit<ScreenViewData, 'widgets'> & { widgets?: WidgetJson[] }>(
    { url: `/publish/screens/${codeOrId}/view`, method: 'GET', params: { token } },
    opts,
  );
  return { ...data, widgets: (data.widgets ?? []).map(toWidget) };
};
