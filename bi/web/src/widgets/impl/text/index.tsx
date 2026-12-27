/**
 * text 文本组件（DOC-01 §4.7 / DOC-03 §7.1）
 * 扩展高级视觉：双色文字渐变、霓虹发光阴影、字间距、跑马灯滚动、前置装饰标与单行独占配置。
 */
import { useTranslation } from 'react-i18next';
import type { StaticTextValue } from '@/types/widget';
import type { WidgetDef, WidgetRenderProps, WidgetConfigProps } from '../../types';
import { renderTemplate } from '../../adapters/template';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';

const EMPTY: StaticTextValue = { text: '点击右侧配置修改文本' };

export interface TextWidgetOption {
  fontSize?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  lineHeight?: number;
  letterSpacing?: number;
  // 高级大屏视觉扩展
  gradient?: boolean;
  gradientStart?: string;
  gradientEnd?: string;
  gradientDir?: 'horizontal' | 'vertical';
  glow?: boolean;
  glowColor?: string;
  glowRadius?: number;
  marquee?: boolean;
  marqueeSpeed?: number;
  prefixMark?: 'none' | 'bar' | 'dot' | 'diamond';
  prefixColor?: string;
  /** dataset 模式的展示模板：`{字段名}` 插值引用首行数据，支持点路径（如 {start.count}） */
  dataTemplate?: string;
  style?: {
    fontFamily?: string;
    fontSize?: number;
    textColor?: string;
    fontWeight?: 'normal' | '500' | 'bold';
  };
}

export function normalizeTextOption(raw: unknown): Required<Omit<TextWidgetOption, 'style' | 'fontSize' | 'color' | 'bold' | 'dataTemplate'>> {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<TextWidgetOption>;
  return {
    align: o.align === 'center' || o.align === 'right' ? o.align : 'left',
    lineHeight: typeof o.lineHeight === 'number' ? Math.max(1, Math.min(3, o.lineHeight)) : 1.5,
    letterSpacing: typeof o.letterSpacing === 'number' ? Math.max(0, o.letterSpacing) : 0,
    gradient: Boolean(o.gradient),
    gradientStart: typeof o.gradientStart === 'string' && o.gradientStart ? o.gradientStart : '#00f2fe',
    gradientEnd: typeof o.gradientEnd === 'string' && o.gradientEnd ? o.gradientEnd : '#4facfe',
    gradientDir: o.gradientDir === 'vertical' ? 'vertical' : 'horizontal',
    glow: Boolean(o.glow),
    glowColor: typeof o.glowColor === 'string' && o.glowColor ? o.glowColor : '#00f2fe',
    glowRadius: typeof o.glowRadius === 'number' ? Math.max(0, Math.min(40, o.glowRadius)) : 10,
    marquee: Boolean(o.marquee),
    marqueeSpeed: typeof o.marqueeSpeed === 'number' ? Math.max(2, Math.min(30, o.marqueeSpeed)) : 10,
    prefixMark: o.prefixMark === 'bar' || o.prefixMark === 'dot' || o.prefixMark === 'diamond' ? o.prefixMark : 'none',
    prefixColor: typeof o.prefixColor === 'string' && o.prefixColor ? o.prefixColor : '#00f2fe',
  };
}

/* ---------- 渲染器 ---------- */

