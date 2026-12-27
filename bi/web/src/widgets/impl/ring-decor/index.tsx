/**
 * 科技旋转光环组件（ring-decor）
 * 提供 5 款高精度矢量科技环（雷达扫描/机甲齿轮/同心刻度/量子轨道/科幻弧光）
 * 支持顺/逆时针/双向旋转、转速调节、主副色定制与边缘发光。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';

export type RingDecorStyleType = 'radar' | 'gear' | 'concentric' | 'quantum' | 'hud-gauge';
export type RingRotateDir = 'clockwise' | 'counter' | 'dual';

export interface RingDecorOption {
  styleType: RingDecorStyleType;
  direction: RingRotateDir;
  speed: number;
  color: string;
  subColor: string;
  glow: boolean;
}

export const RING_DECOR_STYLES: { key: RingDecorStyleType; label: string }[] = [
  { key: 'radar', label: '1. 雷达网格扫描环 (Radar)' },
  { key: 'gear', label: '2. 机甲齿轮旋转环 (Gear)' },
  { key: 'concentric', label: '3. 多层同心刻度环 (Concentric)' },
  { key: 'quantum', label: '4. 量子粒子轨道环 (Quantum)' },
  { key: 'hud-gauge', label: '5. 科幻仪表弧光环 (HUD Gauge)' },
];

export const RING_ROTATE_DIRS: { key: RingRotateDir; label: string }[] = [
  { key: 'clockwise', label: '顺时针旋转' },
  { key: 'counter', label: '逆时针旋转' },
  { key: 'dual', label: '双向反向对转' },
];

export const DEFAULT_RING_DECOR_OPT: RingDecorOption = {
  styleType: 'radar',
  direction: 'clockwise',
  speed: 6,
  color: '#00f2fe',
  subColor: '#4facfe',
  glow: true,
};

function normalizeRingDecorOption(raw: unknown): RingDecorOption {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<RingDecorOption>;
  return {
    styleType: RING_DECOR_STYLES.some((s) => s.key === o.styleType)
      ? (o.styleType as RingDecorStyleType)
      : DEFAULT_RING_DECOR_OPT.styleType,
    direction: RING_ROTATE_DIRS.some((d) => d.key === o.direction)
      ? (o.direction as RingRotateDir)
      : DEFAULT_RING_DECOR_OPT.direction,
    speed: Math.min(30, Math.max(1, Number(o.speed) || DEFAULT_RING_DECOR_OPT.speed)),
    color: typeof o.color === 'string' && o.color ? o.color : DEFAULT_RING_DECOR_OPT.color,
    subColor: typeof o.subColor === 'string' && o.subColor ? o.subColor : DEFAULT_RING_DECOR_OPT.subColor,
    glow: o.glow !== false,
  };
}

/* ---------- 矢量环图形渲染 ---------- */

