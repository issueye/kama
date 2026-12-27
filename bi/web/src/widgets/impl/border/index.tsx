/**
 * 科技边框装饰组件（DOC-03 §7.1 / 大屏科技视觉）。
 * 提供 8 款科技大屏边框样式 + 5 种动画效果（流光、呼吸、扫描、旋转、静态）+ 主副色/背景定制。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { ColorInput, Select, withAlpha } from 'chestnut';

export type BorderStyleType =
  | 'corners'
  | 'glow-box'
  | 'line-flow'
  | 'hud-notch'
  | 'hud-double'
  | 'bracket'
  | 'scanning'
  | 'gradient-ring';

export type BorderAnimType = 'none' | 'flow' | 'breath' | 'scan' | 'rotate';

interface BorderOption {
  styleType: BorderStyleType;
  /** 循环装饰动效（与全局入场动效 option.entrance 无关；旧数据兼容读 option.animation） */
  decorAnimation: BorderAnimType;
  /** @deprecated 旧键名，与全局动效 option.animation 同名冲突，读取时兜底 */
  animation?: BorderAnimType;
  color: string;
  subColor: string;
  bgColor: string;
  borderTitle?: string;
  /** @deprecated 旧键名，圆角收敛到 style.borderRadius（M55） */
  borderRadius?: number;
}

const DEFAULT_BORDER_OPT: BorderOption = {
  styleType: 'corners',
  decorAnimation: 'none',
  color: '#4dd0e1',
  subColor: '#0284c7',
  bgColor: 'rgba(15, 23, 42, 0.4)',
  borderTitle: '',
};

export const borderDef: WidgetDef = {
  type: 'border',
  label: '边框',
  icon: 'copy',
  group: 'decor',
  size: { w: 400, h: 260 },
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_BORDER_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: BorderRender,
  Config: BorderConfig,
};

function BorderRender({ widget, theme }: WidgetRenderProps) {
  const opt: BorderOption = {
    ...DEFAULT_BORDER_OPT,
    ...(widget.option as Partial<BorderOption>),
  };

  const mainColor = opt.color || '#4dd0e1';
  const subColor = opt.subColor || '#0284c7';
  const bg = opt.bgColor || 'transparent';
  const radius = Math.max(0, Math.round(widget.option.style?.borderRadius ?? opt.borderRadius ?? 4));
  // 旧数据兼容：decorAnimation 缺省时回读旧键 animation
  const anim: BorderAnimType = opt.decorAnimation ?? opt.animation ?? 'none';

  return (
    <div
      className="relative size-full overflow-hidden"
      style={{
        backgroundColor: bg,
        borderRadius: radius,
      }}
    >
      {/* 8 款样式渲染（内部线条跟随圆角） */}
      {renderBorderStyle(opt.styleType, mainColor, subColor, anim, radius)}

      {/* 标题挂件（随主色与主题取底） */}
      {opt.borderTitle ? (
        <div
          className="absolute left-4 top-0 -translate-y-1/2 rounded px-2 py-0.5 text-xs font-semibold tracking-wider shadow-sm"
          style={{
            color: mainColor,
            backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 0.92)' : 'rgba(2, 6, 23, 0.9)',
            border: `1px solid ${withAlpha(mainColor, '66')}`,
          }}
        >
          {opt.borderTitle}
        </div>
      ) : null}

      {/* 呼吸微光动画覆盖层 */}
      {anim === 'breath' ? (
        <div
          className="pointer-events-none absolute inset-0 animate-[bi-breath_2.4s_ease-in-out_infinite]"
          style={{ boxShadow: `inset 0 0 18px ${withAlpha(mainColor, '55')}`, borderRadius: radius }}
        />
      ) : null}

      {/* 光圈旋转动画覆盖层（conic 渐变绕中心旋转） */}
      {anim === 'rotate' ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ borderRadius: radius }}>
          <div
            className="absolute left-1/2 top-1/2 aspect-square w-[160%] animate-[bi-rotate_6s_linear_infinite]"
            style={{
              background: `conic-gradient(from 0deg, transparent 0deg, ${withAlpha(mainColor, '59')} 42deg, transparent 84deg)`,
            }}
          />
        </div>
      ) : null}

      {/* 激光扫描动画覆盖层 */}
      {anim === 'scan' ? (
        <div
          className="pointer-events-none absolute inset-x-0 h-1 opacity-75 animate-[bi-scan_3s_ease-in-out_infinite]"
          style={{
            backgroundImage:
              'linear-gradient(to right, transparent, rgb(var(--screen-palette-1, 77 208 225)), transparent)',
          }}
        />
      ) : null}
    </div>
  );
}

