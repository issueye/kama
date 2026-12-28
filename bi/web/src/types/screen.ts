/**
 * 大屏契约类型 —— 逐字段对齐 DOC-04 §3.7（大屏）、§3.8（组件保存）、§1（状态字段）。
 * ScreenMeta 是「画布属性」子集（DOC-03 §4.2 设计器 store 持有 screen: ScreenMeta），
 * ScreenListItem / ScreenDetail / ScreenViewData 都在其之上扩展。
 */
import type { PageQuery, Rfc3339 } from './common';
import type { Widget, WidgetJson } from './widget';

/**
 * DOC-04 §3.7 fitMode —— 投放与预览的四种适配模式（FR-DSN-15），默认 scale。
 * - scale：等比缩放并居中留边（推荐，不变形）
 * - width：宽度铺满，高度按内容比例
 * - height：高度铺满，宽度按内容比例
 * - stretch：拉伸铺满，可能变形
 */
export type FitMode = 'scale' | 'width' | 'height' | 'stretch';

/**
 * DOC-04 §3.7 status —— 大屏状态机（FR-SCR-06）：
 * draft → published → offline → published。仅 published 对 viewer 开放投放，否则返回 B0521。
 */
export type ScreenStatus = 'draft' | 'published' | 'offline';

/** 主题标识。大屏默认深色科技感（DOC-03 §8），light 预留给浅色驾驶舱风格 */
export type ScreenTheme = 'dark' | 'light';

/**
 * 画布属性（保存时走 PUT /api/screens/{id}，DOC-03 §6.5 仅在变化时提交）。
 * 注意：这里的 status 是大屏状态字面量，与管理端实体的 status（1/0）不是同一套值域。
 */
export interface ScreenMeta {
  id: number;
  /** 大屏名称 */
  name: string;
  /** 大屏编码，投放链接可用；后端生成，如 scr_1 */
  code: string;
  /** 分类（本期为自由文本，FR-SCR-11 P2 才做目录管理） */
  category: string;
  /** 设计分辨率宽（逻辑像素），常用 1920 / 1280 / 3840 / 1080 */
  width: number;
  /** 设计分辨率高（逻辑像素） */
  height: number;
  /** 背景色，十六进制，默认 #0b1a33 */
  bgColor: string;
  /** 背景图 URL，空串表示无 */
  bgImage: string;
  /**
   * 简介图 URL（DOC-04 §3.7 #53 上传产物）：空串表示未设置；
   * 非空时恒为 /api/files/screen/{name}，列表卡片封面优先展示，bgColor 作回落。
   */
  thumb: string;
  fitMode: FitMode;
  theme: ScreenTheme;
  /** 全局刷新间隔（秒），0=不刷新；组件级 dataConfig.refreshInterval 优先于它 */
  refreshInterval: number;
  status: ScreenStatus;
  /** 发布时间；从未发布过时为 null */
  publishAt: Rfc3339 | null;
  /**
   * 是否持有投放令牌（DOC-04 §3.7 / §3.19）：列表/详情不回明文令牌，
   * 明文仅在发布动作 (#47) 与重置 (#108) 响应中返回一次；拼投放链接须经发布动作取得。
   */
  hasPublishToken: boolean;
  /** 创建人用户 id */
  ownerId: number;
  /** 创建人展示名 */
  ownerName: string;
  /** 备注 */
  remark: string;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/**
 * DOC-04 §3.7 GET /api/screens 列表项：不含 widgets，额外含 widgetCount。
 * 卡片视图用它渲染缩略信息，表格视图直接铺列。
 */
export interface ScreenListItem extends ScreenMeta {
  /** 组件数量，用于列表「N 个组件」提示；为 0 时提示进入设计器 */
  widgetCount: number;
}

/**
 * DOC-04 §3.7 GET /api/screens/{id} 响应体：画布属性 + 全部组件（按 z 升序）。
 * widgets 已是前端运行时形态（id 为字符串），可直接交给设计器 store.load()。
 */
export interface ScreenDetail extends ScreenMeta {
  widgets: Widget[];
  /** 复制/导入含自定义脚本时的审计提示（P1-6），普通详情不返回 */
  warnings?: string[];
}

/**
 * DOC-04 §3.1 #52 GET /api/screens/{id}/view 响应体（投放链路）。
 * 结构与详情一致，语义上仅代表「已发布可投放」的版本；未发布返回 B0521。
 */
export interface ScreenViewData extends Omit<ScreenMeta, 'hasPublishToken'> {
  widgets: Widget[];
}

/** DOC-04 §3.1 #41 GET /api/screens 查询参数（FR-SCR-01） */
export interface ScreenListReq extends PageQuery {
  /** 名称模糊匹配 */
  name?: string;
  /** 分类精确匹配 */
  category?: string;
  /** 状态精确匹配 */
  status?: ScreenStatus;
  /** 只看我创建的大屏 */
  onlyMine?: boolean;
}

/** DOC-04 §3.7 POST /api/screens 请求体（新建即草稿，宽高与背景必填） */
export interface ScreenCreateReq {
  name: string;
  category: string;
  width: number;
  height: number;
  bgColor: string;
  bgImage: string;
  /** 简介图 URL；新建恒为空串，上传走 #53 POST /api/screens/{id}/thumb */
  thumb: string;
  fitMode: FitMode;
  theme: ScreenTheme;
  refreshInterval: number;
  remark: string;
}

/**
 * DOC-04 §3.1 #44 PUT /api/screens/{id} 请求体：画布属性与基本信息，全部可选（补丁语义）。
 * 不含 status（走 #47）与 widgets（走 #48）。
 */
export type ScreenUpdateReq = Partial<ScreenCreateReq>;

/** DOC-04 §3.1 #46 POST /api/screens/{id}/copy 请求体（可选新名称；省略则后端自动加「-副本」） */
export interface CopyScreenReq {
  name?: string;
}

/** DOC-04 §3.7 PUT /api/screens/{id}/status 请求体 */
export interface ScreenStatusReq {
  status: ScreenStatus;
}

/**
 * DOC-04 §3.7 发布成功响应体。
 * previewPath 即投放地址，可直接 window.open。
 */
export interface ScreenPublishResp {
  status: ScreenStatus;
  publishAt: Rfc3339 | null;
  /** 投放路径，形如 /screen/1/view（不含令牌，令牌单独下发） */
  previewPath: string;
  /** 投放令牌明文（§3.19）：仅发布/重置响应返回一次；撤销响应为空串 */
  publishToken?: string;
  /** 发布强警告（P1-4）：引用 script/http 数据集时逐条点名，须显著展示 */
  warnings?: string[];
}

/**
 * 大屏导出/导入载荷（DOC-04 §3.11/#55、§3.12/#56）。
 * widgets 为组件原始 JSON 形态（数字 id），导入时后端忽略来源 id 并重建。
 */
export interface ScreenExportMeta {
  name: string;
  category: string;
  width: number;
  height: number;
  bgColor: string;
  bgImage: string;
  fitMode: string;
  theme: string;
  refreshInterval: number;
  remark: string;
}

export interface ScreenExportFile {
  version: string;
  exportedAt: number;
  screen: ScreenExportMeta;
  widgets: WidgetJson[];
}
