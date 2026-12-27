/**
 * F-密钥管理：查看 Ed25519 密钥对状态（路径/存在性/公钥指纹）与换钥操作。
 * 签发端只有一对密钥、对所有产品通用：公钥要配置到每个产品的验签端。换钥会令全部产品的旧授权失效，须显式二次确认。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, PageHeader } from 'chestnut';
import { Button, ErrorState, Field, Input, Modal, Spinner, Tag, toast } from 'chestnut';
import { usePermission } from '@aluka/admin-web';
import { useRequest } from '@/hooks/useRequest';
import { getKeyStatus, rotateKey } from '@/api/admin';
import type { KeyStatus } from '@/types/admin';
import { PERM } from '@/types/permission';

export default function KeysPage() {
  const perm = usePermission();
  const { data, loading, error, run } = useRequest(() => getKeyStatus());
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotating, setRotating] = useState(false);

  useEffect(() => {
    void run().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRotate = async (confirmValue: string): Promise<void> => {
    if (confirmValue !== 'REPLACE') return;
    setRotating(true);
    try {
      const newStatus = await rotateKey();
      toast.success('密钥对已更换');
      Object.assign(data ?? {}, newStatus);
      void run().catch(() => undefined);
    } catch {
      /* http 拦截器已 toast */
    } finally {
      setRotating(false);
      setRotateOpen(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <PageHeader
        title="密钥管理"
        description="查看 Ed25519 签发密钥对状态；公钥需配置到各产品的验签端"
        icon="key"
        actions={
          perm.has(PERM.KEY_ROTATE) ? (
            <Button variant="danger" icon="rotate" loading={rotating} onClick={() => setRotateOpen(true)}>
              更换密钥对
            </Button>
          ) : null
        }
      />

      <RotateConfirmModal
        open={rotateOpen}
        loading={rotating}
        onClose={() => { if (!rotating) setRotateOpen(false); }}
        onConfirm={(v) => void handleRotate(v)}
      />

      {loading && !data ? (
        <div className="flex justify-center py-16">
          <Spinner size={20} label="加载密钥状态" />
        </div>
      ) : error ? (
        <ErrorState description={error.message} onRetry={() => void run()} />
      ) : data ? (
        <KeyStatusCard status={data} />
      ) : null}
    </div>
  );
}

function KeyStatusCard({ status }: { status: KeyStatus }) {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {/* 密钥对概览 */}
      <section className="flex flex-col gap-4 rounded-lg border border-line bg-canvas p-5">
        <h3 className="text-14 font-semibold text-ink">密钥对概览</h3>
        <dl className="flex flex-col gap-3 text-13">
          <Row label="算法">
            <Tag tone="neutral" size="sm">{status.algorithm}</Tag>
          </Row>
          <Row label="私钥路径">
            <code className="text-xs">{status.keyPath}</code>
          </Row>
          <Row label="公钥路径">
            <code className="text-xs">{status.pubPath}</code>
          </Row>
          <Row label="私钥文件">
            {status.keyExists ? (
              <Tag tone="success" size="sm">存在</Tag>
            ) : (
              <Tag tone="warning" size="sm">不存在</Tag>
            )}
          </Row>
          <Row label="公钥文件">
            {status.pubExists ? (
              <Tag tone="success" size="sm">存在</Tag>
            ) : (
              <Tag tone="warning" size="sm">不存在</Tag>
            )}
          </Row>
        </dl>
      </section>

      {/* 公钥信息 */}
      <section className="flex flex-col gap-4 rounded-lg border border-line bg-canvas p-5">
        <h3 className="text-14 font-semibold text-ink">公钥信息</h3>
        <dl className="flex flex-col gap-3 text-13">
          <Row label="公钥指纹">
            {status.fingerprint ? (
              <div className="flex items-center gap-2">
                <code className="rounded bg-sunken px-1.5 py-0.5 text-xs font-mono">{status.fingerprint}</code>
                <span className="text-ink-3 text-xs">（SHA-256 前 8 字节）</span>
              </div>
            ) : (
              <span className="text-ink-3">-</span>
            )}
          </Row>
          <Row label="公钥（base64）">
            {status.publicKey ? (
              <div className="flex flex-col gap-1">
                <pre className="mono max-h-24 overflow-y-auto whitespace-pre-wrap break-all rounded border border-line bg-sunken px-3 py-2 text-xs leading-relaxed text-ink-2">
                  {status.publicKey}
                </pre>
                <span className="text-ink-3 text-xs">
                  把这段公钥配置到各产品的验签端（如 BI 大屏系统的平台设置页），须逐字节一致
                </span>
              </div>
            ) : (
              <span className="text-ink-3">-</span>
            )}
          </Row>
        </dl>
      </section>

      {/* 换钥说明 */}
      <section className="col-span-full rounded-lg border border-line bg-canvas p-5">
        <h3 className="mb-3 text-14 font-semibold text-ink">换钥说明</h3>
        <ul className="list-disc pl-5 text-13 text-ink-2">
          <li>更换密钥对后，用旧私钥签发的全部授权文件都无法通过新公钥验签，所有产品的验签端都会按「无授权」处理（如降级为免费版）。</li>
          <li>换钥前先把新公钥配置到全部产品的验签端，再为所有在期授权重新签发。</li>
          <li>换钥操作会在审计日志中留痕，记录操作人与操作时间。</li>
        </ul>
      </section>
    </div>
  );
}

/* ================= 换钥确认弹窗（要求键入 REPLACE 才可提交） ================= */

function RotateConfirmModal({
  open,
  loading,
  onClose,
  onConfirm,
}: {
  open: boolean;
  loading: boolean;
  onClose: () => void;
  onConfirm: (value: string) => void;
}) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setInput('');
      // 弹窗打开后聚焦输入框
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [open]);

  return (
    <Modal
      open={open}
      width="sm"
      maskClosable={!loading}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Icon name="warning" size={14} className="text-danger" />
          换钥确认
        </span>
      }
      footer={
        <div className="flex items-center gap-2">
          <Button variant="default" onClick={onClose} disabled={loading}>
            取消
          </Button>
          <Button
            variant="danger"
            disabled={input !== 'REPLACE'}
            loading={loading}
            onClick={() => onConfirm(input)}
          >
            确认换钥
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-13">
        <p className="font-medium text-danger">高危操作：更换密钥对会使旧密钥签发的全部授权文件失效！</p>
        <p>继续前请确认：</p>
        <ol className="list-decimal pl-4 leading-relaxed text-ink-2">
          <li>已把新公钥配置到全部产品的验签端；</li>
          <li>已为所有在期授权重新签发。</li>
        </ol>
        <p>
          请在下方输入框键入{' '}
          <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-sm font-semibold text-danger">REPLACE</code>{' '}
          确认操作。
        </p>
        <Field name="confirm" label="确认词">
          <Input
            ref={inputRef}
            name="confirm"
            className="mono"
            placeholder="键入 REPLACE 确认"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[100px_minmax(0,1fr)] items-start gap-3">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 break-all text-ink">{children}</dd>
    </div>
  );
}