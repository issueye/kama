/**
 * 装饰条纹组件（DOC-01 §4.7 decoration）：8 款大屏条纹装饰。
 * 警示斜纹 / 渐隐光带 / 能量分段条 / 双线夹珠 / 箭头纹 / 节奏点阵 / 标题饰条 / 刻度尺条，
 * 支持流动（bi-slide）/呼吸（bi-breath）动画、横竖方向、主副色、厚度与密度可配。
 * 文字排版遵循通用 style 契约之外的组件私有 option（与 border 组件同构）。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { ColorInput, NumberInput, Select, withAlpha } from 'chestnut';

export type DecorationStyleType =
  | 'hazard'
  | 'gradient-bar'
  | 'segments'
  | 'double-line'
  | 'chevrons'
  | 'dots'
  | 'title-accent'
  | 'ticks';

export type DecorationAnimType = 'none' | 'flow' | 'breath';
export type DecorationDirection = 'horizontal' | 'vertical';
/** 镜像翻转：horizontal=左右翻转（水平镜像）vertical=上下翻转（垂直镜像）both=双向 */
export type DecorationFlip = 'none' | 'horizontal' | 'vertical' | 'both';

export interface DecorationOption {
  styleType: DecorationStyleType;
  color: string;
  subColor: string;
  /** 循环装饰动效（与全局入场动效 option.entrance 无关；旧数据兼容读 option.animation） */
  decorAnimation: DecorationAnimType;
  /** @deprecated 旧键名，与全局动效 option.animation 同名冲突，读取时兜底 */
  animation?: DecorationAnimType;
  direction: DecorationDirection;
  /** 条纹带厚度（px，2~60）：条带在容器长边内居中铺满短边方向 */
  thickness: number;
  /** 密度（4~48）：段数 / 箭头数 / 点数 / 刻度数 */
  count: number;
  /** 镜像翻转（缺省 none）：整层 transform 镜像，箭头指向/饰条实块/流动方向一并翻转 */
  flip?: DecorationFlip;
}

export const DECORATION_STYLES: Array<{ key: DecorationStyleType; label: string }> = [
  { key: 'hazard', label: '警示斜纹' },
  { key: 'gradient-bar', label: '渐隐光带' },
  { key: 'segments', label: '能量分段条' },
  { key: 'double-line', label: '双线夹珠' },
  { key: 'chevrons', label: '箭头纹' },
  { key: 'dots', label: '节奏点阵' },
  { key: 'title-accent', label: '标题饰条' },
  { key: 'ticks', label: '刻度尺条' },
];

const DEFAULT_DECORATION_OPT: DecorationOption = {
  styleType: 'hazard',
  color: '#4dd0e1',
  subColor: '#0284c7',
  decorAnimation: 'flow',
  direction: 'horizontal',
  thickness: 12,
  count: 16,
};

/* ---------- 纯函数（导出供单测） ---------- */

/** 能量条/点阵透明度：首段 1，向尾段线性衰减到 floor（count=1 时恒为 1） */
export function segmentOpacity(index: number, count: number, floor = 0.15): number {
  if (count <= 1) return 1;
  return Number((1 - (index / (count - 1)) * (1 - floor)).toFixed(3));
}

/** 斜纹条带宽度：厚度的一半，下限 4px */
export function hazardStripeWidth(thickness: number): number {
  return Math.max(4, Math.round(thickness / 2));
}

/** 斜纹 repeating-gradient；横向 45°、纵向 -45°，副色半透明作底纹 */
export function hazardBackground(color: string, subColor: string, thickness: number, direction: DecorationDirection): string {
  const w = hazardStripeWidth(thickness);
  const angle = direction === 'vertical' ? '-45deg' : '45deg';
  return `repeating-linear-gradient(${angle}, ${color} 0 ${w}px, ${withAlpha(subColor, '59')} ${w}px ${w * 2}px)`;
}

/** 斜纹滚动循环位移（px）：45° 纹理水平位移需一个完整对角周期才无缝（纵横向均沿 X 滚动） */
export function hazardPeriod(thickness: number): number {
  const w = hazardStripeWidth(thickness);
  return Math.round(w * 2 * Math.SQRT2);
}

