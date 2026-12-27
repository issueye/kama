/**
 * QueryResult / 动态数据 / 静态载荷 → ChartData 归一化适配器（DOC-04 §5.3）。
 * 纯函数、零依赖，是单测目标；具备智能字段推断兜底（Zero-Config Auto-Mapping），
 * 保证只要数据集有数据返回（无论返回的是标准 QueryResult、对象数组、二维数组、标量数组、键值字典、单对象还是纯标量），
 * 均可智能识别维度与度量列渲染图表与组件。
 */
import type { CellValue, ColumnDataType, QueryColumn, QueryResult, QueryRow } from '@/types/dataset';
import type { MapLine, MapPoint, StaticValue, WidgetMapping } from '@/types/widget';
import type { ChartData } from '../types';
import { getPathValue } from './template';

const toNumber = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** 复合类型列（数组/对象/字节）不可数值化，显式绑定到数值槽位时按无效映射处理而非静默产出 0 系列 */
const COMPOSITE_DATA_TYPES = new Set<ColumnDataType>(['ARRAY', 'OBJECT', 'BYTES']);

function isCompositeField(query: QueryResult, field: string | undefined | false): boolean {
  if (!field) return false;
  const col = query.columns.find((c) => c.name === field);
  return !!col && COMPOSITE_DATA_TYPES.has(col.dataType);
}

/** 数据类型推断辅助 */
function inferDataType(val: unknown): ColumnDataType {
  if (typeof val === 'number') return 'NUMBER';
  if (typeof val === 'boolean') return 'BOOL';
  if (typeof val === 'string') {
    const s = val.trim();
    if (/^\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?(?:[ T]\d{1,2}:\d{1,2}(?::\d{1,2})?)?$/.test(s)) {
      return 'TIME';
    }
  }
  return 'STRING';
}

function emptyQueryResult(): QueryResult {
  return {
    datasetId: 0,
    columns: [],
    rows: [],
    total: 0,
    truncated: false,
    elapsedMs: 0,
    refreshedAt: new Date().toISOString(),
    fromCache: false,
  };
}

/** 穿透解包常见 API / 数据包装层（如 { data: [...] } 或 { result: { list: [...] } }） */
function unwrapDataPayload(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  if (Array.isArray(raw)) return raw;

  const obj = raw as Record<string, unknown>;

  // 如果已经是标准 QueryResult 格式，直接返回
  if (Array.isArray(obj.columns) && Array.isArray(obj.rows)) {
    return raw;
  }

  // 常见包装键候选
  const wrapperKeys = ['data', 'result', 'list', 'items', 'rows', 'records', 'payload', 'response'];
  for (const key of wrapperKeys) {
    if (key in obj && obj[key] !== null && obj[key] !== undefined) {
      const child = obj[key];
      if (Array.isArray(child) || (typeof child === 'object' && Object.keys(child as object).length > 0)) {
        return unwrapDataPayload(child);
      }
    }
  }

  return raw;
}

/**
 * 智能数据规整纯函数：将任意数组、对象、标量或 QueryResult 转换为标准 QueryResult
 */
