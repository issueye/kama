import { create } from 'zustand';
import { getFeatures } from '@/api/admin';
import type { FeatureState } from './types';

// 常用特性常量声明
export const FEATURES = {
  AUDIT_ENABLED: 'audit_enabled',
  ALLOW_SELF_PASSWORD: 'allow_self_password',
  STRICT_PASSWORD_POLICY: 'strict_password_policy',
  ENABLE_TABS: 'enable_tabs',
} as const;

const defaultFeatures: Record<string, boolean> = {
  audit_enabled: true,
  'feature.audit_enabled': true,
  allow_self_password: true,
  'feature.allow_self_password': true,
  strict_password_policy: false,
  'feature.strict_password_policy': false,
  enable_tabs: true,
  'feature.enable_tabs': true,
};

export const useFeatureStore = create<FeatureState>((set, get) => ({
  features: { ...defaultFeatures },
  loaded: false,
  loading: false,

  async fetchFeatures() {
    if (get().loading) return get().features;
    set({ loading: true });
    try {
      const data = await getFeatures();
      set({ features: { ...defaultFeatures, ...data }, loaded: true, loading: false });
      return data || {};
    } catch {
      set({ loading: false });
      return get().features;
    }
  },

  setFeatures(features) {
    set({ features: { ...defaultFeatures, ...features }, loaded: true });
  },

  isEnabled(name: string) {
    const { features } = get();
    if (name in features) {
      return Boolean(features[name]);
    }
    const alt = name.startsWith('feature.') ? name.replace('feature.', '') : `feature.${name}`;
    if (alt in features) {
      return Boolean(features[alt]);
    }
    return false;
  },

  reset() {
    set({
      features: { ...defaultFeatures },
      loaded: false,
      loading: false,
    });
  },
}));
