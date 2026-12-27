/**
 * 组件注册表核心（DOC-03 §7.1）：与具体组件实现解耦，避免 circular dependency。
 *
 * 职责：
 *  - 维护 WidgetDef 注册表（byType + defs 数组）
 *  - 提供查询/注册 API
 *
 * 新增组件流程（保持不变）：
 *  1. 在 impl/<type>/index.tsx 中定义 WidgetDef 并 export
 *  2. 在 registry.tsx 中 import 并调用 registerWidgetDef()
 *
 * registry-core.ts 不 import 任何组件实现，因此 editor.ts 可安全地 import 此文件，
 * 不会形成 registry → tianditu → useWidgetEvents → editor → registry 的循环依赖。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetType } from '@/types/widget';
import type { WidgetDef } from './types';

const defs: WidgetDef[] = [];

const byType = new Map<WidgetType, WidgetDef>();

/** 未注册类型的兜底渲染（历史数据里出现新类型时不至于白屏） */
const FALLBACK: WidgetDef = {
  type: 'text',
  label: '未注册组件',
  icon: 'warning',
  group: 'decor',
  size: { w: 200, h: 80 },
  slots: [],
  defaults: () => ({
    option: {},
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: () => {
    const { t } = useTranslation('widgets');
    return (
      <div className="flex items-center justify-center size-full text-xs text-ink-3 bg-canvas/50">
        {t('fallback.unregistered')}
      </div>
    );
  },
};

export function registerWidgetDef(def: WidgetDef): void {
  defs.push(def);
  byType.set(def.type, def);
}

export function getWidgetDef(type: WidgetType): WidgetDef {
  return byType.get(type) ?? FALLBACK;
}

export function isRegistered(type: WidgetType): boolean {
  return byType.has(type);
}

/** 组件面板清单（按注册顺序） */
export function listWidgetDefs(): WidgetDef[] {
  return defs;
}

/** 新建组件的名称序号：同类第 N 个叫「折线图 N」 */
export function nextWidgetName(type: WidgetType, existingNames: string[]): string {
  const def = getWidgetDef(type);
  const count = existingNames.filter((name) => name.startsWith(def.label)).length;
  return count === 0 ? def.label : `${def.label} ${count + 1}`;
}