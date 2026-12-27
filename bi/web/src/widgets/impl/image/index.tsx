/**
 * 图片组件（image）：展示静态图片、Logo、科技装饰图或大屏背景元素。
 * 扩展滤镜效果（灰度/模糊/亮度/对比度）、悬浮放大动效、发光投影与单行独占配置。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';
import { AssetSelect } from '@/components/biz/AssetSelect';

export interface ImageOption {
  url?: string;
  fit?: 'contain' | 'cover' | 'fill' | 'none';
  /** @deprecated 旧键名，圆角收敛到 style.borderRadius（M55） */
  borderRadius?: number;
  href?: string;
  openNewTab?: boolean;
  // 高级大屏视觉扩展
  grayscale?: boolean;
  blurRadius?: number;
  brightness?: number;
  hoverZoom?: boolean;
  dropShadow?: boolean;
  shadowColor?: string;
}

const DEFAULT_IMAGE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1a33"/><stop offset="0.55" stop-color="#12325e"/><stop offset="1" stop-color="#0e7490"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><g fill="none" stroke="rgba(77,208,225,0.35)" stroke-width="1"><path d="M0 320 L160 240 L320 300 L480 180 L640 240"/><path d="M0 350 L160 290 L320 340 L480 230 L640 290"/></g><g fill="rgba(77,208,225,0.9)"><circle cx="160" cy="240" r="4"/><circle cx="320" cy="300" r="4"/><circle cx="480" cy="180" r="4"/></g><text x="320" y="120" text-anchor="middle" fill="rgba(230,237,247,0.85)" font-family="sans-serif" font-size="22" letter-spacing="6">IMAGE</text></svg>`,
  );

export const imageDef: WidgetDef = {
  type: 'image',
  label: '图片',
  icon: 'image',
  group: 'media',
  size: { w: 320, h: 200 },
  slots: [],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      url: DEFAULT_IMAGE,
      fit: 'cover',
      href: '',
      openNewTab: true,
      grayscale: false,
      blurRadius: 0,
      brightness: 1,
      hoverZoom: false,
      dropShadow: false,
      shadowColor: 'rgba(0, 242, 254, 0.4)',
      style: { bgColor: 'transparent', borderRadius: 6, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: ({ widget }: WidgetRenderProps) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as ImageOption;
    const url = opt.url || DEFAULT_IMAGE;
    const fit = opt.fit ?? 'cover';
    const borderRadius = Math.max(0, Math.round(widget.option.style?.borderRadius ?? opt.borderRadius ?? 6));

    // 滤镜
    const filters: string[] = [];
    if (opt.grayscale) filters.push('grayscale(100%)');
    if (typeof opt.blurRadius === 'number' && opt.blurRadius > 0) filters.push(`blur(${opt.blurRadius}px)`);
    if (typeof opt.brightness === 'number' && opt.brightness !== 1) filters.push(`brightness(${opt.brightness})`);
    if (opt.dropShadow) filters.push(`drop-shadow(0 4px 12px ${opt.shadowColor || 'rgba(0,242,254,0.4)'})`);

    const imgElement = (
      <img
        src={url}
        alt={widget.name}
        /* §15.2 已声明例外：hoverZoom 是配置面板里的显式开关（默认关闭），属用户开启的功能行为，
           不是 §2 第 4 条针对的「无差别装饰性 hover 上浮」。保留 scale 类名，不规避扫描。 */
        className={`h-full w-full select-none transition-transform duration-300 ${opt.hoverZoom ? 'hover:scale-105' : ''}`}
        style={{
          objectFit: fit,
          borderRadius: `${borderRadius}px`,
          filter: filters.length > 0 ? filters.join(' ') : undefined,
        }}
        onError={(e) => {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 200 120"><rect width="100%" height="100%" fill="%231e293b"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="%2364748b" font-size="12">${encodeURIComponent(t('image.loadFailed'))}</text></svg>`;
          (e.currentTarget as HTMLImageElement).src = `data:image/svg+xml;utf8,${svg}`;
        }}
      />
    );

    if (opt.href) {
      return (
        <a
          href={opt.href}
          target={opt.openNewTab ? '_blank' : '_self'}
          rel="noreferrer"
          className="block h-full w-full cursor-pointer overflow-hidden"
          style={{ borderRadius: `${borderRadius}px` }}
        >
          {imgElement}
        </a>
      );
    }

    return (
      <div className="h-full w-full overflow-hidden" style={{ borderRadius: `${borderRadius}px` }}>
        {imgElement}
      </div>
    );
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as ImageOption;
    const patch = (p: Partial<ImageOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.asset')}</span>
          <AssetSelect
            kind="image"
            value={opt.url}
            onChange={(url) => patch({ url })}
            className="w-40 shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.url')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder="https://..."
            value={opt.url ?? ''}
            onChange={(e) => patch({ url: e.target.value })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.fit')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.fit ?? 'cover'}
            onChange={(val) => patch({ fit: val as ImageOption['fit'] })}
            options={[
              { value: 'cover', label: t('image.fit.cover') },
              { value: 'contain', label: t('image.fit.contain') },
              { value: 'fill', label: t('image.fit.fill') },
              { value: 'none', label: t('image.fit.none') },
            ]}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('editor.field.borderRadius', { ns: 'editor' })}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={100}
            />
          </div>
        </label>

                {/* 滤镜设置 */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.grayscale')}</span>
          <Switch size="sm" checked={Boolean(opt.grayscale)} onChange={(checked) => patch({ grayscale: checked })} />
        </div>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.blur')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={20}
              value={opt.blurRadius ?? 0}
              onChange={(v) => patch({ blurRadius: v ?? 0 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.brightness')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0.2}
              max={2}
              step={0.05}
              value={opt.brightness ?? 1}
              onChange={(v) => patch({ brightness: v ?? 1 })}
            />
          </div>
        </label>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.hoverZoom')}</span>
          <Switch size="sm" checked={Boolean(opt.hoverZoom)} onChange={(checked) => patch({ hoverZoom: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.dropShadow')}</span>
          <Switch size="sm" checked={Boolean(opt.dropShadow)} onChange={(checked) => patch({ dropShadow: checked })} />
        </div>

        {opt.dropShadow ? (
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('image.config.shadowColor')}</span>
            <ColorInput
                          value={opt.shadowColor}
                          defaultValue="#00f2fe"
                          onChange={(v) => patch({ shadowColor: v })}
                          className="w-40"
            />
          </label>
        ) : null}

        <label className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.href')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder="https://..."
            value={opt.href ?? ''}
            onChange={(e) => patch({ href: e.target.value })}
          />
        </label>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.openNewTab')}</span>
          <Switch
            size="sm"
            checked={opt.openNewTab !== false}
            onChange={(checked) => patch({ openNewTab: checked })}
          />
        </div>
      </div>
    );
  },
};
