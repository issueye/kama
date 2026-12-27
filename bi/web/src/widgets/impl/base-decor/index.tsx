/**
 * 科技发光底座组件（base-decor）
 * 提供 4 款 3D 透视悬浮底座（透视椭圆发光台/空间网格平面/六边形升降台/全息光柱）
 * 专为图表/关键指标卡下方衬托悬浮立体感打造。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';

export type BaseDecorStyleType = 'oval-glow' | 'grid-plane' | 'hex-platform' | 'beam-emitter';

export interface BaseDecorOption {
  styleType: BaseDecorStyleType;
  color: string;
  subColor: string;
  beamGlow: boolean;
  breathAnimation: boolean;
}

export const BASE_DECOR_STYLES: { key: BaseDecorStyleType; label: string }[] = [
  { key: 'oval-glow', label: '1. 透视椭圆发光台 (Oval Glow)' },
  { key: 'grid-plane', label: '2. 空间透视网格 (Grid Plane)' },
  { key: 'hex-platform', label: '3. 六边形机甲台 (Hex Platform)' },
  { key: 'beam-emitter', label: '4. 全息光柱发射台 (Beam Emitter)' },
];

export const DEFAULT_BASE_DECOR_OPT: BaseDecorOption = {
  styleType: 'oval-glow',
  color: '#00f2fe',
  subColor: '#4facfe',
  beamGlow: true,
  breathAnimation: true,
};

function normalizeBaseDecorOption(raw: unknown): BaseDecorOption {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<BaseDecorOption>;
  return {
    styleType: BASE_DECOR_STYLES.some((s) => s.key === o.styleType)
      ? (o.styleType as BaseDecorStyleType)
      : DEFAULT_BASE_DECOR_OPT.styleType,
    color: typeof o.color === 'string' && o.color ? o.color : DEFAULT_BASE_DECOR_OPT.color,
    subColor: typeof o.subColor === 'string' && o.subColor ? o.subColor : DEFAULT_BASE_DECOR_OPT.subColor,
    beamGlow: o.beamGlow !== false,
    breathAnimation: o.breathAnimation !== false,
  };
}

/* ---------- 矢量底座渲染 ---------- */

