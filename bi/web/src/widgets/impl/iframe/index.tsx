/**
 * 网页容器组件（iframe）：嵌入第三方外部网页、监控大屏、3D模型或视频流。
 * 扩展缩放比例、滚动条、圆角与单行独占配置。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { NumberInput } from 'chestnut';
import { Select } from 'chestnut';

export interface IframeOption {
  url?: string;
  scrolling?: 'auto' | 'yes' | 'no';
  /** @deprecated 旧键名，圆角收敛到 style.borderRadius（M55） */
  borderRadius?: number;
  zoom?: number;
}

const DEFAULT_URL = 'https://cn.bing.com';

/**
 * iframe 沙箱（P1-6，风险 #7）：禁止 allow-same-origin 与 allow-scripts 并存——
 * 并存时被嵌页面可移除自身 sandbox 并访问父页同源存储（投放令牌/登录态）。
 * 去掉后被嵌页为不透明源：自身 cookie/localStorage 不可用，依赖同源登录态的
 * 内嵌系统需改走免登直链或独立域名。
 */
export const IFRAME_SANDBOX = 'allow-scripts allow-popups allow-forms';

export const iframeDef: WidgetDef = {
  type: 'iframe',
  label: '网页容器',
  icon: 'iframe',
  group: 'media',
  size: { w: 480, h: 320 },
  slots: [],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      url: DEFAULT_URL,
      scrolling: 'auto',
      zoom: 1,
      style: { bgColor: 'transparent', borderRadius: 6, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: ({ widget }: WidgetRenderProps) => {
    const opt = (widget.option ?? {}) as IframeOption;
    const url = opt.url || DEFAULT_URL;
    const scrolling = opt.scrolling ?? 'auto';
    const borderRadius = Math.max(0, Math.round(widget.option.style?.borderRadius ?? opt.borderRadius ?? 6));
    const zoom = typeof opt.zoom === 'number' ? Math.max(0.2, Math.min(3, opt.zoom)) : 1;

    return (
      <div
        className="h-full w-full select-none overflow-hidden bg-[color:rgb(var(--screen-bg-from,11_18_32))]"
        style={{ borderRadius: `${borderRadius}px` }}
      >
        <iframe
          src={url}
          title={widget.name}
          scrolling={scrolling}
          className="h-full w-full border-0"
          style={zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: '0 0', width: `${100 / zoom}%`, height: `${100 / zoom}%` } : undefined}
          sandbox={IFRAME_SANDBOX}
        />
      </div>
    );
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as IframeOption;
    const patch = (p: Partial<IframeOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('iframe.config.url')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder="https://..."
            value={opt.url ?? ''}
            onChange={(e) => patch({ url: e.target.value })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('iframe.config.scrolling')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.scrolling ?? 'auto'}
            onChange={(val) => patch({ scrolling: val as IframeOption['scrolling'] })}
            options={[
              { value: 'auto', label: t('iframe.scrolling.auto') },
              { value: 'yes', label: t('iframe.scrolling.yes') },
              { value: 'no', label: t('iframe.scrolling.no') },
            ]}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('iframe.config.zoom')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0.5}
              max={2.0}
              step={0.1}
              value={opt.zoom ?? 1}
              onChange={(v) => patch({ zoom: v ?? 1 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('editor.field.borderRadius', { ns: 'editor' })}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={50}
            />
          </div>
        </label>

              </div>
    );
  },
};
