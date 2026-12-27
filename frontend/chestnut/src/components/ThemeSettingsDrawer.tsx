import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Button } from './Button';
import { Tooltip } from './Tooltip';
import { Drawer } from './Drawer';
import { Segmented } from './Segmented';
import { Slider } from './Slider';
import { ColorInput } from './ColorInput';
import { useLocaleText } from '../locale';
import {
  FONTS,
  FONT_LABEL,
  HEADER_HEIGHT_MAX,
  HEADER_HEIGHT_MIN,
  HEADER_LAYOUTS,
  HEADER_PADDING_MAX,
  HEADER_PADDING_MIN,
  MENU_PADDING_MAX,
  MENU_PADDING_MIN,
  MODAL_PADDING_MAX,
  MODAL_PADDING_MIN,
  PAGE_MARGIN_MAX,
  PAGE_MARGIN_MIN,
  PAGE_PADDING_MAX,
  PAGE_PADDING_MIN,
  PALETTES,
  PALETTE_LABEL,
  RADII,
  RADIUS_LABEL,
  TAB_STYLES,
  TAB_STYLE_LABEL,
  THEME_SIZES,
  THEME_SIZE_LABEL,
  resetAppearance,
  setFont,
  setHeaderHeight,
  setHeaderLayout,
  setHeaderPadding,
  setMenuPadding,
  setModalPadding,
  setPageMargin,
  setPagePadding,
  setPalette,
  setRadius,
  setSize,
  setTabBarBg,
  setTabStyle,
  setUnifiedPadding,
  useTheme,
  type Palette,
  type Radius,
  type TabStyle,
  type ThemeSize,
} from '../theme';

/**
 * 主题设置抽屉（外观个性化：色彩预设 × 全局尺寸 × 标签栏风格 × 圆角 × 字体 × 顶栏）。
 *
 * 与 ThemeSwitcher 互补：顶栏切换器管明暗/品牌的高频操作，这里集中
 * 低频的观感微调。所有选项即时生效（点击即 commit，无「保存」按钮），
 * 右下角「重置」恢复外观各项为默认值，不影响明暗模式与品牌选择。
 */

/* 各预设的示意色卡：取该预设的两档真实色值（浅→深）。 */
const PALETTE_SWATCH: Record<Palette, string> = {
  default: 'linear-gradient(120deg, rgb(93 153 236), rgb(22 93 192))',
  violet: 'linear-gradient(120deg, rgb(154 134 235), rgb(106 76 197))',
  teal: 'linear-gradient(120deg, rgb(63 186 174), rgb(12 126 116))',
  rose: 'linear-gradient(120deg, rgb(var(--pink-400)), rgb(var(--pink-600)))',
  amber: 'linear-gradient(120deg, rgb(var(--orange-400)), rgb(var(--orange-600)))',
  cyan: 'linear-gradient(120deg, rgb(47 161 224), rgb(10 112 166))',
};

/** 圆角示意块：同一形状在不同档位下的直观对比（半开方角） */
function RadiusGlyph({ radius }: { radius: Radius }) {
  const r = { none: 0, subtle: 2, medium: 5, large: 9 }[radius];
  return (
    <span
      aria-hidden
      className="block size-7 border-2 border-current"
      style={{ borderTopLeftRadius: r, borderTopRightRadius: 0, borderBottomRightRadius: 0, borderBottomLeftRadius: 0 }}
    />
  );
}

