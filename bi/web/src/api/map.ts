/**
 * 地图与天地图服务接口（DOC-04 §3.9）。
 */
import { request, type RequestOptions } from './http';

export interface TiandituConfig {
  defaultToken: string;
  tileUrls: {
    vec: string;
    cva: string;
    img: string;
    cia: string;
    ter: string;
    cta: string;
  };
  subdomains: string[];
}

export interface TiandituVerifyReq {
  token: string;
}

export interface TiandituVerifyResp {
  valid: boolean;
  elapsedMs: number;
  message: string;
}

/** 获取天地图系统级配置与瓦片规则 */
export const getTiandituConfig = (opts?: RequestOptions) =>
  request<TiandituConfig>({ url: '/map/tianditu/config', method: 'GET' }, opts);

/** 校验天地图 Token 有效性与服务探活 */
export const verifyTiandituToken = (payload: TiandituVerifyReq, opts?: RequestOptions) =>
  request<TiandituVerifyResp>({ url: '/map/tianditu/verify', method: 'POST', data: payload }, opts);

/** 获取行政区划 GeoJSON 数据 */
export const getGeoJson = (adcode: string = '100000', opts?: RequestOptions) =>
  request<any>({ url: `/map/geojson/${adcode}`, method: 'GET' }, opts);
