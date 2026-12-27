/**
 * 组件（Widget）契约类型 —— 逐字段对齐 DOC-04 §5.1 存储结构、§5.2 静态载荷、§3.8 保存语义，
 * 以及 DOC-03 §4.2 的前端关键约定（id 一律字符串、保留 serverId、tempId 用于新建回填）。
 *
 * 三型分工（务必区分，这是设计器线与渲染线的共同契约）：
 * - Widget        前端运行时形态（设计器 store、渲染层消费），id: string
 * - WidgetPayload 提交给后端的形态（PUT /screens/{id}/widgets 数组元素）
 * - SavedWidget   后端回包形态（id 为 int64，保留 tempId 供前端映射回填）
 * Widget ↔ WidgetPayload 的唯一桥梁是本文件底部的 toWidgetPayload / toWidget。
 */
import type { QueryColumn, QueryRow } from './dataset';

/**
 * 组件类型字面量（DOC-01 §4.7 组件清单）。
 * 后端只校验非空与长度、不校验类型枚举（DOC-04 §5.1 type 行），因此新增组件类型时
 * 只需扩展本联合与 widgets/registry.ts，不需要改后端。
 */
export type WidgetType =
  | 'text'
  | 'stat'
  | 'stat-card'
  | 'time'
  | 'time-select'
  | 'dataset'
  | 'event-pipeline'
  | 'tianditu'
  | 'line'
  | 'bar'
  | 'combo'
  | 'pie'
  | 'scatter'
  | 'treemap'
  | 'sunburst'
  | 'heatmap'
  | 'radar'
  | 'gauge'
  | 'funnel'
  | 'table'
  | 'ranking'
  | 'border'
  | 'decoration'
  | 'line-decor'
  | 'divider'
  | 'icon'
  | 'title-box'
  | 'ring-decor'
  | 'badge-decor'
  | 'base-decor'
  | 'image'
  | 'iframe'
  | 'video'
  | 'timer';

/**
 * 矩形（逻辑像素）。x/y/w/h 是「未缩放坐标系」里的值，与显示缩放无关（DOC-03 §6.1）。
 * w、h 最小 20（DOC-04 §5.1）。
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 组件事件类型（Delphi 风格事件） */
export type WidgetEventType =
  | 'click'
  | 'dblclick'
  | 'mouseenter'
  | 'mouseleave'
  | 'change'
  | 'timer'
  | 'dataLoaded'
  | 'markerClick';

/** 交互动作类型（Delphi 动作系统） */
export type WidgetActionType =
  | 'show'
  | 'hide'
  | 'toggle'
  | 'refresh'
  | 'openUrl'
  | 'toast'
  | 'httpRequest'
  | 'customScript';

/** 动作配置 */
export interface WidgetAction {
  id: string;
  type: WidgetActionType;
  /** 目标组件 ID（show/hide/toggle/refresh） */
  targetWidgetId?: string;
  /** 链接地址（openUrl / httpRequest） */
  url?: string;
  /** 窗口打开方式 */
  targetWindow?: '_blank' | '_self';
  /** 提示内容（toast） */
  message?: string;
  /** 提示类型 */
  toastType?: 'info' | 'success' | 'warning' | 'error';
  /** HTTP 请求方式（httpRequest） */
  httpMethod?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** HTTP 请求体（JSON 字符串） */
  httpBody?: string;
  /** 自定义 JavaScript 动态沙箱脚本（customScript） */
  script?: string;
}

/** 事件绑定定义 */
export interface WidgetEventBinding {
  event: WidgetEventType;
  actions: WidgetAction[];
}

/** 事件管线接收的标准化事件数据包（Event Packet） */
export interface EventPacket {
  /** 事件唯一 ID */
  id: string;
  /** 发生时间戳 (ms) */
  timestamp: number;
  /** 触发源组件 ID */
  sourceWidgetId: string;
  /** 触发源组件名称 */
  sourceWidgetName: string;
  /** 触发源组件类型 */
  sourceWidgetType: string;
  /** 事件类型 */
  eventType: WidgetEventType;
  /** 携带的载荷数据 */
  payload?: any;
}

