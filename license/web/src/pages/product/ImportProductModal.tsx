/**
 * 导入 / 替换产品注册文件 —— 契约 §4（权限 product:create / product:update）。
 *
 * 解析与校验全部在服务端完成（system / 版本预设 / 配额与功能键白名单）；新建时同编码已存在会被拒，
 * 替换时新文件的 system 必须与原编码一致。导入成功后由调用方刷新列表。
 */
import { useState, type ReactNode } from 'react';
import { ApiError } from '@aluka/admin-web';
import { Button, Field, Input, Modal, Textarea, toast } from 'chestnut';
import { importProduct, replaceProduct } from '@/api/admin';

export function ImportProductModal({
  open,
  onClose,
  onImported,
  /** 替换模式：传入产品 id 与编码；不传为新建 */
  replace,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (created: boolean, code: string) => void;
  replace?: { id: number; code: string };
}): ReactNode {
  const [content, setContent] = useState('');
  const [remark, setRemark] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const close = (): void => {
    setContent('');
    setRemark('');
    setError('');
    onClose();
  };

  const submit = async (): Promise<void> => {
    const text = content.trim();
    if (!text) {
      setError('请粘贴注册文件 JSON 内容');
      return;
    }
    // 先在前端做一次 JSON 语法检查，把最常见的错误（少逗号、粘进了日志前缀）拦在提交前。
    try {
      JSON.parse(text);
    } catch (e) {
      setError(`不是合法 JSON：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = replace
        ? await replaceProduct(replace.id, { content: text, remark: remark.trim() || undefined })
        : await importProduct({ content: text, remark: remark.trim() || undefined });
      toast.success(
        res.created
          ? `已导入产品 ${res.product.code}（${res.product.name}）`
          : `已更新产品 ${res.product.code}（${res.product.name} ${res.product.version}）`,
      );
      const created = res.created;
      const code = res.product.code;
      close();
      onImported(created, code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '导入注册文件失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={replace ? `替换注册文件 · ${replace.code}` : '导入注册文件'}
      width="lg"
      maskClosable={false}
      footer={
        <>
          <Button variant="default" onClick={close}>
            取消
          </Button>
          <Button variant="primary" icon="upload" loading={saving} onClick={() => void submit()}>
            {replace ? '替换' : '导入'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          name="content"
          label="注册文件内容"
          required
          hint={
            replace
              ? `新文件的 system 必须为 "${replace.code}"（编码是产品身份，不可更改）`
              : '粘贴 license-registry.json 原文；格式见仓库 docs/注册文件格式规范.md'
          }
        >
          <Textarea
            name="content"
            className="mono"
            rows={12}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={'{\n  "system": "crm",\n  "systemName": "示例 CRM",\n  "version": "1.0",\n  "editions": { … },\n  "quotaDefs": { … },\n  "featureDefs": { … }\n}'}
          />
        </Field>
        {error ? (
          <p role="alert" className="flex items-start gap-2 rounded border border-danger-border bg-danger-bg px-3 py-2 text-13 text-danger">
            {error}
          </p>
        ) : null}
        <Field name="remark" label="备注" hint="选填">
          <Input name="remark" value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={255} />
        </Field>
      </div>
    </Modal>
  );
}

export default ImportProductModal;