function renderBorderStyle(
  style: BorderStyleType,
  color: string,
  subColor: string,
  anim: BorderAnimType,
  radius: number,
) {
  switch (style) {
    case 'corners': // 1. 经典折角四角光标
      return (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 border" style={{ borderRadius: radius, borderColor: 'rgb(var(--screen-line, 38 58 86) / .6)' }} />
          {/* 四角 L 型线 */}
          <span className="absolute left-0 top-0 size-4 border-l-2 border-t-2" style={{ borderColor: color }} />
          <span className="absolute right-0 top-0 size-4 border-r-2 border-t-2" style={{ borderColor: color }} />
          <span className="absolute bottom-0 left-0 size-4 border-b-2 border-l-2" style={{ borderColor: color }} />
          <span className="absolute bottom-0 right-0 size-4 border-b-2 border-r-2" style={{ borderColor: color }} />
          {/* 边缘微点 */}
          <span className="absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2" style={{ backgroundColor: subColor }} />
          <span className="absolute bottom-0 left-1/2 h-0.5 w-8 -translate-x-1/2" style={{ backgroundColor: subColor }} />
        </div>
      );

    case 'glow-box': // 2. 微光科技发光卡片
      return (
        <div
          className="pointer-events-none absolute inset-0 border transition-shadow duration-300"
          style={{
            borderRadius: radius,
            borderColor: color,
            boxShadow: `inset 0 0 16px ${withAlpha(color, '33')}, 0 0 12px ${withAlpha(color, '40')}`,
          }}
        >
          <div
            className="absolute -top-px left-8 right-8 h-0.5"
            style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
          />
          <div
            className="absolute -bottom-px left-8 right-8 h-0.5"
            style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
          />
        </div>
      );

    case 'line-flow': // 3. 流动光带边框
      return (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 border" style={{ borderRadius: radius, borderColor: 'rgb(var(--screen-line, 38 58 86))' }} />
          <div
            className="absolute inset-0 border border-transparent"
            style={{
              borderRadius: radius,
              boxShadow: `0 0 8px ${withAlpha(color, '40')}`,
            }}
          />
          {/* 循环流动光条 */}
          <span
            className="absolute left-0 top-0 h-0.5 w-full"
            style={{
              background: `linear-gradient(90deg, transparent, ${color}, transparent)`,
              animation: anim !== 'none' ? 'bi-flow 3s linear infinite' : undefined,
            }}
          />
          <span
            className="absolute bottom-0 left-0 h-0.5 w-full"
            style={{
              background: `linear-gradient(90deg, transparent, ${color}, transparent)`,
              animation: anim !== 'none' ? 'bi-flow 3s linear infinite reverse' : undefined,
            }}
          />
        </div>
      );

    case 'hud-notch': // 4. 斜切科幻 HUD 战术框（SVG points 不支持 calc()，改用边缘线段 + 16px 角部斜切拼装）
      return (
        <div className="pointer-events-none absolute inset-0">
          {/* 四边主线（避让对角斜切） */}
          <div className="absolute left-4 right-0 top-0 h-px" style={{ background: `linear-gradient(90deg, ${color}, ${subColor})` }} />
          <div className="absolute bottom-0 left-0 right-4 h-px" style={{ background: `linear-gradient(90deg, ${subColor}, ${color})` }} />
          <div className="absolute bottom-4 left-0 top-4 w-px" style={{ background: `linear-gradient(180deg, ${color}, ${subColor})` }} />
          <div className="absolute bottom-4 right-0 top-0 w-px" style={{ background: `linear-gradient(180deg, ${subColor}, ${color})` }} />
          {/* 左上 / 右下 45° 斜切 */}
          <svg className="absolute left-0 top-0 size-4" viewBox="0 0 16 16">
            <line x1="0" y1="16" x2="16" y2="0" stroke={color} strokeWidth="1.5" />
          </svg>
          <svg className="absolute bottom-0 right-0 size-4" viewBox="0 0 16 16">
            <line x1="0" y1="16" x2="16" y2="0" stroke={subColor} strokeWidth="1.5" />
          </svg>
          {/* 左上角加固亮条与光点 */}
          <div className="absolute left-6 top-0 h-[3px] w-9" style={{ backgroundColor: color }} />
          <div className="absolute left-0 top-6 h-9 w-[3px]" style={{ backgroundColor: color }} />
          <span className="absolute left-[10px] top-[10px] size-2 rounded-full" style={{ backgroundColor: color }} />
        </div>
      );

    case 'hud-double': {
      // 5. 双层机甲折角框：直角模式带方形角标加固；圆角模式（≥8px）下方形角标与弧线冲突会脱落，隐藏之
      const rounded = radius >= 8;
      return (
        <div className="pointer-events-none absolute inset-0 p-1">
          <div className="relative size-full border" style={{ borderRadius: radius, borderColor: 'rgb(var(--screen-line, 38 58 86) / .8)' }}>
            <div
              className="absolute inset-1 border border-dashed opacity-50"
              style={{ borderColor: subColor, borderRadius: Math.max(0, radius - 4) }}
            />
            {/* 角标加固（仅直角模式） */}
            {!rounded ? (
              <>
                <span className="absolute -left-1 -top-1 size-3 border-l-2 border-t-2" style={{ borderColor: color }} />
                <span className="absolute -right-1 -top-1 size-3 border-r-2 border-t-2" style={{ borderColor: color }} />
                <span className="absolute -bottom-1 -left-1 size-3 border-b-2 border-l-2" style={{ borderColor: color }} />
                <span className="absolute -bottom-1 -right-1 size-3 border-b-2 border-r-2" style={{ borderColor: color }} />
              </>
            ) : null}
          </div>
        </div>
      );
    }

    case 'bracket': // 6. 左右机械括号框
      return (
        <div className="pointer-events-none absolute inset-0">
          <div
            className="absolute inset-y-0 left-0 w-3 border-b-2 border-l-2 border-t-2"
            style={{ borderColor: color }}
          />
          <div
            className="absolute inset-y-0 right-0 w-3 border-b-2 border-r-2 border-t-2"
            style={{ borderColor: color }}
          />
          <div
            className="absolute inset-x-3 top-0 h-px"
            style={{ background: `linear-gradient(90deg, ${color}, transparent 30%, transparent 70%, ${color})` }}
          />
          <div
            className="absolute inset-x-3 bottom-0 h-px"
            style={{ background: `linear-gradient(90deg, ${color}, transparent 30%, transparent 70%, ${color})` }}
          />
        </div>
      );

    case 'scanning': // 7. 激光扫描矩阵框
      return (
        <div className="pointer-events-none absolute inset-0 border" style={{ borderRadius: radius, borderColor: 'rgb(var(--screen-line, 38 58 86))' }}>
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `linear-gradient(${withAlpha(color, '22')} 1px, transparent 1px), linear-gradient(90deg, ${withAlpha(color, '22')} 1px, transparent 1px)`,
              backgroundSize: '24px 24px',
            }}
          />
          <div className="absolute inset-0 border-2" style={{ borderColor: withAlpha(color, '66'), borderRadius: radius }} />
        </div>
      );

    case 'gradient-ring': // 8. 科技渐变环形框
      return (
        <div
          className="pointer-events-none absolute inset-0 p-0.5"
          style={{
            borderRadius: radius,
            background: `linear-gradient(135deg, ${color}, ${subColor}, transparent, ${color})`,
          }}
        >
          <div style={{ borderRadius: Math.max(0, radius - 1), background: 'var(--screen-panel, rgb(17 30 52 / .72))' }} className="size-full" />
        </div>
      );

    default:
      return null;
  }
}

function BorderConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt: BorderOption = {
    ...DEFAULT_BORDER_OPT,
    ...(widget.option as Partial<BorderOption>),
  };

  const patch = (p: Partial<BorderOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('border.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as BorderStyleType })}
          options={[
            { value: 'corners', label: t('border.style.corners') },
            { value: 'glow-box', label: t('border.style.glow-box') },
            { value: 'line-flow', label: t('border.style.line-flow') },
            { value: 'hud-notch', label: t('border.style.hud-notch') },
            { value: 'hud-double', label: t('border.style.hud-double') },
            { value: 'bracket', label: t('border.style.bracket') },
            { value: 'scanning', label: t('border.style.scanning') },
            { value: 'gradient-ring', label: t('border.style.gradient-ring') },
          ]}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('border.config.animation')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.decorAnimation ?? opt.animation ?? 'none'}
          onChange={(val) => patch({ decorAnimation: val as BorderAnimType })}
          options={[
            { value: 'none', label: t('border.anim.none') },
            { value: 'flow', label: t('border.anim.flow') },
            { value: 'breath', label: t('border.anim.breath') },
            { value: 'scan', label: t('border.anim.scan') },
            { value: 'rotate', label: t('border.anim.rotate') },
          ]}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('border.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('border.config.subColor')}</span>
        <ColorInput
                  value={opt.subColor}
                  onChange={(v) => patch({ subColor: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('border.config.bgColor')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.bgColor}
          onChange={(e) => patch({ bgColor: e.target.value })}
          placeholder="rgba(15, 23, 42, 0.4)"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('border.config.title')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.borderTitle ?? ''}
          onChange={(e) => patch({ borderTitle: e.target.value })}
          placeholder={t('border.config.titlePlaceholder')}
        />
      </label>
    </div>
  );
}