/** 事件管线路由规则（Pipeline Rule） */
export interface PipelineRule {
  id: string;
  name: string;
  enabled: boolean;
  /** 监听的源组件 ID 列表（包含 '*' 表示全部组件） */
  sourceWidgetIds: string[];
  /** 监听的事件类型列表（包含 '*' 表示全部事件） */
  eventTypes: string[];
  /** 条件过滤 JavaScript 表达式脚本（可选） */
  conditionScript?: string;
  /** 命中后执行的动作流水线 */
  actions: WidgetAction[];
}

/** 事件管线组件选项 */
export interface EventPipelineOption {
  enabled: boolean;
  rules: PipelineRule[];
}

/**
 * option.title —— 组件标题配置（DOC-04 §5.1 option.title 示例）。
 * 设计器统一渲染标题条，因此各组件的标题项都走这里，不再各自造字段。
 */
export interface WidgetTitleOption {
  /** 是否显示标题条 */
  show: boolean;
  /** 标题文本，通常与 widget.name 同步，但允许独立于图层名 */
  text: string;
  /** 文字颜色，十六进制或 rgba */
  color: string;
  /** 字号（逻辑像素 px） */
  fontSize: number;
}

/**
 * option.style —— 通用样式段（DOC-04 §5.1 option.style 示例）。
 * 对应 DOC-01 §4.7 四段式配置契约的「样式」段。
 */
export interface WidgetStyleOption {
  /** 字体系列 */
  fontFamily?: string;
  /** 基础字号 px */
  fontSize?: number;
  /** 基础文字颜色 */
  textColor?: string;
  /** 字重 */
  fontWeight?: 'normal' | '500' | 'bold';
  /** 组件背景色，transparent 表示透明 */
  bgColor: string;
  /** 圆角 px */
  borderRadius: number;
  /** 整体不透明度 0~1 */
  opacity: number;
  /** 边框宽度 px */
  borderWidth?: number;
  /** 边框颜色 */
  borderColor?: string;
  /** 内边距 px */
  padding?: number;
  /** 旋转角度（-360~360，正数顺时针） */
  rotate?: number;
}

/**
 * 组件配置对象（DOC-04 §5.1 option）。
 * title / style / chart 三段是四段式配置的通用骨架，chart 为「高级配置」段、
 * 内容各组件自定义并由 ECharts option 兜底合并；索引签名允许组件私有的第四段配置。
 * 整块 JSON 落库上限 256KB，后端透传存取不做校验。
 */
/** 统一入场动效类型（M32，anime.js 驱动） */
export type WidgetAnimationType =
  | 'none'
  | 'fade'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'zoom'
  | 'rotate'
  | 'bounce';

/** 入场动效缓动曲线（取值为 anime.js v4 合法 ease 字符串） */
export type WidgetAnimationEase =
  | 'linear'
  | 'inQuad'
  | 'outQuad'
  | 'inOutQuad'
  | 'outCubic'
  | 'outElastic'
  | 'outBounce';

/** 统一动效动画设置属性：每个可视组件的 option.animation 共用同一套字段 */
export interface WidgetAnimationConfig {
  /** 是否启用人场动效（默认开启，淡入） */
  enabled: boolean;
  type: WidgetAnimationType;
  /** 动画时长 ms（0-5000） */
  duration: number;
  /** 延迟 ms（0-5000） */
  delay: number;
  easing: WidgetAnimationEase;
  /** slide/bounce 位移距离 px（10-500） */
  distance: number;
  /** 重播令牌：配置面板「重播」按钮自增，触发 WidgetRenderer 重新播放 */
  replayToken?: number;
}

