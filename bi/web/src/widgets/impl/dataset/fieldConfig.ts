/**
 * 数据集组件字段控制内核（M37）：对 QueryResult 做输出侧纯变换——列排序、展示名别名、隐藏列、数组按索引拆多列。
 * 下游（图表/表格）经 datasetWidgetId 消费入池结果，显示名一律取 columns[].label、遍历按 columns 顺序，
 * 因此只需在数据集组件入池前变换一次，全链路自动生效。
 */
import type { CellValue, QueryColumn, QueryResult } from '@/types/dataset';

/** 拆列规则（M62）：数组按索引拆成 _1.._N 多列，limit 为展开上限 */
export interface DatasetFieldSplit {
  mode: 'array-by-index';
  /** 最多拆几列，缺省 20，上限 50（防脏数据撑爆列） */
  limit?: number;
}

/** 单字段输出规则；数组顺序即输出列顺序 */
export interface DatasetFieldRule {
  /** 数据集原始字段名（columns[].name） */
  name: string;
  /** 展示名别名；空串/undefined = 沿用结果集原 label */
  label?: string;
  /** 隐藏后从 columns 与 rows 行键中同时剔除（含其派生拆分子列） */
  hidden?: boolean;
  /** 拆列规则；未定义 = 不拆分 */
  split?: DatasetFieldSplit;
}

/** 单元格值是否为可数值化的有限数（用于派生列类型推断） */
function isNumeric(v: CellValue | undefined): boolean {
  return typeof v === 'number' ? Number.isFinite(v) : false;
}

/** 拆列上限（面板与内核共用，防止脏数据无限撑列） */
export const SPLIT_LIMIT_MAX = 50;
export const SPLIT_LIMIT_DEFAULT = 20;

/**
 * 展开拆分：把带 `split.mode='array-by-index'` 的源列替换为派生列 `<name>_1..<name>_k`，
 * k = 各行数组长度最大值（≤ limit）。返回展开后的 columns/rows 与「源名 → 派生列数」映射，
 * 供规则改写使用；无拆列规则时返回同一引用（零开销透传）。
 */
function expandSplits(
  result: QueryResult,
  rules: DatasetFieldRule[],
): { columns: QueryColumn[]; rows: QueryResult['rows']; partsBySource: Map<string, number> } {
  const splitBySource = new Map<string, DatasetFieldSplit>();
  for (const rule of rules) {
    if (rule.split?.mode === 'array-by-index' && !rule.hidden) {
      splitBySource.set(rule.name, rule.split);
    }
  }
  if (splitBySource.size === 0) return { columns: result.columns, rows: result.rows, partsBySource: new Map() };

  const partsBySource = new Map<string, number>();
  for (const [name, split] of splitBySource) {
    let k = 0;
    for (const row of result.rows) {
      const cell = row[name];
      if (Array.isArray(cell)) k = Math.max(k, cell.length);
    }
    const limit = Math.max(1, Math.min(SPLIT_LIMIT_MAX, split.limit ?? SPLIT_LIMIT_DEFAULT));
    partsBySource.set(name, Math.min(k, limit));
  }

  const outColumns: QueryColumn[] = [];
  for (const col of result.columns) {
    const k = partsBySource.get(col.name);
    if (!k) {
      outColumns.push(col);
      continue;
    }
    // 派生列类型：逐下标扫描所有行，元素全为有限数 → NUMBER，否则 STRING
    for (let i = 1; i <= k; i += 1) {
      let allNumeric = true;
      let seenValue = false;
      for (const row of result.rows) {
        const cell = Array.isArray(row[col.name]) ? (row[col.name] as CellValue[])[i - 1] : undefined;
        if (cell === undefined || cell === null) continue;
        seenValue = true;
        if (!isNumeric(cell)) {
          allNumeric = false;
          break;
        }
      }
      outColumns.push({
        name: `${col.name}_${i}`,
        label: `${col.label || col.name} ${i}`,
        dataType: seenValue && allNumeric ? 'NUMBER' : 'STRING',
      });
    }
  }

  const outRows = result.rows.map((row) => {
    const next: Record<string, CellValue> = {};
    for (const [key, value] of Object.entries(row)) {
      const k = partsBySource.get(key);
      if (!k) {
        next[key] = value;
        continue;
      }
      // 源数组列展开到派生键；缺位补 null（保持「行键 = 可见列名集合」）
      const arr = Array.isArray(value) ? (value as CellValue[]) : [];
      for (let i = 1; i <= k; i += 1) {
        const cell = arr[i - 1];
        next[`${key}_${i}`] = cell === undefined ? null : cell;
      }
    }
    return next;
  });

  return { columns: outColumns, rows: outRows, partsBySource };
}