/** 菜单标签页样式示意块 */
function TabStyleGlyph({ style }: { style: TabStyle }) {
  if (style === 'card') {
    return (
      <div className="flex items-center gap-1">
        <span className="flex h-5 w-7 items-center justify-center rounded border border-brand bg-brand-subtle text-[9px] font-medium text-ink-brand">
          标签
        </span>
        <span className="flex h-5 w-7 items-center justify-center rounded border border-line bg-surface text-[9px] text-ink-3">
          标签
        </span>
      </div>
    );
  }
  if (style === 'smooth') {
    return (
      <div className="flex items-end gap-0.5 pt-1.5">
        <span className="flex h-5 w-7 items-center justify-center rounded-t border-t-2 border-t-brand border-x border-line bg-surface text-[9px] font-medium text-ink-brand shadow-xs">
          标签
        </span>
        <span className="flex h-4 w-7 items-center justify-center border-b border-line text-[9px] text-ink-3">
          标签
        </span>
      </div>
    );
  }
  if (style === 'line') {
    return (
      <div className="flex items-center gap-1.5 border-b border-line pb-0.5">
        <span className="relative flex h-5 w-7 items-center justify-center text-[9px] font-medium text-ink-brand after:absolute after:-bottom-0.5 after:left-0.5 after:right-0.5 after:h-0.5 after:rounded-full after:bg-brand">
          标签
        </span>
        <span className="flex h-5 w-7 items-center justify-center text-[9px] text-ink-3">
          标签
        </span>
      </div>
    );
  }
  if (style === 'capsule') {
    return (
      <div className="flex items-center gap-1">
        <span className="flex h-4.5 w-7 items-center justify-center rounded-full border border-brand/60 bg-brand-subtle text-[9px] font-medium text-ink-brand">
          标签
        </span>
        <span className="flex h-4.5 w-7 items-center justify-center rounded-full border border-line bg-surface text-[9px] text-ink-3">
          标签
        </span>
      </div>
    );
  }
  // flat
  return (
    <div className="flex items-end border-b border-line">
      <span className="flex h-5 w-7 items-center justify-center border-t-2 border-t-brand border-x border-line bg-surface text-[9px] font-medium text-ink-brand">
        标签
      </span>
      <span className="flex h-4.5 w-7 items-center justify-center border-r border-t border-line bg-canvas text-[9px] text-ink-3">
        标签
      </span>
    </div>
  );
}

/** 全局尺寸示意块 */
function SizeGlyph({ size }: { size: ThemeSize }) {
  const h = { sm: 'h-4 text-[9px] px-1.5', md: 'h-5 text-[10px] px-2', lg: 'h-6 text-[11px] px-2.5' }[size];
  return (
    <div className="flex flex-col items-center justify-center gap-1">
      <span className={cn('inline-flex items-center justify-center rounded border border-brand bg-brand-subtle font-medium text-ink-brand', h)}>
        控件 Aa
      </span>
      <div className="flex items-center gap-1 text-[10px] text-ink-3">
        <span className={cn('block rounded-full bg-ink-3', size === 'sm' ? 'size-1' : size === 'md' ? 'size-1.5' : 'size-2')} />
        <span>{size.toUpperCase()}</span>
      </div>
    </div>
  );
}

/** 标签栏背景预设色选项（首项为「跟随主题」：空串=不写内联变量，随明暗/护眼取值） */
const TAB_BAR_BG_PRESETS = [
  { value: '', labelKey: 'theme.settings.tabBarBgAuto' },
  { value: '#ffffff', labelKey: 'theme.settings.tabBarBgWhite' },
  { value: '#f4f5f6', labelKey: 'theme.settings.tabBarBgCanvas' },
  { value: '#faf8f5', labelKey: 'theme.settings.tabBarBgWarm' },
  { value: 'transparent', labelKey: 'theme.settings.tabBarBgTransparent' },
] as const;

/** 标签栏背景示意块 */
function TabBarBgGlyph({ color }: { color: string }) {
  const isTransparent = color === 'transparent';
  return (
    <div
      className={cn(
        'relative flex h-full w-full items-center justify-center overflow-hidden',
        isTransparent && 'bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:6px_6px]',
      )}
      style={{ backgroundColor: isTransparent ? 'transparent' : color }}
    >
      <div className="flex items-center gap-1">
        <span className="flex h-4 w-6 items-center justify-center rounded-xs border border-brand bg-brand-subtle text-[8px] font-medium text-ink-brand">
          Tab
        </span>
        <span className="flex h-4 w-6 items-center justify-center rounded-xs border border-line bg-surface text-[8px] text-ink-3">
          Tab
        </span>
      </div>
    </div>
  );
}

function OptionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="mb-2 text-sm font-medium text-ink">{label}</h3>
      {children}
    </section>
  );
}

/** 单个选项块：统一选中态（brand 描边 + 右上角对勾）与 hover 过渡 */
function OptionTile({
  selected,
  onClick,
  label,
  children,
  ariaLabel,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={ariaLabel ?? label}
      onClick={onClick}
      className={cn(
        'group flex min-w-0 flex-col items-stretch gap-1.5 rounded-lg p-1 text-left transition-colors duration-150',
        selected ? 'bg-selected' : 'hover:bg-hover',
      )}
    >
      <span
        className={cn(
          'relative flex h-16 items-center justify-center overflow-hidden rounded-md border transition-colors duration-150',
          selected ? 'border-brand ring-2 ring-brand/15' : 'border-line group-hover:border-line-strong',
        )}
      >
        {children}
        {selected ? (
          <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-brand text-on-solid">
            <Icon name="check" size={10} strokeWidth={2.4} />
          </span>
        ) : null}
      </span>
      <span className={cn('truncate px-0.5 text-xs text-center', selected ? 'font-medium text-ink-brand' : 'text-ink-2')}>
        {label}
      </span>
    </button>
  );
}

