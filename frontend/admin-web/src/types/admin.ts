/**
 * 系统设置与外观偏好契约类型
 */

export interface SettingItem {
  id?: number;
  key: string;
  value: string;
  type: 'bool' | 'int' | 'string' | 'json';
  category: string;
  description: string;
  isSystem: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SysSetting {
  siteName: string;
  baseUrl: string;
  description: string;
  contact: string;
  docUrl: string;
  list?: SettingItem[];
  map?: Record<string, string>;
  updatedAt?: string;
}

export interface SysSettingReq {
  siteName?: string;
  baseUrl?: string;
  description?: string;
  contact?: string;
  docUrl?: string;
  settings?: Record<string, string>;
  items?: Array<{ key: string; value: string }>;
  [key: string]: unknown;
}

export interface UserPreference {
  brand?: string;
  mode?: string;
  auto?: string;
  palette?: string;
  radius?: string;
  font?: string;
  headerHeight?: number;
  headerLayout?: 'segmented' | 'continuous';
  tabStyle?: string;
  size?: string;
  pageMargin?: number;
  pagePadding?: number;
  headerPadding?: number;
  modalPadding?: number;
  menuPadding?: number;
  tabBarBg?: string;
}
