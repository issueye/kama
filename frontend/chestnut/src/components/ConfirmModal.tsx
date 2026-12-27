import { useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Button } from './Button';
import { Modal } from './Modal';
import { useLocaleText } from '../locale';

export interface ConfirmModalProps {
  open: boolean;
  title: ReactNode;
  content?: ReactNode;
  okText?: string;
  cancelText?: string;
  /** 危险操作：确认按钮变红且遮罩不可点击关闭（DOC-01 §9 要求删除类操作写清后果） */
  danger?: boolean;
  onClose: () => void;
  /** 返回 Promise 时会接管按钮 loading，失败不关闭弹窗，便于用户就地重试 */
  onConfirm: () => void | Promise<unknown>;
}

/**
 * 受控确认弹窗。
 *
 * 一次性确认（删一行、发一次请求）请直接用命令式 `confirm()`；
 * 只有需要保留打开态的场景（弹窗内还要放输入框、勾选「同时删除关联」等）才用本组件。
 */
export function ConfirmModal({
  open,
  title,
  content,
  okText,
  cancelText,
  danger,
  onClose,
  onConfirm,
}: ConfirmModalProps) {
  const t = useLocaleText();
  const ok = okText ?? t('common.ok');
  const cancel = cancelText ?? t('common.cancel');
  const [busy, setBusy] = useState(false);

  const run = async (): Promise<void> => {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // 失败提示由 http.ts 统一 toast，这里只保留弹窗让用户重试
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width="sm"
      maskClosable={!danger}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {cancel}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            onClick={() => void run()}
          >
            {ok}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        {danger ? <Icon name="warning" size={18} className="mt-0.5 shrink-0 text-danger" /> : null}
        <div className="min-w-0 text-13 leading-relaxed text-ink-2">{content}</div>
      </div>
    </Modal>
  );
}
