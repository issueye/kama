import type { ReactNode } from 'react';
import { useFeature } from './hooks';
import type { FeatureGateProps } from './types';

/**
 * <FeatureGate name="feature_name" fallback={...}>
 * 声明式特性守卫插槽组件，根据开关决定是否渲染子元素
 */
export function FeatureGate({ name, fallback = null, children }: FeatureGateProps): ReactNode {
  const enabled = useFeature(name);
  if (!enabled) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
