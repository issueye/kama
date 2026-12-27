/**
 * 字典契约类型（DOC-04 §3.17）。字典 = 类型（sys_dict_type）+ 数据项（sys_dict_data）两级。
 * 类型 code 创建后不可修改；数据项冗余存储 dictType，业务方凭 type + value 直取 label。
 */
import type { EnableStatus, PageQuery, Rfc3339 } from './common';

/** DOC-04 §3.17 #90 字典类型列表项 */
export interface DictType {
  id: number;
  name: string;
  /** 类型编码，全局唯一且创建后不可改（重复返回 B0532） */
  code: string;
  remark: string;
  status: EnableStatus;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** DOC-04 §3.17 #90 GET /api/dicts/types 查询参数 */
export interface DictTypeListReq extends PageQuery {
  keyword?: string;
  status?: EnableStatus;
}

/** DOC-04 §3.17 #91 POST /api/dicts/types 请求体 */
export interface DictTypeCreateReq {
  name: string;
  code: string;
  remark: string;
  status: EnableStatus;
}

/** DOC-04 §3.17 #92 PUT /api/dicts/types/{id} 请求体：不含 code（杜绝悬空数据项） */
export type DictTypeUpdateReq = Omit<DictTypeCreateReq, 'code'>;

/** DOC-04 §3.17 #94 字典数据项 */
export interface DictData {
  id: number;
  dictType: string;
  label: string;
  value: string;
  sort: number;
  remark: string;
  status: EnableStatus;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** DOC-04 §3.17 #95 POST /api/dicts/data 请求体（类型内 value 唯一，重复返回 B0533） */
export interface DictDataCreateReq {
  dictType: string;
  label: string;
  value: string;
  sort: number;
  remark: string;
  status: EnableStatus;
}

/** DOC-04 §3.17 #96 PUT /api/dicts/data/{id} 请求体：不含 dictType（数据项不可换类型） */
export type DictDataUpdateReq = Omit<DictDataCreateReq, 'dictType'>;

/** DOC-04 §3.17 #94 响应体（数据项为整表返回，不分页） */
export interface DictDataListResp {
  items: DictData[];
}

/** DOC-04 §3.17 #98 业务下拉项（仅启用项） */
export interface DictDataOption {
  label: string;
  value: string;
}

/** DOC-04 §3.17 #98 响应体；类型不存在或无数据时为空数组（不报错） */
export interface DictDataOptionsResp {
  items: DictDataOption[];
}