export interface WidgetOption {
  /** 默认是否显示（可视组件，默认为 true） */
  visible?: boolean;
  /** 统一入场动效设置（M32：所有可视组件共用同一套字段，ConfigPanel「动效」段编辑；命名避开个别组件已有的 animation 私有键） */
  entrance?: Partial<WidgetAnimationConfig>;
  /** 事件与动作绑定列表（Delphi 风格事件体系） */
  events?: WidgetEventBinding[];
  /**
   * 编组 id（设计器编组概念，`g-` 前缀）：同组组件点击整组选中、拖动整组位移。
   * 复制/副本会重新分配组 id，避免与原组联动；undefined 表示未编组。
   */
  groupId?: string;
  title?: Partial<WidgetTitleOption>;
  style?: Partial<WidgetStyleOption>;
  /** ECharts 高级配置透传区，具体键由各组件 defaults.ts 决定 */
  chart?: Record<string, unknown>;
  /** 组件私有配置（如 table 的 pageInterval、border 的 styleType、timer 的 interval） */
  [key: string]: unknown;
}

/**
 * 字段映射（DOC-04 §5.3 归一化表的输入）。
 * 所有键可选：不同组件只消费自己需要的键，缺失或列不存在时渲染「字段映射错误」占位，
 * 且不发红色 toast（DOC-04 §5.3 末段）。
 */
export interface WidgetMapping {
  /** line/bar/scatter 的维度列 */
  xField?: string;
  /** scatter 的 Y 轴度量列 */
  yField?: string;
  /** line/bar 的多度量列（一列一个系列） */
  valueFields?: string[];
  /** 按列值拆分系列的维度列 */
  seriesField?: string;
  /** pie/ranking/funnel 的名称列 */
  nameField?: string;
  /** pie/ranking/funnel/gauge/stat 的数值列 */
  valueField?: string;
  /** stat 的标签列 */
  labelField?: string;
  /** stat / stat-card 的同比/环比列 */
  compareField?: string;
  /** stat-card 的趋势序列列（如近7日趋势值） */
  trendField?: string;
  /** radar 的指标列集合 */
  indicatorFields?: string[];
  /** table 需要展示的列；空数组或省略表示全部列 */
  columns?: string[];
  /** 地图经度列 (lng) */
  lngField?: string;
  /** 地图纬度列 (lat) */
  latField?: string;
  /** 飞线终点经度列 (toLng) */
  toLngField?: string;
  /** 飞线终点纬度列 (toLat) */
  toLatField?: string;
}

/** 天地图底图类型 */
export type TiandituLayerType = 'vec' | 'img' | 'ter';

/** 天地图科技大屏滤镜主题 */
export type TiandituFilterTheme =
  | 'dark-tech'
  | 'aurora'
  | 'blue-matrix'
  | 'black-gold'
  | 'gray'
  | 'satellite'
  | 'normal';

/** 地图散点点位 */
export interface MapPoint {
  name: string;
  lng: number;
  lat: number;
  value?: number;
  category?: string;
  extra?: Record<string, any>;
}

/** 地图飞线轨迹 */
export interface MapLine {
  fromName: string;
  fromLng: number;
  fromLat: number;
  toName: string;
  toLng: number;
  toLat: number;
  value?: number;
}

/** 天地图组件静态数据载荷 */
export interface StaticMapValue {
  points?: MapPoint[];
  lines?: MapLine[];
}

/**
 * 天地图组件配置 Option（M58 分组契约：base / center / interaction / scatter / flight）。
 * 历史扁平形态（layerType/filterTheme/... 顶层键）由 toWidget 迁移与前端
 * normalizeTiandituOption 兼容读取，写入恒为分组形态。
 */
export interface TiandituWidgetOption {
  /** 底图与滤镜 */
  base: {
    /** 底图类型：矢量 / 影像 / 地形 */
    layerType: TiandituLayerType;
    /** 大屏科技风格滤镜 */
    filterTheme: TiandituFilterTheme;
    /** 是否显示路网与地名注记 */
    showAnnotation: boolean;
  };
  /** 初始中心点与级别 */
  center: {
    /** 默认定位地址预设标识（UI 状态，选中预设时同步写入经纬度） */
    locationPreset?: string;
    /** 中心点经度 */
    centerLng: number;
    /** 中心点纬度 */
    centerLat: number;
    /** 缩放级别 (1~18) */
    zoom: number;
  };
  /** 交互控制 */
  interaction: {
    /** 是否允许用户鼠标拖拽平移 */
    draggable: boolean;
    /** 是否允许用户鼠标滚轮缩放 */
    zoomable: boolean;
  };
  /** 散点图层配置 */
  scatter: {
    show: boolean;
    pointColor: string;
    rippleColor: string;
    showRipple: boolean;
    minSize: number;
    maxSize: number;
    showLabel: boolean;
    showTooltip: boolean;
  };
  /** 飞线图层配置 */
  flight: {
    show: boolean;
    lineColor: string;
    lineWidth: number;
  };
}

