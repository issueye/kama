import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { CountNumber } from './CountNumber';
import { Icon } from './Icon';
import { Tooltip } from './Tooltip';

export interface StatTrend {
  label: string;
  value: number | string;
  /** 方向：up 上升、down 下降、flat 持平 */
  direction: 'up' | 'down' | 'flat';
  /** 是否反转色彩语义（默认上升绿、下降红；若 inverted 为真则上升红、下降绿，如错误率/耗时） */
  inverted?: boolean;
  /** 后缀单位，如 '%' */
  unit?: string;
}

export interface StatCardProps {
  title: ReactNode;
  value: number | string;
  /** 开启主数值翻牌滚动动效（仅当 value 为 number 时生效） */
  animate?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  decimals?: number;
  /** 趋势列表（环比、同比等） */
  trends?: StatTrend[];
  /** 右上角附加元素（按钮或说明） */
  extra?: ReactNode;
  /** 右上角帮助提示气泡 */
  tooltip?: ReactNode;
  /** 底部插槽 */
  footer?: ReactNode;
  className?: string;
}

/**
 * KPI 统计指标卡（StatCard）：
 * 工业级数据看板 / 仪表盘核心卡片组件。
 * - 结合 CountNumber 翻牌动画；
 * - 环比 / 同比升降趋势与红涨绿跌 / 绿涨红跌语义反转；
 * - 纯语义 Token 驱动，明暗模式自适应；
 * - 卡片外观按 DOC-05 §7 规范：圆角 8px、1px 边框、**无阴影**，hover 不做抬升（§3.4 #4）；
 *   数值字重 600（§7 字重只用 400/500/600）。
 */
export function StatCard({
  title,
  value,
  animate = true,
  prefix,
  suffix,
  decimals = 0,
  trends,
  extra,
  tooltip,
  footer,
  className,
}: StatCardProps) {
  const isNum = typeof value === 'number';

  return (
    <div
      className={cn(
        'flex flex-col justify-between rounded-lg border border-line bg-surface p-4',
        className,
      )}
    >
      <div>
        {/* 头部：标题与右侧工具 */}
        <div className="flex items-center justify-between gap-2 text-ink-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-13 font-medium text-ink-2">{title}</span>
            {tooltip ? (
              <Tooltip content={tooltip}>
                <span className="cursor-help text-ink-3 hover:text-ink">
                  <Icon name="info" size={13} />
                </span>
              </Tooltip>
            ) : null}
          </div>
          {extra ? <div className="shrink-0">{extra}</div> : null}
        </div>

        {/* 主数值展示 */}
        <div className="mt-2 flex items-baseline gap-1">
          {prefix ? <span className="text-16 font-semibold text-ink-2">{prefix}</span> : null}
          <div className="text-24 font-semibold tracking-tight text-ink tabular">
            {isNum && animate ? (
              <CountNumber value={value} decimalPlaces={decimals} />
            ) : (
              <span>{value}</span>
            )}
          </div>
          {suffix ? <span className="text-12 font-normal text-ink-3 ml-0.5">{suffix}</span> : null}
        </div>

        {/* 趋势对比指标（环比/同比） */}
        {trends && trends.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {trends.map((t, idx) => {
              const isUp = t.direction === 'up';
              const isDown = t.direction === 'down';

              let colorClass = 'text-ink-3';
              if (isUp) {
                colorClass = t.inverted ? 'text-danger' : 'text-success';
              } else if (isDown) {
                colorClass = t.inverted ? 'text-success' : 'text-danger';
              }

              return (
                <div key={t.label || String(idx)} className="inline-flex items-center gap-1 text-ink-3">
                  <span>{t.label}</span>
                  <span className={cn('inline-flex items-center font-medium tabular', colorClass)}>
                    {isUp ? <Icon name="chevron-up" size={11} strokeWidth={2.4} /> : null}
                    {isDown ? <Icon name="chevron-down" size={11} strokeWidth={2.4} /> : null}
                    <span>{t.value}</span>
                    {t.unit ? <span>{t.unit}</span> : null}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* 底部插槽 */}
      {footer ? <div className="mt-3 border-t border-line/60 pt-2.5">{footer}</div> : null}
    </div>
  );
}