export function normalizeDatasetData(raw: unknown): QueryResult {
  if (raw === null || raw === undefined) {
    return emptyQueryResult();
  }

  const unwrapped = unwrapDataPayload(raw);

  // 1. 已经是标准 QueryResult
  if (
    unwrapped &&
    typeof unwrapped === 'object' &&
    Array.isArray((unwrapped as any).columns) &&
    Array.isArray((unwrapped as any).rows)
  ) {
    const qr = unwrapped as QueryResult;
    // 若 columns 为空但 rows 有内容，自动推断 columns
    if (qr.columns.length === 0 && qr.rows.length > 0) {
      return {
        ...qr,
        columns: inferColumnsFromRows(qr.rows),
      };
    }
    return qr;
  }

  const baseResult = emptyQueryResult();

  // 2. 数组形态
  if (Array.isArray(unwrapped)) {
    if (unwrapped.length === 0) {
      return baseResult;
    }

    const first = unwrapped[0];

    // 2.1 二维数组: Array<Array<any>>
    if (Array.isArray(first)) {
      const matrix = unwrapped as unknown[][];
      if (matrix.length === 0) return baseResult;

      // 探测第 0 行是否为表头字符串
      const headerCandidate = matrix[0] ?? [];
      const hasHeader =
        headerCandidate.length > 0 &&
        headerCandidate.every((item) => typeof item === 'string' && isNaN(Number(item))) &&
        matrix.length > 1;

      const headers: string[] = hasHeader
        ? headerCandidate.map((h, i) => String(h || `col_${i + 1}`))
        : headerCandidate.map((_, i) => `col_${i + 1}`);

      const dataRows = hasHeader ? matrix.slice(1) : matrix;
      const rows: QueryRow[] = dataRows.map((r) => {
        const rowObj: QueryRow = {};
        headers.forEach((h, i) => {
          const val = r[i];
          rowObj[h] = (val === undefined || val === null) ? null : (val as CellValue);
        });
        return rowObj;
      });

      const columns: QueryColumn[] = headers.map((h, i) => {
        const sample = dataRows.find((r) => r[i] !== null && r[i] !== undefined)?.[i];
        return {
          name: h,
          label: h,
          dataType: inferDataType(sample),
        };
      });

      return {
        ...baseResult,
        columns,
        rows,
        total: rows.length,
      };
    }

    // 2.2 对象数组: Array<Record<string, any>>
    if (typeof first === 'object' && first !== null) {
      const objectList = unwrapped as Record<string, unknown>[];
      const columns = inferColumnsFromRows(objectList);
      const rows: QueryRow[] = objectList.map((obj) => {
        const row: QueryRow = {};
        for (const col of columns) {
          const v = obj[col.name];
          row[col.name] = (v === undefined || v === null) ? null : (v as CellValue);
        }
        return row;
      });
      return {
        ...baseResult,
        columns,
        rows,
        total: rows.length,
      };
    }

    // 2.3 标量数组: Array<number | string | boolean>
    const scalarList = unwrapped as unknown[];
    const isNum = scalarList.some((v) => typeof v === 'number' || (typeof v === 'string' && !isNaN(Number(v))));
    const columns: QueryColumn[] = [
      { name: 'index', label: '序号', dataType: 'NUMBER' },
      { name: 'value', label: '数值', dataType: isNum ? 'NUMBER' : 'STRING' },
    ];
    const rows: QueryRow[] = scalarList.map((val, idx) => ({
      index: idx + 1,
      value: isNum ? toNumber(val) : String(val ?? ''),
    }));
    return {
      ...baseResult,
      columns,
      rows,
      total: rows.length,
    };
  }

  // 3. 单个对象形态
  if (typeof unwrapped === 'object' && unwrapped !== null) {
    const record = unwrapped as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length === 0) return baseResult;

    const columns: QueryColumn[] = keys.map((k) => ({
      name: k,
      label: k,
      dataType: inferDataType(record[k]),
    }));
    const row: QueryRow = {};
    for (const k of keys) {
      const v = record[k];
      row[k] = (v === undefined || v === null) ? null : (v as CellValue);
    }
    return {
      ...baseResult,
      columns,
      rows: [row],
      total: 1,
    };
  }

  // 4. 纯标量值（数字/字符串/布尔）
  return {
    ...baseResult,
    columns: [{ name: 'value', label: '数值', dataType: inferDataType(unwrapped) }],
    rows: [{ value: unwrapped as CellValue }],
    total: 1,
  };
}

/** 从行记录列表中自动提取并推断列结构 */
function inferColumnsFromRows(rows: Record<string, unknown>[]): QueryColumn[] {
  if (rows.length === 0) return [];
  const colMap = new Map<string, ColumnDataType>();

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const [k, v] of Object.entries(row)) {
      if (!colMap.has(k) && v !== null && v !== undefined) {
        colMap.set(k, inferDataType(v));
      }
    }
  }

  // 兜底补齐第一行可能有的 null 键
  if (rows[0] && typeof rows[0] === 'object') {
    for (const k of Object.keys(rows[0])) {
      if (!colMap.has(k)) colMap.set(k, 'STRING');
    }
  }

  return [...colMap.entries()].map(([name, dataType]) => ({ name, label: name, dataType }));
}

