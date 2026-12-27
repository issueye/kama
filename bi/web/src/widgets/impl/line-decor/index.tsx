/**
 * 线条装饰组件（DOC-01 §4.7 line-decor）：6 款大屏线条装饰。
 * 流光线 / 渐变线 / 平行双线 / 流动虚线 / 箭头流线 / 波浪线，
 * 支持四向翻滚（flowDir：向右/向左/向下/向上，一个字段同时决定横纵轴向与动画正反向）、
 * 流动速度、双色渐变与辉光；纯 CSS/SVG 实现（动画 keyframes 见 styles/index.css bi-line-*）。
 * 与 decoration（面状条纹带）差异化：本组件专注 1~12px 细线条的方向性流动。
 */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { ColorInput, NumberInput, Switch, Select, withAlpha } from 'chestnut';

export type LineDecorStyleType = 'comet' | 'gradient' | 'double' | 'dashed' | 'arrow' | 'wave';

/** 翻滚方向：right=向右 left=向左 down=向下 up=向上；横向/纵向由是否为 up/down 推导 */
export type LineDecorFlowDir = 'left' | 'right' | 'up' | 'down';

export interface LineDecorOption {
  styleType: LineDecorStyleType;
  /** 主色（基线/渐变起点） */
  color: string;
  /** 副色（流光/渐变终点/交替段） */
  subColor: string;
  flowDir: LineDecorFlowDir;
  /** 是否开启流动动画（翻滚） */
  flow: boolean;
  /** 流动一整趟时长（秒，1~12），越小越快 */
  speed: number;
  /** 线宽（px，1~12） */
  thickness: number;
  /** 辉光 */
  glow: boolean;
}

export const LINE_DECOR_STYLES: Array<{ key: LineDecorStyleType; label: string }> = [
  { key: 'comet', label: '流光线' },
  { key: 'gradient', label: '渐变线' },
  { key: 'double', label: '平行双线' },
  { key: 'dashed', label: '流动虚线' },
  { key: 'arrow', label: '箭头流线' },
  { key: 'wave', label: '波浪线' },
];

export const LINE_DECOR_FLOW_DIRS: Array<{ key: LineDecorFlowDir; label: string }> = [
  { key: 'right', label: '向右翻滚' },
  { key: 'left', label: '向左翻滚' },
  { key: 'down', label: '向下翻滚' },
  { key: 'up', label: '向上翻滚' },
];

export const DEFAULT_LINE_DECOR_OPT: LineDecorOption = {
  styleType: 'comet',
  color: '#4dd0e1',
  subColor: '#e0faff',
  flowDir: 'right',
  flow: true,
  speed: 3,
  thickness: 3,
  glow: true,
};

/* ---------- 纯函数（导出供单测） ---------- */

const FLOW_DIRS: readonly LineDecorFlowDir[] = ['left', 'right', 'up', 'down'];

export function isFlowDir(v: unknown): v is LineDecorFlowDir {
  return typeof v === 'string' && (FLOW_DIRS as readonly string[]).includes(v);
}

/** 纵向（上/下翻滚）还是横向（左/右翻滚） */
export function isVertical(dir: LineDecorFlowDir): boolean {
  return dir === 'up' || dir === 'down';
}

/** 反向播放（向左/向上） */
export function isReverse(dir: LineDecorFlowDir): boolean {
  return dir === 'left' || dir === 'up';
}

/** 速度钳制（秒，1~12，缺省 3） */
export function clampSpeed(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LINE_DECOR_OPT.speed;
  return Math.min(12, Math.max(1, Math.round(n * 2) / 2));
}

/** 线宽钳制（px，1~12，缺省 3） */
export function clampThickness(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LINE_DECOR_OPT.thickness;
  return Math.min(12, Math.max(1, Math.round(n)));
}

/** 虚线/渐变纹理周期（px）：段长随线宽缩放，钳制 12~40 保证细线不碎、粗线不挤 */
export function dashPeriod(thickness: number): number {
  return Math.round(Math.min(40, Math.max(12, thickness * 5)));
}

/** 虚线纹理：主副色交替段（横向 90deg / 纵向 180deg），周期 = dashPeriod，位移一个周期即无缝循环 */
export function dashBackground(color: string, subColor: string, period: number, vertical: boolean): string {
  const half = period / 2;
  const angle = vertical ? '180deg' : '90deg';
  return `repeating-linear-gradient(${angle}, ${color} 0 ${half}px, ${subColor} ${half}px ${period}px)`;
}

/**
 * 渐变线铺色：静态时单程主→副渐变；流动时改为三角波周期渐变
 * （c1→c2→c1 一个周期），配合 bi-line-march-* 位移一个周期无缝翻滚（色彩过渡循环）。
 */
