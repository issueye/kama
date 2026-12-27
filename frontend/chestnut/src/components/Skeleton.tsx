import { cn } from '../utils/cn';

export interface SkeletonProps {
  /** 宽度：数字按 px，字符串原样 */
  width?: number | string;
  height?: number;
  /** 圆形骨架（头像） */
  circle?: boolean;
  /** 行数：>1 时最后一行缩短，更接近真实文本 */
  rows?: number;
  className?: string;
}

const toCss = (value: number | string | undefined): string | undefined =>
  value === undefined ? undefined : typeof value === 'number' ? `${value}px` : value;

/** 加载骨架：管理端所有页面的 loading 态统一用它，不要各自写灰块 */
export function Skeleton({ width, height = 12, circle, rows = 1, className }: SkeletonProps) {
  const base = 'animate-pulse rounded bg-ink/8';
  if (circle) {
    const size = toCss(width) ?? `${height}px`;
    return <span className={cn(base, 'inline-block rounded-full', className)} style={{ width: size, height: size }} />;
  }
  if (rows > 1) {
    return (
      <div className={cn('flex flex-col gap-2', className)}>
        {Array.from({ length: rows }).map((_, index) => (
          <span
            key={`row-${String(index)}`}
            className={base}
            style={{
              height,
              width: index === rows - 1 ? '62%' : toCss(width) ?? '100%',
            }}
          />
        ))}
      </div>
    );
  }
  return <span className={cn(base, 'inline-block align-middle', className)} style={{ width: toCss(width), height }} />;
}

/** 表格型骨架：列宽数组决定每列占位宽度 */
export function SkeletonTable({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="flex flex-col gap-3 p-4">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={`r-${String(rowIndex)}`} className="flex gap-4">
          {Array.from({ length: cols }).map((__, colIndex) => (
            <Skeleton key={`c-${String(rowIndex)}-${String(colIndex)}`} width={colIndex === 0 ? '30%' : '20%'} />
          ))}
        </div>
      ))}
    </div>
  );
}