function RingSvgContent({
  styleType,
  direction,
  speed,
  color,
  subColor,
}: {
  styleType: RingDecorStyleType;
  direction: RingRotateDir;
  speed: number;
  color: string;
  subColor: string;
}) {
  const animStyle1 = {
    animation: `bi-spin ${speed}s linear infinite ${
      direction === 'counter' ? 'reverse' : 'normal'
    }`,
    transformOrigin: '200px 200px',
  };

  const animStyle2 = {
    animation: `bi-spin ${speed * 1.5}s linear infinite ${
      direction === 'clockwise' ? 'reverse' : 'normal'
    }`,
    transformOrigin: '200px 200px',
  };

  switch (styleType) {
    case 'radar':
      return (
        <svg viewBox="0 0 400 400" className="size-full">
          <defs>
            <radialGradient id="bi-radar-scan" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={color} stopOpacity="0.8" />
              <stop offset="70%" stopColor={subColor} stopOpacity="0.2" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* 静态同心圆底盘 */}
          <circle cx="200" cy="200" r="180" fill="none" stroke={subColor} strokeWidth="1.5" strokeOpacity="0.4" />
          <circle cx="200" cy="200" r="130" fill="none" stroke={subColor} strokeWidth="1" strokeDasharray="4 4" strokeOpacity="0.5" />
          <circle cx="200" cy="200" r="80" fill="none" stroke={subColor} strokeWidth="1" strokeOpacity="0.4" />
          <line x1="20" y1="200" x2="380" y2="200" stroke={subColor} strokeWidth="1" strokeOpacity="0.3" />
          <line x1="200" y1="20" x2="200" y2="380" stroke={subColor} strokeWidth="1" strokeOpacity="0.3" />

          {/* 旋转扫描扇区与指针 */}
          <g style={animStyle1}>
            <path
              d="M 200 200 L 200 20 A 180 180 0 0 1 327 72 Z"
              fill="url(#bi-radar-scan)"
              opacity="0.6"
            />
            <line x1="200" y1="200" x2="327" y2="72" stroke={color} strokeWidth="2.5" />
            <circle cx="327" cy="72" r="3" fill={color} />
          </g>
        </svg>
      );

    case 'gear':
      return (
        <svg viewBox="0 0 400 400" className="size-full">
          {/* 外齿轮旋转 */}
          <g style={animStyle1}>
            <circle cx="200" cy="200" r="170" fill="none" stroke={color} strokeWidth="8" strokeDasharray="14 14" />
            <circle cx="200" cy="200" r="150" fill="none" stroke={subColor} strokeWidth="2" />
          </g>
          {/* 内环反向旋转 */}
          <g style={animStyle2}>
            <circle cx="200" cy="200" r="110" fill="none" stroke={subColor} strokeWidth="4" strokeDasharray="24 12" />
            <circle cx="200" cy="200" r="70" fill="none" stroke={color} strokeWidth="1.5" strokeDasharray="6 6" />
          </g>
          {/* 中心核心标 */}
          <circle cx="200" cy="200" r="20" fill={color} fillOpacity="0.3" stroke={color} strokeWidth="2" />
        </svg>
      );

    case 'concentric':
      return (
        <svg viewBox="0 0 400 400" className="size-full">
          {/* 外层刻度圈 */}
          <g style={animStyle1}>
            <circle cx="200" cy="200" r="185" fill="none" stroke={color} strokeWidth="4" strokeDasharray="3 6" />
            <circle cx="200" cy="200" r="172" fill="none" stroke={subColor} strokeWidth="1.5" strokeDasharray="60 30" />
          </g>
          {/* 中层刻度圈 */}
          <g style={animStyle2}>
            <circle cx="200" cy="200" r="135" fill="none" stroke={subColor} strokeWidth="3" strokeDasharray="8 8" />
            <circle cx="200" cy="200" r="120" fill="none" stroke={color} strokeWidth="1" strokeDasharray="100 20" />
          </g>
          {/* 内层微光圈 */}
          <g style={animStyle1}>
            <circle cx="200" cy="200" r="75" fill="none" stroke={color} strokeWidth="2" strokeDasharray="4 4" />
          </g>
        </svg>
      );

    case 'quantum':
      return (
        <svg viewBox="0 0 400 400" className="size-full">
          {/* 轨道 1 */}
          <g style={animStyle1}>
            <ellipse cx="200" cy="200" rx="180" ry="60" fill="none" stroke={color} strokeWidth="2" strokeDasharray="16 8" />
            <circle cx="380" cy="200" r="5" fill={color} />
          </g>
          {/* 轨道 2 (旋转 60deg) */}
          <g style={{ ...animStyle2, transform: 'rotate(60deg)', transformOrigin: '200px 200px' }}>
            <ellipse cx="200" cy="200" rx="180" ry="60" fill="none" stroke={subColor} strokeWidth="2" strokeDasharray="24 12" />
            <circle cx="380" cy="200" r="5" fill={subColor} />
          </g>
          {/* 轨道 3 (旋转 120deg) */}
          <g style={{ ...animStyle1, transform: 'rotate(120deg)', transformOrigin: '200px 200px' }}>
            <ellipse cx="200" cy="200" rx="180" ry="60" fill="none" stroke={color} strokeWidth="1.5" strokeOpacity="0.8" />
            <circle cx="20" cy="200" r="4" fill={color} />
          </g>
          {/* 量子中心核 */}
          <circle cx="200" cy="200" r="16" fill={color} fillOpacity="0.4" stroke={color} strokeWidth="2" />
        </svg>
      );

    case 'hud-gauge':
    default:
      return (
        <svg viewBox="0 0 400 400" className="size-full">
          <g style={animStyle1}>
            {/* 360 外部断点弧 */}
            <circle cx="200" cy="200" r="180" fill="none" stroke={color} strokeWidth="6" strokeDasharray="80 15 30 15" />
            <circle cx="200" cy="200" r="160" fill="none" stroke={subColor} strokeWidth="2" strokeDasharray="6 3" />
          </g>
          <g style={animStyle2}>
            <circle cx="200" cy="200" r="120" fill="none" stroke={color} strokeWidth="3" strokeDasharray="40 40" />
            {/* 四角切标 */}
            <line x1="200" y1="60" x2="200" y2="90" stroke={subColor} strokeWidth="3" />
            <line x1="200" y1="310" x2="200" y2="340" stroke={subColor} strokeWidth="3" />
          </g>
        </svg>
      );
  }
}

/* ---------- 主渲染器 ---------- */

function RingDecorRender({ widget }: WidgetRenderProps) {
  const opt = normalizeRingDecorOption(widget.option);
  const filter = opt.glow ? `drop-shadow(0 0 8px ${opt.color})` : 'none';

  return (
    <div
      className="relative flex size-full items-center justify-center select-none overflow-hidden"
      style={{ filter }}
    >
      <RingSvgContent
        styleType={opt.styleType}
        direction={opt.direction}
        speed={opt.speed}
        color={opt.color}
        subColor={opt.subColor}
      />
    </div>
  );
}

/* ---------- 配置面板 ---------- */

function RingDecorConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt = normalizeRingDecorOption(widget.option);
  const patch = (p: Partial<RingDecorOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as RingDecorStyleType })}
          options={RING_DECOR_STYLES.map((s) => ({
            value: s.key,
            label: t(`ringDecor.style.${s.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.direction')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.direction}
          onChange={(val) => patch({ direction: val as RingRotateDir })}
          options={RING_ROTATE_DIRS.map((d) => ({
            value: d.key,
            label: t(`ringDecor.dir.${d.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.speed')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={1}
            max={30}
            step={0.5}
            value={opt.speed}
            onChange={(v) => patch({ speed: v ?? 6 })}
          />
        </div>
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.subColor')}</span>
        <ColorInput
                  value={opt.subColor}
                  onChange={(v) => patch({ subColor: v })}
                  className="w-40"
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.glow')}</span>
        <Switch size="sm" checked={opt.glow} onChange={(checked) => patch({ glow: checked })} />
      </div>

          </div>
  );
}

/* ---------- 物料定义导出 ---------- */

export const ringDecorDef: WidgetDef = {
  type: 'ring-decor',
  label: '旋转光环',
  icon: 'loader',
  group: 'decor',
  size: { w: 260, h: 260 },
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_RING_DECOR_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: RingDecorRender,
  Config: RingDecorConfig,
};