/** 选维度列：优先显式映射，否则取第一列 STRING/TIME 列，再否则第一列 */
function pickDimension(query: QueryResult, mapped?: string): string | null {
  if (mapped && query.columns.some((c) => c.name === mapped)) return mapped;
  const dim = query.columns.find((c) => c.dataType === 'STRING' || c.dataType === 'TIME');
  return dim?.name ?? query.columns[0]?.name ?? null;
}

/** 选度量列集合：显式映射优先，否则全部 NUMBER 列（排除维度列）；若无则在多列情况下取非维度列兜底 */
function pickMeasures(query: QueryResult, mapped?: string[], dimName?: string | null): string[] {
  if (mapped && mapped.length > 0) {
    const valid = mapped.filter((name) => query.columns.some((c) => c.name === name));
    if (valid.length > 0) return valid;
  }
  const numbers = query.columns
    .filter((c) => c.dataType === 'NUMBER' && c.name !== dimName)
    .slice(0, 8)
    .map((c) => c.name);
  if (numbers.length > 0) return numbers;

  // 智能兜底：当有多列（>=2列）且未明确标注为 NUMBER 时，选取除维度列外的其余列；
  // 复合类型列（数组/对象/字节）不可数值化，排除以免产生 NaN/0 系列
  if (query.columns.length >= 2) {
    const nonDim = query.columns
      .filter((c) => c.name !== dimName && c.dataType !== 'ARRAY' && c.dataType !== 'OBJECT' && c.dataType !== 'BYTES')
      .slice(0, 8)
      .map((c) => c.name);
    if (nonDim.length > 0) return nonDim;
  }

  return [];
}

/** series 形态：维度列做类目；valueFields 一列一个系列，seriesField 按列值拆分系列 */
function toSeries(query: QueryResult, mapping: WidgetMapping): ChartData {
  if (query.rows.length === 0 || query.columns.length === 0) return { kind: 'none' };
  if ((mapping.valueFields ?? []).some((f) => isCompositeField(query, f)) || isCompositeField(query, mapping.valueField)) {
    return { kind: 'none' };
  }

  // 场景 A：单行多列字典/对象（如 { "华东": 320, "华北": 240, "华南": 180 }）
  if (query.rows.length === 1 && query.columns.length >= 2) {
    const numericCols = query.columns.filter((c) => c.dataType === 'NUMBER');
    // 如果全部或绝大多数列都是数值，将列名转为类目 categories，生成单系列
    if (numericCols.length >= 2 && numericCols.length === query.columns.length) {
      const row = query.rows[0];
      if (row) {
        const categories = numericCols.map((c) => c.label || c.name);
        const data = numericCols.map((c) => toNumber(row[c.name]));
        return {
          kind: 'series',
          categories,
          series: [{ name: '数值', data }],
        };
      }
    }
  }

  const dim = pickDimension(query, mapping.xField);
  if (!dim) return { kind: 'none' };

  const categories = [...new Set(query.rows.map((row) => String(row[dim] ?? '')))];
  const indexOf = new Map(categories.map((category, i) => [category, i]));

  const seriesField = mapping.seriesField;
  if (seriesField && query.columns.some((c) => c.name === seriesField)) {
    const valueField =
      (mapping.valueField && query.columns.some((c) => c.name === mapping.valueField) ? mapping.valueField : undefined) ??
      query.columns.find((c) => c.dataType === 'NUMBER')?.name ??
      query.columns.find((c) => c.name !== dim && c.name !== seriesField)?.name ??
      dim;
    const seriesMap = new Map<string, number[]>();
    for (const row of query.rows) {
      const idx = indexOf.get(String(row[dim] ?? ''));
      if (idx === undefined) continue;
      const name = String(row[seriesField] ?? '');
      const bucket = seriesMap.get(name) ?? new Array<number>(categories.length).fill(0);
      bucket[idx] = toNumber(row[valueField]);
      seriesMap.set(name, bucket);
    }
    return {
      kind: 'series',
      categories,
      series: [...seriesMap.entries()].map(([name, data]) => ({ name, data })),
    };
  }

  const valueFields = pickMeasures(query, mapping.valueFields, dim);
  if (valueFields.length === 0) {
    // 兜底：若只有维度列本身且为 NUMBER 时，以行序号为类目，value 为系列
    if (query.columns.length === 1 && dim && query.columns[0]?.dataType === 'NUMBER') {
      return {
        kind: 'series',
        categories: query.rows.map((_, i) => `${i + 1}`),
        series: [{ name: dim, data: query.rows.map((r) => toNumber(r[dim])) }],
      };
    }
    return { kind: 'none' };
  }

  return {
    kind: 'series',
    categories,
    series: valueFields.map((name) => {
      const data = new Array<number>(categories.length).fill(0);
      query.rows.forEach((row) => {
        const idx = indexOf.get(String(row[dim] ?? ''));
        if (idx !== undefined) data[idx] = toNumber(row[name]);
      });
      return { name, data };
    }),
  };
}

