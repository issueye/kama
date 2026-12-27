/**
 * 设计模板契约类型 —— 对齐 DOC-04 §3.13。
 * 模板 = 可复用的整屏快照：画布属性 + 组件数组（含 option/dataConfig 透传）。
 */
import type { PageQuery, Rfc3339 } from './common';
import type { Widget, WidgetJson } from './widget';
import type { FitMode, ScreenTheme } from './screen';

/** 模板列表项：不含 widgets，额外含 widgetCount */
export interface TemplateListItem {
  id: number;
  name: string;
  category: string;
  width: number;
  height: number;
  bgColor: string;
  bgImage: string;
  thumb: string;
  fitMode: FitMode;
  theme: ScreenTheme;
  refreshInterval: number;
  remark: string;
  widgetCount: number;
  creatorId: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** 模板详情：列表项 + 组件快照（后端数字 id，前端按需转运行时 Widget） */
export interface TemplateDetail extends Omit<TemplateListItem, 'widgetCount'> {
  widgetCount: number;
  widgets: WidgetJson[];
}

/** 模板列表查询参数 */
export interface TemplateListReq extends PageQuery {
  keyword?: string;
  category?: string;
  theme?: string;
}

/** 新建 / 修改模板请求体 */
export interface TemplateSaveReq {
  name: string;
  category: string;
  width: number;
  height: number;
  bgColor: string;
  bgImage: string;
  thumb: string;
  fitMode: FitMode;
  theme: ScreenTheme;
  refreshInterval: number;
  remark: string;
  /** 修改时省略 widgets 即不替换组件；新建时缺省空数组 */
  widgets?: WidgetJson[];
}

/** 从大屏另存为模板请求体（#62） */
export interface TemplateFromScreenReq {
  name: string;
  category: string;
  remark: string;
}

/** 用模板新建大屏请求体（#63） */
export interface TemplateCreateScreenReq {
  name: string;
}

/** 模板内组件快照转运行时 Widget（id 归零由后端重建；前端预览时分配临时 id） */
export function templateWidgetsToRuntime(widgets: WidgetJson[]): Widget[] {
  return widgets.map((w, idx) => ({
    id: `tpl-preview-${idx}`,
    type: w.type,
    name: w.name,
    x: w.x,
    y: w.y,
    w: w.w,
    h: w.h,
    z: w.z,
    locked: w.locked,
    hidden: w.hidden,
    option: (w.option ?? {}) as Widget['option'],
    dataConfig: (w.dataConfig ?? { kind: 'static', value: {} }) as Widget['dataConfig'],
  }));
}
