# 06 · 组件物料属性设计规范

| 项目 | 内容 |
| --- | --- |
| 文档编号 | DOC-06 |
| 版本 | v1.0 |
| 日期 | 2026-09-04 |
| 适用范围 | `web/src/widgets/impl/` 全部组件的 option 属性设计、Config 面板与渲染消费 |
| 关联 | [组件属性审查报告](../.work/reports/20260904-widget-property-audit.md) · DOC-03 §7.1 WidgetDef |

> 本文档是组件属性设计的契约（M54 起）。新增组件或改动既有属性时必须遵守；
> 审查报告 §7 阶段三的存量收敛以此为目标形态。

---

## 1. 真值源与四段式

1. **渲染真值唯一**：组件渲染只读 `widget.option` 与 `widget.dataConfig`。
   - 可视外观一律放 `option.style.*`（容器级：bgColor/borderRadius/opacity/字体排版等）；
   - 组件私有语义字段放 `option` 顶层或分组的私有键（如 `option.chart.*`、`option.scatter`）；
   - **禁止**在同一语义上同时出现私有键与 `style.*` 键（历史双轨见 §6 迁移表）。
2. **dataConfig.value 不做镜像**：渲染真值在 option 的组件（装饰族/image/icon/iframe），
   `dataConfig.value` 仅写 `{ kind: 'static', value: { text: '' } }` 占位，禁止把 option 字段复制进 value。
3. **`option.title` 归属**：默认由渲染器渲染通用标题条、面板提供通用「标题设置」段；
   自带标题系统的组件必须在 `WidgetDef` 声明 `ownTitle: true`（如 ranking），并自行提供标题编辑 UI。

## 2. 命名

| 语义 | 规范名 | 禁用别名 |
| --- | --- | --- |
| 字号 | `fontSize`（style 段或私有段二选一） | size / timeFontSize（存量兼容除外） |
| 文字颜色 | `textColor` | color（私有段指「主色」时允许，如 gauge.color） |
| 时长 | `xxxMs`（毫秒）或 `xxxSec`（秒），名字必须带单位 | 裸 `interval` 跨单位复用 |
| 比例/透明度 | `opacity` 0~1（只允许 style 段）；百分比交互在面板层换算 | 私有 opacity |
| 角度 | `xxxDegrees`（0~360） | 裸 `rotate` 表达角度 |
| 距离/厚度 | `xxx` + 注释标注 px | — |
| 开关 | 动词开头或 `show/enable` 前缀：`showLabel` / `enableThreshold` | 裸名词布尔 |

- 同一对象内**布尔默认方向必须统一**：默认关（`=== true` 判定）或默认开（`!== false` 判定）二选一，
  新增键一律默认关、显式开启（`enabled`/`show` 类语义除外，允许默认开并在 defaults 显式写 `true`）。
- 禁止 boolean + 枚举双字段表达同一变量（反例：`useGrouping` + `groupingSeparator`，应合并为单枚举）。

## 3. defaults 与渲染兜底

1. **Render 消费的每一个字段必须在 `defaults()` 显式声明**（含值为默认关的布尔），
   禁止依赖渲染端 `??` / `=== true` 兜底作为字段的唯一出处。
2. 渲染端兜底仍需保留（防历史脏数据），但**兜底值必须与 defaults 一致**；
   面板控件默认值、defaults、渲染兜底三者不允许出现两个以上不同值。
3. `ConfigPanel` 通用段的 fallback 不得写死与组件惯例相悖的值（如背景 `transparent`）。

## 4. normalize 与兼容迁移

1. 组件 option 含枚举/数值夹取语义时，**必须提供 `normalizeXxxOption` 纯函数**（导出供单测），
   Render 与 Config 共用；禁止在 Render/Config 两处各自手写钳制。
2. 键名更名时旧键**只读不写**：新键缺省时回读旧键（`opt.newKey ?? opt.oldKey ?? 默认`），
   配置写入一律写新键；数据落库的最终清洗统一在 `types/widget.ts` 的 `toWidget`（唯一入口）。
3. 禁止以 `as XxxOption` 强转绕过必填校验；分组对象（如 scatter/flight）用 normalize 补全。

## 5. 配置面板（Config）

1. 私有控件一律使用 `components/ui` 的 `NumberInput / Switch / ColorInput / Select`，
   禁止裸 `<input type=checkbox/number>` 与裸色值文本框。
2. 渲染消费的字段必须有控件；无 UI 暴露意图的字段不应在 option 中保留（死字段不入库）。
3. 同屏禁止出现两个语义相同的控件（如私有「不透明度」+ 通用「不透明度」）。
4. 分组对象的更新必须经 helper（如 `patchScatter({ showLabel: checked })`），
   禁止在每个 onChange 手写完整字段字面量（防新增键被遗漏、防硬编码 `show: true`）。

## 6. 存量收敛目标（阶段三剩余项）

| 项 | 现状 → 目标 |
| --- | --- |
| opacity 双轨 | ✅ 已完成（M53）：私有键经 toWidget 乘积迁移入 style.opacity |
| borderRadius 双轨 | ✅ 已完成（M55）：border/badge-decor/video/image/iframe 私有键经 toWidget 取 max 迁移入 style.borderRadius |
| bgColor 双轨 | border/badge 的内层底色保留私有语义；其余组件收敛 style 段（待批次） |
| 动效建模五套 | 收敛为 `entrance`（入场）+ `effect`（循环装饰动效，取代 flow/speed/breath 等五种私有建模） |
| legend/tooltip 三套 | funnel/radar 迁入 chartBase 公共字段体系 |
| 装饰族重叠 | ✅ 已完成（M57）：divider 并入 line-decor（toWidget 迁移，静态款 = 关 flow），物料面板移除横线 |
| 联动三套 | timer 降级为「定时发事件」最小实现，目标刷新统一走事件管线（支持 `g-` 编组） |
| dataset 三条绑定路径 | 收敛为 dataConfig 单通道；dataset 非可视组件定位为共享数据源特例 |
| tianditu 扁平大对象 | ✅ 已完成（M58）：option 分组 base/center/interaction/scatter/flight + normalize + Config patch helper |
| 脏键清洗 | ✅ 合并策略已表化（M55 MERGE_KEYS）；load 时未知键清洗待批次 |