export function gradientBackground(color: string, subColor: string, period: number, vertical: boolean, flow: boolean): string {
  const deg = vertical ? '180deg' : '90deg';
  if (!flow) return `linear-gradient(${deg}, ${color}, ${subColor})`;
  return `repeating-linear-gradient(${deg}, ${color} 0px, ${subColor} ${period / 2}px, ${color} ${period}px)`;
}

/**
 * 波浪 SVG path（归一化 viewBox：横向 240×24 / 纵向 24×240）。
 * Q 首段 + T 反射连续生成正弦波形，periods 个完整波；amp 为半波幅。
 */
export function wavePath(vertical: boolean, periods = 8, amp = 8): string {
  const len = 240;
  const mid = 12;
  const unit = len / (periods * 2);
  const r = (n: number): number => Math.round(n * 100) / 100;
  if (!vertical) {
    let d = `M0 ${mid} Q ${r(unit / 2)} ${mid - amp} ${r(unit)} ${mid}`;
    for (let i = 2; i <= periods * 2; i++) d += ` T ${r(unit * i)} ${mid}`;
    return d;
  }
  let d = `M${mid} 0 Q ${mid + amp} ${r(unit / 2)} ${mid} ${r(unit)}`;
  for (let i = 2; i <= periods * 2; i++) d += ` T ${mid} ${r(unit * i)}`;
  return d;
}

/** 容错归一化：历史/脏数据兜底，全部字段有安全缺省 */
export function normalizeLineDecorOption(raw: unknown): LineDecorOption {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<LineDecorOption>;
  const str = (v: unknown, dflt: string): string => (typeof v === 'string' && v ? v : dflt);
  return {
    styleType: LINE_DECOR_STYLES.some((s) => s.key === o.styleType)
      ? (o.styleType as LineDecorStyleType)
      : DEFAULT_LINE_DECOR_OPT.styleType,
    flowDir: isFlowDir(o.flowDir) ? o.flowDir : DEFAULT_LINE_DECOR_OPT.flowDir,
    color: str(o.color, DEFAULT_LINE_DECOR_OPT.color),
    subColor: str(o.subColor, DEFAULT_LINE_DECOR_OPT.subColor),
    flow: o.flow !== false,
    speed: clampSpeed(o.speed),
    thickness: clampThickness(o.thickness),
    glow: o.glow !== false,
  };
}

/* ---------- 渲染 ---------- */

function LineDecorRender({ widget }: WidgetRenderProps) {
  const opt = normalizeLineDecorOption(widget.option);
  // useId 须在组件顶层调用（renderLine 内部的波浪线需要唯一的渐变 defs id）
  const gid = `line-decor-grad-${useId().replace(/:/g, '')}`;
  return (
    <div className="relative size-full overflow-hidden" >
      {renderLine(opt, gid)}
    </div>
  );
}

