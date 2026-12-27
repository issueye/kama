/**
 * 个人中心：账号资料维护、账号信息展示、登录安全与界面偏好
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Field, Input, PageContainer, Tag, ThemeSettingsDrawer, toast } from 'chestnut';
import { updateProfile } from '@/api/auth';
import { ChangePasswordModal } from '@/layouts/ChangePasswordModal';
import { useAuthStore } from '@/core/auth';
import type { UpdateProfileReq } from '@/types/auth';
import { formatDate } from '@/utils/format';

export function ProfilePage(): ReactNode {
  const user = useAuthStore((s) => s.user);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);

  const [form, setForm] = useState<UpdateProfileReq>({ nickname: '', email: '', phone: '' });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);

  useEffect(() => {
    setForm({
      nickname: user?.nickname ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
    });
  }, [user]);

  const patch = (key: keyof UpdateProfileReq, value: string): void => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: '' } : prev));
  };

  const dirty =
    form.nickname !== (user?.nickname ?? '') ||
    form.email !== (user?.email ?? '') ||
    form.phone !== (user?.phone ?? '');

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSaving(true);
    setFieldErrors({});
    try {
      await updateProfile(form);
      toast.success('个人资料已保存');
      void fetchProfile().catch(() => undefined);
    } catch (err: unknown) {
      const detail = (err as { data?: { fieldErrors?: Record<string, string> } })?.data?.fieldErrors;
      if (detail) {
        setFieldErrors(detail);
      } else {
        toast.error('保存失败');
      }
    } finally {
      setSaving(false);
    }
  };

  const roles = user?.roles ?? [];

  return (
    <PageContainer title="个人中心" description="维护你的账号资料、登录口令与界面偏好" icon="user">
      <div className="flex max-w-[560px] flex-col gap-6">
        <section className="flex flex-col gap-4">
          <h3 className="text-sm font-semibold text-ink">账号资料</h3>
          <form className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
            <Field name="username" label="用户名" hint="登录凭据，创建后不可修改">
              <Input name="username" value={user?.username ?? ''} disabled />
            </Field>
            <Field
              name="nickname"
              label="昵称"
              error={fieldErrors.nickname}
              hint="顶栏与操作记录里显示的名字，留空回落到用户名"
            >
              <Input name="nickname" value={form.nickname} onChange={(e) => patch('nickname', e.target.value)} />
            </Field>
            <Field name="email" label="邮箱" error={fieldErrors.email}>
              <Input name="email" value={form.email} onChange={(e) => patch('email', e.target.value)} />
            </Field>
            <Field name="phone" label="电话" error={fieldErrors.phone}>
              <Input name="phone" value={form.phone} onChange={(e) => patch('phone', e.target.value)} />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" variant="primary" icon="save" loading={saving} disabled={!dirty}>
                保存
              </Button>
            </div>
          </form>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">账号信息</h3>
          <dl className="flex flex-col gap-2 text-13">
            <div className="flex items-start gap-3">
              <dt className="w-24 shrink-0 text-ink-3">所属角色</dt>
              <dd className="flex flex-wrap gap-1">
                {roles.length > 0 ? (
                  roles.map((role) => (
                    <Tag key={role} tone="neutral" size="sm">
                      {role}
                    </Tag>
                  ))
                ) : (
                  <span className="text-ink-dis">暂无角色</span>
                )}
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <dt className="w-24 shrink-0 text-ink-3">最近登录 IP</dt>
              <dd className="font-mono text-ink">{user?.lastLoginIp || '-'}</dd>
            </div>
            <div className="flex items-center gap-3">
              <dt className="w-24 shrink-0 text-ink-3">最近登录时间</dt>
              <dd className="text-ink">{formatDate(user?.lastLoginTime, 'datetime')}</dd>
            </div>
            <div className="flex items-center gap-3">
              <dt className="w-24 shrink-0 text-ink-3">创建时间</dt>
              <dd className="text-ink">{formatDate(user?.createdAt, 'datetime')}</dd>
            </div>
          </dl>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">安全与偏好</h3>
          <div className="flex flex-wrap gap-3">
            <Button variant="default" icon="lock" onClick={() => setPwdOpen(true)}>
              修改密码
            </Button>
            <Button variant="default" icon="settings" onClick={() => setThemeOpen(true)}>
              外观设置
            </Button>
          </div>
        </section>
      </div>

      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} />
      <ThemeSettingsDrawer open={themeOpen} onClose={() => setThemeOpen(false)} />
    </PageContainer>
  );
}

export default ProfilePage;
