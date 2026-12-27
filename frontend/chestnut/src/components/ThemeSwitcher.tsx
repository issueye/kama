import { BRANDS, setBrand, setMode, useTheme, type Brand } from '../theme';
import { Dropdown, type DropdownItem } from './Dropdown';
import { Icon } from './Icon';
import { cn } from '../utils/cn';
import { useLocaleText } from '../locale';

/** 品牌点在切换器里以 12px 圆点呈现，色值来自 token，不写死（DOC-05 §14.1） */
const BRAND_DOT: Record<Brand, string> = {
  blue: 'rgb(var(--blue-500))',
  orange: 'rgb(var(--orange-600))',
  pink: 'rgb(var(--pink-600))',
};

/**
 * 主题切换器（DOC-05 §9.12）：浅/深/护眼三段控件 + 品牌色圆点下拉。
 *
 * 放在顶栏右侧，登录页也需要（未登录同样可以选主题）。
 * 切换只改 <html> 属性，不触发路由与数据重新请求。
 *
 * 护眼（eye）是第三档模式而非叠加开关，因此直接作为第三段并列，不给独立开关：
 * 三个按钮是互斥选择，语义与 aria-pressed 天然一致。
 *
 * `brandPicker` 默认开启；置 false 时只渲染明暗三段。主框架（顶栏）关掉它，
 * 因为那里的外观入口收敛到了主题设置抽屉的「色彩预设」——两者都能改品牌色相，
 * 并排摆两套入口会让人分不清该点哪个；登录页没有抽屉，仍保留圆点。
 */
export function ThemeSwitcher({ className, brandPicker = true }: { className?: string; brandPicker?: boolean }) {
  const { mode, brand } = useTheme();
  const t = useLocaleText();

  const items: DropdownItem[] = BRANDS.map((value) => ({
    key: value,
    label: (
      <span className="flex items-center gap-2">
        <span
          aria-hidden
          className="size-3 shrink-0 rounded-full ring-1 ring-line"
          style={{ background: BRAND_DOT[value] }}
        />
        {t(`theme.brand.${value}`)}
        {value === brand ? <Icon name="check" size={13} className="ml-auto text-ink-brand" /> : null}
      </span>
    ),
    onSelect: () => setBrand(value),
  }));

  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <div
        role="group"
        aria-label={t('theme.mode')}
        className="flex h-7 items-center gap-0.5 rounded-md border border-line bg-sunken p-0.5"
      >
        {(
          [
            ['light', 'sun', t('theme.light')],
            ['dark', 'moon', t('theme.dark')],
            ['eye', 'eye', t('theme.eye')],
          ] as const
        ).map(([value, icon, label]) => (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
            className={cn(
              'inline-flex size-6 items-center justify-center rounded-sm transition-colors duration-150',
              mode === value ? 'bg-surface text-ink shadow-1' : 'text-ink-3 hover:text-ink-2',
            )}
          >
            <Icon name={icon} size={14} />
          </button>
        ))}
      </div>

      {brandPicker ? (
        <Dropdown
          align="right"
          items={items}
          triggerLabel={t('theme.brandLabel', { label: t(`theme.brand.${brand}`) })}
          trigger={
            <span className="inline-flex size-7 items-center justify-center rounded-md border border-line transition-colors duration-150 hover:bg-hover">
              <span className="size-3 rounded-full" style={{ background: BRAND_DOT[brand] }} />
            </span>
          }
        />
      ) : null}
    </div>
  );
}
