/**
 * 组件体系类型（DOC-03 §7.1 WidgetDef）——注册表与渲染层的契约。
 * 新增一个组件 = 新增 impl/<type>/ 目录 + registry.ts 里注册一行，不改动任何框架代码。
 */
import type { ReactNode } from 'react';
import type { QueryResult, QueryRow } from '@/types/dataset';
import type { DataConfig, MapLine, MapPoint, Widget, WidgetMapping, WidgetOption, WidgetType } from '@/types/widget';

/** heat 形态：二维类目矩阵热力图（M61），cells 为稀疏坐标 (xIdx, yIdx, value) */
export interface HeatCell {
  x: number;
  y: number;
  value: number;
}

/** point 形态：数值坐标轴散点（M61），points 为 [x, y] 数值对序列 */
export interface PointGroup {
  name: string;
  points: Array<[number, number]>;
}

/**
 * 归一化数据形态（适配器与静态数据的统一出口）。
 * dataset 取数经 toChartData 归一到这里；static 载荷结构与之一一同构。
 */
export type ChartData =
  | { kind: 'series'; categories: string[]; series: Array<{ name: string; data: number[] }> }
  | { kind: 'items'; items: Array<{ name: string; value: number }> }
  | { kind: 'stat'; label: string; value: number | string; unit?: string; compare?: number; trend?: number[] }
  | { kind: 'table'; columns: Array<{ name: string; label: string }>; rows: QueryRow[] }
  | { kind: 'map'; points: MapPoint[]; lines?: MapLine[] }
  | { kind: 'heat'; xCats: string[]; yCats: string[]; cells: HeatCell[] }
  | { kind: 'point'; xName: string; yName: string; groups: PointGroup[] }
  | { kind: 'none' };
/** 数据槽位声明：ConfigPanel 据此自动生成「数据」页签的字段映射控件 */
export interface SlotDef {
  /** 对应 WidgetMapping 的键 */
  key: keyof WidgetMapping;
  /** single=单选下拉，multi=多选勾选 */
  control: 'single' | 'multi';
  label: string;
}

export type WidgetGroup = 'chart' | 'text' | 'table' | 'decor' | 'media' | 'logic';

/** 组件渲染入参：data 已由 WidgetRenderer 解析（dataset → 适配器；static → 同构转换） */
export interface WidgetRenderProps {
  widget: Widget;
  data: ChartData;
  loading: boolean;
  error?: string;
  /** dataset 模式的原始取数结果（未归一化），供模板插值等逐字段访问场景；static 模式为空 */
  result?: QueryResult;
  /** 大屏主题（screen.theme），取色走 charts/theme，组件内禁止硬编码颜色 */
  theme: 'dark' | 'light';
}

export interface WidgetConfigProps {
  widget: Widget;
  /** 对 option 的深合并补丁（mergeOption 由 ConfigPanel 统一处理） */
  onChange: (patch: WidgetOption) => void;
  /** 数据段变更（dataConfig 整体替换） */
  onDataConfigChange: (dataConfig: DataConfig) => void;
  /** 位置尺寸变更 */
  onRectChange: (rect: { x?: number; y?: number; w?: number; h?: number }) => void;
}

export interface WidgetDef {
  type: WidgetType;
  /** 组件面板显示名 */
  label: string;
  /** 面板图标名（components/common/Icon） */
  icon: string;
  group: WidgetGroup;
  /** 是否为可视组件（Delphi 风格：非可视组件如 timer 为 false，设计态呈徽章图标，运行态无 DOM） */
  isVisual?: boolean;
  /**
   * 组件自带标题系统（如 ranking 的斜切标题栏）：为 true 时渲染器跳过通用标题条、
   * 配置面板隐藏通用「标题设置」段，标题由组件私有配置自理，避免同键双渲染。
   */
  ownTitle?: boolean;
  /** 支持的事件类型列表 */
  supportedEvents?: import('@/types/widget').WidgetEventType[];
  /** 新拖入的默认尺寸（逻辑像素） */
  size: { w: number; h: number };
  /** 数据槽位声明；非数据组件给空数组 */
  slots: SlotDef[];
  /** 新建时的初始 option 与 dataConfig（static 载荷在这里给默认值） */
  defaults(): { option: WidgetOption; dataConfig: DataConfig };
  Render: (props: WidgetRenderProps) => ReactNode;
  /** 组件私有配置面板；缺省时 ConfigPanel 只渲染通用段 */
  Config?: (props: WidgetConfigProps) => ReactNode;
}
