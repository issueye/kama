/**
 * 资源库下拉选择（DOC-04 §3.15）：按类型拉取已上传资源，供设计器图片 / 视频组件与画布背景图选用。
 * 选中即把资源 URL 写入 option / 屏属性；手填的外部 URL 不在库内时兜底展示原值，不会被静默清掉。
 * 模块级缓存 30s：同一设计器里多个组件共享一份 options，避免配置面板反复请求。
 */
import { useEffect, useMemo, useState } from 'react';
import { listAssets } from '@/api/asset';
import { Select, type SelectOption } from 'chestnut';
import type { AssetItem, AssetKind } from '@/types/asset';

const OPTIONS_TTL_MS = 30_000;
const PAGE_SIZE = 200;

const cache = new Map<AssetKind, { at: number; items: AssetItem[] }>();

/** 取指定类型的资源清单：命中缓存直接返回，否则请求后写缓存（30s 内不重复请求） */
async function loadKind(kind: AssetKind): Promise<AssetItem[]> {
  const hit = cache.get(kind);
  if (hit && Date.now() - hit.at < OPTIONS_TTL_MS) return hit.items;
  const page = await listAssets({ page: 1, pageSize: PAGE_SIZE, kind, sort: 'createdAt:desc' });
  cache.set(kind, { at: Date.now(), items: page.list });
  return page.list;
}

/** 资源库变化后强制下次拉取（上传 / 删除后由调用方触发） */
export function invalidateAssetOptions(kind?: AssetKind): void {
  if (kind) cache.delete(kind);
  else cache.clear();
}

/** 资源库下拉 options：label 为资源名，value 为免鉴权 URL */
export function useAssetOptions(kind: AssetKind): { options: SelectOption<string>[]; loading: boolean } {
  const [items, setItems] = useState<AssetItem[]>(() => {
    const hit = cache.get(kind);
    return hit && Date.now() - hit.at < OPTIONS_TTL_MS ? hit.items : [];
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    loadKind(kind)
      .then((list) => {
        if (alive) setItems(list);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [kind]);

  const options = useMemo(() => items.map((a) => ({ value: a.url, label: a.name })), [items]);
  return { options, loading };
}

export interface AssetSelectProps {
  /** 资源类型：image / video / audio */
  kind: AssetKind;
  /** 当前 URL（组件 option 或屏属性） */
  value?: string;
  /** 选中库内资源时回调；清空选择不触发 */
  onChange: (url: string) => void;
  placeholder?: string;
  className?: string;
}

/** 兜底项标签：data URI / 超长外链不进下拉文本，只提示"自定义地址" */
function fallbackLabel(value: string): string {
  if (value.startsWith('data:') || value.length > 48) return '当前：自定义地址';
  const last = value.split('/').pop();
  return `当前：${last || '自定义地址'}`;
}

export function AssetSelect({ kind, value, onChange, placeholder = '从资源库选择', className }: AssetSelectProps) {
  const { options, loading } = useAssetOptions(kind);
  const known = value !== undefined && value !== '' && options.some((o) => o.value === value);

  // 当前值是手填 URL（外链 / data URI / 已删除资源）：兜底成首项展示，避免下拉显示成"未选"误导用户。
  const merged: SelectOption<string>[] = value && !known
    ? [{ value, label: fallbackLabel(value) }, ...options]
    : options;

  return (
    <Select
      className={className}
      options={merged}
      value={known ? value : ''}
      placeholder={placeholder}
      title={loading ? '资源库加载中…' : undefined}
      onChange={(v) => {
        if (v) onChange(v);
      }}
    />
  );
}
