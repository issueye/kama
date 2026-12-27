/**
 * Chestnut UI · 公共出口。
 *
 * 从 BigBI 管理端 `components/ui` 与 `components/common` 收编的 React 组件库：
 * - 样式全部来自语义 token（bg-surface / text-ink-2 / border-line / …），
 *   明暗模式与品牌色由 `<html data-mode data-brand>` 切换，见 `./theme`；
 * - 除 countup.js（CountNumber 底层）外零第三方运行时依赖；
 * - 使用前在应用入口引入一次样式：`import 'chestnut/styles.css'`。
 *
 * 约定与 BigBI 保持一致：
 * - 所有组件都是受控优先（值与回调由调用方持有），内部只管呈现与交互语义；
 * - 命令式能力（toast / confirm）可在组件树之外直接调用；
 * - 未在此处导出的模块（如 internal.ts）属于库内部实现，调用方不要引用。
 */

/* ---------- 基础元件 ---------- */
export { Button } from './components/Button';
export type { ButtonProps, ButtonSize, ButtonVariant } from './components/Button';

export { IconButton } from './components/IconButton';
export type { IconButtonProps } from './components/IconButton';

export { Icon, ICON_NAMES, ICON_PATHS } from './components/Icon';
export type { IconName, IconProps } from './components/Icon';

export { Spinner } from './components/Spinner';
export type { SpinnerProps } from './components/Spinner';

export { Skeleton, SkeletonTable } from './components/Skeleton';
export type { SkeletonProps } from './components/Skeleton';

export { Tag } from './components/Tag';
export type { TagProps, TagTone } from './components/Tag';

export { Badge } from './components/Badge';
export type { BadgeProps, BadgeTone } from './components/Badge';

export { StatusDot } from './components/StatusDot';
export type { StatusDotProps } from './components/StatusDot';

export { Tooltip } from './components/Tooltip';
export type { TooltipProps } from './components/Tooltip';

export { Dropdown, DropdownTrigger } from './components/Dropdown';
export type { DropdownItem, DropdownProps } from './components/Dropdown';

export { SectionCard } from './components/SectionCard';
export type { SectionCardProps } from './components/SectionCard';

/* ---------- 数据录入 ---------- */
export { Field, fieldId } from './components/Field';
export type { FieldProps } from './components/Field';

export { Input } from './components/Input';
export type { InputProps } from './components/Input';

export { Textarea } from './components/Textarea';
export type { TextareaProps } from './components/Textarea';

export { NumberInput } from './components/NumberInput';
export type { NumberInputProps } from './components/NumberInput';

export { Select, resolveSelectValue } from './components/Select';
export type { SelectOption, SelectProps } from './components/Select';

export { ComboInput } from './components/ComboInput';
export type { ComboInputOption, ComboInputProps } from './components/ComboInput';

export { Checkbox } from './components/Checkbox';
export type { CheckboxProps } from './components/Checkbox';

export { Radio } from './components/Radio';
export type { RadioGroupProps, RadioOption } from './components/Radio';

export { Switch } from './components/Switch';
export type { SwitchProps } from './components/Switch';

export { MultiSelect } from './components/MultiSelect';
export type { MultiSelectOption, MultiSelectProps } from './components/MultiSelect';

export { DatePicker, formatDate, formatDateTime, parseDate, parseDateTime } from './components/DatePicker';
export type { DatePickerProps, DatePreset } from './components/DatePicker';

export { Slider } from './components/Slider';
export type { SliderProps } from './components/Slider';

export { ColorInput, parseColor, formatColor, withAlpha, rgbToHsv, hsvToRgb, toRgbaText } from './components/ColorInput';
export type { ColorInputProps, RgbaColor, HsvColor } from './components/ColorInput';

export { IconPicker, filterIcons } from './components/IconPicker';
export type { IconPickerProps } from './components/IconPicker';

/* ---------- 反馈与浮层 ---------- */
export { Modal } from './components/Modal';
export type { ModalProps } from './components/Modal';

export { Drawer } from './components/Drawer';
export type { DrawerProps } from './components/Drawer';

export { ConfirmModal } from './components/ConfirmModal';
export type { ConfirmModalProps } from './components/ConfirmModal';

export { Popconfirm } from './components/Popconfirm';
export type { PopconfirmProps } from './components/Popconfirm';

export { toast } from './components/toast';
export type { ToastOptions, ToastType } from './components/toast';

export { confirm } from './components/confirm';
export type { ConfirmOptions } from './components/confirm';

export { EmptyState } from './components/EmptyState';
export type { EmptyStateProps } from './components/EmptyState';

export { ErrorState } from './components/ErrorState';
export type { ErrorStateProps } from './components/ErrorState';

/* ---------- 数据展示 ---------- */
export { Segmented } from './components/Segmented';
export type { SegmentedOption, SegmentedProps, SegmentedRawOption } from './components/Segmented';
export { Table } from './components/Table';
export type {
  ColumnEllipsis,
  ColumnWrap,
  TableColumn,
  TableExpandable,
  TableProps,
  TableRowSelection,
  TableScroll,
  TableSize,
  TableSortOrder,
} from './components/Table';

export { EditableTable } from './components/EditableTable';
export type {
  EditableRowConfig,
  EditableTableColumn,
  EditableTableProps,
  EditableValueType,
  RecordCreatorProps,
} from './components/EditableTable';

export { Pagination } from './components/Pagination';
export type { PaginationProps } from './components/Pagination';