function renderLine(opt: LineDecorOption, gid: string): React.ReactNode {
  const v = isVertical(opt.flowDir);
  const reverse = isReverse(opt.flowDir);
  const duration = `${clampSpeed(opt.speed)}s`;
  const dirName = reverse ? 'reverse' : 'normal';
  const axis = v ? 'y' : 'x';
  const deg = v ? '180deg' : '90deg';
  const t = opt.thickness;
  const glowShadow = opt.glow ? `0 0 8px ${withAlpha(opt.color, '73')}` : undefined;
  /** 翻滚动画（元素占容器长边 30%，-110% → 400% 位移全程出画，任意容器无缝循环） */
  const flowAnim = (name: string): string | undefined =>
    opt.flow ? `${name} ${duration} linear infinite ${dirName}` : undefined;

  /** 沿主轴的通长线（横：全宽水平居中；纵：全高垂直居中） */
  const fullLine = (bg: string, extra?: React.CSSProperties): React.CSSProperties =>
    v
      ? {
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `calc(50% - ${t / 2}px)`,
          width: t,
          borderRadius: t / 2,
          background: bg,
          ...extra,
        }
      : {
          position: 'absolute',
          left: 0,
          right: 0,
          top: `calc(50% - ${t / 2}px)`,
          height: t,
          borderRadius: t / 2,
          background: bg,
          ...extra,
        };

  /** 占长边 30% 的游动段（彗星），锚定在主轴方向、由 keyframes 平移 */
  const slider = (cross: number, bg: string, extra?: React.CSSProperties): React.CSSProperties =>
    v
      ? {
          position: 'absolute',
          top: 0,
          height: '30%',
          width: cross,
          left: `calc(50% - ${cross / 2}px)`,
          borderRadius: cross / 2,
          background: bg,
          ...extra,
        }
      : {
          position: 'absolute',
          left: 0,
          width: '30%',
          height: cross,
          top: `calc(50% - ${cross / 2}px)`,
          borderRadius: cross / 2,
          background: bg,
          ...extra,
        };

  switch (opt.styleType) {
    case 'comet': {
      // 流光线：两端渐隐基线 + 亮色彗星段循环扫过
      const cometCross = Math.max(3, Math.round(t * 1.8));
      return (
        <>
          <div
            style={fullLine(
              `linear-gradient(${deg}, transparent, ${opt.color} 18%, ${opt.color} 82%, transparent)`,
              { boxShadow: glowShadow },
            )}
          />
          {opt.flow ? (
            <div
              style={slider(cometCross, `linear-gradient(${deg}, transparent, ${opt.subColor}, transparent)`, {
                filter: opt.glow ? `drop-shadow(0 0 5px ${opt.subColor})` : undefined,
                animation: flowAnim(`bi-line-${axis}`),
              })}
            />
          ) : null}
        </>
      );
    }

    case 'gradient': {
      // 渐变线：静态单程主→副渐变；流动时三角波周期渐变沿纹理周期翻滚（色彩过渡）
      const period = dashPeriod(t);
      return (
        <div
          style={fullLine(gradientBackground(opt.color, opt.subColor, period, v, opt.flow), {
            boxShadow: glowShadow,
            ['--line-march' as string]: `${period}px`,
            animation: opt.flow ? `bi-line-march-${axis} ${duration} linear infinite ${dirName}` : undefined,
          })}
        />
      );
    }

    case 'double': {
      // 平行双线：粗主线 + 细副线，彗星只跑主线
      const thin = Math.max(1, Math.round(t / 3));
      const gap = Math.max(2, Math.round(t * 0.6));
      const band = t + gap + thin;
      const mainStart = `calc(50% - ${band / 2}px)`;
      const thinStart = `calc(50% + ${band / 2 - thin}px)`;
      const bandLine = (start: string, size: number, bg: string, extra?: React.CSSProperties): React.CSSProperties =>
        v
          ? {
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: start,
              width: size,
              borderRadius: size / 2,
              background: bg,
              ...extra,
            }
          : {
              position: 'absolute',
              left: 0,
              right: 0,
              top: start,
              height: size,
              borderRadius: size / 2,
              background: bg,
              ...extra,
            };
      return (
        <>
          <div
            style={bandLine(
              mainStart,
              t,
              `linear-gradient(${deg}, transparent, ${opt.color} 15%, ${opt.color} 85%, transparent)`,
              { boxShadow: glowShadow },
            )}
          />
          <div
            style={bandLine(
              thinStart,
              thin,
              `linear-gradient(${deg}, transparent, ${opt.subColor} 20%, ${opt.subColor} 80%, transparent)`,
            )}
          />
          {opt.flow ? (
            // 彗星只跑主线：占长边 30%，锚定在主线起点，由 keyframes 平移
            v ? (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  height: '30%',
                  width: t,
                  left: mainStart,
                  borderRadius: t / 2,
                  background: `linear-gradient(180deg, transparent, ${opt.subColor}, transparent)`,
                  filter: opt.glow ? `drop-shadow(0 0 5px ${opt.subColor})` : undefined,
                  animation: flowAnim('bi-line-y'),
                }}
              />
            ) : (
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  width: '30%',
                  height: t,
                  top: mainStart,
                  borderRadius: t / 2,
                  background: `linear-gradient(90deg, transparent, ${opt.subColor}, transparent)`,
                  filter: opt.glow ? `drop-shadow(0 0 5px ${opt.subColor})` : undefined,
                  animation: flowAnim('bi-line-x'),
                }}
              />
            )
          ) : null}
        </>
      );
    }

    case 'dashed': {
      // 流动虚线：主副色交替段沿纹理周期行军
      const period = dashPeriod(t);
      return (
        <div
          style={fullLine(dashBackground(opt.color, opt.subColor, period, v), {
            boxShadow: glowShadow,
            ['--line-march' as string]: `${period}px`,
            animation: opt.flow ? `bi-line-march-${axis} ${duration} linear infinite ${dirName}` : undefined,
          })}
        />
      );
    }

    case 'arrow': {
      // 箭头流线：基线 + 双 V 形箭头组沿流向掠过；静态时停靠在流动终点一侧
      const mark = Math.max(6, Math.round(t * 2.2));
      const chev = Math.round(mark * 0.62);
      // 箭头指向随翻滚方向：45 右 / 135 下 / 225 左 / 315 上
      const angle = v ? (reverse ? 315 : 135) : reverse ? 225 : 45;
      const staticAnchor: React.CSSProperties = v
        ? reverse
          ? { top: '2%' }
          : { bottom: '2%' }
        : reverse
          ? { left: '2%' }
          : { right: '2%' };
      const groupStyle: React.CSSProperties = v
        ? {
            position: 'absolute',
            top: 0,
            left: `calc(50% - ${mark / 2}px)`,
            width: mark,
            height: '30%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'space-around',
            ...(opt.flow ? { animation: flowAnim(`bi-line-${axis}`) } : staticAnchor),
          }
        : {
            position: 'absolute',
            left: 0,
            top: `calc(50% - ${mark / 2}px)`,
            height: mark,
            width: '30%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-around',
            ...(opt.flow ? { animation: flowAnim(`bi-line-${axis}`) } : staticAnchor),
          };
      return (
        <>
          <div
            style={fullLine(
              `linear-gradient(${deg}, transparent, ${opt.color} 18%, ${opt.color} 82%, transparent)`,
              { boxShadow: glowShadow },
            )}
          />
          <div style={groupStyle}>
            {[0, 1].map((i) => (
              <span
                key={i}
                style={{
                  width: chev,
                  height: chev,
                  borderTop: `2px solid ${opt.subColor}`,
                  borderRight: `2px solid ${opt.subColor}`,
                  transform: `rotate(${angle}deg)`,
                  filter: opt.glow ? `drop-shadow(0 0 3px ${opt.subColor})` : undefined,
                }}
              />
            ))}
          </div>
        </>
      );
    }

    case 'wave': {
      // 波浪线：SVG 正弦波 + 主副色渐变描边；流动时行军虚线
      return (
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox={v ? '0 0 24 240' : '0 0 240 24'}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2={v ? '0' : '1'} y2={v ? '1' : '0'}>
              <stop offset="0%" stopColor={opt.color} />
              <stop offset="100%" stopColor={opt.subColor} />
            </linearGradient>
          </defs>
          <path
            d={wavePath(v)}
            fill="none"
            stroke={`url(#${gid})`}
            strokeWidth={t}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            strokeDasharray={opt.flow ? '10 6' : undefined}
            style={{
              animation: opt.flow ? `bi-line-dash ${duration} linear infinite ${dirName}` : undefined,
              filter: opt.glow ? `drop-shadow(0 0 4px ${opt.color})` : undefined,
            }}
          />
        </svg>
      );
    }

    default:
      return null;
  }
}

