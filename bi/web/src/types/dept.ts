/**
 * 部门契约类型（DOC-04 §3.18）。单表树（parentId=0 为根），用户经 deptId 归属部门。
 */
import type { EnableStatus, Rfc3339 } from './common';

/** DOC-04 §3.18 #85 部门树节点（管理视图，含禁用节点） */
export interface DeptNode {
  id: number;
  parentId: number;
  name: string;
  leader: string;
  phone: string;
  email: string;
  sort: number;
  status: EnableStatus;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
  children: DeptNode[];
}

/** DOC-04 §3.18 #86/#87 新增与修改部门请求体（同一结构） */
export interface DeptSaveReq {
  /** 父部门 id，0 表示根部门；修改时不可指向自身或后代（B0531） */
  parentId: number;
  /** 同级唯一，重名返回 A0100 */
  name: string;
  leader: string;
  phone: string;
  email: string;
  sort: number;
  status: EnableStatus;
}

/** DOC-04 §3.18 #89 部门下拉项：pathName 为自根而来的全路径名（如「总公司 / 技术部」） */
export interface DeptOption {
  id: number;
  parentId: number;
  name: string;
  pathName: string;
}

/** DOC-04 §3.18 #89 响应体（仅启用节点） */
export interface DeptOptionsResp {
  items: DeptOption[];
}