export { Tabs } from './components/Tabs';
export type { TabItem, TabsProps } from './components/Tabs';

export { TabBar, nextActiveTabKey } from './components/TabBar';
export type { TabBarItem, TabBarProps } from './components/TabBar';

export { PageTabs } from './components/PageTabs';
export type { PageTabsProps } from './components/PageTabs';

export { Tree } from './components/Tree';
export type { TreeNodeData, TreeProps } from './components/Tree';

export { CountNumber, resolveCountValue } from './components/CountNumber';
export type { CountNumberProps } from './components/CountNumber';

export { StatCard } from './components/StatCard';
export type { StatCardProps, StatTrend } from './components/StatCard';

/* ---------- 页面骨架件 ---------- */
export { PageHeader } from './components/PageHeader';
export type { PageHeaderProps } from './components/PageHeader';

export { PageContainer, PageCard } from './components/PageContainer';
export type { PageContainerProps, PageCardProps } from './components/PageContainer';

export { SplitPage, SplitPane, SplitToolbar, SplitBody } from './components/SplitPage';
export type {
  SplitBodyProps,
  SplitPageProps,
  SplitPaneProps,
  SplitPaneWidth,
  SplitToolbarProps,
} from './components/SplitPage';

export { SearchBar, SearchField } from './components/SearchBar';
export type { SearchBarProps } from './components/SearchBar';

export { ThemeSwitcher } from './components/ThemeSwitcher';

export { AppHeader } from './components/AppHeader';
export type { AppHeaderProps } from './components/AppHeader';

export { SideMenu, collectActiveGroupIds, isPathActive, primaryActiveGroupId } from './components/SideMenu';
export type {
  SideMenuId,
  SideMenuItem,
  SideMenuLinkProps,
  SideMenuProps,
} from './components/SideMenu';

export { BrandLogo } from './components/BrandLogo';
export type { BrandLogoProps } from './components/BrandLogo';

/* ---------- 主题 ---------- */
export {
  BRANDS,
  BRAND_LABEL,
  FONTS,
  FONT_LABEL,
  HEADER_HEIGHT_DEFAULT,
  HEADER_HEIGHT_MAX,
  HEADER_HEIGHT_MIN,
  HEADER_LAYOUTS,
  HEADER_PADDING_DEFAULT,
  HEADER_PADDING_MAX,
  HEADER_PADDING_MIN,
  MODES,
  PALETTES,
  PALETTE_LABEL,
  RADII,
  MODAL_PADDING_DEFAULT,
  MODAL_PADDING_MAX,
  MODAL_PADDING_MIN,
  MENU_PADDING_DEFAULT,
  MENU_PADDING_MAX,
  MENU_PADDING_MIN,
  PAGE_MARGIN_DEFAULT,
  PAGE_MARGIN_MAX,
  PAGE_MARGIN_MIN,
  PAGE_PADDING_DEFAULT,
  PAGE_PADDING_MAX,
  PAGE_PADDING_MIN,
  TAB_BAR_BG_DEFAULT,
  TAB_STYLES,
  TAB_STYLE_DEFAULT,
  TAB_STYLE_LABEL,
  THEME_SIZES,
  THEME_SIZE_DEFAULT,
  THEME_SIZE_LABEL,
  applyTheme,
  effectiveMode,
  followSystem,
  getTheme,
  normalizeHeaderHeight,
  normalizeHeaderLayout,
  normalizeHeaderPadding,
  normalizeMenuPadding,
  normalizeModalPadding,
  normalizePageMargin,
  normalizePagePadding,
  normalizeTabBarBg,
  normalizeTabStyle,
  normalizeThemeSize,
  resetAppearance,
  setBrand,
  setFont,
  setHeaderHeight,
  setHeaderLayout,
  setHeaderPadding,
  setMenuPadding,
  setModalPadding,
  setMode,
  setPageMargin,
  setPagePadding,
  setPalette,
  setRadius,
  setSize,
  setTabBarBg,
  setTabStyle,
  setUnifiedPadding,
  subscribeTheme,
  tokenColor,
  toggleMode,
  useTheme,
  useThemeSize,
} from './theme';
export type { Brand, Font, HeaderLayout, Mode, Palette, PersistedTheme, Radius, TabStyle, ThemeSize, ThemeState } from './theme';

export { ThemeSettingsDrawer } from './components/ThemeSettingsDrawer';

/* ---------- 工具与 Hooks ---------- */
export { cn } from './utils/cn';
export { useCountUp } from './hooks/useCountUp';

/* ---------- 页面标签栏数据层 ---------- */
export {
  NARROW_TAB_MAX_WIDTH,
  NARROW_VIEWPORT_QUERY,
  clearTabs,
  closeTab,
  findActiveTabMenu,
  firstTabMenuPath,
  flattenTabMenus,
  getTabEntries,
  openTab,
  publishTabTitle,
  removeTab,
  resolveTabItems,
  retainTabEntries,
  retainTabs,
  retitleTab,
  subscribeTabs,
  syncTabOwner,
  tabTarget,
  upsertTab,
  useNarrowViewport,
  useTabEntries,
  useTabTitle,
} from './tabs';
export type { PageTabItem, PageTabMenu, TabEntry } from './tabs';

/* ---------- 多语言 ---------- */
export {
  getLocale,
  localeText,
  setLocale,
  useLocaleText,
} from './locale';
export type { ChestnutLocale, LocaleMessages } from './locale';