/** 数据来源类型（DOC-04 §5.1 dataConfig.kind）：静态数据 或 数据集查询，缺省 static */
export type DataKind = 'static' | 'dataset';

/** line / bar 的静态数据（DOC-04 §5.2） */
export interface StaticSeriesValue {
  /** X 轴类目 */
  categories: string[];
  /** 系列集合，每项一个 name + 与 categories 等长的 data */
  series: Array<{ name: string; data: number[] }>;
}

/** pie / ranking / funnel 的静态数据（DOC-04 §5.2） */
export interface StaticItemsValue {
  items: Array<{ name: string; value: number }>;
}

/** stat 指标卡静态数据（DOC-04 §5.2）。value 允许字符串：后端按 dataType 可能返回大数文本 */
export interface StaticStatValue {
  /** 指标名 */
  label: string;
  /** 指标值 */
  value: number | string;
  /** 单位后缀，如「元」 */
  unit?: string;
  /** 同比/环比百分比，正负决定升降样式 */
  compare?: number;
}

/** stat-card 复合趋势指标卡静态数据（DOC-04 §5.2） */
export interface StaticStatCardValue {
  /** 指标名 */
  label: string;
  /** 核心指标值 */
  value: number | string;
  /** 单位后缀，如「人次」或「万元」 */
  unit?: string;
  /** 同比/环比百分比，正负决定升降 */
  compare?: number;
  /** 微趋势 Sparkline 数组 */
  trend?: number[];
}

/** table 静态数据（DOC-04 §5.2），与 QueryResult 的 columns/rows 同构，复用列定义类型 */
export interface StaticTableValue {
  columns: Pick<QueryColumn, 'name' | 'label'>[];
  rows: QueryRow[];
}

/** heat 热力图静态数据（DOC-04 §5.2，M61）：与 ChartData 'heat' 同构的稀疏矩阵 */
export interface StaticHeatValue {
  /** X 轴类目（列维度） */
  xCats: string[];
  /** Y 轴类目（行维度） */
  yCats: string[];
  /** 稀疏单元格：(xIdx, yIdx, value) */
  cells: Array<{ x: number; y: number; value: number }>;
}

/** point 数值散点静态数据（DOC-04 §5.2，M61）：与 ChartData 'point' 同构的 [x, y] 点集 */
export interface StaticPointValue {
  /** X 轴名称（列标签，仅作轴名展示） */
  xName?: string;
  /** Y 轴名称 */
  yName?: string;
  /** 可选多系列，缺省视为单系列 */
  groups?: Array<{ name: string; points: Array<[number, number]> }>;
}

/** text 文本组件静态数据（DOC-04 §5.2） */
export interface StaticTextValue {
  text: string;
}

/**
 * 各组件静态数据载荷的可辨识联合。
 * kind=static 时 value 必须是这里的一种；渲染层按 widget.type 选择解释方式。
 * 注（M53）：image / icon / 装饰族（border/decoration/line-decor/ring-decor/base-decor/
 * divider/badge-decor/title-box）的渲染真值一律在 option，value 仅作 {text:''} 占位，
 * 原镜像类型（StaticImageValue/StaticIconValue/StaticDecorValue/StaticTitleBoxValue/
 * StaticBadgeDecorValue）已删除。
 */
export type StaticValue =
  | StaticSeriesValue
  | StaticItemsValue
  | StaticStatValue
  | StaticStatCardValue
  | StaticTableValue
  | StaticTextValue
  | StaticMapValue
  | StaticHeatValue
  | StaticPointValue;

