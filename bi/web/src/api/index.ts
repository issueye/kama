/**
 * API 层出口。
 *
 * 约定：页面与组件 **禁止** 直接 import axios / 拼 URL（FR-WEB-06），一律经由 api/ 层。
 * 用户/角色/权限/认证四域已由框架提供（@aluka/admin-web 的 authApi / adminApi），
 * 本桶只导出 BI 自有业务域，避免两套同名函数并存。
 */
import * as datasetApi from './dataset';
import * as datasourceApi from './datasource';
import * as screenApi from './screen';

export { ApiError, NETWORK_ERROR, request } from './http';
export type { RequestOptions } from './http';

export { datasourceApi, datasetApi, screenApi };
export { getBIProviders, getBISsoStartUrl } from './sso';
