/**
 * 大屏主标题头饰组件（title-box）
 * 提供 6 款科技大屏经典 Header 造型（双翼展开/倒梯形/拱形光桥/赛博网格/极光贯穿/极简双轨）
 * 支持主标题、副标题、文字发光渐变、流光动画与单属性单行配置面板。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';

export type TitleBoxStyleType =
  | 'wings'
  | 'trapezoid'
  | 'arch'
  | 'cyber-grid'
  | 'glow-line'
  | 'minimal';

export interface TitleBoxOption {
  styleType: TitleBoxStyleType;
  mainTitle: string;
  subTitle?: string;
  fontSize: number;
  subFontSize: number;
  color: string;
  subColor: string;
  textColor: string;
  textGlow: boolean;
  flowAnimation: boolean;
  letterSpacing: number;
}

export const TITLE_BOX_STYLES: { key: TitleBoxStyleType; label: string }[] = [
  { key: 'wings', label: '1. 双翼机甲展开 (Wings)' },
  { key: 'trapezoid', label: '2. 倒梯形悬浮座 (Trapezoid)' },
  { key: 'arch', label: '3. 拱形科幻光桥 (Arch)' },
  { key: 'cyber-grid', label: '4. 赛博矩阵网格 (Cyber Grid)' },
  { key: 'glow-line', label: '5. 极光贯穿光束 (Glow Line)' },
  { key: 'minimal', label: '6. 极简双轨科技 (Minimal)' },
];

export const DEFAULT_TITLE_BOX_OPT: TitleBoxOption = {
  styleType: 'wings',
  mainTitle: '智慧城市综合态势运行中心',
  subTitle: 'SMART CITY OPERATION CENTER',
  fontSize: 26,
  subFontSize: 11,
  color: '#00f2fe',
  subColor: '#4facfe',
  textColor: '#ffffff',
  textGlow: true,
  flowAnimation: true,
  letterSpacing: 4,
};

export function normalizeTitleBoxOption(raw: unknown): TitleBoxOption {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<TitleBoxOption>;
  return {
    styleType: TITLE_BOX_STYLES.some((s) => s.key === o.styleType)
      ? (o.styleType as TitleBoxStyleType)
      : DEFAULT_TITLE_BOX_OPT.styleType,
    mainTitle: typeof o.mainTitle === 'string' ? o.mainTitle : DEFAULT_TITLE_BOX_OPT.mainTitle,
    subTitle: typeof o.subTitle === 'string' ? o.subTitle : DEFAULT_TITLE_BOX_OPT.subTitle,
    fontSize: Math.min(64, Math.max(14, Number(o.fontSize) || DEFAULT_TITLE_BOX_OPT.fontSize)),
    subFontSize: Math.min(24, Math.max(9, Number(o.subFontSize) || DEFAULT_TITLE_BOX_OPT.subFontSize)),
    color: typeof o.color === 'string' && o.color ? o.color : DEFAULT_TITLE_BOX_OPT.color,
    subColor: typeof o.subColor === 'string' && o.subColor ? o.subColor : DEFAULT_TITLE_BOX_OPT.subColor,
    textColor: typeof o.textColor === 'string' && o.textColor ? o.textColor : DEFAULT_TITLE_BOX_OPT.textColor,
    textGlow: o.textGlow !== false,
    flowAnimation: o.flowAnimation !== false,
    letterSpacing: typeof o.letterSpacing === 'number' ? Math.max(0, o.letterSpacing) : DEFAULT_TITLE_BOX_OPT.letterSpacing,
  };
}

/* ---------- 矢量背景渲染 ---------- */