/** items 形态：名称列 + 数值列，逐行转换（pie/ranking/funnel） */
function toItems(query: QueryResult, mapping: WidgetMapping): ChartData {
  if (query.rows.length === 0 || query.columns.length === 0) return { kind: 'none' };
  if (isCompositeField(query, mapping.valueField)) return { kind: 'none' };

  // 场景 A：单行多列字典/对象（如 { "华东": 320, "华北": 240 }）直接转为饼图 items
  if (query.rows.length === 1 && query.columns.length >= 2) {
    const numericCols = query.columns.filter((c) => c.dataType === 'NUMBER');
    if (numericCols.length >= 2 && numericCols.length === query.columns.length) {
      const row = query.rows[0];
      if (row) {
        const items = numericCols.map((c) => ({
          name: c.label || c.name,
          value: toNumber(row[c.name]),
        }));
        return { kind: 'items', items };
      }
    }
  }

  const nameField =
    mapping.nameField && query.columns.some((c) => c.name === mapping.nameField)
      ? mapping.nameField
      : (query.columns.find((c) => c.dataType === 'STRING' || c.dataType === 'TIME')?.name ?? query.columns[0]?.name ?? null);

  const valueField =
    mapping.valueField && query.columns.some((c) => c.name === mapping.valueField)
      ? mapping.valueField
      : (query.columns.find((c) => c.dataType === 'NUMBER' && c.name !== nameField)?.name ??
         query.columns.find((c) => c.name !== nameField)?.name ??
         nameField);

  if (!nameField || !valueField) return { kind: 'none' };
  const items = query.rows.map((row) => ({
    name: String(row[nameField] ?? ''),
    value: toNumber(row[valueField]),
  }));
  return { kind: 'items', items };
}

/** heat 形态：两维类目列 + 一数值列聚合成稀疏矩阵（heatmap） */
function toHeat(query: QueryResult, mapping: WidgetMapping): ChartData {
  if (query.rows.length === 0 || query.columns.length === 0) return { kind: 'none' };
  if (isCompositeField(query, mapping.xField) || isCompositeField(query, mapping.yField) || isCompositeField(query, mapping.valueField)) {
    return { kind: 'none' };
  }

  const colsOf = (name?: string): string | undefined => (name && query.columns.some((c) => c.name === name) ? name : undefined);
  const xField =
    colsOf(mapping.xField) ??
    query.columns.find((c) => c.dataType === 'STRING' || c.dataType === 'TIME')?.name ??
    null;
  const yField =
    colsOf(mapping.yField) ??
    query.columns.find((c) => (c.dataType === 'STRING' || c.dataType === 'TIME') && c.name !== xField)?.name ??
    null;
  const valueField =
    colsOf(mapping.valueField) ??
    query.columns.find((c) => c.dataType === 'NUMBER' && c.name !== xField && c.name !== yField)?.name ??
    query.columns.find((c) => c.dataType === 'NUMBER')?.name ??
    null;
  if (!xField || !yField || !valueField) return { kind: 'none' };

  const xCats = [...new Set(query.rows.map((row) => String(row[xField] ?? '')))];
  const yCats = [...new Set(query.rows.map((row) => String(row[yField] ?? '')))];
  const xi = new Map(xCats.map((v, i) => [v, i]));
  const yi = new Map(yCats.map((v, i) => [v, i]));

  // 同 (x, y) 多行取均值；value 非有限值按 0 计入
  const acc = new Map<string, { sum: number; n: number }>();
  for (const row of query.rows) {
    const x = xi.get(String(row[xField] ?? ''));
    const y = yi.get(String(row[yField] ?? ''));
    if (x === undefined || y === undefined) continue;
    const key = `${x}:${y}`;
    const cur = acc.get(key) ?? { sum: 0, n: 0 };
    cur.sum += toNumber(row[valueField]);
    cur.n += 1;
    acc.set(key, cur);
  }
  const cells: Array<{ x: number; y: number; value: number }> = [];
  for (const [key, { sum, n }] of acc) {
    const [sx, sy] = key.split(':');
    cells.push({ x: Number(sx), y: Number(sy), value: n ? sum / n : 0 });
  }
  return { kind: 'heat', xCats, yCats, cells };
}

