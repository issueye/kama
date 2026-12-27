/**
 * 科技状态徽章组件（badge-decor）
 * 提供 4 款状态胶囊（呼吸发光胶囊/切角战术卡片/微光渐变标签/机甲描边徽标）
 * 支持呼吸指示灯、闪烁、状态色预设、文本与单属性单行配置面板。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { NumberInput, ColorInput, Select, withAlpha } from 'chestnut';

export type BadgeDecorStyleType = 'live' | 'cyber' | 'tag' | 'outline';
export type BadgeStatusDotMode = 'pulse' | 'blink' | 'solid' | 'none';

export interface BadgeDecorOption {
  styleType: BadgeDecorStyleType;
  text: string;
  dotMode: BadgeStatusDotMode;
  fontSize: number;
  color: string;
  bgColor: string;
  textColor: string;
  /** @deprecated 旧键名，圆角收敛到 style.borderRadius（M55） */
  borderRadius?: number;
  glow: boolean;
}

export const BADGE_DECOR_STYLES: { key: BadgeDecorStyleType; label: string }[] = [
  { key: 'live', label: '1. 呼吸发光胶囊 (Live Pill)' },
  { key: 'cyber', label: '2. 切角战术卡片 (Cyber Tag)' },
  { key: 'tag', label: '3. 微光渐变标签 (Glow Tag)' },
  { key: 'outline', label: '4. 机甲描边徽标 (Mecha Outline)' },
];

export const BADGE_DOT_MODES: { key: BadgeStatusDotMode; label: string }[] = [
  { key: 'pulse', label: '呼吸脉冲 (Pulse)' },
  { key: 'blink', label: '快速闪烁 (Blink)' },
  { key: 'solid', label: '常亮显示 (Solid)' },
  { key: 'none', label: '不显示指示灯 (None)' },
];

export const DEFAULT_BADGE_DECOR_OPT: BadgeDecorOption = {
  styleType: 'live',
  text: '系统运行正常 · ONLINE',
  dotMode: 'pulse',
  fontSize: 12,
  color: '#10b981',
  bgColor: 'rgba(16, 185, 129, 0.12)',
  textColor: '#ecfdf5',
  glow: true,
};

export function normalizeBadgeDecorOption(raw: unknown): BadgeDecorOption {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<BadgeDecorOption>;
  return {
    styleType: BADGE_DECOR_STYLES.some((s) => s.key === o.styleType)
      ? (o.styleType as BadgeDecorStyleType)
      : DEFAULT_BADGE_DECOR_OPT.styleType,
    text: typeof o.text === 'string' ? o.text : DEFAULT_BADGE_DECOR_OPT.text,
    dotMode: BADGE_DOT_MODES.some((m) => m.key === o.dotMode)
      ? (o.dotMode as BadgeStatusDotMode)
      : DEFAULT_BADGE_DECOR_OPT.dotMode,
    fontSize: Math.min(24, Math.max(10, Number(o.fontSize) || DEFAULT_BADGE_DECOR_OPT.fontSize)),
    color: typeof o.color === 'string' && o.color ? o.color : DEFAULT_BADGE_DECOR_OPT.color,
    bgColor: typeof o.bgColor === 'string' && o.bgColor ? o.bgColor : DEFAULT_BADGE_DECOR_OPT.bgColor,
    textColor: typeof o.textColor === 'string' && o.textColor ? o.textColor : DEFAULT_BADGE_DECOR_OPT.textColor,
    glow: o.glow !== false,
  };
}

/* ---------- 主渲染器 ---------- */

