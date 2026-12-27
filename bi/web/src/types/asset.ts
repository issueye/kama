/**
 * 资源管理契约类型 —— 对齐 DOC-04 §3.15。
 * 资源 = 上传到服务端的图片 / 视频 / 音频文件，URL 免鉴权可直接访问。
 */
import type { PageQuery, Rfc3339 } from './common';

/** 资源类型：由后端魔数检测判定（不信扩展名） */
export type AssetKind = 'image' | 'video' | 'audio';

/** 资源列表项 */
export interface AssetItem {
  id: number;
  name: string;
  fileName: string;
  kind: AssetKind;
  mimeType: string;
  /** 字节数 */
  size: number;
  /** 恒为 /api/files/asset/{fileName} 形态，免鉴权直连 */
  url: string;
  creatorId: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** 资源列表查询参数 */
export interface AssetListReq extends PageQuery {
  keyword?: string;
  kind?: AssetKind | '';
}

/** 上传成功响应（#75） */
export type AssetUploadResult = AssetItem;

/** 资源类型展示名 */
export const ASSET_KIND_LABELS: Record<AssetKind, string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
};

/** 前端上传预校验：与后端 resource 配置默认值一致（10MB 图片 / 200MB 媒体） */
export const ASSET_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const ASSET_MAX_MEDIA_BYTES = 200 * 1024 * 1024;

/** 前端接受的上传类型白名单（选择器提示 + mime 预校验，最终以后端魔数判定为准） */
export const ASSET_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/ogg',
].join(',');

/** 按文件的 mime 粗判资源类型；识别不了返回 undefined 由调用方提示 */
export function mimeToAssetKind(mime: string): AssetKind | undefined {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return undefined;
}

/** 字节数的人类可读形态（列表卡片展示用） */
export function formatAssetSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