/** point 形态：两个数值列构成坐标轴散点（xField 数值 → X，valueField 数值 → Y，seriesField 拆系列） */
function toScatterPoint(query: QueryResult, mapping: WidgetMapping): ChartData {
  if (query.rows.length === 0 || query.columns.length === 0) return { kind: 'none' };
  const cols = (name?: string) => (name && query.columns.some((c) => c.name === name) ? name : undefined);
  const xField = cols(mapping.xField) ?? query.columns.find((c) => c.dataType === 'NUMBER')?.name;
  const yField = cols(mapping.yField) ?? cols(mapping.valueField) ?? query.columns.find((c) => c.dataType === 'NUMBER' && c.name !== xField)?.name;
  if (!xField || !yField) return { kind: 'none' };
  const xName = query.columns.find((c) => c.name === xField)?.label || xField;
  const yName = query.columns.find((c) => c.name === yField)?.label || yField;

  const seriesField = mapping.seriesField && query.columns.some((c) => c.name === mapping.seriesField) ? mapping.seriesField : undefined;
  const groups = new Map<string, Array<[number, number]>>();
  for (const row of query.rows) {
    const xv = row[xField];
    const yv = row[yField];
    if (xv === null || xv === undefined || yv === null || yv === undefined) continue;
    const px = Number(xv);
    const py = Number(yv);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    const key = seriesField ? String(row[seriesField] ?? '') : '数值';
    const bucket = groups.get(key) ?? [];
    bucket.push([px, py]);
    groups.set(key, bucket);
  }
  if (groups.size === 0) return { kind: 'point', xName, yName, groups: [] };
  return {
    kind: 'point',
    xName,
    yName,
    groups: [...groups.entries()].map(([name, points]) => ({ name, points })),
  };
}

/** stat / stat-card / gauge 形态：取第一行或多行趋势 */
function toStat(query: QueryResult, mapping: WidgetMapping): ChartData {
  const row: QueryRow | undefined = query.rows[0];
  if (!row) return { kind: 'none' };
  if (isCompositeField(query, mapping.valueField) || isCompositeField(query, mapping.trendField) || isCompositeField(query, mapping.compareField)) {
    return { kind: 'none' };
  }

  const valueField =
    mapping.valueField && query.columns.some((c) => c.name === mapping.valueField)
      ? mapping.valueField
      : (query.columns.find((c) => c.dataType === 'NUMBER')?.name ??
         query.columns[query.columns.length - 1]?.name ??
         null);
  if (!valueField) return { kind: 'none' };

  const labelField =
    mapping.labelField && query.columns.some((c) => c.name === mapping.labelField)
      ? mapping.labelField
      : (query.columns.find((c) => c.name !== valueField && c.dataType !== 'NUMBER')?.name ??
         query.columns.find((c) => c.name !== valueField)?.name ??
         null);

  // 提取比对字段
  const compareField =
    mapping.compareField && query.columns.some((c) => c.name === mapping.compareField)
      ? mapping.compareField
      : query.columns.find((c) => {
          const l = c.name.toLowerCase();
          return l === 'compare' || l === 'ratio' || l === 'yoy' || l === 'mom' || l === 'growth' || l.includes('比');
        })?.name;

  // 趋势列提取：如果指定了 trendField 取该列；否则若有行数 > 1，提取所有行的 valueField 作为微趋势点
  let trend: number[] | undefined;
  if (mapping.trendField && query.columns.some((c) => c.name === mapping.trendField)) {
    trend = query.rows.map((r) => toNumber(r[mapping.trendField!]));
  } else if (query.rows.length > 1) {
    trend = query.rows.map((r) => toNumber(r[valueField]));
  }

  // 若有多行，当前值取最后一行；单行则取首行
  const targetRow = (query.rows.length > 1 ? query.rows[query.rows.length - 1] : row) ?? row;
  const raw = targetRow[valueField];
  const compareRaw = compareField ? targetRow[compareField] : undefined;

  return {
    kind: 'stat',
    label: labelField ? String(targetRow[labelField] ?? '') : (valueField === 'value' ? '核心指标' : valueField),
    value: typeof raw === 'number' ? raw : String(raw ?? ''),
    ...(compareRaw !== undefined && compareRaw !== null ? { compare: toNumber(compareRaw) } : {}),
    ...(trend && trend.length > 0 ? { trend } : {}),
  };
}