/** 波次动画延迟（ms）：第 i 个元素错峰闪烁 */
export function pulseDelay(index: number, step = 90): number {
  return index * step;
}

/** 翻转 transform：horizontal=scaleX(-1) 左右镜像，vertical=scaleY(-1) 上下镜像，both 双向；none/未知返回 undefined */
export function flipTransform(flip: unknown): string | undefined {
  if (flip === 'horizontal') return 'scaleX(-1)';
  if (flip === 'vertical') return 'scaleY(-1)';
  if (flip === 'both') return 'scale(-1, -1)';
  return undefined;
}

/* ---------- 组件定义 ---------- */

export const decorationDef: WidgetDef = {
  type: 'decoration',
  label: '装饰条纹',
  icon: 'menu',
  group: 'decor',
  size: { w: 320, h: 20 }, // 后端最小边长 20px（DOC-04 §5.1 MinWidgetEdge），条纹默认细条
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_DECORATION_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    // DOC-04 §5.2：border / decoration 的 static value 契约 { styleType, color }
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: DecorationRender,
  Config: DecorationConfig,
};

function DecorationRender({ widget }: WidgetRenderProps) {
  const opt: DecorationOption = {
    ...DEFAULT_DECORATION_OPT,
    ...(widget.option as Partial<DecorationOption>),
  };
  return (
    <div
      className="relative size-full overflow-hidden"
      style={{ transform: flipTransform(opt.flip) }}
    >
      {renderDecoration(opt)}
    </div>
  );
}

