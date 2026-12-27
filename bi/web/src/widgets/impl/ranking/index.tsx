/**
 * 排行榜组件（ranking）：展示 Top N 数据排行（如销售排行、访问排行、热度排行）。
 * 扩展前三名高亮、进度条高度、百分比显示、多彩模式与单行独占配置。
 */
import { useTranslation } from 'react-i18next';
import { getChartTheme } from '@/charts/theme';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { EmptyHint, LoadingHint } from '../line';
import { NumberInput, Switch, ColorInput, Input, withAlpha } from 'chestnut';

export interface RankingTitle {
  show?: boolean;
  text?: string;
  color?: string;
  fontSize?: number;
}

export interface RankingOption {
  topN?: number;
  unit?: string;
  barColor?: string;
  barHeight?: number;
  colorful?: boolean;
  highlightTop3?: boolean;
  showRankBadge?: boolean;
  showPercent?: boolean;
  /** 名称标签居左与进度条同行（false = 旧版名称在条上方堆叠布局） */
  labelInline?: boolean;
  /** 内置标题栏：左侧斜切装饰条 + 标题文字 */
  title?: RankingTitle;
  /** 单位并入标题栏右侧展示（行内数值不再重复单位）；仅标题栏显示时生效 */
  unitInHeader?: boolean;
}

const DEFAULT_ITEMS = [
  { name: '华东大区-旗舰店', value: 98200 },
  { name: '华北大区-体验中心', value: 85400 },
  { name: '华南大区-广州总店', value: 72100 },
  { name: '西南大区-成都分部', value: 61500 },
  { name: '华中大区-武汉光谷', value: 48900 },
];