/** table 形态：columns 映射过滤展示列，行原样 */
function toTable(query: QueryResult, mapping: WidgetMapping): ChartData {
  if (query.columns.length === 0) return { kind: 'table', columns: [], rows: [] };
  const columns =
    mapping.columns && mapping.columns.length > 0 && query.columns.some((c) => mapping.columns?.includes(c.name))
      ? query.columns
          .filter((c) => mapping.columns?.includes(c.name))
          .map((c) => ({ name: c.name, label: c.label || c.name }))
      : query.columns.map((c) => ({ name: c.name, label: c.label || c.name }));
  return { kind: 'table', columns, rows: query.rows };
}

/** map 地图形态：自动识别 lng/lat 经纬度列与 name/value 属性 */
function toMap(query: QueryResult, mapping: WidgetMapping): ChartData {
  // 经度列匹配
  const lngField =
    mapping.lngField && query.columns.some((c) => c.name === mapping.lngField)
      ? mapping.lngField
      : query.columns.find((c) => {
          const l = c.name.toLowerCase();
          return l === 'lng' || l === 'longitude' || l === '经度' || l.includes('lng');
        })?.name ??
        query.columns.find((c) => c.dataType === 'NUMBER')?.name;

  // 纬度列匹配
  const latField =
    mapping.latField && query.columns.some((c) => c.name === mapping.latField)
      ? mapping.latField
      : query.columns.find((c) => {
          const l = c.name.toLowerCase();
          return (l === 'lat' || l === 'latitude' || l === '纬度' || l.includes('lat')) && c.name !== lngField;
        })?.name ??
        query.columns.filter((c) => c.dataType === 'NUMBER').find((c) => c.name !== lngField)?.name;

  if (!lngField || !latField) {
    return { kind: 'map', points: [] };
  }

  // 名称列匹配
  const nameField =
    mapping.xField && query.columns.some((c) => c.name === mapping.xField)
      ? mapping.xField
      : query.columns.find((c) => {
          const l = c.name.toLowerCase();
          return l === 'name' || l === 'city' || l === '城市' || l === '地名' || l === 'title';
        })?.name ??
        query.columns.find((c) => c.dataType === 'STRING')?.name ??
        query.columns[0]?.name;

  // 数值列匹配
  const valueField =
    mapping.valueField && query.columns.some((c) => c.name === mapping.valueField)
      ? mapping.valueField
      : query.columns.filter((c) => c.dataType === 'NUMBER').find((c) => c.name !== lngField && c.name !== latField)?.name;

  const toLngField = mapping.toLngField && query.columns.some((c) => c.name === mapping.toLngField) ? mapping.toLngField : undefined;
  const toLatField = mapping.toLatField && query.columns.some((c) => c.name === mapping.toLatField) ? mapping.toLatField : undefined;

  if (isCompositeField(query, lngField) || isCompositeField(query, latField) || isCompositeField(query, valueField)) {
    return { kind: 'map', points: [] };
  }

  const points = [];
  const lines = [];

  for (const row of query.rows) {
    const lng = toNumber(row[lngField]);
    const lat = toNumber(row[latField]);
    const name = nameField ? String(row[nameField] ?? '') : `${lng},${lat}`;
    const value = valueField ? toNumber(row[valueField]) : undefined;

    if (lng !== 0 || lat !== 0) {
      points.push({
        name,
        lng,
        lat,
        value,
        extra: row,
      });
    }

    if (toLngField && toLatField) {
      const toLng = toNumber(row[toLngField]);
      const toLat = toNumber(row[toLatField]);
      if (toLng !== 0 || toLat !== 0) {
        lines.push({
          fromName: name,
          fromLng: lng,
          fromLat: lat,
          toName: `目标(${toLng},${toLat})`,
          toLng,
          toLat,
          value,
        });
      }
    }
  }

  return { kind: 'map', points, lines: lines.length > 0 ? lines : undefined };
}

