/**
 * i18n 初始化（react-i18next）。
 *
 * 约定：
 * - 资源按命名空间静态打包（common/menu/errors/auth/dashboard/bi/system/editor/widgets），
 *   首帧前同步 init，避免闪现 key；zh-CN 为默认与回退语言；
 * - nsSeparator 关闭（权限码 `bi:screen:list` 含冒号），命名空间一律经
 *   useTranslation('ns') 或 t(key, { ns }) 指定；keySeparator 为 '.'；
 * - 语言切换入口 changeAppLanguage：三处联动（i18next / chestnut / <html lang>）。
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { setLocale, type ChestnutLocale } from 'chestnut';
import { DEFAULT_LANGUAGE, getStoredLanguage, type AppLanguage } from '@/utils/language';

import zhCNCommon from './locales/zh-CN/common.json';
import zhCNMenu from './locales/zh-CN/menu.json';
import zhCNErrors from './locales/zh-CN/errors.json';
import enUSCommon from './locales/en-US/common.json';
import enUSMenu from './locales/en-US/menu.json';
import enUSErrors from './locales/en-US/errors.json';

import zhCNAuth from './locales/zh-CN/auth.json';
import zhCNDashboard from './locales/zh-CN/dashboard.json';
import zhCNSystem from './locales/zh-CN/system.json';
import zhCNEditor from './locales/zh-CN/editor.json';
import zhCNWidgets from './locales/zh-CN/widgets.json';
import zhCNBi from './locales/zh-CN/bi.json';
import enUSAuth from './locales/en-US/auth.json';
import enUSDashboard from './locales/en-US/dashboard.json';
import enUSSystem from './locales/en-US/system.json';
import enUSEditor from './locales/en-US/editor.json';
import enUSWidgets from './locales/en-US/widgets.json';
import enUSBi from './locales/en-US/bi.json';

const resources = {
  'zh-CN': {
    common: zhCNCommon,
    menu: zhCNMenu,
    errors: zhCNErrors,
    auth: zhCNAuth,
    dashboard: zhCNDashboard,
    system: zhCNSystem,
    editor: zhCNEditor,
    widgets: zhCNWidgets,
    bi: zhCNBi,
  },
  'en-US': {
    common: enUSCommon,
    menu: enUSMenu,
    errors: enUSErrors,
    auth: enUSAuth,
    dashboard: enUSDashboard,
    system: enUSSystem,
    editor: enUSEditor,
    widgets: enUSWidgets,
    bi: enUSBi,
  },
};

/**
 * 切换界面语言：i18next、chestnut 组件库、<html lang> 与文档标题四处同步。
 * settings store 负责持久化；本函数只做运行时切换。
 */
export function changeAppLanguage(language: AppLanguage): void {
  if (i18n.language !== language) void i18n.changeLanguage(language);
  setLocale(language as ChestnutLocale);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
    document.title = i18n.t('appTitle', { ns: 'common', defaultValue: 'BI 大屏系统' });
  }
}

const initial = getStoredLanguage();

void i18n.use(initReactI18next).init({
  resources,
  lng: initial,
  fallbackLng: DEFAULT_LANGUAGE,
  nsSeparator: false,
  keySeparator: '.',
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

setLocale(initial as ChestnutLocale);
if (typeof document !== 'undefined') {
  document.documentElement.lang = initial;
  document.title = i18n.t('appTitle', { ns: 'common', defaultValue: 'BI 大屏系统' });
}

export default i18n;
