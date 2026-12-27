import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

/**
 * 分栏（主从）布局元语（DOC-05 §6.4）。
 *
 * 从「字典管理」页提炼并固化，用于所有左右布局的管理页：
 * - SplitPage：`divide` 分隔线切分栏位——**不用卡片、不用 gap**；窄屏上下堆叠，`lg` 起左右分栏；
 * - SplitPane：栏位，宽度只允许从固定档位取（`wide` / `medium` / `narrow` / `main`），
 *   禁止各页自写裸像素宽度；
 * - SplitToolbar：栏位顶栏，**强制 h-8 等高**，保证左右两栏的工具栏水平对齐；
 * - SplitBody：栏位内容区，**列内滚动**（`min-h-0 flex-1 overflow-auto`），页面外壳不滚动。
 *
 * 典型用法（外层用 `<PageContainer padded={false}>`，容器自身已限制视口高度）：
 *
 * ```tsx
 * <PageContainer title="字典管理" padded={false}>
 *   <SplitPage>
 *     <SplitPane width="wide">
 *       <SplitToolbar><Input … /><Button>查询</Button></SplitToolbar>
 *       <SplitBody><Table … selectedRowKey={…} onRowClick={…} /></SplitBody>
 *     </SplitPane>
 *     <SplitPane>
 *       <SplitToolbar><span>数据项</span><Button>新建</Button></SplitToolbar>
 *       <SplitBody>{selected ? <Table … /> : <EmptyState … />}</SplitBody>
 *     </SplitPane>
 *   </SplitPage>
 * </PageContainer>
 * ```
 *
 * 配套约定（不新增组件，直接用既有原子）：
 * - 选中态：`Table.selectedRowKey` + `rowClassName` 高亮（`text-ink-brand font-medium`）、`Tree.selectedId`；
 * - 空态：右栏无选中时**居中** `EmptyState`；错误态用 `ErrorState`（带 retry）。
 */

/** 栏位宽度档位（DOC-05 §6.4 的宽度尺度，禁止传裸像素） */
export type SplitPaneWidth =
  /** 承载表格的从栏（宽屏 450px / 超大屏 480px）——字典类型、列表等主从左侧 */
  | 'wide'
  /** 承载表单、预览等中等宽度从栏（宽屏 360px / 超大屏 380px） */
  | 'medium'
  /** 承载树、分类导航的窄从栏（宽屏 260px / 超大屏 280px） */
  | 'narrow'
  /** 承载层级浅、内容短的树/导航的紧凑从栏（宽屏 220px / 超大屏 240px）——如部门树 */
  | 'compact'
  /** 主区：占据剩余宽度（不传 width 时的默认档） */
  | 'main';

/** 栏位宽度档位 → 工具类。窄屏一律满宽堆叠，`lg` 起固定宽度。 */
const PANE_WIDTH: Record<SplitPaneWidth, string> = {
  wide: 'w-full shrink-0 lg:w-[450px] xl:w-[480px]',
  medium: 'w-full shrink-0 lg:w-[360px] xl:w-[380px]',
  narrow: 'w-full shrink-0 lg:w-[260px] xl:w-[280px]',
  compact: 'w-full shrink-0 lg:w-[220px] xl:w-[240px]',
  main: 'min-w-0 flex-1',
};

export interface SplitPageProps {
  /** 栏位（SplitPane）；通常两个，也支持三栏 */
  children?: ReactNode;
  className?: string;
}

/**
 * 分栏页面的主体容器：`divide` 分隔、无卡片无 gap、`lg` 起左右分栏。
 * 必须放在 `<PageContainer padded={false}>` 内，由容器提供视口高度与卡片外壳。
 */
export function SplitPage({ children, className }: SplitPageProps) {
  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-col divide-y divide-line lg:flex-row lg:divide-x lg:divide-y-0',
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface SplitPaneProps {
  /** 宽度档位，默认 `main`（主区） */
  width?: SplitPaneWidth;
  children?: ReactNode;
  className?: string;
}

/** 栏位：自带 `p-4 sm:p-5` 内边距与 `min-h-0`（保证内部滚动区能正确分配高度）。 */
export function SplitPane({ width = 'main', children, className }: SplitPaneProps) {
  return (
    <div className={cn('flex min-h-0 flex-col p-4 sm:p-5', PANE_WIDTH[width], className)}>
      {children}
    </div>
  );
}

export interface SplitToolbarProps {
  children?: ReactNode;
  className?: string;
}

/**
 * 栏位顶栏：固定 `h-8` 且 `mb-4`，保证左右两栏的顶栏**严格等高对齐**。
 * 左栏放查询表单，右栏放标题 + 主操作按钮，两侧高度一致才不会有视觉错位。
 */
export function SplitToolbar({ children, className }: SplitToolbarProps) {
  return (
    <div className={cn('mb-4 flex h-8 shrink-0 items-center justify-between gap-2.5', className)}>
      {children}
    </div>
  );
}

export interface SplitBodyProps {
  children?: ReactNode;
  className?: string;
}

/**
 * 栏位内容区：`min-h-0 flex-1 overflow-auto` —— **列内滚动**。
 * 表格/树的长内容在此滚动，页面外壳保持不动（避免整页滚动导致左右两栏顶栏被卷走）。
 */
export function SplitBody({ children, className }: SplitBodyProps) {
  return <div className={cn('min-h-0 flex-1 overflow-auto', className)}>{children}</div>;
}