/**
 * 手输 jsonPath 具象化：槽位允许自由键入路径，但映射字段可能不在 columns 元数据里
 * （数据集字段未重新解析 / 数据集返回嵌套对象而元数据陈旧）。按路径从行数据取值
 * 并补一个虚拟列，使后续 columns.some 守卫与 row[field] 读取照常工作。
 * 纯函数：有需要具象化的字段时返回浅拷贝副本，绝不改写传入的 query（它可能来自共享缓存）。
 */
function withMappedPaths(query: QueryResult, mapping: WidgetMapping): QueryResult {
  const known = new Set(query.columns.map((c) => c.name));
  const mapped = [
    mapping.xField,
    mapping.yField,
    mapping.valueField,
    mapping.labelField,
    mapping.compareField,
    mapping.trendField,
    mapping.seriesField,
    mapping.nameField,
    mapping.lngField,
    mapping.latField,
    mapping.toLngField,
    mapping.toLatField,
    ...(mapping.valueFields ?? []),
    ...(mapping.indicatorFields ?? []),
    ...(mapping.columns ?? []),
  ].filter((f): f is string => typeof f === 'string' && f.length > 0 && !known.has(f));
  if (mapped.length === 0) return query;

  const rows = query.rows.map((row) => ({ ...row }));
  const columns = [...query.columns];
  for (const field of new Set(mapped)) {
    let present = false;
    let sample: unknown;
    for (const row of rows) {
      const v = getPathValue(row, field);
      if (v !== undefined) {
        row[field] = v as CellValue;
        present = true;
        if (sample === undefined) sample = v;
      }
    }
    if (present) {
      columns.push({ name: field, label: field, dataType: inferDataType(sample) });
    }
  }
  return { ...query, rows, columns };
}

/**
 * 归一化入口。支持传入任意 QueryResult、数组、对象或标量；
 * 按组件类型选择目标形态（DOC-04 §5.3 归一化表）：
 * line/bar/scatter/radar → series；pie/funnel/ranking → items；stat/stat-card/gauge → stat；table → table；tianditu → map。
 */
export function toChartData(rawQuery: unknown, widgetType: string, mapping: WidgetMapping = {}): ChartData {
  const query = withMappedPaths(normalizeDatasetData(rawQuery), mapping);
  if (query.columns.length === 0) return { kind: 'none' };

  switch (widgetType) {
    case 'tianditu':
      return toMap(query, mapping);
    case 'line':
    case 'bar':
    case 'combo':
    case 'radar':
      return toSeries(query, mapping);
    case 'scatter': {
      // 数值坐标轴模式（M61）：x 与 y 映射均为 NUMBER 列 → point 形态（真数值坐标散点）；
      // 否则保持既有 series 形态（类目 X 轴 + 多度量系列），存量零回归
      const xNum = mapping.xField && query.columns.find((c) => c.name === mapping.xField)?.dataType === 'NUMBER';
      const yNum =
        mapping.yField && query.columns.find((c) => c.name === mapping.yField)?.dataType === 'NUMBER';
      return xNum && yNum ? toScatterPoint(query, mapping) : toSeries(query, mapping);
    }
    case 'heatmap':
      return toHeat(query, mapping);
    case 'pie':
    case 'funnel':
    case 'ranking':
    case 'treemap':
    case 'sunburst':
      return toItems(query, mapping);
    case 'stat':
    case 'stat-card':
    case 'gauge':
      return toStat(query, mapping);
    // badge-decor / title-box：dataset 模式按 stat 形态取数（value=徽章文本/主标题，label=副标题），
    // 与两组件 Render 的 data.kind==='stat' 消费点对齐（M52 修复：此前落 default→table，槽位永不生效）
    case 'badge-decor':
    case 'title-box':
      return toStat(query, mapping);
    case 'table':
      return toTable(query, mapping);
    default:
      return toTable(query, mapping);
  }
}