/** 取数参数：数据集声明的参数名 → 值（DOC-04 §5.1 dataConfig.params） */
export type DataParamValues = Record<string, string>;

/**
 * 组件数据配置（DOC-04 §5.1 dataConfig）。
 * 四段式配置契约的「数据」段。落库为 bi_screen_widget.data_config_json（DOC-02 §93）。
 * 判别联合：kind=dataset 时 datasetId 必填；kind=static 时 value 必填。
 */
export type DataConfig =
  | {
      /** 静态数据源 */
      kind: 'static';
      /** 静态载荷，结构由组件 defaults.ts 决定 */
      value: StaticValue;
      /** 静态数据的字段路径映射（jsonPath，如 metrics.value），与 dataset 模式同语义 */
      mapping?: WidgetMapping;
      /** static 模式下不允许这些字段 */
      datasetId?: never;
      params?: never;
      /** 静态数据通常不轮询；>0 时仅重放同一份 value（保留字段） */
      refreshInterval?: number;
    }
  | {
      /** 数据集取数 */
      kind: 'dataset';
      /** 绑定的数据集 id（直接绑定平台数据集模式） */
      datasetId?: number;
      /** 绑定的大屏数据集非可视组件 ID（Delphi TDataSet 共享模式） */
      datasetWidgetId?: string;
      /** 参数绑定值，必须覆盖数据集所有 required 参数，否则取数返回 B0512 */
      params?: DataParamValues;
      /** 字段映射，决定 QueryResult 如何归一化为组件输入（DOC-04 §5.3） */
      mapping?: WidgetMapping;
      /** 组件级刷新间隔（秒），0 表示不刷新；缺省则回落到 screen.refreshInterval */
      refreshInterval?: number;
      /** dataset 模式下 value 不参与渲染 */
      value?: never;
    };

/**
 * 组件运行时形态（DOC-04 §5.1 + DOC-03 §4.2 关键约定）。
 * 渲染与设计器 store 只认这一形态。
 */
export interface Widget {
  /**
   * 前端唯一 id，一律字符串：
   * 后端已有组件为数字 id 的字符串形式，新拖入组件为 tempId（`w-` + 随机）。
   */
  id: string;
  /** 后端整型主键；undefined 表示尚未落库 */
  serverId?: number;
  /** 所属大屏 id */
  screenId?: number;
  /** 前端临时 id，保存后据此回填 serverId（DOC-04 §3.8） */
  tempId?: string;
  type: WidgetType;
  /** 组件名（图层名） */
  name: string;
  /** 以下坐标与尺寸均为设计分辨率下的逻辑像素 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 层级，越大越靠上；保存时前端重排为连续序列 */
  z: number;
  /** 锁定后不可拖拽、缩放与删除（FR-DSN-08） */
  locked: boolean;
  /** 隐藏后设计态与渲染态都不显示，但保留图层项 */
  hidden: boolean;
  option: WidgetOption;
  dataConfig: DataConfig;
}

/**
 * 提交给后端的组件形态（DOC-04 §3.8 请求体数组元素）。
 * id 有值=更新，仅 tempId 无 id=新建，两者都无=后端用 uuid 生成 tempId 新建；
 * 本次未提交的库中组件将被删除（全量语义）。
 */
export interface WidgetPayload {
  /** 更新已有的后端组件 id */
  id?: number;
  /** 前端临时 id，用于响应回填映射 */
  tempId?: string;
  type: WidgetType;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  locked: boolean;
  hidden: boolean;
  option: WidgetOption;
  dataConfig: DataConfig;
}

/** DOC-04 §3.8 PUT /api/screens/{id}/widgets 请求体 */
export interface SaveWidgetsReq {
  widgets: WidgetPayload[];
}

/**
 * DOC-04 §3.8 保存后的组件回包形态：字段同 WidgetPayload，但 id 一定存在（int64），
 * 且保留 tempId 供前端建立 tempId → id 映射，避免重复创建。
 */
