/**
 * 视频组件（video）：播放资源库上传的或外链的 mp4 / webm 视频。
 * 支持缩放适应、自动播放、循环、静音、控制条与封面图；未配置地址时渲染占位。
 * option 字段全部顶层平铺（title/style 之外的深合并语义见 store/editor mergeOption）。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { Icon } from 'chestnut';
import { Select } from 'chestnut';
import { AssetSelect } from '@/components/biz/AssetSelect';

export interface VideoOption {
  /** 视频地址：资源库 URL 或外部链接，空串渲染占位 */
  url?: string;
  fit?: 'contain' | 'cover' | 'fill';
  /** 自动播放（浏览器策略要求静音时才生效，默认静音开启） */
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  controls?: boolean;
  /** 封面图 URL，未配置时浏览器取首帧 */
  poster?: string;
  /** @deprecated 旧键名，圆角收敛到 style.borderRadius（M55） */
  borderRadius?: number;
}

const DEFAULTS: Required<Pick<VideoOption, 'fit'>> & VideoOption = {
  url: '',
  fit: 'contain',
  autoplay: false,
  loop: false,
  muted: true,
  controls: true,
  poster: '',
};

/** 规整历史/非法数据：字段缺失补默认，枚举越界回落，类型错误不炸渲染 */
export function normalizeVideoOption(option: unknown): VideoOption {
  const raw = (option ?? {}) as Partial<VideoOption>;
  const fit: VideoOption['fit'] =
    raw.fit === 'contain' || raw.fit === 'cover' || raw.fit === 'fill' ? raw.fit : DEFAULTS.fit;
  return {
    url: typeof raw.url === 'string' ? raw.url : DEFAULTS.url,
    fit,
    autoplay: typeof raw.autoplay === 'boolean' ? raw.autoplay : DEFAULTS.autoplay,
    loop: typeof raw.loop === 'boolean' ? raw.loop : DEFAULTS.loop,
    muted: typeof raw.muted === 'boolean' ? raw.muted : DEFAULTS.muted,
    controls: typeof raw.controls === 'boolean' ? raw.controls : DEFAULTS.controls,
    poster: typeof raw.poster === 'string' ? raw.poster : DEFAULTS.poster,
  };
}

export const videoDef: WidgetDef = {
  type: 'video',
  label: '视频',
  icon: 'video',
  group: 'media',
  size: { w: 480, h: 270 },
  slots: [],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      ...DEFAULTS,
      style: { bgColor: 'transparent', borderRadius: 6, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: {} },
  }),
  Render: ({ widget }: WidgetRenderProps) => {
    const { t } = useTranslation('widgets');
    const opt = normalizeVideoOption(widget.option);
  const radius = Math.max(0, Math.round(widget.option.style?.borderRadius ?? opt.borderRadius ?? 6));

    if (!opt.url) {
      return (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 border border-dashed border-line bg-canvas/60 text-ink-3"
          style={{ borderRadius: `${radius}px` }}
        >
          <Icon name="video" size={26} />
          <span className="text-xs">{t('video.render.noUrl')}</span>
        </div>
      );
    }

    return (
      <video
        key={opt.url}
        src={opt.url}
        poster={opt.poster || undefined}
        controls={opt.controls}
        autoPlay={opt.autoplay}
        loop={opt.loop}
        muted={opt.muted}
        playsInline
        className="h-full w-full bg-black"
        style={{
          objectFit: opt.fit,
          borderRadius: `${radius}px`,
        }}
      />
    );
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = normalizeVideoOption(widget.option);
    const patch = (p: Partial<VideoOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.asset')}</span>
          <AssetSelect
            kind="video"
            value={opt.url}
            onChange={(url) => patch({ url })}
            className="w-40 shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.url')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder="https://... 或 /api/files/..."
            value={opt.url ?? ''}
            onChange={(e) => patch({ url: e.target.value })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.poster')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder="https://..."
            value={opt.poster ?? ''}
            onChange={(e) => patch({ poster: e.target.value })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('image.config.fit')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.fit ?? 'contain'}
            onChange={(val) => patch({ fit: val as VideoOption['fit'] })}
            options={[
              { value: 'contain', label: t('image.fit.contain') },
              { value: 'cover', label: t('image.fit.cover') },
              { value: 'fill', label: t('image.fit.fill') },
            ]}
          />
        </label>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.controls')}</span>
          <Switch size="sm" checked={opt.controls !== false} onChange={(checked) => patch({ controls: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.autoplay')}</span>
          <Switch size="sm" checked={Boolean(opt.autoplay)} onChange={(checked) => patch({ autoplay: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.muted')}</span>
          <Switch size="sm" checked={opt.muted !== false} onChange={(checked) => patch({ muted: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('video.config.loop')}</span>
          <Switch size="sm" checked={Boolean(opt.loop)} onChange={(checked) => patch({ loop: checked })} />
        </div>

        <label className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('editor.field.borderRadius', { ns: 'editor' })}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={200}
            />
          </div>
        </label>

              </div>
    );
  },
};