/* ---------- 配置面板 ---------- */

function LineDecorConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt = normalizeLineDecorOption(widget.option);
  const patch = (p: Partial<LineDecorOption>): void => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('lineDecor.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as LineDecorStyleType })}
          options={LINE_DECOR_STYLES.map((s) => ({
            value: s.key,
            label: t(`lineDecor.style.${s.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('lineDecor.config.flowDir')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.flowDir}
          onChange={(val) => patch({ flowDir: val as LineDecorFlowDir })}
          options={LINE_DECOR_FLOW_DIRS.map((d) => ({
            value: d.key,
            label: t(`lineDecor.dir.${d.key}`),
          }))}
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('lineDecor.config.flow')}</span>
        <Switch size="sm" checked={opt.flow} onChange={(checked) => patch({ flow: checked })} />
      </div>

      {opt.flow ? (
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('lineDecor.config.speed')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={1}
              max={12}
              step={0.5}
              value={opt.speed}
              onChange={(val) => patch({ speed: val ?? 3 })}
            />
          </div>
        </label>
      ) : null}

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('decoration.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('lineDecor.config.subColor')}</span>
        <ColorInput
                  value={opt.subColor}
                  onChange={(v) => patch({ subColor: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('lineDecor.config.thickness')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={1}
            max={12}
            value={opt.thickness}
            onChange={(val) => patch({ thickness: val ?? 3 })}
          />
        </div>
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('ringDecor.config.glow')}</span>
        <Switch size="sm" checked={opt.glow} onChange={(checked) => patch({ glow: checked })} />
      </div>

          </div>
  );
}

/* ---------- 组件定义 ---------- */

export const lineDecorDef: WidgetDef = {
  type: 'line-decor',
  label: '线条装饰',
  icon: 'line',
  group: 'decor',
  size: { w: 320, h: 20 }, // 后端最小边长 20px（DOC-04 §5.1 MinWidgetEdge），线条默认细条
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_LINE_DECOR_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    // DOC-04 §5.2：装饰族 static value 契约 { styleType, color }（镜像 option）
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: LineDecorRender,
  Config: LineDecorConfig,
};
