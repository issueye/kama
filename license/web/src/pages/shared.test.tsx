import { describe, expect, it } from 'vitest';
import type { Registry } from '@/types/admin';
import {
  AUDIT_LABEL, editionFeatures, editionOptions, editionPreset, featureKeys,
  formatFeatures, formatLimit, formatQuotas, quotaKeys, quotaLabel,
} from './shared';

const registry: Registry = {
  system: 'bi', systemName: 'BI', version: '1',
  editions: {
    professional: { name: '专业版', quotas: { screens: 50 }, features: ['export'] },
    free: { name: '', quotas: { screens: 3 }, features: [] },
  },
  quotaDefs: { screens: { label: '大屏数', unit: '个' }, members: { label: '成员数' } },
  featureDefs: { export: { label: '导出' } },
};

describe('注册文件驱动展示', () => {
  it('版本/配额/功能字典', () => {
    expect(editionOptions(registry)).toEqual([
      { value: 'professional', label: '专业版' },
      { value: 'free', label: 'free' },
    ]);
    expect(quotaKeys(registry)).toEqual(['members', 'screens']);
    expect(featureKeys(registry)).toEqual(['export']);
    expect(quotaLabel(registry, 'screens')).toBe('大屏数（个）');
    expect(quotaLabel(registry, 'unknown')).toBe('unknown');
    expect(editionPreset(registry, 'professional')).toEqual({ screens: 50 });
    expect(editionFeatures(registry, 'nope')).toEqual([]);
  });
  it('配额/功能格式化', () => {
    expect(formatLimit(-1)).toBe('无限');
    expect(formatQuotas({}, registry)).toBe('-');
    expect(formatQuotas({ screens: -1 }, registry)).toBe('大屏数（个）=无限');
    expect(formatFeatures(null, 'professional', registry)).toBe('版本预设：导出');
    expect(formatFeatures([], 'professional', registry)).toBe('显式指定：全部关闭');
    expect(formatFeatures(['export'], 'free', registry)).toBe('显式指定：导出');
  });
  it('审计字典覆盖签发关键动作', () => {
    for (const a of ['license.sign', 'license.revoke', 'key.rotate', 'product.create']) {
      expect(AUDIT_LABEL[a]).toBeTruthy();
    }
  });
});