function TextRender({ widget, data, result }: WidgetRenderProps) {
  let textContent = '';
  if (widget.dataConfig.kind === 'dataset') {
    const template = typeof widget.option.dataTemplate === 'string' ? widget.option.dataTemplate : '';
    if (template) {
      // 模板插值优先：{字段名} 引用首行数据（点路径即组件级 jsonPath）
      textContent = renderTemplate(template, result?.rows[0]);
    } else if (data.kind === 'stat') {
      textContent = String(data.value ?? '');
    } else if (data.kind === 'table' && data.rows.length > 0) {
      const firstRow = data.rows[0];
      const firstCol = data.columns[0]?.name;
      textContent = firstRow && firstCol ? String(firstRow[firstCol] ?? '') : '';
    } else if (data.kind === 'series' && data.series.length > 0) {
      const firstVal = data.series[0]?.data?.[0];
      textContent = firstVal !== undefined ? String(firstVal) : '';
    } else if (data.kind === 'items' && data.items.length > 0) {
      const firstItem = data.items[0];
      textContent = firstItem ? `${firstItem.name ?? ''}: ${firstItem.value ?? ''}` : '';
    } else {
      textContent = '';
    }
  } else {
    const value = widget.dataConfig.kind === 'static' ? (widget.dataConfig.value as StaticTextValue) : EMPTY;
    textContent = value?.text || '点击右侧配置修改文本';
  }

  const option = (widget.option ?? {}) as TextWidgetOption;
  const opt = normalizeTextOption(option);
  const s = option.style ?? {};
  const weight = s.fontWeight === 'bold' ? 700 : s.fontWeight === '500' ? 500 : undefined;

  const baseFontSize = s.fontSize ?? option.fontSize ?? 24;
  const baseColor = s.textColor ?? option.color ?? '#e6edf7';

  // 渐变样式
  const gradientStyle: React.CSSProperties = opt.gradient
    ? {
        backgroundImage: `linear-gradient(${opt.gradientDir === 'vertical' ? '180deg' : '90deg'}, ${opt.gradientStart}, ${opt.gradientEnd})`,
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
      }
    : {};

  // 发光阴影
  const glowStyle: React.CSSProperties = opt.glow
    ? {
        textShadow: `0 0 ${opt.glowRadius}px ${opt.glowColor}`,
      }
    : {};

  // 前置装饰标
  const renderPrefix = () => {
    if (opt.prefixMark === 'bar') {
      return (
        <span
          className="mr-2 inline-block h-[0.8em] w-1 rounded-sm shrink-0"
          style={{ backgroundColor: opt.prefixColor }}
        />
      );
    }
    if (opt.prefixMark === 'dot') {
      return (
        <span
          className="mr-2 inline-block size-2 rounded-full shrink-0 animate-pulse"
          style={{ backgroundColor: opt.prefixColor, boxShadow: `0 0 6px ${opt.prefixColor}` }}
        />
      );
    }
    if (opt.prefixMark === 'diamond') {
      return (
        <span
          className="mr-2 inline-block size-2.5 rotate-45 shrink-0"
          style={{ backgroundColor: opt.prefixColor }}
        />
      );
    }
    return null;
  };

  const content = (
    <div
      className="flex items-center"
      style={{
        ...gradientStyle,
        ...glowStyle,
      }}
    >
      {renderPrefix()}
      <span>{textContent || (widget.dataConfig.kind === 'dataset' ? '' : '文本')}</span>
    </div>
  );

  return (
    <div
      className="flex h-full w-full items-center select-none overflow-hidden"
      style={{
        fontSize: `${baseFontSize}px`,
        color: baseColor,
        fontFamily: s.fontFamily,
        fontWeight: weight ?? (option.bold ? 600 : 400),
        justifyContent: opt.align === 'center' ? 'center' : opt.align === 'right' ? 'flex-end' : 'flex-start',
        lineHeight: opt.lineHeight,
        letterSpacing: `${opt.letterSpacing}px`,
        whiteSpace: opt.marquee ? 'nowrap' : 'pre-wrap',
      }}
    >
      {opt.marquee ? (
        <div
          className="inline-block whitespace-nowrap"
          style={{
            animation: `bi-line-march-h ${opt.marqueeSpeed}s linear infinite`,
          }}
        >
          {content}
        </div>
      ) : (
        content
      )}
    </div>
  );
}

/* ---------- 配置面板 ---------- */