export function ThemeSettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useLocaleText();
  const {
    palette,
    radius,
    font,
    headerHeight,
    headerLayout,
    tabStyle,
    size,
    pageMargin,
    pagePadding,
    headerPadding,
    modalPadding,
    menuPadding,
    tabBarBg,
  } = useTheme();

  return (
    <Drawer open={open} onClose={onClose} width={420} title={t('theme.settings.title')} description={t('theme.settings.description')}>
      <div className="pb-2">
        <OptionGroup label={t('theme.settings.palette')}>
          <div className="grid grid-cols-3 gap-2">
            {PALETTES.map((value) => (
              <OptionTile
                key={value}
                selected={palette === value}
                onClick={() => setPalette(value)}
                label={PALETTE_LABEL[value]}
              >
                <span aria-hidden className="block h-full w-full" style={{ background: PALETTE_SWATCH[value] }} />
              </OptionTile>
            ))}
          </div>
        </OptionGroup>

        <OptionGroup label={t('theme.settings.size')}>
          <div className="grid grid-cols-3 gap-2">
            {THEME_SIZES.map((value) => (
              <OptionTile
                key={value}
                selected={size === value}
                onClick={() => setSize(value)}
                label={THEME_SIZE_LABEL[value]}
              >
                <SizeGlyph size={value} />
              </OptionTile>
            ))}
          </div>
        </OptionGroup>

        <OptionGroup label={t('theme.settings.tabStyle')}>
          <div className="grid grid-cols-5 gap-1.5">
            {TAB_STYLES.map((value) => (
              <OptionTile
                key={value}
                selected={tabStyle === value}
                onClick={() => setTabStyle(value)}
                label={TAB_STYLE_LABEL[value]}
              >
                <TabStyleGlyph style={value} />
              </OptionTile>
            ))}
          </div>
        </OptionGroup>

        <OptionGroup label={t('theme.settings.tabBarBg')}>
          <div className="grid grid-cols-5 gap-2">
            {TAB_BAR_BG_PRESETS.map((preset) => (
              <OptionTile
                key={preset.value}
                selected={tabBarBg.toLowerCase() === preset.value.toLowerCase()}
                onClick={() => setTabBarBg(preset.value)}
                label={t(preset.labelKey)}
              >
                <TabBarBgGlyph color={preset.value || 'var(--bg-surface)'} />
              </OptionTile>
            ))}
          </div>
          <div className="mt-2.5 flex items-center justify-between rounded-lg border border-line bg-canvas/50 px-3 py-2">
            <span className="text-xs text-ink-2">{t('theme.settings.tabBarBgCustom')}</span>
            <ColorInput
              value={tabBarBg}
              onChange={setTabBarBg}
              defaultValue="#ffffff"
              ariaLabel={t('theme.settings.tabBarBgCustom')}
            />
          </div>
        </OptionGroup>

        <OptionGroup label={t('theme.settings.radius')}>
          <div className="grid grid-cols-4 gap-2">
            {RADII.map((value) => (
              <OptionTile
                key={value}
                selected={radius === value}
                onClick={() => setRadius(value)}
                label={RADIUS_LABEL[value]}
              >
                <RadiusGlyph radius={value} />
              </OptionTile>
            ))}
          </div>
        </OptionGroup>

        <OptionGroup label={t('theme.settings.font')}>
          <div className="grid grid-cols-2 gap-2">
            {FONTS.map((value) => (
              <OptionTile
                key={value}
                selected={font === value}
                onClick={() => setFont(value)}
                label={FONT_LABEL[value]}
                ariaLabel={`${FONT_LABEL[value]} (${value})`}
              >
                <span
                  aria-hidden
                  className="text-xl leading-none text-ink"
                  style={{ fontFamily: value === 'sans' ? undefined : 'Songti SC, NSimSun, SimSun, Georgia, serif' }}
                >
                  Aa
                </span>
              </OptionTile>
            ))}
          </div>
        </OptionGroup>

        <OptionGroup label={t('theme.settings.headerHeight')}>
          <Slider
            min={HEADER_HEIGHT_MIN}
            max={HEADER_HEIGHT_MAX}
            step={1}
            showInput
            unit="px"
            ariaLabel={t('theme.settings.headerHeight')}
            value={headerHeight}
            onChange={setHeaderHeight}
          />
        </OptionGroup>

        <OptionGroup label={t('theme.settings.headerLayout')}>
          <Segmented
            block
            ariaLabel={t('theme.settings.headerLayout')}
            value={headerLayout}
            options={HEADER_LAYOUTS.map((value) => ({
              value,
              label:
                value === 'segmented'
                  ? t('theme.settings.layoutSegmented')
                  : t('theme.settings.layoutContinuous'),
            }))}
            onChange={setHeaderLayout}
          />
        </OptionGroup>

        <OptionGroup label={t('theme.settings.pageMargin')}>
          <Slider
            min={PAGE_MARGIN_MIN}
            max={PAGE_MARGIN_MAX}
            step={2}
            showInput
            unit="px"
            ariaLabel={t('theme.settings.pageMargin')}
            value={pageMargin}
            onChange={setPageMargin}
          />
        </OptionGroup>

        <OptionGroup label={t('theme.settings.paddingTitle')}>
          <div className="mb-3">
            <Segmented
              block
              size="sm"
              value={
                pagePadding === 14 && headerPadding === 12 && modalPadding === 16 && menuPadding === 8
                  ? 'compact'
                  : pagePadding === 28 && headerPadding === 24 && modalPadding === 26 && menuPadding === 16
                    ? 'loose'
                    : pagePadding === 20 && headerPadding === 20 && modalPadding === 20 && menuPadding === 12
                      ? 'standard'
                      : ''
              }
              options={[
                { value: 'compact', label: t('theme.settings.paddingCompact') },
                { value: 'standard', label: t('theme.settings.paddingStandard') },
                { value: 'loose', label: t('theme.settings.paddingLoose') },
              ]}
              onChange={(val) => {
                if (val === 'compact' || val === 'standard' || val === 'loose') {
                  setUnifiedPadding(val === 'standard' ? 'default' : (val as 'compact' | 'loose'));
                }
              }}
            />
          </div>
          <div className="flex flex-col gap-3.5 rounded-lg border border-line bg-canvas/40 p-3">
            <div>
              <div className="mb-1 text-xs font-medium text-ink-2">{t('theme.settings.pagePadding')}</div>
              <Slider
                min={PAGE_PADDING_MIN}
                max={PAGE_PADDING_MAX}
                step={2}
                showInput
                unit="px"
                ariaLabel={t('theme.settings.pagePadding')}
                value={pagePadding}
                onChange={setPagePadding}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-ink-2">{t('theme.settings.headerPadding')}</div>
              <Slider
                min={HEADER_PADDING_MIN}
                max={HEADER_PADDING_MAX}
                step={2}
                showInput
                unit="px"
                ariaLabel={t('theme.settings.headerPadding')}
                value={headerPadding}
                onChange={setHeaderPadding}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-ink-2">{t('theme.settings.modalPadding')}</div>
              <Slider
                min={MODAL_PADDING_MIN}
                max={MODAL_PADDING_MAX}
                step={2}
                showInput
                unit="px"
                ariaLabel={t('theme.settings.modalPadding')}
                value={modalPadding}
                onChange={setModalPadding}
              />
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-ink-2">{t('theme.settings.menuPadding')}</div>
              <Slider
                min={MENU_PADDING_MIN}
                max={MENU_PADDING_MAX}
                step={1}
                showInput
                unit="px"
                ariaLabel={t('theme.settings.menuPadding')}
                value={menuPadding}
                onChange={setMenuPadding}
              />
            </div>
          </div>
        </OptionGroup>

        <div className="mt-6 flex items-center justify-between border-t border-line-subtle pt-4">
          <Tooltip content={t('theme.settings.resetHint')}>
            <Button variant="ghost" size="sm" icon="rotate" onClick={() => resetAppearance()}>
              {t('theme.settings.reset')}
            </Button>
          </Tooltip>
          <Button variant="primary" size="sm" onClick={onClose}>
            {t('common.ok')}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
