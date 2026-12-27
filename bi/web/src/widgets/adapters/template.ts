/**
 * 文本模板插值与 jsonPath 路径解析器（M26 / M40 增强）。
 * 支持点路径（a.b.c）、数组下标（a.0.b 或 a[0].b）、通配数组提取（a[*].b 或 a.b）
 * 以及从 QueryResult / 复杂嵌套对象中直接提取序列。
 */
import type { QueryResult, QueryRow } from '@/types/dataset';
import { formatCellValue } from '@/utils/format';

/** 占位符允许的字符：字母/数字/下划线/点/CJK/方括号/星号 */
const TEMPLATE_PATTERNS = /\{([A-Za-z0-9_.\u4e00-\u9fa5[\]*]+)\}/g;

/** 将路径字符串标准化为段数组，如 'data.items[0].name' -> ['data', 'items', '0', 'name']，'items[*].val' -> ['items', '*', 'val'] */
export function normalizePathSegments(path: string): string[] {
  const trimmed = path.trim();
  if (!trimmed) return [];
  // 将 [0] 或 [*] 替换为 .0 或 .*
  const normalized = trimmed.replace(/\[([*0-9]+)\]/g, '.$1').replace(/^\./, '');
  return normalized.split('.').filter(Boolean);
}

/** 按路径取值：支持直通命中、逐段下钻、数组通配提取与 QueryResult 行列映射 */
export function getPathValue(root: unknown, path: string): unknown {
  if (root === null || root === undefined || !path.trim()) return undefined;

  // 1. 直通字面键命中（如点路径列名 'start.metric'）
  if (typeof root === 'object' && path in (root as Record<string, unknown>)) {
    return (root as Record<string, unknown>)[path];
  }

  // 2. 特殊优化：如果根是 QueryResult 且路径匹配列名，直接从 rows 提取整列数组
  if (
    typeof root === 'object' &&
    Array.isArray((root as any).rows) &&
    Array.isArray((root as any).columns)
  ) {
    const qr = root as QueryResult;
    const colExists = qr.columns.some((c) => c.name === path);
    if (colExists) {
      return qr.rows.map((r) => r[path]);
    }
  }

  const segments = normalizePathSegments(path);
  if (segments.length === 0) return root;

  let current: unknown = root;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || current === null || current === undefined) return undefined;

    // 通配符 [*] 或 数组属性批量提取
    if (Array.isArray(current)) {
      if (seg === '*') {
        // 遇到 [*]，继续下钻剩余路径
        const remaining = segments.slice(i + 1).join('.');
        if (!remaining) return current;
        return current.map((item) => getPathValue(item, remaining));
      }
      // 数字索引
      if (/^\d+$/.test(seg)) {
        const idx = parseInt(seg, 10);
        current = current[idx];
        continue;
      }
      // 数组但直接按属性名提取（如 arr.name -> 提取每项的 name 组成数组）
      const remaining = segments.slice(i).join('.');
      return current.map((item) => getPathValue(item, remaining));
    }

    if (typeof current !== 'object') return undefined;
    const bag = current as Record<string, unknown>;

    // 如果是 QueryResult 且下一段是列名（如 'rows.sales' 或直接当前是 qr）
    if ('rows' in bag && Array.isArray(bag.rows) && (seg === 'rows' || seg === 'records' || seg === 'list')) {
      current = bag[seg];
      continue;
    }

    if (seg in bag) {
      current = bag[seg];
    } else {
      return undefined;
    }
  }

  return current;
}

/**
 * 提取静态载荷或数据集结果的全部候选 jsonPath 路径（供配置面板提供选择列表）。
 */
export function extractValuePaths(value: unknown, prefix = '', depth = 0, out: string[] = []): string[] {
  if (depth > 5 || out.length >= 200 || value === null || value === undefined) return out;

  // 1. 如果是 QueryResult，提取所有列名
  if (
    typeof value === 'object' &&
    Array.isArray((value as any).columns) &&
    (value as any).columns.length > 0
  ) {
    const qr = value as QueryResult;
    for (const c of qr.columns) {
      if (!out.includes(c.name)) out.push(c.name);
    }
    return out;
  }

  // 2. 如果是对象数组，提取第一项的属性为叶路径
  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
      const sample = value[0] as Record<string, unknown>;
      for (const [key, child] of Object.entries(sample)) {
        const itemPath = prefix ? `${prefix}.${key}` : key;
        const wildcardPath = prefix ? `${prefix}[*].${key}` : undefined;
        if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
          extractValuePaths(child, itemPath, depth + 1, out);
        } else {
          if (!out.includes(itemPath)) out.push(itemPath);
          if (wildcardPath && !out.includes(wildcardPath)) out.push(wildcardPath);
        }
      }
    }
    return out;
  }

  // 3. 普通对象递归提取叶路径
  if (typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
        extractValuePaths(child, path, depth + 1, out);
      } else {
        if (!out.includes(path)) out.push(path);
      }
    }
  }

  return out;
}

/**
 * 渲染模板：`{path}` 替换为首行对应字段值（标量经 formatCellValue 格式化，复合值 JSON 化）。
 */
export function renderTemplate(template: string, row: QueryRow | null | undefined): string {
  if (!row) return '';
  return template.replace(TEMPLATE_PATTERNS, (raw, path: string) => {
    const value = getPathValue(row, path);
    if (value === undefined) return raw;
    return formatCellValue(value as Parameters<typeof formatCellValue>[0]);
  });
}

