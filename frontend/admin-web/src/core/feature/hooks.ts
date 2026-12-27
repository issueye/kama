import { useFeatureStore } from './feature_store';

/**
 * useFeature 便捷 Hook，根据特性名称查询是否开启
 * @param name 特性名称（如 "audit_enabled" 或 "feature.audit_enabled"）
 */
export function useFeature(name: string): boolean {
  return useFeatureStore((s) => s.isEnabled(name));
}