function BaseSvgContent({
  styleType,
  color,
  subColor,
  beamGlow,
  breath,
}: {
  styleType: BaseDecorStyleType;
  color: string;
  subColor: string;
  beamGlow: boolean;
  breath: boolean;
}) {
  const breathCls = breath ? 'animate-pulse' : '';

  switch (styleType) {
    case 'oval-glow':
      return (
        <svg viewBox="0 0 400 200" className={`size-full overflow-visible ${breathCls}`}>
          <defs>
            <radialGradient id="bi-base-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={color} stopOpacity="0.7" />
              <stop offset="50%" stopColor={subColor} stopOpacity="0.25" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </radialGradient>
            <linearGradient id="bi-base-beam" x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={color} stopOpacity="0.4" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* 向上全息散射光束 */}
          {beamGlow ? (
            <polygon points="120,130 280,130 360,10 40,10" fill="url(#bi-base-beam)" />
          ) : null}

          {/* 外层透视椭圆发光 */}
          <ellipse cx="200" cy="130" rx="180" ry="55" fill="url(#bi-base-glow)" />
          {/* 中层高亮边缘环 */}
          <ellipse cx="200" cy="130" rx="150" ry="42" fill="none" stroke={color} strokeWidth="2.5" />
          <ellipse cx="200" cy="130" rx="120" ry="32" fill="none" stroke={subColor} strokeWidth="1.5" strokeDasharray="8 6" />
          {/* 内核发光点 */}
          <ellipse cx="200" cy="130" rx="60" ry="16" fill={color} fillOpacity="0.5" />
        </svg>
      );

    case 'grid-plane':
      return (
        <svg viewBox="0 0 400 200" className={`size-full overflow-visible ${breathCls}`}>
          <defs>
            <linearGradient id="bi-grid-fade" x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={color} stopOpacity="0.8" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0.05" />
            </linearGradient>
          </defs>
          {/* 透视横线 */}
          {[40, 70, 95, 115, 130, 142, 150].map((y, idx) => (
            <line
              key={idx}
              x1={200 - (y / 150) * 180}
              y1={y + 30}
              x2={200 + (y / 150) * 180}
              y2={y + 30}
              stroke="url(#bi-grid-fade)"
              strokeWidth={idx >= 4 ? '2' : '1'}
            />
          ))}
          {/* 透视纵向放射线 */}
          {[-160, -110, -60, -20, 20, 60, 110, 160].map((offset, idx) => (
            <line
              key={idx}
              x1="200"
              y1="50"
              x2={200 + offset}
              y2="180"
              stroke="url(#bi-grid-fade)"
              strokeWidth="1.5"
            />
          ))}
          {/* 底部边缘聚光条 */}
          <line x1="20" y1="180" x2="380" y2="180" stroke={color} strokeWidth="3" />
        </svg>
      );

    case 'hex-platform':
      return (
        <svg viewBox="0 0 400 200" className={`size-full overflow-visible ${breathCls}`}>
          <defs>
            <linearGradient id="bi-hex-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={color} stopOpacity="0.6" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0.1" />
            </linearGradient>
          </defs>
          {/* 六边形顶部透视面 */}
          <polygon
            points="200,60 330,95 330,135 200,170 70,135 70,95"
            fill="url(#bi-hex-grad)"
            stroke={color}
            strokeWidth="2"
          />
          {/* 六边形下沉厚度 */}
          <polyline points="70,135 70,155 200,190 330,155 330,135" fill="none" stroke={subColor} strokeWidth="2" />
          <line x1="200" y1="170" x2="200" y2="190" stroke={subColor} strokeWidth="2" />
          {/* 顶部同心小六边形 */}
          <polygon
            points="200,85 275,105 275,125 200,145 125,125 125,105"
            fill="none"
            stroke={color}
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
        </svg>
      );

    case 'beam-emitter':
    default:
      return (
        <svg viewBox="0 0 400 200" className={`size-full overflow-visible ${breathCls}`}>
          <defs>
            <linearGradient id="bi-beam-cone" x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={color} stopOpacity="0.8" />
              <stop offset="40%" stopColor={subColor} stopOpacity="0.3" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* 向上发散全息光锥 */}
          <polygon points="140,150 260,150 380,0 20,0" fill="url(#bi-beam-cone)" />
          {/* 底部发射圆盘 */}
          <ellipse cx="200" cy="150" rx="140" ry="35" fill="rgba(10, 25, 47, 0.6)" stroke={color} strokeWidth="2.5" />
          <ellipse cx="200" cy="150" rx="90" ry="22" fill="none" stroke={subColor} strokeWidth="1.5" strokeDasharray="6 4" />
          <circle cx="200" cy="150" r="10" fill={color} />
        </svg>
      );
  }
}

/* ---------- 主渲染器 ---------- */

function BaseDecorRender({ widget }: WidgetRenderProps) {
  const opt = normalizeBaseDecorOption(widget.option);

  return (
    <div
      className="relative flex size-full items-center justify-center select-none overflow-visible pointer-events-none"
      
    >
      <BaseSvgContent
        styleType={opt.styleType}
        color={opt.color}
        subColor={opt.subColor}
        beamGlow={opt.beamGlow}
        breath={opt.breathAnimation}
      />
    </div>
  );
}

/* ---------- 配置面板 ---------- */

function BaseDecorConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt = normalizeBaseDecorOption(widget.option);
  const patch = (p: Partial<BaseDecorOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('baseDecor.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as BaseDecorStyleType })}
          options={BASE_DECOR_STYLES.map((s) => ({
            value: s.key,
            label: t(`baseDecor.style.${s.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('baseDecor.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('baseDecor.config.subColor')}</span>
        <ColorInput
                  value={opt.subColor}
                  onChange={(v) => patch({ subColor: v })}
                  className="w-40"
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('baseDecor.config.beamGlow')}</span>
        <Switch size="sm" checked={opt.beamGlow} onChange={(checked) => patch({ beamGlow: checked })} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('baseDecor.config.breath')}</span>
        <Switch size="sm" checked={opt.breathAnimation} onChange={(checked) => patch({ breathAnimation: checked })} />
      </div>

          </div>
  );
}

/* ---------- 物料定义导出 ---------- */

export const baseDecorDef: WidgetDef = {
  type: 'base-decor',
  label: '发光底座',
  icon: 'layers',
  group: 'decor',
  size: { w: 360, h: 140 },
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_BASE_DECOR_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: BaseDecorRender,
  Config: BaseDecorConfig,
};