/**
 * 应用字段配置。约定：
 * - rules 为空 → 原结果引用直接返回（零开销透传）；
 * - 带 `split.mode='array-by-index'` 的列先展开为 `_1.._k` 派生列，源列移除；
 * - 列顺序按 rules 重排；结果集中 rules 未覆盖的新列按原顺序追加尾部（数据集定义变更不丢列）；
 * - rules 引用已不存在的列自动忽略；隐藏列同时从每行删除对应键（含其派生子列）；
 * - 仅调整 columns/rows，total/truncated 等元数据原值保留。
 */
export function applyFieldConfig(result: QueryResult, rules: DatasetFieldRule[] | undefined): QueryResult {
  if (!rules || rules.length === 0) return result;

  // 1) 拆列展开，并把带拆分的规则改写为派生列规则（保持位置与 label 前缀），供后续排序/显隐复用同一套逻辑
  const { columns: expColumns, rows: expRows, partsBySource } = expandSplits(result, rules);
  const rewritten: DatasetFieldRule[] = [];
  for (const rule of rules) {
    const k = partsBySource.get(rule.name);
    if (k) {
      const baseLabel = rule.label;
      for (let i = 1; i <= k; i += 1) {
        rewritten.push({
          name: `${rule.name}_${i}`,
          label: baseLabel ? `${baseLabel} ${i}` : undefined,
          hidden: rule.hidden,
        });
      }
    } else {
      rewritten.push(rule);
    }
  }

  // 2) 既有排序 / 改名 / 显隐变换，跑在展开后的列集上
  const byName = new Map(expColumns.map((c) => [c.name, c]));
  const outColumns: QueryColumn[] = [];
  const seen = new Set<string>();

  for (const rule of rewritten) {
    const col = byName.get(rule.name);
    if (!col || seen.has(rule.name)) continue;
    seen.add(rule.name);
    if (rule.hidden) continue;
    outColumns.push(rule.label ? { ...col, label: rule.label } : col);
  }
  for (const col of expColumns) {
    if (!seen.has(col.name)) outColumns.push(col);
  }

  const visibleNames = new Set(outColumns.map((c) => c.name));
  const rows =
    visibleNames.size === expColumns.length
      ? expRows
      : expRows.map((row) => {
          const next: typeof row = {};
          for (const [key, value] of Object.entries(row)) {
            if (visibleNames.has(key)) next[key] = value;
          }
          return next;
        });

  return { ...result, columns: outColumns, rows };
}

/**
 * 配置面板的有效规则列表：rules 顺序在前，数据集新增字段按原始顺序追加尾部。
 * 面板与运行时变换共用同一推导逻辑，保证「所见即所得」。
 */
export function effectiveRules(fieldNames: string[], rules: DatasetFieldRule[] | undefined): DatasetFieldRule[] {
  const known = new Set<string>();
  const ordered: DatasetFieldRule[] = [];
  for (const rule of rules ?? []) {
    if (fieldNames.includes(rule.name) && !known.has(rule.name)) {
      known.add(rule.name);
      ordered.push(rule);
    }
  }
  for (const name of fieldNames) {
    if (!known.has(name)) ordered.push({ name });
  }
  return ordered;
}