function TitleBoxSvgBackground({
  styleType,
  color,
  subColor,
  flow,
}: {
  styleType: TitleBoxStyleType;
  color: string;
  subColor: string;
  flow: boolean;
}) {
  const maskId = `bi-tb-grad-${styleType}`;

  switch (styleType) {
    case 'wings':
      return (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={maskId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={subColor} stopOpacity="0" />
              <stop offset="20%" stopColor={subColor} stopOpacity="0.8" />
              <stop offset="50%" stopColor={color} stopOpacity="1" />
              <stop offset="80%" stopColor={subColor} stopOpacity="0.8" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* 梯形主底座背景 */}
          <polygon
            points="250,8 750,8 780,82 220,82"
            fill={`url(#${maskId})`}
            fillOpacity="0.08"
          />
          {/* 主边缘机甲轮廓 */}
          <polyline
            points="40,32 180,32 240,78 760,78 820,32 960,32"
            fill="none"
            stroke={`url(#${maskId})`}
            strokeWidth="2.5"
          />
          {/* 顶部高亮贯穿线 */}
          <line
            x1="260"
            y1="12"
            x2="740"
            y2="12"
            stroke={color}
            strokeWidth="2"
            strokeDasharray={flow ? '12 6' : 'none'}
          />
          {/* 左右向外展开发光翼片 */}
          <polyline points="20,44 140,44 180,72" fill="none" stroke={subColor} strokeWidth="1.5" strokeOpacity="0.6" />
          <polyline points="980,44 860,44 820,72" fill="none" stroke={subColor} strokeWidth="1.5" strokeOpacity="0.6" />
          {/* 左右装饰菱形点 */}
          <polygon points="190,32 196,26 202,32 196,38" fill={color} />
          <polygon points="810,32 804,26 798,32 804,38" fill={color} />
          {/* 底部点缀短线 */}
          <line x1="450" y1="88" x2="550" y2="88" stroke={color} strokeWidth="3" />
        </svg>
      );

    case 'trapezoid':
      return (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={maskId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={subColor} stopOpacity="0.1" />
              <stop offset="50%" stopColor={color} stopOpacity="0.9" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0.1" />
            </linearGradient>
          </defs>
          {/* 倒梯形厚重底座 */}
          <polygon
            points="150,0 850,0 800,88 200,88"
            fill="rgba(15, 23, 42, 0.5)"
            stroke={`url(#${maskId})`}
            strokeWidth="2"
          />
          {/* 左右切角装饰边 */}
          <line x1="80" y1="20" x2="180" y2="20" stroke={subColor} strokeWidth="2" />
          <line x1="920" y1="20" x2="820" y2="20" stroke={subColor} strokeWidth="2" />
          {/* 底部能量条 */}
          <line x1="300" y1="94" x2="700" y2="94" stroke={color} strokeWidth="3" />
          <circle cx="280" cy="94" r="3" fill={color} />
          <circle cx="720" cy="94" r="3" fill={color} />
        </svg>
      );

    case 'arch':
      return (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={maskId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={subColor} stopOpacity="0" />
              <stop offset="50%" stopColor={color} />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* 弧形拱桥 */}
          <path
            d="M 50,85 Q 500,-25 950,85"
            fill="none"
            stroke={`url(#${maskId})`}
            strokeWidth="3"
          />
          <path
            d="M 120,88 Q 500,5 880,88"
            fill="none"
            stroke={subColor}
            strokeWidth="1.5"
            strokeDasharray="8 4"
            strokeOpacity="0.7"
          />
          {/* 底部基准线 */}
          <line x1="100" y1="92" x2="900" y2="92" stroke={color} strokeWidth="1" strokeOpacity="0.4" />
        </svg>
      );

    case 'cyber-grid':
      return (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={maskId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={subColor} stopOpacity="0.2" />
              <stop offset="50%" stopColor={color} />
              <stop offset="100%" stopColor={subColor} stopOpacity="0.2" />
            </linearGradient>
          </defs>
          {/* 赛博折角框 */}
          <polygon
            points="100,10 900,10 920,30 920,80 900,90 100,90 80,80 80,30"
            fill="rgba(10, 25, 47, 0.4)"
            stroke={`url(#${maskId})`}
            strokeWidth="2"
          />
          {/* 顶部科技方块点阵 */}
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={420 + i * 36} y={15} width={20} height={4} fill={color} opacity={0.7} />
          ))}
          {/* 四角斜切线 */}
          <line x1="80" y1="30" x2="120" y2="10" stroke={color} strokeWidth="3" />
          <line x1="920" y1="30" x2="880" y2="10" stroke={color} strokeWidth="3" />
        </svg>
      );

    case 'glow-line':
      return (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={maskId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={subColor} stopOpacity="0" />
              <stop offset="35%" stopColor={subColor} stopOpacity="0.8" />
              <stop offset="50%" stopColor={color} stopOpacity="1" />
              <stop offset="65%" stopColor={subColor} stopOpacity="0.8" />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* 居中主光束 */}
          <line x1="0" y1="50" x2="1000" y2="50" stroke={`url(#${maskId})`} strokeWidth="3" />
          <line x1="200" y1="62" x2="800" y2="62" stroke={color} strokeWidth="1" strokeOpacity="0.6" strokeDasharray="16 8" />
          {/* 左右两侧斜切端头 */}
          <polygon points="180,44 195,50 180,56" fill={color} />
          <polygon points="820,44 805,50 820,56" fill={color} />
        </svg>
      );

    case 'minimal':
    default:
      return (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={maskId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={subColor} stopOpacity="0" />
              <stop offset="50%" stopColor={color} />
              <stop offset="100%" stopColor={subColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="50" y1="42" x2="950" y2="42" stroke={`url(#${maskId})`} strokeWidth="2" />
          <line x1="150" y1="58" x2="850" y2="58" stroke={subColor} strokeWidth="1" strokeOpacity="0.6" />
          <circle cx="500" cy="72" r="3" fill={color} />
        </svg>
      );
  }
}

/* ---------- 主渲染器 ---------- */

function TitleBoxRender({ widget, data }: WidgetRenderProps) {
  const opt = normalizeTitleBoxOption(widget.option);

  // 动态数据取数（若绑定数据集，支持从指定字段取标题）
  let displayTitle = opt.mainTitle;
  let displaySubTitle = opt.subTitle;

  if (data.kind === 'stat') {
    displayTitle = String(data.value || displayTitle);
    if (data.label) displaySubTitle = data.label;
  }

  const textShadow = opt.textGlow
    ? `0 0 12px ${opt.color}, 0 0 24px ${opt.subColor}`
    : 'none';

  return (
    <div className="relative flex size-full flex-col items-center justify-center select-none overflow-hidden px-4">
      {/* 矢量科技背景造型 */}
      <TitleBoxSvgBackground
        styleType={opt.styleType}
        color={opt.color}
        subColor={opt.subColor}
        flow={opt.flowAnimation}
      />

      {/* 主标题文字 */}
      <h1
        className="relative z-10 font-bold tracking-wider text-center leading-tight truncate max-w-full"
        style={{
          fontSize: `${opt.fontSize}px`,
          color: opt.textColor,
          textShadow,
          letterSpacing: `${opt.letterSpacing}px`,
        }}
      >
        {displayTitle}
      </h1>

      {/* 副标题文字 */}
      {displaySubTitle ? (
        <p
          className="relative z-10 mt-1 font-mono tracking-widest text-center uppercase truncate max-w-full opacity-85"
          style={{
            fontSize: `${opt.subFontSize}px`,
            color: opt.subColor,
            letterSpacing: `${Math.max(1, opt.letterSpacing / 2)}px`,
          }}
        >
          {displaySubTitle}
        </p>
      ) : null}
    </div>
  );
}

/* ---------- 配置面板 ---------- */

function TitleBoxConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt = normalizeTitleBoxOption(widget.option);
  const patch = (p: Partial<TitleBoxOption>) => onChange(p);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.style')}</span>
        <Select
          size="sm"
          className="w-40 shrink-0"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as TitleBoxStyleType })}
          options={TITLE_BOX_STYLES.map((s) => ({
            value: s.key,
            label: t(`titleBox.style.${s.key}`),
          }))}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.mainTitle')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.mainTitle}
          onChange={(e) => patch({ mainTitle: e.target.value })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.subTitle')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.subTitle ?? ''}
          onChange={(e) => patch({ subTitle: e.target.value })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.mainFontSize')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={14}
            max={64}
            value={opt.fontSize}
            onChange={(v) => patch({ fontSize: v ?? 26 })}
          />
        </div>
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.subFontSize')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={9}
            max={24}
            value={opt.subFontSize}
            onChange={(v) => patch({ subFontSize: v ?? 11 })}
          />
        </div>
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.letterSpacing')}</span>
        <div className="w-40 shrink-0">
          <NumberInput
            size="sm"
            min={0}
            max={20}
            value={opt.letterSpacing}
            onChange={(v) => patch({ letterSpacing: v ?? 4 })}
          />
        </div>
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.subColor')}</span>
        <ColorInput
                  value={opt.subColor}
                  onChange={(v) => patch({ subColor: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.textColor')}</span>
        <ColorInput
                  value={opt.textColor}
                  onChange={(v) => patch({ textColor: v })}
                  className="w-40"
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('text.config.glow')}</span>
        <Switch size="sm" checked={opt.textGlow} onChange={(checked) => patch({ textGlow: checked })} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('titleBox.config.flowAnimation')}</span>
        <Switch size="sm" checked={opt.flowAnimation} onChange={(checked) => patch({ flowAnimation: checked })} />
      </div>
    </div>
  );
}

/* ---------- 物料定义导出 ---------- */

export const titleBoxDef: WidgetDef = {
  type: 'title-box',
  label: '标题头饰',
  icon: 'heading',
  group: 'decor',
  size: { w: 600, h: 80 },
  slots: [
    { key: 'valueField', control: 'single', label: '主标题字段 (Title)' },
    { key: 'labelField', control: 'single', label: '副标题字段 (SubTitle)' },
  ],
  defaults: () => ({
    option: {
      ...DEFAULT_TITLE_BOX_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: TitleBoxRender,
  Config: TitleBoxConfig,
};
