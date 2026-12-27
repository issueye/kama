/**
 * 外观偏好跨设备账户级双向同步 Hook（800ms 防抖同步至 /api/preferences）
 */
import { useEffect } from 'react';
import {
  applyTheme,
  getTheme,
  normalizeHeaderHeight,
  normalizeHeaderLayout,
  normalizeMenuPadding,
  normalizeModalPadding,
  normalizePageMargin,
  normalizePagePadding,
  normalizeTabBarBg,
  normalizeTabStyle,
  normalizeThemeSize,
  subscribeTheme,
  type PersistedTheme,
} from 'chestnut';
import { getPreferences, updatePreferences } from '@/api/auth';
import type { UserPreference } from '@/types/admin';

const SAVE_DEBOUNCE_MS = 800;

let unsubscribe: (() => void) | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let currentUid = 0;
let dirtyDuringPull = false;
let pullSettled = false;

function toSnapshot(pref: UserPreference): PersistedTheme {
  const current = getTheme();
  return {
    brand: (pref.brand || current.brand) as PersistedTheme['brand'],
    auto: pref.auto === '' ? current.auto : pref.auto === 'true',
    mode: (pref.mode || current.mode) as PersistedTheme['mode'],
    palette: (pref.palette || current.palette) as PersistedTheme['palette'],
    radius: (pref.radius || current.radius) as PersistedTheme['radius'],
    font: (pref.font || current.font) as PersistedTheme['font'],
    headerHeight: normalizeHeaderHeight(pref.headerHeight ?? current.headerHeight),
    headerLayout: normalizeHeaderLayout(pref.headerLayout ?? current.headerLayout),
    tabStyle: normalizeTabStyle(pref.tabStyle ?? current.tabStyle),
    size: normalizeThemeSize(pref.size ?? current.size),
    pageMargin: normalizePageMargin(pref.pageMargin ?? current.pageMargin),
    pagePadding: normalizePagePadding(pref.pagePadding ?? current.pagePadding),
    headerPadding: current.headerPadding,
    modalPadding: normalizeModalPadding(pref.modalPadding ?? current.modalPadding),
    menuPadding: normalizeMenuPadding(pref.menuPadding ?? current.menuPadding),
    tabBarBg: normalizeTabBarBg(pref.tabBarBg ?? current.tabBarBg),
    // 服务端只在用户主动选过标签栏底色时才带回 tabBarBg；有值即视为"已主动设置"，
    // 否则沿用本机的 touched 标记，避免把默认值误当成用户偏好写死。
    tabBarBgTouched: pref.tabBarBg ? true : current.tabBarBgTouched,
  };
}

function fromSnapshot(): UserPreference {
  const t = getTheme();
  return {
    brand: t.brand,
    mode: t.mode,
    auto: t.auto ? 'true' : 'false',
    palette: t.palette,
    radius: t.radius,
    font: t.font,
    headerHeight: t.headerHeight,
    headerLayout: t.headerLayout,
    tabStyle: t.tabStyle,
    size: t.size,
    pageMargin: t.pageMargin,
    pagePadding: t.pagePadding,
    modalPadding: t.modalPadding,
    menuPadding: t.menuPadding,
    tabBarBg: t.tabBarBg,
  };
}

function scheduleSave(): void {
  if (currentUid === 0) return;
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    if (currentUid === 0) return;
    void updatePreferences(fromSnapshot(), { silent: true }).catch(() => undefined);
  }, SAVE_DEBOUNCE_MS);
}

function ensureWatch(): void {
  if (unsubscribe) return;
  unsubscribe = subscribeTheme(() => {
    if (currentUid === 0 || !pullSettled) return;
    dirtyDuringPull = true;
    scheduleSave();
  });
  pullSettled = true;
}

export async function pullAppearance(uid: number): Promise<void> {
  if (currentUid === uid && unsubscribe) return;
  currentUid = uid;
  dirtyDuringPull = false;
  if (!unsubscribe) pullSettled = false;
  ensureWatch();
  try {
    const pref = await getPreferences({ silent: true });
    if (dirtyDuringPull || currentUid !== uid) return;
    applyTheme(toSnapshot(pref));
  } catch {
    // 接口未就绪或离线时保留本地配置
  }
}

export function resetAppearanceSync(): void {
  currentUid = 0;
  dirtyDuringPull = false;
  pullSettled = false;
  if (saveTimer !== undefined) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  unsubscribe?.();
  unsubscribe = null;
}

/**
 * 账号级外观偏好同步 Hook
 */
export function useAppearanceSync(uid?: number): void {
  useEffect(() => {
    if (uid && uid > 0) {
      void pullAppearance(uid);
    } else {
      resetAppearanceSync();
    }
    return () => {
      // 保持长连接防抖监听，无需即刻销毁
    };
  }, [uid]);
}