export interface SavedWidget extends WidgetPayload {
  id: number;
  tempId?: string;
  screenId?: number;
}

/**
 * 后端 JSON 中组件的原始形态：id 为 int64。
 * 详情接口（§3.7）与保存回包（§3.8）都用它；保存回包保证 id 存在，详情里 id 也必然存在，
 * 但类型上放宽为可选，避免个别脏数据让整个大屏渲染崩掉（缺 id 时回落到 tempId）。
 */
export type WidgetJson = Omit<SavedWidget, 'id'> & { id?: number };

/** DOC-04 §3.8 组件全量保存响应体 */
export interface SaveWidgetsResp {
  widgets: SavedWidget[];
}

/** DOC-04 §5.1 单个组件新增（POST /screens/{id}/widgets）与更新（PUT /screens/{id}/widgets/{widgetId}）请求体 */
export type WidgetUpsertReq = WidgetPayload;

/**
 * Widget（运行时）→ WidgetPayload（提交）。
 * 有 serverId 带上 id；否则保留 tempId（两者都没有时后端自行生成 tempId）。
 */
export function toWidgetPayload(widget: Widget): WidgetPayload {
  const payload: WidgetPayload = {
    type: widget.type,
    name: widget.name,
    x: widget.x,
    y: widget.y,
    w: widget.w,
    h: widget.h,
    z: widget.z,
    locked: widget.locked,
    hidden: widget.hidden,
    option: widget.option,
    dataConfig: widget.dataConfig,
  };
  if (typeof widget.serverId === 'number') payload.id = widget.serverId;
  if (widget.tempId) payload.tempId = widget.tempId;
  return payload;
}

/**
 * SavedWidget / 后端组件 JSON → Widget（运行时）。
 * 这是 DOC-03 §4.2「后端返回的 number 在 load() 时转字符串，并保留 serverId」的唯一实现处。
 */
/**
 * M53 opacity 单轨迁移：历史上的组件私有 option.opacity（decoration/line-decor/ring-decor/
 * base-decor/border/image/iframe/video/icon）与 option.style.opacity 双写叠乘，
 * 现收敛到 style.opacity 单轨——缺省取私有值，双写取乘积（容器×内层的历史视觉），
 * 迁移后删除私有键。toWidget 是后端 JSON → 运行时 Widget 的唯一入口，保存回包同样经过此处。
 */
function migrateLegacyOpacity(option: WidgetOption | undefined): void {
  if (!option || typeof option !== 'object') return;
  const legacy = (option as { opacity?: unknown }).opacity;
  if (typeof legacy !== 'number' || !Number.isFinite(legacy)) return;
  const style: Partial<WidgetStyleOption> = { ...(option.style ?? {}) };
  const cur = typeof style.opacity === 'number' && Number.isFinite(style.opacity) ? style.opacity : 1;
  style.opacity = Math.round(Math.min(1, Math.max(0, cur * legacy)) * 1000) / 1000;
  option.style = style;
  delete (option as { opacity?: unknown }).opacity;
}

/**
 * M55 borderRadius 单轨迁移：video/image/iframe/border/badge-decor 的私有 option.borderRadius
 * 与 option.style.borderRadius 双写，收敛到 style 单轨——两者都有取 max（外层裁切口径），
 * 迁移后删除私有键。组件渲染保留旧键回读以兼容未走 toWidget 的预览路径。
 */
function migrateLegacyBorderRadius(option: WidgetOption | undefined): void {
  if (!option || typeof option !== 'object') return;
  const legacy = (option as { borderRadius?: unknown }).borderRadius;
  if (typeof legacy !== 'number' || !Number.isFinite(legacy)) return;
  const style: Partial<WidgetStyleOption> = { ...(option.style ?? {}) };
  const cur = typeof style.borderRadius === 'number' && Number.isFinite(style.borderRadius) ? style.borderRadius : 0;
  style.borderRadius = Math.round(Math.min(200, Math.max(0, Math.max(cur, legacy))));
  option.style = style;
  delete (option as { borderRadius?: unknown }).borderRadius;
}

