/**
 * 公告管理接口（DOC-04 §3.16 #79~#84）。
 */
import type { PageResult } from '@/types/common';
import type {
  ActiveAnnouncementItem,
  AnnouncementItem,
  AnnouncementListReq,
  AnnouncementPayload,
} from '@/types/announcement';
import { request, type RequestOptions } from './http';

/** #79 公告分页列表 */
export const listAnnouncements = (params: AnnouncementListReq = {}, opts?: RequestOptions) =>
  request<PageResult<AnnouncementItem>>({ url: '/announcements', method: 'GET', params }, opts);

/** #80 新建公告 */
export const createAnnouncement = (payload: AnnouncementPayload, opts?: RequestOptions) =>
  request<AnnouncementItem>({ url: '/announcements', method: 'POST', data: payload }, opts);

/** #81 修改公告 */
export const updateAnnouncement = (id: number, payload: AnnouncementPayload, opts?: RequestOptions) =>
  request<AnnouncementItem>({ url: `/announcements/${id}`, method: 'PUT', data: payload }, opts);

/** #82 启用 / 停用公告 */
export const updateAnnouncementStatus = (id: number, status: 0 | 1, opts?: RequestOptions) =>
  request<null>({ url: `/announcements/${id}/status`, method: 'PUT', data: { status } }, opts);

/** #83 删除公告（软删） */
export const deleteAnnouncement = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/announcements/${id}`, method: 'DELETE' }, opts);

/** #84 投放页轮询：某大屏当前生效的公告（登录即可） */
export const activeAnnouncements = (screenId: number, opts?: RequestOptions) =>
  request<{ items: ActiveAnnouncementItem[] }>(
    { url: '/announcements/active', method: 'GET', params: { screenId } },
    opts,
  );

/**
 * #101 免登录投放页公告（DOC-04 §3.19）：语义与 #84 一致（时间窗 + 定向到该屏），
 * 令牌经 query 传递，请求不携带 JWT。
 */
export const publishAnnouncements = (codeOrId: number | string, token: string, opts?: RequestOptions) =>
  request<{ items: ActiveAnnouncementItem[] }>(
    { url: `/publish/screens/${codeOrId}/announcements`, method: 'GET', params: { token } },
    opts,
  );
