/**
 * 图标组件（icon）：从内置离线图标库选取单枚 SVG 图标渲染。
 * 图形数据编译期内嵌（widgets/impl/icon/library.ts），运行时零网络请求；
 * 支持颜色/线宽/旋转/旋转动画/底衬定制，并可下载单图标 SVG 与整库 JSON 文件。
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';
import {
  ICON_CATEGORIES,
  buildIconSvg,
  exportLibraryJson,
  getIcon,
  searchIcons,
  type IconCategory,
} from './library';

export interface IconOption {
  /** 图标名（library.ts 唯一名） */
  icon: string;
  /** 描边色 */
  color: string;
  /** 线宽（24 网格），0.5~4 */
  strokeWidth: number;
  /** 旋转角度 0~360 */
  rotate: number;
  /** 绕中心持续旋转动画 */
  spin: boolean;
  /** 底衬形状 */
  bgShape: 'none' | 'circle' | 'rounded';
  /** 底衬色 */
  bgColor: string;
  /** 内边距百分比（0~40，相对组件宽度） */
  /** 图标内缩留白（占容器 %，0~40）；旧数据兼容读 option.padding */
  insetRatio: number;
  /** @deprecated 旧键名，与 style.padding（px）同名异义 */
  padding?: number;
  /** 整体不透明度 0~1 */
}

const DEFAULT_ICON_OPT: IconOption = {
  icon: 'chart',
  color: '#4dd0e1',
  strokeWidth: 2,
  rotate: 0,
  spin: false,
  bgShape: 'none',
  bgColor: 'rgba(77, 208, 225, 0.12)',
  insetRatio: 8,
};

/** 触发浏览器下载（Blob + a[download]，纯前端零依赖） */
function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const iconDef: WidgetDef = {
  type: 'icon',
  label: '图标',
  icon: 'decoration',
  group: 'decor',
  size: { w: 80, h: 80 },
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_ICON_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 0, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: IconRender,
  Config: IconConfig,
};

function IconRender({ widget }: WidgetRenderProps) {
  const opt: IconOption = { ...DEFAULT_ICON_OPT, ...(widget.option as Partial<IconOption>) };
  const icon = getIcon(opt.icon) ?? getIcon('chart')!;

  return (
    <div className="relative flex size-full items-center justify-center overflow-hidden" >
      {opt.bgShape !== 'none' ? (
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: opt.bgColor,
            borderRadius: opt.bgShape === 'circle' ? '50%' : 12,
          }}
        />
      ) : null}
      {/* 内层 svg 依赖 viewBox 的 xMidYMid meet 语义做等比 contain，不感知画布缩放 */}
      <div
        className="relative flex size-full items-center justify-center"
        style={{ padding: `${Math.min(40, Math.max(0, opt.insetRatio ?? opt.padding ?? 8))}%`, transform: `rotate(${opt.rotate}deg)` }}
      >
        <svg
          viewBox="0 0 24 24"
          width="100%"
          height="100%"
          fill="none"
          stroke="currentColor"
          strokeWidth={opt.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={opt.spin ? 'animate-[bi-rotate_2s_linear_infinite]' : undefined}
          style={{ color: opt.color }}
          aria-hidden
        >
          <path d={icon.d} />
        </svg>
      </div>
    </div>
  );
}

function IconPreviewSvg({ d, color, strokeWidth = 2 }: { d: string; color: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ color }}
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

function IconConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt: IconOption = { ...DEFAULT_ICON_OPT, ...(widget.option as Partial<IconOption>) };
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<IconCategory | 'all'>('all');
  const results = useMemo(() => searchIcons(query, cat), [query, cat]);
  const current = getIcon(opt.icon) ?? getIcon('chart')!;

  const patch = (p: Partial<IconOption>) => onChange(p);
  const inputClass = 'h-8 w-full rounded border border-line bg-canvas px-2 text-13 text-ink';

  return (
    <div className="flex flex-col gap-3 text-13 text-ink-2">
      {/* 图标选择器：搜索 + 分类筛选 + 网格预览 */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span>{t('icon.config.picker')}</span>
          <span className="text-11 text-ink-3">{current.name}</span>
        </div>
        <input
          type="text"
          className={inputClass}
          placeholder={t('icon.config.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex flex-wrap gap-1">
          {(['all', ...ICON_CATEGORIES.map((c) => c.key)] as Array<IconCategory | 'all'>).map((key) => {
            const label = key === 'all' ? t('icon.category.all') : t(`icon.category.${key}`);
            const active = cat === key;
            return (
              <button
                key={key}
                type="button"
                className={`rounded border px-1.5 py-0.5 text-11 ${
                  active ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink-2 hover:border-brand/50'
                }`}
                onClick={() => setCat(key)}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto rounded border border-line bg-canvas p-1.5">
          {results.map((icon) => {
            const active = icon.name === opt.icon;
            return (
              <button
                key={icon.name}
                type="button"
                title={`${icon.name} · ${icon.keywords}`}
                className={`flex aspect-square items-center justify-center rounded p-1 ${
                  active ? 'border border-brand bg-brand/10' : 'border border-transparent hover:border-line'
                }`}
                onClick={() => patch({ icon: icon.name })}
              >
                <IconPreviewSvg d={icon.d} color={opt.color} strokeWidth={opt.strokeWidth} />
              </button>
            );
          })}
          {results.length === 0 ? (
            <div className="col-span-6 py-6 text-center text-11 text-ink-3">{t('icon.config.noMatch')}</div>
          ) : null}
        </div>

        {/* 图标库文件下载 */}
        <div className="flex flex-col gap-1.5 pt-1">
          <button
            type="button"
            className="w-full rounded border border-line py-1.5 text-xs text-ink-2 hover:border-brand/50 hover:text-brand transition-colors"
            onClick={() =>
              downloadText(
                `bi-icon-${current.name}.svg`,
                buildIconSvg(current.name, { color: opt.color, strokeWidth: opt.strokeWidth }),
                'image/svg+xml',
              )
            }
          >
            {t('icon.config.downloadSvg')}
          </button>
          <button
            type="button"
            className="w-full rounded border border-line py-1.5 text-xs text-ink-2 hover:border-brand/50 hover:text-brand transition-colors"
            onClick={() =>
              downloadText(
                `bi-icon-library-${new Date().toISOString().slice(0, 10)}.json`,
                exportLibraryJson(),
                'application/json',
              )
            }
          >
            {t('icon.config.downloadJson')}
          </button>
        </div>
      </div>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('icon.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('icon.config.strokeWidth')}</span>
        <input
          type="number"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          min={0.5}
          max={4}
          step={0.5}
          value={opt.strokeWidth}
          onChange={(e) => patch({ strokeWidth: Math.min(4, Math.max(0.5, Number(e.target.value) || 2)) })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('icon.config.rotate')}</span>
        <input
          type="number"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          min={0}
          max={360}
          value={opt.rotate}
          onChange={(e) => patch({ rotate: Math.min(360, Math.max(0, Number(e.target.value) || 0)) })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('icon.config.insetRatio')}</span>
        <input
          type="number"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          min={0}
          max={40}
          value={opt.insetRatio ?? opt.padding ?? 8}
          onChange={(e) => patch({ insetRatio: Math.min(40, Math.max(0, Number(e.target.value) || 0)) })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('icon.config.bgShape')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.bgShape}
          onChange={(val) => patch({ bgShape: val as IconOption['bgShape'] })}
          options={[
            { value: 'none', label: t('icon.bgShape.none') },
            { value: 'circle', label: t('icon.bgShape.circle') },
            { value: 'rounded', label: t('icon.bgShape.rounded') },
          ]}
        />
      </label>

            {opt.bgShape !== 'none' ? (
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('icon.config.bgColor')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.bgColor}
            onChange={(e) => patch({ bgColor: e.target.value })}
            placeholder="rgba(77, 208, 225, 0.12)"
          />
        </label>
      ) : null}

      <label className="flex cursor-pointer items-center justify-between gap-2 pt-1">
        <span className="shrink-0 whitespace-nowrap">{t('icon.config.spin')}</span>
        <input
          type="checkbox"
          checked={opt.spin}
          onChange={(e) => patch({ spin: e.target.checked })}
        />
      </label>
    </div>
  );
}
