/**
 * 自助修改密码模态框（PUT /api/auth/password）
 */
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Modal, toast } from 'chestnut';
import { changePassword } from '@/api/auth';
import { ApiError } from '@/core/http';
import { ERR } from '@/types/common';

export interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
}

export function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  const [oldPwd, setOldPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const close = (): void => {
    setOldPwd('');
    setNewPwd('');
    setConfirmPwd('');
    setError('');
    onClose();
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!oldPwd) {
      setError('请输入当前密码');
      return;
    }
    if (!newPwd) {
      setError('请输入新密码');
      return;
    }
    if (newPwd.length < 8) {
      setError('新密码长度不能少于 8 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      setError('两次输入的新密码不一致');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await changePassword({ oldPassword: oldPwd, newPassword: newPwd });
      toast.success('密码已修改');
      close();
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === ERR.OLD_PASSWORD_ERROR
          ? '原密码错误'
          : err instanceof ApiError
            ? err.message
            : '修改失败',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={close} title="修改登录密码" width="sm" maskClosable={false}>
      <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        <Field name="oldPassword" label="当前密码" required>
          <Input
            type="password"
            name="oldPassword"
            autoComplete="current-password"
            value={oldPwd}
            onChange={(e) => setOldPwd(e.target.value)}
          />
        </Field>
        <Field name="newPassword" label="新密码" required hint="至少 8 位，建议包含字母与数字">
          <Input
            type="password"
            name="newPassword"
            autoComplete="new-password"
            value={newPwd}
            onChange={(e) => setNewPwd(e.target.value)}
          />
        </Field>
        <Field name="confirmPassword" label="确认新密码" required error={error || undefined}>
          <Input
            type="password"
            name="confirmPassword"
            autoComplete="new-password"
            value={confirmPwd}
            onChange={(e) => setConfirmPwd(e.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="default" onClick={close}>
            取消
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            修改密码
          </Button>
        </div>
      </form>
    </Modal>
  );
}
