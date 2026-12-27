/**
 * table 数据表格：列映射 + 自动轮播翻页（pageInterval 秒，0 关闭）。
 * 扩展序号列、表头定制、行高模式、对齐方式、边框风格与单行独占配置。
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StaticTableValue } from '@/types/widget';
import { formatCellValue } from '@/utils/format';
import type { ChartData, WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint, MappingHintShared } from '../line';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';

const EMPTY: StaticTableValue = {
  columns: [
    { name: 'region', label: '区域' },
    { name: 'amount', label: '销售额' },
  ],
  rows: [
    { region: '华东', amount: 1200 },
    { region: '华北', amount: 980 },
    { region: '华南', amount: 1450 },
    { region: '西南', amount: 860 },
  ],
};

const DEFAULT_PAGE_SIZE = 8;

export interface TableWidgetOption {
  pageInterval?: number;
  pageSize?: number;
  zebra?: boolean;
  showIndex?: boolean;
  headerBg?: string;
  headerColor?: string;
  rowDensity?: 'compact' | 'normal' | 'loose';
  align?: 'left' | 'center' | 'right';
  borderStyle?: 'horizontal' | 'grid' | 'none';
}

function TableBody({
  data,
  theme,
  option,
}: {
  data: Extract<ChartData, { kind: 'table' }>;
  theme: 'dark' | 'light';
  option: TableWidgetOption;
}) {
  const pageInterval = Number(option.pageInterval ?? 0);
  const pageSize = Math.min(50, Math.max(3, Number(option.pageSize) || DEFAULT_PAGE_SIZE));
  const zebra = option.zebra !== false;
  const showIndex = Boolean(option.showIndex);
  const align = option.align || 'left';
  const density = option.rowDensity || 'normal';
  const borderStyle = option.borderStyle || 'horizontal';

  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(data.rows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (pageInterval <= 0 || pageCount <= 1) return;
    timer.current = window.setInterval(() => {
      if (document.hidden) return;
      setPage((p) => (p + 1) % pageCount);
    }, pageInterval * 1000);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [pageInterval, pageCount]);

  const rows = data.rows.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const textColor = theme === 'light' ? '#243342' : '#e6edf7';
  const subColor = option.headerColor || (theme === 'light' ? '#5c6b7d' : '#8fa3bf');
  const headerBg = option.headerBg || (theme === 'light' ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.04)');
  const lineColor = theme === 'light' ? 'rgba(160, 172, 188, 0.4)' : 'rgba(46, 70, 104, 0.7)';
  const zebraBg = theme === 'light' ? 'rgba(46, 70, 104, 0.045)' : 'rgba(46, 70, 104, 0.28)';

  // 行高 Padding
  const pyClass = density === 'compact' ? 'py-1' : density === 'loose' ? 'py-2.5' : 'py-1.5';
  const alignClass = align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

  const getBorderTd = () => {
    if (borderStyle === 'none') return undefined;
    if (borderStyle === 'grid') return `1px solid ${lineColor}`;
    return `1px solid ${lineColor}`;
  };

  return (
    <div className="flex h-full w-full flex-col px-2 py-1 text-xs select-none overflow-hidden font-sans">
      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse" style={{ color: textColor, fontVariantNumeric: 'tabular-nums' }}>
          <thead>
            <tr style={{ backgroundColor: headerBg }}>
              {showIndex ? (
                <th
                  className={`w-10 px-2 ${pyClass} text-center font-semibold shrink-0`}
                  style={{ color: subColor, borderBottom: `1px solid ${lineColor}` }}
                >
                  #
                </th>
              ) : null}
              {data.columns.map((c) => (
                <th
                  key={c.name}
                  className={`px-2 ${pyClass} ${alignClass} font-semibold`}
                  style={{
                    color: subColor,
                    borderBottom: `1px solid ${lineColor}`,
                    borderRight: borderStyle === 'grid' ? `1px solid ${lineColor}` : undefined,
                  }}
                >
                  {c.label || c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const rowIdx = safePage * pageSize + i + 1;
              return (
                <tr key={i} style={zebra && i % 2 === 1 ? { backgroundColor: zebraBg } : undefined}>
                  {showIndex ? (
                    <td
                      className={`px-2 ${pyClass} text-center font-mono text-ink-3`}
                      style={{ borderBottom: getBorderTd() }}
                    >
                      {rowIdx}
                    </td>
                  ) : null}
                  {data.columns.map((c) => (
                    <td
                      key={c.name}
                      className={`max-w-0 truncate px-2 ${pyClass} ${alignClass}`}
                      style={{
                        borderBottom: getBorderTd(),
                        borderRight: borderStyle === 'grid' ? `1px solid ${lineColor}` : undefined,
                      }}
                    >
                      {formatCellValue(row[c.name] ?? null)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-auto flex justify-end gap-1 px-2 pt-1 text-[11px]" style={{ color: subColor }}>
        {pageCount > 1 ? `${safePage + 1} / ${pageCount}` : ''}
      </div>
    </div>
  );
}

export const tableDef: WidgetDef = {
  type: 'table',
  label: '表格',
  icon: 'table',
  group: 'table',
  size: { w: 480, h: 320 },
  slots: [{ key: 'columns', control: 'multi', label: '展示列（不选=全部）' }],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'rgba(15, 23, 42, 0.6)', borderRadius: 6, opacity: 1 },
      pageInterval: 0,
      pageSize: DEFAULT_PAGE_SIZE,
      zebra: true,
      showIndex: false,
      rowDensity: 'normal',
      align: 'left',
      borderStyle: 'horizontal',
    },
    dataConfig: { kind: 'static', value: EMPTY },
  }),
  Render: ({ widget, data, theme, loading, error }: WidgetRenderProps) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    let tableData: Extract<ChartData, { kind: 'table' }>;
    if (data.kind === 'table') {
      tableData = data;
    } else if (data.kind === 'none' && widget.dataConfig.kind === 'static') {
      tableData = { kind: 'table', columns: EMPTY.columns, rows: EMPTY.rows };
    } else {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <MappingHintShared />;
    }
    return (
      <TableBody
        data={tableData}
        theme={theme}
        option={(widget.option ?? {}) as TableWidgetOption}
      />
    );
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as TableWidgetOption;
    const patch = (p: Partial<TableWidgetOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.pageInterval')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={60}
              value={Number(opt.pageInterval ?? 0)}
              onChange={(v) => patch({ pageInterval: v ?? 0 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.pageSize')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={3}
              max={50}
              value={Number(opt.pageSize ?? DEFAULT_PAGE_SIZE)}
              onChange={(v) => patch({ pageSize: v ?? DEFAULT_PAGE_SIZE })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.rowDensity')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.rowDensity || 'normal'}
            onChange={(val) => patch({ rowDensity: val as any })}
            options={[
              { value: 'compact', label: t('table.density.compact') },
              { value: 'normal', label: t('table.density.normal') },
              { value: 'loose', label: t('table.density.loose') },
            ]}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.align')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.align || 'left'}
            onChange={(val) => patch({ align: val as any })}
            options={[
              { value: 'left', label: t('table.align.left') },
              { value: 'center', label: t('table.align.center') },
              { value: 'right', label: t('table.align.right') },
            ]}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.borderStyle')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.borderStyle || 'horizontal'}
            onChange={(val) => patch({ borderStyle: val as any })}
            options={[
              { value: 'horizontal', label: t('table.border.horizontal') },
              { value: 'grid', label: t('table.border.grid') },
              { value: 'none', label: t('table.border.none') },
            ]}
          />
        </label>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.zebra')}</span>
          <Switch size="sm" checked={opt.zebra !== false} onChange={(checked) => patch({ zebra: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.showIndex')}</span>
          <Switch size="sm" checked={Boolean(opt.showIndex)} onChange={(checked) => patch({ showIndex: checked })} />
        </div>

        <label className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.headerBg')}</span>
          <ColorInput
                      value={opt.headerBg}
                      defaultValue="#1e293b"
                      onChange={(v) => patch({ headerBg: v })}
                      className="w-40"
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('table.config.headerColor')}</span>
          <ColorInput
                      value={opt.headerColor}
                      defaultValue="#e6edf7"
                      onChange={(v) => patch({ headerColor: v })}
                      className="w-40"
          />
        </label>
      </div>
    );
  },
};