/**
 * M57 装饰族合并：divider（横线）并入 line-decor——静态款 = 关 flow。
 * 样式映射：solid → gradient（通长线）、dashed/dotted → dashed；
 * 方向：horizontal → flowDir right、vertical → flowDir up；线宽钳制 1~12。
 * 原 option 的 title/style 段保留，其余 divider 键删除。
 */
function migrateLegacyDivider(payload: { type: string; option: WidgetOption | undefined }): void {
  if (payload.type !== 'divider') return;
  payload.type = 'line-decor';
  const o = (payload.option ?? {}) as Record<string, unknown>;
  const direction = o.direction === 'vertical' ? 'vertical' : 'horizontal';
  const lineStyle = o.lineStyle === 'dashed' || o.lineStyle === 'dotted' ? o.lineStyle : 'solid';
  const next: Record<string, unknown> = {
    styleType: lineStyle === 'solid' ? 'gradient' : 'dashed',
    flow: false,
    glow: false,
    flowDir: direction === 'vertical' ? 'up' : 'right',
    speed: 3,
    thickness: Math.min(12, Math.max(1, Math.round(Number(o.thickness)) || 2)),
    color: typeof o.color === 'string' && o.color ? o.color : '#4dd0e1',
    subColor: '#e0faff',
  };
  if (payload.option?.style) next.style = payload.option.style;
  if (payload.option?.title) next.title = payload.option.title;
  payload.option = next as WidgetOption;
}

/**
 * M58 tianditu 分组迁移：历史扁平键（layerType/filterTheme/showAnnotation/locationPreset/
 * centerLng/centerLat/zoom/draggable/zoomable）收敛为 base/center/interaction 分组，
 * scatter/flight 原样保留。已分组（存在 base）则幂等跳过。
 */
function migrateTiandituGroups(type: string, option: WidgetOption | undefined): void {
  if (type !== 'tianditu' || !option || typeof option !== 'object') return;
  const o = option as Record<string, unknown>;
  if (o.base && typeof o.base === 'object') return;
  o.base = {
    layerType: (o.layerType as TiandituWidgetOption['base']['layerType']) ?? 'vec',
    filterTheme: (o.filterTheme as TiandituWidgetOption['base']['filterTheme']) ?? 'dark-tech',
    showAnnotation: o.showAnnotation !== false,
  };
  o.center = {
    ...(typeof o.locationPreset === 'string' && o.locationPreset ? { locationPreset: o.locationPreset } : {}),
    centerLng: typeof o.centerLng === 'number' ? o.centerLng : 108.9,
    centerLat: typeof o.centerLat === 'number' ? o.centerLat : 34.2,
    zoom: typeof o.zoom === 'number' ? o.zoom : 4,
  };
  o.interaction = {
    draggable: o.draggable !== false,
    zoomable: o.zoomable !== false,
  };
  delete o.layerType;
  delete o.filterTheme;
  delete o.showAnnotation;
  delete o.locationPreset;
  delete o.centerLng;
  delete o.centerLat;
  delete o.zoom;
  delete o.draggable;
  delete o.zoomable;
}

export function toWidget(payload: WidgetJson): Widget {
  const id = String(payload.id ?? payload.tempId ?? '');
  migrateLegacyDivider(payload);
  migrateLegacyOpacity(payload.option);
  migrateLegacyBorderRadius(payload.option);
  migrateTiandituGroups(payload.type, payload.option);
  const option = payload.option;
  return {
    id,
    ...(typeof payload.id === 'number' ? { serverId: payload.id } : {}),
    ...(payload.screenId !== undefined ? { screenId: payload.screenId } : {}),
    ...(payload.tempId ? { tempId: payload.tempId } : {}),
    type: payload.type,
    name: payload.name,
    x: payload.x,
    y: payload.y,
    w: payload.w,
    h: payload.h,
    z: payload.z,
    locked: payload.locked,
    hidden: payload.hidden,
    option,
    dataConfig: payload.dataConfig,
  };
}
