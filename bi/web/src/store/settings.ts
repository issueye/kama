/**
 * 界面偏好（语言）。
 *
 * - language 驱动三层联动：i18next（业务文案）、chestnut setLocale（组件库内置文案）、
 *   <html lang>（浏览器辅助功能与字体渲染）；
 * - 持久化到 localStorage，刷新后语言保持；i18n 初始化时直接读同一存储键，
 *   保证首帧渲染前语言已就绪（存储契约见 utils/language）。
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getStoredLanguage, LANG_STORAGE_KEY, type AppLanguage } from '@/utils/language';

interface SettingsState {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      language: getStoredLanguage(),
      setLanguage: (language) => set({ language }),
    }),
    { name: LANG_STORAGE_KEY },
  ),
);

export type { AppLanguage };