function BadgeDecorRender({ widget, data }: WidgetRenderProps) {
  const opt = normalizeBadgeDecorOption(widget.option);
  const radius = Math.max(0, Math.round(widget.option.style?.borderRadius ?? opt.borderRadius ?? 16));

  let displayText = opt.text;
  if (data.kind === 'stat') {
    displayText = `${data.label ? `${data.label}: ` : ''}${data.value}`;
  }

  // 指示灯动画
  const dotAnimation =
    opt.dotMode === 'pulse'
      ? 'animate-pulse'
      : opt.dotMode === 'blink'
        ? 'animate-ping'
        : 'none';

  const glowShadow = opt.glow ? `0 0 10px ${opt.color}` : 'none';

  if (opt.styleType === 'cyber') {
    return (
      <div
        className="relative flex size-full items-center justify-center px-3 py-1 font-mono select-none"
        style={{
          backgroundColor: opt.bgColor,
          clipPath: 'polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%)',
          borderLeft: `3px solid ${opt.color}`,
          borderRight: `3px solid ${opt.color}`,
          boxShadow: glowShadow,
        }}
      >
        <div className="flex items-center gap-2 max-w-full truncate">
          {opt.dotMode !== 'none' ? (
            <span
              className={`size-2 shrink-0 rounded-full ${dotAnimation}`}
              style={{ backgroundColor: opt.color, boxShadow: `0 0 6px ${opt.color}` }}
            />
          ) : null}
          <span
            className="truncate font-semibold tracking-wide"
            style={{ fontSize: `${opt.fontSize}px`, color: opt.textColor }}
          >
            {displayText}
          </span>
        </div>
      </div>
    );
  }

  if (opt.styleType === 'outline') {
    return (
      <div
        className="relative flex size-full items-center justify-center rounded border px-3 py-1 font-mono select-none"
        style={{
          borderColor: opt.color,
          backgroundColor: opt.bgColor,
          borderRadius: `${radius}px`,
          boxShadow: glowShadow,
        }}
      >
        <div className="flex items-center gap-2 max-w-full truncate">
          {opt.dotMode !== 'none' ? (
            <span
              className={`size-2 shrink-0 rounded-full ${dotAnimation}`}
              style={{ backgroundColor: opt.color, boxShadow: `0 0 6px ${opt.color}` }}
            />
          ) : null}
          <span
            className="truncate font-medium tracking-wide"
            style={{ fontSize: `${opt.fontSize}px`, color: opt.textColor }}
          >
            {displayText}
          </span>
        </div>
      </div>
    );
  }

  if (opt.styleType === 'tag') {
    return (
      <div
        className="relative flex size-full items-center justify-center px-3 py-1 select-none"
        style={{
          background: `linear-gradient(90deg, ${opt.bgColor} 0%, transparent 100%)`,
          borderLeft: `3px solid ${opt.color}`,
          borderBottom: `1px solid ${withAlpha(opt.color, '40')}`,
        }}
      >
        <div className="flex items-center gap-2 max-w-full truncate">
          {opt.dotMode !== 'none' ? (
            <span
              className={`size-2 shrink-0 ${dotAnimation}`}
              style={{ backgroundColor: opt.color, boxShadow: `0 0 6px ${opt.color}` }}
            />
          ) : null}
          <span
            className="truncate font-medium tracking-wider"
            style={{ fontSize: `${opt.fontSize}px`, color: opt.textColor }}
          >
            {displayText}
          </span>
        </div>
      </div>
    );
  }

  // 默认 live 呼吸发光胶囊
  return (
    <div
      className="relative flex size-full items-center justify-center border px-3 py-1 select-none"
      style={{
        borderColor: withAlpha(opt.color, '60'),
        backgroundColor: opt.bgColor,
        borderRadius: `${radius}px`,
        boxShadow: glowShadow,
      }}
    >
      <div className="flex items-center gap-2 max-w-full truncate">
        {opt.dotMode !== 'none' ? (
          <span className="relative flex size-2 shrink-0">
            {opt.dotMode === 'pulse' || opt.dotMode === 'blink' ? (
              <span
                className={`absolute inline-flex size-full rounded-full opacity-75 ${dotAnimation}`}
                style={{ backgroundColor: opt.color }}
              />
            ) : null}
            <span
              className="relative inline-flex size-2 rounded-full"
              style={{ backgroundColor: opt.color }}
            />
          </span>
        ) : null}
        <span
          className="truncate font-semibold tracking-wide"
          style={{ fontSize: `${opt.fontSize}px`, color: opt.textColor }}
        >
          {displayText}
        </span>
      </div>
    </div>
  );
}

/* ---------- 配置面板 ---------- */

function BadgeDecorConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt = normalizeBadgeDecorOption(widget.option);
  const patch = (p: Partial<BadgeDecorOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as BadgeDecorStyleType })}
          options={BADGE_DECOR_STYLES.map((s) => ({
            value: s.key,
            label: t(`badgeDecor.style.${s.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.text')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.text}
          onChange={(e) => patch({ text: e.target.value })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.dotMode')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.dotMode}
          onChange={(val) => patch({ dotMode: val as BadgeStatusDotMode })}
          options={BADGE_DOT_MODES.map((m) => ({
            value: m.key,
            label: t(`badgeDecor.dot.${m.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.fontSize')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={10}
            max={24}
            value={opt.fontSize}
            onChange={(v) => patch({ fontSize: v ?? 12 })}
          />
        </div>
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.bgColor')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.bgColor}
          onChange={(e) => patch({ bgColor: e.target.value })}
          placeholder="rgba(16, 185, 129, 0.12)"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.textColor')}</span>
        <ColorInput
                  value={opt.textColor}
                  onChange={(v) => patch({ textColor: v })}
                  className="w-40"
        />
      </label>

      {/* 快捷状态预设 */}
      <div className="flex items-center justify-between gap-1 pt-1">
        <span className="shrink-0 whitespace-nowrap">{t('badgeDecor.config.presets')}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-400 border border-emerald-500/40 hover:bg-emerald-500/30"
            onClick={() => patch({ color: '#10b981', bgColor: 'rgba(16, 185, 129, 0.15)', textColor: '#ecfdf5' })}
          >
            {t('badgeDecor.preset.normal')}
          </button>
          <button
            type="button"
            className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-400 border border-amber-500/40 hover:bg-amber-500/30"
            onClick={() => patch({ color: '#f59e0b', bgColor: 'rgba(245, 158, 11, 0.15)', textColor: '#fffbeb' })}
          >
            {t('badgeDecor.preset.warning')}
          </button>
          <button
            type="button"
            className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-400 border border-rose-500/40 hover:bg-rose-500/30"
            onClick={() => patch({ color: '#ef4444', bgColor: 'rgba(239, 68, 68, 0.15)', textColor: '#fff1f2' })}
          >
            {t('badgeDecor.preset.danger')}
          </button>
          <button
            type="button"
            className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-400 border border-cyan-500/40 hover:bg-cyan-500/30"
            onClick={() => patch({ color: '#00f2fe', bgColor: 'rgba(0, 242, 254, 0.15)', textColor: '#f0fdfa' })}
          >
            {t('badgeDecor.preset.tech')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- 物料定义导出 ---------- */

export const badgeDecorDef: WidgetDef = {
  type: 'badge-decor',
  label: '状态徽章',
  icon: 'tag',
  group: 'decor',
  size: { w: 180, h: 36 },
  slots: [
    { key: 'valueField', control: 'single', label: '徽章文本字段 (Text)' },
  ],
  defaults: () => ({
    option: {
      ...DEFAULT_BADGE_DECOR_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: BadgeDecorRender,
  Config: BadgeDecorConfig,
};
