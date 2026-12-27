/**
 * 顶栏：标题/面包屑 + 主题切换 + 外观设置抽屉 + 用户下拉 + 改密弹窗
 */
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Dropdown, Icon, ThemeSettingsDrawer, ThemeSwitcher } from 'chestnut';
import { useAuthStore } from '@/core/auth';
import { useFeature } from '@/core/feature';
import { findActiveMenu } from '@/core/router/route_matcher';
import { toMenuNodes } from '@/core/router/menu_parser';
import { ChangePasswordModal } from './ChangePasswordModal';

const DEFAULT_TITLES: Record<string, string> = {
  '/profile': '个人中心',
  '/system/setting': '系统设置',
  '/system/user': '用户管理',
  '/system/role': '角色管理',
  '/system/permission': '权限与菜单',
  '/system/audit': '审计日志',
  '/dashboard': '工作台',
};

export interface TopbarProps {
  title?: string;
  topbarExtra?: ReactNode;
}

export function Topbar({ title: customTitle, topbarExtra }: TopbarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const menus = useAuthStore((s) => s.menus);
  const logout = useAuthStore((s) => s.logout);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);

  const active = findActiveMenu(toMenuNodes(menus), location.pathname);
  const title = active?.label ?? DEFAULT_TITLES[location.pathname] ?? customTitle ?? '管理系统';
  const allowSelfPassword = useFeature('allow_self_password');

  return (
    <div className="flex h-full min-w-0 flex-1 items-center gap-3">
      <div className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{title}</div>
      {topbarExtra}
      <ThemeSwitcher brandPicker={false} />
      <button
        type="button"
        aria-label="主题设置"
        title="主题设置"
        onClick={() => setThemeOpen(true)}
        className="inline-flex size-7 items-center justify-center rounded-md border border-line text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink"
      >
        <Icon name="settings" size={15} />
      </button>
      <Dropdown
        align="right"
        trigger={
          <Button variant="ghost" size="sm" icon="user">
            {user?.nickname || user?.username || '用户'}
            <Icon name="chevron-down" size={12} />
          </Button>
        }
        items={[
          { key: 'profile', label: '个人中心', icon: 'user', onSelect: () => navigate('/profile') },
          ...(allowSelfPassword
            ? [{ key: 'password', label: '修改密码', icon: 'lock' as const, onSelect: () => setPwdOpen(true) }]
            : []),
          { key: 'divider', label: '', divider: true },
          { key: 'logout', label: '退出登录', icon: 'logout' as const, danger: true, onSelect: () => logout() },
        ]}
      />
      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} />
      <ThemeSettingsDrawer open={themeOpen} onClose={() => setThemeOpen(false)} />
    </div>
  );
}