/**
 * 静态载荷 → ChartData（按结构识别；text/image/decor 不经此通道，组件直接读 value）。
 * mapping 与 dataset 模式同语义：stat 的 value/label/compare/trendField、items 的 name/valueField、
 * map 的 x/lng/lat/valueField 均按静态载荷上的 jsonPath 取值，未映射或路径缺失时回落到固定键（零配置优先）。
 */
export function staticToChartData(value: StaticValue, mapping: WidgetMapping = {}): ChartData {
  if ('categories' in value && 'series' in value) {
    return { kind: 'series', categories: value.categories, series: value.series };
  }
  if ('items' in value) {
    const items = (value as { items: Array<Record<string, unknown>> }).items ?? [];
    if (!mapping.nameField && !mapping.valueField) {
      return { kind: 'items', items: items.map((it) => ({ name: String(it?.name ?? ''), value: toNumber(it?.value) })) };
    }
    return {
      kind: 'items',
      items: items.map((it) => ({
        name: String(pickPath(it, mapping.nameField, it?.name) ?? ''),
        value: toNumber(pickPath(it, mapping.valueField, it?.value)),
      })),
    };
  }
  if ('label' in value && 'value' in value) {
    return buildStat(value as unknown as Record<string, unknown>, mapping);
  }
  if ('columns' in value && 'rows' in value) {
    return { kind: 'table', columns: value.columns, rows: value.rows };
  }
  // 稀疏矩阵热力（M61）与数值散点（M61）固定键
  if ('xCats' in value && 'yCats' in value && 'cells' in value) {
    const v = value as { xCats: string[]; yCats: string[]; cells: Array<{ x: number; y: number; value: number }> };
    return { kind: 'heat', xCats: v.xCats, yCats: v.yCats, cells: v.cells };
  }
  if ('groups' in value) {
    const v = value as {
      groups?: Array<{ name: string; points: Array<[number, number]> }>;
      xName?: string;
      yName?: string;
    };
    return {
      kind: 'point',
      xName: v.xName ?? 'X',
      yName: v.yName ?? 'Y',
      groups: Array.isArray(v.groups) ? v.groups : [],
    };
  }
  if ('points' in value) {
    const points = ((value as { points?: unknown }).points ?? []) as MapPoint[];
    if (!mapping.xField && !mapping.lngField && !mapping.latField && !mapping.valueField) {
      return { kind: 'map', points, lines: (value as { lines?: MapLine[] }).lines };
    }
    return {
      kind: 'map',
      points: points.map((p) => ({
        ...p,
        name: String(pickPath(p, mapping.xField, p.name) ?? ''),
        lng: toNumber(pickPath(p, mapping.lngField, p.lng)),
        lat: toNumber(pickPath(p, mapping.latField, p.lat)),
        value: mapping.valueField ? toNumber(pickPath(p, mapping.valueField, p.value)) : p.value,
      })),
      lines: (value as { lines?: MapLine[] }).lines,
    };
  }
  // 映射驱动的 stat 兜底：任意嵌套静态对象 + valueField 映射。
  // 放在 items/table/points 固定形态之后，避免吞掉这些结构。
  if (mapping.valueField && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return buildStat(value as Record<string, unknown>, mapping);
  }
  return { kind: 'none' };
}

/** stat 形态构造：映射路径优先，未映射或路径缺失回落固定键（零配置兜底） */
function buildStat(record: Record<string, unknown>, mapping: WidgetMapping): ChartData {
  return {
    kind: 'stat',
    label: pickPath(record, mapping.labelField, record.label) as string,
    value: pickPath(record, mapping.valueField, record.value) as number | string,
    ...(record.unit !== undefined ? { unit: record.unit as string } : {}),
    ...(() => {
      const compare = pickPath(record, mapping.compareField, record.compare);
      return compare !== undefined && compare !== null ? { compare: toNumber(compare) } : {};
    })(),
    ...(() => {
      const trend = pickPath(record, mapping.trendField, record.trend);
      return Array.isArray(trend) && trend.length > 0 ? { trend: trend.map((v) => toNumber(v)) } : {};
    })(),
  };
}

/** 静态载荷路径取值：field 未映射时用 fallback 键值；映射了但路径缺失同样回落，保持零配置兜底 */
function pickPath(root: unknown, field: string | undefined, fallback: unknown): unknown {
  if (!field) return fallback;
  const v = getPathValue(root, field);
  return v === undefined ? fallback : v;
}

