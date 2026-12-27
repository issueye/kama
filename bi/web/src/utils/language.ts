/**
 * 界面语言的存储与常量。
 *
 * 独立于 store 的轻量模块：i18n 初始化（禁止依赖 store）与 settings store
 * 共用同一 localStorage 键，保证首帧渲染前就能拿到持久化的语言。
 */
export type AppLanguage = 'zh-CN' | 'en-US';

export const DEFAULT_LANGUAGE: AppLanguage = 'zh-CN';

/** settings store 的 localStorage 键；i18n 初始化读取同一键获取初始语言 */
export const LANG_STORAGE_KEY = 'bi.settings';

/** 可选界面语言（Topbar 语言切换器的选项清单，short 为触发器缩写） */
export const LANGUAGES: ReadonlyArray<{ value: AppLanguage; label: string; short: string }> = [
  { value: 'zh-CN', label: '简体中文', short: '中' },
  { value: 'en-US', label: 'English', short: 'EN' },
];

/** 从 localStorage 读初始语言；存储不可用或内容损坏时回落默认中文 */
export function getStoredLanguage(): AppLanguage {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { state?: { language?: AppLanguage } };
      if (parsed.state?.language === 'en-US') return 'en-US';
    }
  } catch {
    // 忽略：回落默认语言
  }
  return DEFAULT_LANGUAGE;
}