export const rankingDef: WidgetDef = {
  type: 'ranking',
  label: '排行榜',
  icon: 'ranking',
  group: 'table',
  size: { w: 360, h: 300 },
  // 自带斜切标题栏（option.title 即标题栏配置）：跳过通用标题条，避免同键双渲染
  ownTitle: true,
  slots: [
    { key: 'nameField', label: '排名对象', control: 'single' },
    { key: 'valueField', label: '排名指标', control: 'single' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      topN: 5,
      unit: '元',
      barColor: '#4dd0e1',
      barHeight: 6,
      colorful: false,
      highlightTop3: true,
      showRankBadge: true,
      showPercent: false,
      // M53 defaults 补全：此前仅靠渲染兜底（labelInline !== false / Boolean(unitInHeader)）
      labelInline: true,
      unitInHeader: false,
    },
    dataConfig: { kind: 'static', value: { items: DEFAULT_ITEMS } },
  }),
  Render: ({ widget, data, theme, loading }: WidgetRenderProps) => {
    if (loading) return <LoadingHint />;
    const opt = (widget.option ?? {}) as RankingOption;
    const topN = opt.topN ?? 5;
    const unit = opt.unit ?? '元';
    const barColor = opt.barColor ?? '#4dd0e1';
    const barHeight = Math.min(24, Math.max(4, Math.round(Number(opt.barHeight) || 6)));
    const colorful = opt.colorful === true;
    const highlightTop3 = opt.highlightTop3 !== false;
    const showRankBadge = opt.showRankBadge !== false;
    const showPercent = Boolean(opt.showPercent);
    const labelInline = opt.labelInline !== false;
    const title = opt.title;
    const showTitle = Boolean(title?.show && title?.text?.trim());
    const unitInHeader = Boolean(opt.unitInHeader && showTitle);

    const t = getChartTheme(theme);
    const palette = colorful ? t.palette : undefined;

    let rawItems = DEFAULT_ITEMS;
    let hasData = false;
    if (data.kind === 'items') {
      rawItems = data.items;
      hasData = data.items.length > 0;
    } else if (widget.dataConfig.kind === 'static') {
      const v = widget.dataConfig.value as { items?: Array<{ name: string; value: number }> };
      if (v?.items && Array.isArray(v.items)) rawItems = v.items;
      hasData = rawItems.length > 0;
    }

    if (!hasData) return <EmptyHint />;

    // 排序并截取 Top N
    const items = [...rawItems].sort((a, b) => b.value - a.value).slice(0, topN);
    const maxVal = Math.max(...items.map((i) => i.value), 1);

    const getBadgeStyle = (rank: number) => {
      if (!highlightTop3) {
        return 'text-[color:rgb(var(--screen-text-sub,143_163_191))] border';
      }
      if (rank === 1) return 'font-bold text-[color:rgb(var(--screen-bg-from,11_18_32))] shadow-sm';
      if (rank === 2) return 'font-bold text-[color:rgb(var(--screen-bg-from,11_18_32))] shadow-sm';
      if (rank === 3) return 'bg-amber-700 text-amber-100 font-bold shadow-amber-700/50 shadow-sm';
      return 'text-[color:rgb(var(--screen-text-sub,143_163_191))] border';
    };

    return (
      <div className="flex h-full w-full flex-col gap-1 p-2 select-none overflow-hidden font-sans">
        {showTitle ? (
          <div className="mb-1 flex shrink-0 items-center justify-between border-b border-white/10 pb-1.5">
            <div className="flex min-w-0 items-center gap-2">
              {/* 斜切装饰条 + 标题文字（参考经典大屏排行榜头） */}
              <span
                className="h-3.5 w-1 shrink-0 rounded-sm"
                style={{ backgroundColor: barColor, transform: 'skewX(-12deg)' }}
              />
              <span
                className="truncate text-sm font-semibold"
                style={{
                  color: title?.color || '#e6edf7',
                  fontSize: title?.fontSize ? `${title.fontSize}px` : undefined,
                }}
                title={title?.text}
              >
                {title?.text}
              </span>
            </div>
            {unitInHeader ? (
              <span className="shrink-0 text-[11px]" style={{ color: t.subText_color }}>
                单位: {unit}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col justify-around gap-2">
          {items.map((item, index) => {
          const rank = index + 1;
          const percent = Math.min(100, Math.max(0, (item.value / maxVal) * 100));
          const rowColor = colorful && palette ? palette[index % palette.length]! : barColor;
          const badge = showRankBadge ? (
            <span
              className={`flex size-4.5 shrink-0 items-center justify-center rounded-full text-[10px] ${getBadgeStyle(
                rank,
              )}`}
            >
              {rank}
            </span>
          ) : null;
          const valueNode = (
            <div className="flex shrink-0 items-center gap-2 font-mono text-xs" style={{ color: t.subText_color }}>
              {showPercent ? <span className="text-[11px] opacity-75">{percent.toFixed(0)}%</span> : null}
              <span>
                {item.value.toLocaleString()}
                {!unitInHeader ? <span className="text-[10px] opacity-80"> {unit}</span> : null}
              </span>
            </div>
          );
          const barNode = (
            <div
              className="w-full overflow-hidden rounded-full"
              style={{
                height: barHeight,
                backgroundColor: theme === 'light' ? 'rgba(46, 70, 104, 0.12)' : 'rgba(255, 255, 255, 0.09)',
              }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${percent}%`,
                  backgroundColor: rowColor,
                  backgroundImage: `linear-gradient(90deg, ${withAlpha(rowColor, '88')}, ${rowColor})`,
                }}
              />
            </div>
          );

          // 单行布局：名称居左、进度条居中、数值居右；堆叠布局：名称/数值一行，进度条在下
          if (labelInline) {
            return (
              <div key={`${item.name}-${rank}`} className="flex items-center gap-2">
                {badge}
                <span
                  className="w-2/5 shrink-0 truncate text-xs font-medium"
                  style={{ color: t.textColor }}
                  title={item.name}
                >
                  {item.name}
                </span>
                <div className="min-w-0 flex-1">{barNode}</div>
                {valueNode}
              </div>
            );
          }

          return (
            <div key={`${item.name}-${rank}`} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 truncate min-w-0">
                  {badge}
                  <span className="truncate font-medium" style={{ color: t.textColor }} title={item.name}>
                    {item.name}
                  </span>
                </div>
                {valueNode}
              </div>
              {barNode}
            </div>
          );
          })}
        </div>
      </div>
    );
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as RankingOption;
    const patch = (p: Partial<RankingOption>) => onChange(p);
    const title = (opt.title ?? {}) as RankingTitle;
    const patchTitle = (p: Partial<RankingTitle>) => onChange({ title: { ...title, ...p } });

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.showTitle')}</span>
          <Switch size="sm" checked={title.show === true} onChange={(checked) => patchTitle({ show: checked })} />
        </div>

        {title.show === true ? (
          <>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('editor.field.titleText', { ns: 'editor' })}</span>
              <div className="w-40 shrink-0">
                <Input
                  value={title.text ?? ''}
                  onChange={(e) => patchTitle({ text: e.target.value })}
                  placeholder={t('ranking.config.titlePlaceholder')}
                />
              </div>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('editor.field.titleColor', { ns: 'editor' })}</span>
              <ColorInput
                value={title.color}
                defaultValue="#e6edf7"
                onChange={(v) => patchTitle({ color: v })}
                className="w-40"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('editor.field.titleFontSize', { ns: 'editor' })}</span>
              <div className="w-40 shrink-0">
                <NumberInput
                  size="sm"
                  min={10}
                  max={32}
                  value={title.fontSize ?? 14}
                  onChange={(v) => patchTitle({ fontSize: v ?? 14 })}
                />
              </div>
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('ranking.config.unitInHeader')}</span>
              <Switch
                size="sm"
                checked={opt.unitInHeader === true}
                onChange={(checked) => patch({ unitInHeader: checked })}
              />
            </div>
          </>
        ) : null}

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.topN')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={1}
              max={50}
              value={opt.topN ?? 5}
              onChange={(v) => patch({ topN: v ?? 5 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.unit')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder={t('ranking.config.unitPlaceholder')}
            value={opt.unit ?? '元'}
            onChange={(e) => patch({ unit: e.target.value })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.barHeight')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={4}
              max={24}
              value={opt.barHeight ?? 6}
              onChange={(v) => patch({ barHeight: v ?? 6 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.barColor')}</span>
          <ColorInput
                      value={opt.barColor}
                      defaultValue="#4dd0e1"
                      onChange={(v) => patch({ barColor: v })}
                      className="w-40"
          />
        </label>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.labelInline')}</span>
          <Switch
            size="sm"
            checked={opt.labelInline !== false}
            onChange={(checked) => patch({ labelInline: checked })}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.colorful')}</span>
          <Switch size="sm" checked={opt.colorful === true} onChange={(checked) => patch({ colorful: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.highlightTop3')}</span>
          <Switch
            size="sm"
            checked={opt.highlightTop3 !== false}
            onChange={(checked) => patch({ highlightTop3: checked })}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.showRankBadge')}</span>
          <Switch
            size="sm"
            checked={opt.showRankBadge !== false}
            onChange={(checked) => patch({ showRankBadge: checked })}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('ranking.config.showPercent')}</span>
          <Switch
            size="sm"
            checked={Boolean(opt.showPercent)}
            onChange={(checked) => patch({ showPercent: checked })}
          />
        </div>
      </div>
    );
  },
};