function renderDecoration(opt: DecorationOption) {
  const { styleType, color, subColor, direction, thickness, count } = opt;
  // 旧数据兼容：decorAnimation 缺省时回读旧键 animation
  const animation: DecorationAnimType = opt.decorAnimation ?? opt.animation ?? 'flow';
  const horizontal = direction === 'horizontal';
  // 动画通用开关
  const breath = animation === 'breath';

  switch (styleType) {
    case 'hazard': {
      // 警示斜纹：repeating 渐变铺满长边，厚度即条带高度，flow 时沿纹理周期滚动
      const band = {
        width: horizontal ? '100%' : thickness,
        height: horizontal ? thickness : '100%',
        backgroundImage: hazardBackground(color, subColor, thickness, direction),
        animation: animation === 'flow' ? 'bi-slide 1.2s linear infinite' : undefined,
        '--deco-slide': `${hazardPeriod(thickness)}px`,
      } as React.CSSProperties;
      return (
        <div className="absolute inset-0 flex items-center justify-center">
          <div style={band} />
        </div>
      );
    }

    case 'gradient-bar': {
      // 渐隐光带：两头渐隐，中段最亮（副色），叠加同色微光
      const deg = horizontal ? '90deg' : '180deg';
      const band = {
        width: horizontal ? '100%' : thickness,
        height: horizontal ? thickness : '100%',
        background: `linear-gradient(${deg}, transparent, ${color} 25%, ${subColor} 50%, ${color} 75%, transparent)`,
        boxShadow: `0 0 12px ${withAlpha(color, '66')}`,
        animation: breath ? 'bi-breath 2.4s ease-in-out infinite' : undefined,
      } as React.CSSProperties;
      return (
        <div className="absolute inset-0 flex items-center justify-center">
          <div style={band} />
        </div>
      );
    }

    case 'segments': {
      // 能量分段条：count 段等宽块，透明度向尾段衰减，呼吸时逐段错峰闪烁
      return (
        <div className={`absolute inset-0 flex items-center justify-center ${horizontal ? 'flex-row' : 'flex-col'}`}>
          <div className={`flex ${horizontal ? 'h-full w-full flex-row' : 'h-full w-full flex-col'}`} style={{ gap: Math.max(2, Math.round(thickness * 0.22)) }}>
            {Array.from({ length: count }, (_, i) => (
              <span
                key={i}
                className="min-w-0 flex-1"
                style={{
                  backgroundColor: i % 2 === 0 ? color : subColor,
                  opacity: segmentOpacity(i, count),
                  animation: breath ? `bi-breath 1.8s ease-in-out ${pulseDelay(i)}ms infinite` : undefined,
                }}
              />
            ))}
          </div>
        </div>
      );
    }

    case 'double-line': {
      // 双线夹珠：两条渐隐平行线 + 中心菱形节点
      const lineDeg = horizontal ? '90deg' : '180deg';
      const lineA = (pos: string) => (
        <span
          className="absolute"
          style={{
            [horizontal ? 'top' : 'left']: pos,
            [horizontal ? 'left' : 'top']: 0,
            [horizontal ? 'width' : 'height']: '100%',
            [horizontal ? 'height' : 'width']: 1,
            background: `linear-gradient(${lineDeg}, transparent, ${color}, transparent)`,
          }}
        />
      );
      return (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative" style={{ width: horizontal ? '100%' : thickness, height: horizontal ? thickness : '100%' }}>
            {lineA('0%')}
            {lineA('100%')}
            <span
              className="absolute left-1/2 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border"
              style={{ borderColor: color, backgroundColor: subColor, animation: breath ? 'bi-breath 1.6s ease-in-out infinite' : undefined }}
            />
          </div>
        </div>
      );
    }

    case 'chevrons': {
      // 箭头纹：交替色 V 形序列，呼吸时逐个错峰
      const rotate = horizontal ? '45deg' : '135deg';
      const mark = Math.max(6, Math.round(thickness * 0.7));
      return (
        <div className={`absolute inset-0 flex items-center justify-center ${horizontal ? 'flex-row' : 'flex-col'}`}>
          <div className={`flex ${horizontal ? 'flex-row' : 'flex-col'}`} style={{ gap: Math.max(2, Math.round(mark * 0.4)) }}>
            {Array.from({ length: count }, (_, i) => (
              <span
                key={i}
                className="shrink-0"
                style={{
                  width: horizontal ? Math.round(mark * 0.7) : mark,
                  height: horizontal ? mark : Math.round(mark * 0.7),
                  borderTop: `2px solid ${i % 2 === 0 ? color : subColor}`,
                  borderRight: `2px solid ${i % 2 === 0 ? color : subColor}`,
                  transform: `rotate(${rotate})`,
                  opacity: segmentOpacity(i, count, 0.3),
                  animation: breath ? `bi-breath 1.8s ease-in-out ${pulseDelay(i)}ms infinite` : undefined,
                }}
              />
            ))}
          </div>
        </div>
      );
    }

    case 'dots': {
      // 节奏点阵：圆点阵列，透明度向尾段衰减 + 波次闪烁
      const dot = Math.min(16, Math.max(4, thickness));
      return (
        <div className={`absolute inset-0 flex items-center justify-center ${horizontal ? 'flex-row' : 'flex-col'}`}>
          <div className={`flex w-full ${horizontal ? 'flex-row items-center' : 'flex-col items-center'}`} style={{ gap: Math.max(3, Math.round(dot * 0.5)), padding: horizontal ? '0 2px' : '2px 0' }}>
            {Array.from({ length: count }, (_, i) => (
              <span
                key={i}
                className="min-w-0 flex-1 rounded-full"
                style={{
                  width: horizontal ? undefined : dot,
                  height: horizontal ? dot : undefined,
                  aspectRatio: '1',
                  backgroundColor: i % 4 === 3 ? subColor : color,
                  opacity: segmentOpacity(i, count, 0.2),
                  animation: breath ? `bi-breath 2s ease-in-out ${pulseDelay(i, 70)}ms infinite` : undefined,
                }}
              />
            ))}
          </div>
        </div>
      );
    }

    case 'title-accent': {
      // 标题饰条：左侧实块 + 渐变延伸线 + 末端节点（面板标题经典装饰）
      const block = Math.max(6, thickness);
      return (
        <div className={`absolute inset-0 flex items-center justify-center ${horizontal ? 'flex-row' : 'flex-col'}`}>
          <div className={`flex ${horizontal ? 'h-full w-full items-center' : 'w-full flex-col justify-center'}`}>
            <span
              className="shrink-0"
              style={{
                width: horizontal ? Math.round(block * 1.6) : block,
                height: horizontal ? block : Math.round(block * 1.6),
                backgroundColor: color,
                animation: breath ? 'bi-breath 2.4s ease-in-out infinite' : undefined,
              }}
            />
            <span
              className="min-w-0 flex-1"
              style={{
                height: horizontal ? Math.max(2, Math.round(block * 0.18)) : undefined,
                width: horizontal ? undefined : Math.max(2, Math.round(block * 0.18)),
                margin: horizontal ? `0 ${Math.round(block * 0.4)}px` : `${Math.round(block * 0.4)}px 0`,
                background: horizontal
                  ? `linear-gradient(90deg, ${color}, ${subColor} 60%, transparent)`
                  : `linear-gradient(180deg, ${color}, ${subColor} 60%, transparent)`,
              }}
            />
            <span
              className="shrink-0 rounded-full"
              style={{
                width: horizontal ? Math.max(3, Math.round(block * 0.3)) : Math.max(2, Math.round(block * 0.18)),
                height: horizontal ? Math.max(2, Math.round(block * 0.18)) : Math.max(3, Math.round(block * 0.3)),
                backgroundColor: subColor,
              }}
            />
          </div>
        </div>
      );
    }

    case 'ticks': {
      // 刻度尺条：均匀短刻度，每 5 根一根主色加长（其余副色半透明）
      return (
        <div className={`absolute inset-0 flex items-center justify-center ${horizontal ? 'flex-row' : 'flex-col'}`}>
          <div className={`flex ${horizontal ? 'h-full w-full flex-row items-end' : 'w-full flex-col items-start'}`} style={{ gap: 0 }}>
            {Array.from({ length: count }, (_, i) => {
              const major = i % 5 === 0;
              const len = major ? thickness : Math.max(3, Math.round(thickness * 0.55));
              return (
                <span
                  key={i}
                  className="min-w-0 flex-1"
                  style={{
                    backgroundColor: major ? color : withAlpha(subColor, '88'),
                    width: horizontal ? 2 : len,
                    height: horizontal ? len : 2,
                    marginBottom: horizontal ? 0 : undefined,
                    animation: breath ? `bi-breath 2.2s ease-in-out ${pulseDelay(i, 40)}ms infinite` : undefined,
                  }}
                />
              );
            })}
          </div>
        </div>
      );
    }

    default:
      return null;
  }
}

function DecorationConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt: DecorationOption = {
    ...DEFAULT_DECORATION_OPT,
    ...(widget.option as Partial<DecorationOption>),
  };

  const patch = (p: Partial<DecorationOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as DecorationStyleType })}
          options={DECORATION_STYLES.map((s, i) => ({
            value: s.key,
            label: `${i + 1}. ${t(`decoration.style.${s.key}`)}`,
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.animation')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.decorAnimation ?? opt.animation ?? 'flow'}
          onChange={(val) => patch({ decorAnimation: val as DecorationAnimType })}
          options={[
            { value: 'none', label: t('decoration.anim.none') },
            { value: 'flow', label: t('decoration.anim.flow') },
            { value: 'breath', label: t('decoration.anim.breath') },
          ]}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.direction')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.direction}
          onChange={(val) => patch({ direction: val as DecorationDirection })}
          options={[
            { value: 'horizontal', label: t('decoration.direction.horizontal') },
            { value: 'vertical', label: t('decoration.direction.vertical') },
          ]}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.flip')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.flip ?? 'none'}
          onChange={(val) => patch({ flip: val as DecorationFlip })}
          options={[
            { value: 'none', label: t('decoration.flip.none') },
            { value: 'horizontal', label: t('decoration.flip.horizontal') },
            { value: 'vertical', label: t('decoration.flip.vertical') },
            { value: 'both', label: t('decoration.flip.both') },
          ]}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.subColor')}</span>
        <ColorInput
                  value={opt.subColor}
                  onChange={(v) => patch({ subColor: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.thickness')}</span>
        <div className="w-40 shrink-0">
          <NumberInput size="sm" min={2} max={60} value={opt.thickness} onChange={(v) => patch({ thickness: v ?? 12 })} />
        </div>
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.count')}</span>
        <div className="w-40 shrink-0">
          <NumberInput size="sm" min={4} max={48} value={opt.count} onChange={(v) => patch({ count: v ?? 16 })} />
        </div>
      </label>

          </div>
  );
}
