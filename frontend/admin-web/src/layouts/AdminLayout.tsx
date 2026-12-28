/**
 * 全屏 Grid 布局骨架（AdminLayout）
 *
 * AppHeader 44~80px 动态可调、分段式/连续式，Sidebar 侧栏，Topbar 顶栏，PageTabs 标签栏，<main> 唯一滚动容器。
 */
import { useState, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AppHeader, BrandLogo } from 'chestnut';
import { useFeature } from '@/core/feature';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PageTabs } from './PageTabs';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { getCollapseStorageKey } from '@/utils/storage';

export interface AdminBrandConfig {
  /** 系统名称（如 "Aluka Cloud"） */
  title: string;
  /** 系统 Logo 矢量图（缺省自动使用 Chestnut BrandLogo） */
  logo?: ReactNode;
  /** 点击 Logo 默认跳转路径（缺省根据菜单计算第一个菜单） */
  homePath?: string;
}

export interface AdminLayoutProps {
  brand: AdminBrandConfig;
  extraMenus?: Array<{ path: string; label: string; icon?: string }>;
  topbarExtra?: ReactNode;
  enableTabs?: boolean;
  /** 脏页离开确认（宿主注入），透传给标签栏 */
  confirmLeave?: (proceed: () => void) => void;
}

export function AdminLayout({
  brand,
  extraMenus,
  topbarExtra,
  enableTabs = true,
  confirmLeave,
}: AdminLayoutProps) {
  const location = useLocation();
  const tabsFeatureEnabled = useFeature('enable_tabs');
  const showTabs = enableTabs && tabsFeatureEnabled;

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(getCollapseStorageKey()) === '1';
    } catch {
      return false;
    }
  });

  const toggle = (): void => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(getCollapseStorageKey(), next ? '1' : '0');
      } catch {
        // 忽略
      }
      return next;
    });
  };

  return (
    <div className="grid h-screen grid-rows-[var(--h-header,_56px)_minmax(0,1fr)] overflow-hidden bg-canvas">
      <AppHeader
        collapsed={collapsed}
        brand={{
          title: brand.title,
          logo: brand.logo ?? <BrandLogo size={18} strokeWidth={2.4} />,
        }}
      >
        <Topbar topbarExtra={topbarExtra} />
      </AppHeader>
      <div className="flex h-full min-h-0 min-w-0 overflow-hidden">
        <Sidebar collapsed={collapsed} onToggleCollapsed={toggle} />
        <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          {showTabs && <PageTabs extraMenus={extraMenus} confirmLeave={confirmLeave} />}
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div key={location.pathname} className="flex min-h-full flex-1 flex-col">
              <ErrorBoundary>
                <Outlet />
              </ErrorBoundary>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
