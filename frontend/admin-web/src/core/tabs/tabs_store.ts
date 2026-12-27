/**
 * 多标签页状态管理与历史堆栈（Zustand useTabsStore）
 */
import { create } from 'zustand';
import {
  getTabEntries,
  removeTab,
  retainTabs,
  retitleTab as chestnutRetitleTab,
  tabTarget,
  upsertTab,
  type TabEntry,
} from 'chestnut';

export interface TabsState {
  tabs: TabEntry[];
  activeKey: string;
  history: string[];

  openTab: (key: string, search?: string) => void;
  closeTab: (key: string) => string;
  closeOtherTabs: (key: string) => string;
  closeAllTabs: (homeKey: string) => string;
  closeLeftTabs: (key: string) => string;
  closeRightTabs: (key: string) => string;
  retitleTab: (key: string, title: string) => void;
  clearTabs: () => void;
}

export const useTabsStore = create<TabsState>((set, get) => ({
  tabs: getTabEntries(),
  activeKey: '',
  history: [],

  openTab(key, search = '') {
    const { tabs, history } = get();
    const nextTabs = upsertTab(tabs, key, search);
    const nextHistory = [key, ...history.filter((k) => k !== key)];
    set({ tabs: nextTabs, activeKey: key, history: nextHistory });
  },

  closeTab(key) {
    const { tabs, activeKey, history } = get();
    const nextTabs = removeTab(tabs, key);
    const nextHistory = history.filter((k) => k !== key);

    let nextTarget = activeKey;
    if (activeKey === key) {
      const fallbackKey = nextHistory[0] ?? nextTabs[nextTabs.length - 1]?.key ?? '/';
      nextTarget = tabTarget(nextTabs, fallbackKey);
      set({ tabs: nextTabs, activeKey: fallbackKey, history: nextHistory });
    } else {
      set({ tabs: nextTabs, history: nextHistory });
    }
    return nextTarget;
  },

  closeOtherTabs(key) {
    const { tabs } = get();
    const nextTabs = retainTabs(tabs, [key]);
    set({ tabs: nextTabs, activeKey: key, history: [key] });
    return tabTarget(nextTabs, key);
  },

  closeAllTabs(homeKey) {
    const homeTab: TabEntry = { key: homeKey };
    set({ tabs: [homeTab], activeKey: homeKey, history: [homeKey] });
    return homeKey;
  },

  closeLeftTabs(key) {
    const { tabs, activeKey } = get();
    const index = tabs.findIndex((t) => t.key === key);
    if (index <= 0) return activeKey;
    const nextTabs = tabs.slice(index);
    const keepKeys = new Set(nextTabs.map((t) => t.key));
    const nextHistory = get().history.filter((k) => keepKeys.has(k));
    const nextActive = keepKeys.has(activeKey) ? activeKey : key;
    set({ tabs: nextTabs, activeKey: nextActive, history: nextHistory });
    return tabTarget(nextTabs, nextActive);
  },

  closeRightTabs(key) {
    const { tabs, activeKey } = get();
    const index = tabs.findIndex((t) => t.key === key);
    if (index < 0 || index >= tabs.length - 1) return activeKey;
    const nextTabs = tabs.slice(0, index + 1);
    const keepKeys = new Set(nextTabs.map((t) => t.key));
    const nextHistory = get().history.filter((k) => keepKeys.has(k));
    const nextActive = keepKeys.has(activeKey) ? activeKey : key;
    set({ tabs: nextTabs, activeKey: nextActive, history: nextHistory });
    return tabTarget(nextTabs, nextActive);
  },

  retitleTab(key, title) {
    const { tabs } = get();
    const nextTabs = chestnutRetitleTab(tabs, key, title);
    set({ tabs: nextTabs });
  },

  clearTabs() {
    set({ tabs: [], activeKey: '', history: [] });
  },
}));
