/**
 * 顶栏语言切换器（宿主插槽 topbarExtra）。
 *
 * 框架的外壳文案是中文（框架不做 i18n），但 BI 业务页面保留了中英双语；
 * 这里把原先挂在自建 Topbar 上的切换器以插槽形式带回，避免语言能力随外壳一起被削掉。
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Dropdown, Icon, type DropdownItem } from 'chestnut';
import { changeAppLanguage } from '@/i18n';
import { LANGUAGES } from '@/utils/language';
import { useSettingsStore } from '@/store/settings';

export function LanguageSwitch(): ReactNode {
  useTranslation(); // 语言变化时重渲染，触发器文案随之更新
  const language = useSettingsStore((state) => state.language);
  const setLanguage = useSettingsStore((state) => state.setLanguage);

  const current = LANGUAGES.find((item) => item.value === language) ?? LANGUAGES[0] ?? { value: 'zh-CN', label: '简体中文', short: '中' };
  const items: DropdownItem[] = LANGUAGES.map((item) => ({
    key: item.value,
    label: (
      <span className="flex items-center gap-2">
        {item.label}
        {item.value === language ? <Icon name="check" size={13} className="ml-auto text-ink-brand" /> : null}
      </span>
    ),
    onSelect: () => {
      setLanguage(item.value);
      changeAppLanguage(item.value);
    },
  }));

  return (
    <Dropdown
      align="right"
      items={items}
      trigger={
        <span
          aria-label={current.label}
          className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-line px-1 text-xs font-medium text-ink-2 transition-colors hover:bg-hover"
        >
          {current.short}
        </span>
      }
    />
  );
}