function TextConfig({ widget, onChange, onDataConfigChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const value = widget.dataConfig.kind === 'static' ? (widget.dataConfig.value as StaticTextValue) : EMPTY;
  const option = (widget.option ?? {}) as TextWidgetOption;
  const opt = normalizeTextOption(option);

  const patch = (p: Partial<TextWidgetOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      {widget.dataConfig.kind === 'dataset' ? (
        <label className="flex flex-col gap-1 text-ink-2">
          <span className="shrink-0 whitespace-nowrap font-medium text-ink">{t('text.config.dataTemplate')}</span>
          <textarea
            className="w-full rounded border border-line bg-canvas p-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            rows={3}
            placeholder={t('text.config.dataTemplatePlaceholder')}
            value={typeof option.dataTemplate === 'string' ? option.dataTemplate : ''}
            onChange={(e) => patch({ dataTemplate: e.target.value })}
          />
          <span className="leading-4 text-ink-3">
            {t('text.config.dataTemplateHint')}
          </span>
        </label>
      ) : (
        <label className="flex flex-col gap-1 text-ink-2">
          <span className="shrink-0 whitespace-nowrap font-medium text-ink">{t('text.config.content')}</span>
          <textarea
            className="w-full rounded border border-line bg-canvas p-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            rows={3}
            value={value.text}
            onChange={(e) =>
              onDataConfigChange({ kind: 'static', value: { ...value, text: e.target.value } })
            }
          />
        </label>
      )}

      {/* 对齐方式 */}
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.align')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.align}
          onChange={(val) => patch({ align: val as 'left' | 'center' | 'right' })}
          options={[
            { value: 'left', label: t('text.align.left') },
            { value: 'center', label: t('text.align.center') },
            { value: 'right', label: t('text.align.right') },
          ]}
        />
      </label>

      {/* 字间距 */}
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.letterSpacing')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={0}
            max={30}
            value={opt.letterSpacing}
            onChange={(v) => patch({ letterSpacing: v ?? 0 })}
          />
        </div>
      </label>

      {/* 行高 */}
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.lineHeight')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={1}
            max={3}
            step={0.1}
            value={opt.lineHeight}
            onChange={(v) => patch({ lineHeight: v ?? 1.5 })}
          />
        </div>
      </label>

      {/* 前置装饰标 */}
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.prefixMark')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.prefixMark}
          onChange={(val) => patch({ prefixMark: val as any })}
          options={[
            { value: 'none', label: t('text.prefix.none') },
            { value: 'bar', label: t('text.prefix.bar') },
            { value: 'dot', label: t('text.prefix.dot') },
            { value: 'diamond', label: t('text.prefix.diamond') },
          ]}
        />
      </label>

      {opt.prefixMark !== 'none' ? (
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('text.config.prefixColor')}</span>
          <ColorInput
                      value={opt.prefixColor}
                      onChange={(v) => patch({ prefixColor: v })}
                      className="w-40"
          />
        </label>
      ) : null}

      {/* 双色文字渐变 */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.gradient')}</span>
        <Switch size="sm" checked={opt.gradient} onChange={(checked) => patch({ gradient: checked })} />
      </div>

      {opt.gradient ? (
        <>
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('text.config.gradientStart')}</span>
            <ColorInput
                          value={opt.gradientStart}
                          onChange={(v) => patch({ gradientStart: v })}
                          className="w-40"
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('text.config.gradientEnd')}</span>
            <ColorInput
                          value={opt.gradientEnd}
                          onChange={(v) => patch({ gradientEnd: v })}
                          className="w-40"
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('text.config.gradientDir')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={opt.gradientDir}
              onChange={(val) => patch({ gradientDir: val as any })}
              options={[
                { value: 'horizontal', label: t('text.gradDir.horizontal') },
                { value: 'vertical', label: t('text.gradDir.vertical') },
              ]}
            />
          </label>
        </>
      ) : null}

      {/* 霓虹发光阴影 */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.glow')}</span>
        <Switch size="sm" checked={opt.glow} onChange={(checked) => patch({ glow: checked })} />
      </div>

      {opt.glow ? (
        <>
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('text.config.glowColor')}</span>
            <ColorInput
                          value={opt.glowColor}
                          onChange={(v) => patch({ glowColor: v })}
                          className="w-40"
            />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('text.config.glowRadius')}</span>
            <div className="w-40 shrink-0">
              <NumberInput
                size="sm"
                min={1}
                max={40}
                value={opt.glowRadius}
                onChange={(v) => patch({ glowRadius: v ?? 10 })}
              />
            </div>
          </label>
        </>
      ) : null}

      {/* 跑马灯平滑滚动 */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.marquee')}</span>
        <Switch size="sm" checked={opt.marquee} onChange={(checked) => patch({ marquee: checked })} />
      </div>

      {opt.marquee ? (
        <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('text.config.marqueeSpeed')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={2}
              max={30}
              value={opt.marqueeSpeed}
              onChange={(v) => patch({ marqueeSpeed: v ?? 10 })}
            />
          </div>
        </label>
      ) : null}
    </div>
  );
}

export const textDef: WidgetDef = {
  type: 'text',
  label: '文本',
  icon: 'text',
  group: 'text',
  size: { w: 300, h: 80 },
  slots: [],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 16 },
      style: {
                bgColor: 'transparent',
        borderRadius: 4,
        opacity: 1,
        fontSize: 24,
        textColor: '#e6edf7',
        fontWeight: 'normal',
      },
      align: 'left',
      lineHeight: 1.5,
      letterSpacing: 0,
      gradient: false,
      glow: false,
      marquee: false,
      prefixMark: 'none',
    },
    dataConfig: { kind: 'static', value: EMPTY },
  }),
  Render: TextRender,
  Config: TextConfig,
};
