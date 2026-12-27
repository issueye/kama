/**
 * 授权管理状态。
 *
 * 状态机：idle → loading → valid | none | expired | invalid。
 * 守卫（RequireLicense）依赖此状态判断是否跳转激活页。
 */
import { create } from 'zustand';
import { getLicenseStatus, importLicense as importLicenseApi, getFingerprint, type LicenseStatus } from '@/api/license';

export type LicenseStoreStatus = 'idle' | 'loading' | 'valid' | 'none' | 'expired' | 'invalid';

export interface LicenseStore {
  /** 当前授权状态 */
  status: LicenseStoreStatus;
  /** 授权详情 */
  license: LicenseStatus | null;
  /** 机器指纹 */
  fingerprint: string;
  /** 是否正在加载 */
  loading: boolean;

  /** 初始化/刷新授权状态 */
  check: () => Promise<void>;
  /** 导入授权文件 */
  importToken: (token: string) => Promise<LicenseStatus>;
}

export const useLicenseStore = create<LicenseStore>((set, get) => ({
  status: 'idle',
  license: null,
  fingerprint: '',
  loading: false,

  check: async () => {
    set({ loading: true });
    try {
      const [status, fp] = await Promise.all([
        getLicenseStatus(),
        getFingerprint().catch(() => ({ fingerprint: '' })),
      ]);

      let s: LicenseStoreStatus;
      if (status.valid) {
        s = 'valid';
      } else if (status.expired) {
        s = 'expired';
      } else {
        s = 'none';
      }

      set({
        status: s,
        license: status,
        fingerprint: fp.fingerprint,
        loading: false,
      });
    } catch {
      set({ status: 'invalid', loading: false });
    }
  },

  importToken: async (token: string) => {
    const result = await importLicenseApi(token);
    // 导入成功后重新检查
    await get().check();
    return result;
  },
}));