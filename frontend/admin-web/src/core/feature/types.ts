import type { ReactNode } from 'react';

export interface FeatureState {
  features: Record<string, boolean>;
  loaded: boolean;
  loading: boolean;
  fetchFeatures: () => Promise<Record<string, boolean>>;
  setFeatures: (features: Record<string, boolean>) => void;
  isEnabled: (name: string) => boolean;
  reset: () => void;
}

export interface FeatureGateProps {
  name: string;
  fallback?: ReactNode;
  children: ReactNode;
}
