import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Tooltip } from './Tooltip';
import { localeText } from '../locale';

export interface PageContainerProps {
  /** 页面左侧主标题 */
  title?: ReactNode;
  /** 标题下方的补充说明或副标题 */
  description?: ReactNode;
  /** 说明文本排布方式：'tooltip'（默认，SVG 图标悬浮提示，杜绝撑高页头）| 'bottom'（置于标题下方）| 'inline'（与标题同排内联显示） */
  descriptionPlacement?: 'tooltip' | 'bottom' | 'inline';
  /** 标题左侧图标名称（来自内置图标库） */
  icon?: string;
  /** 右侧主操作区（如新建按钮、刷新、批量操作等） */
  actions?: ReactNode;
  /** 标题左侧返回按钮点击回调，传入时自动渲染返回按钮 */
  onBack?: () => void;
  /** 页面头部与主体之间是否显示细分割线，默认为 true */
  headerBordered?: boolean;
  /** 主体内容是否带有默认内边距，默认为 true */
  padded?: boolean;
  /** 主体内容超出时是否在容器内部滚动，默认为 true（保证仅在主体内部滚动，不撑开页面外壳） */
  scrollable?: boolean;
  /** 是否在外层包裹带页面底色与边距的容器，默认为 true */
  gutter?: boolean;
  /** 页面底部操作栏或统计说明栏 */
  footer?: ReactNode;
  /** 主体白色背景卡片容器类名 */
  className?: string;
  /** 主体内容区域类名 */
  bodyClassName?: string;
  /** 页面头部区域类名 */
  headerClassName?: string;
  /** 外层底色包装层类名（仅在 gutter 为 true 时生效） */
  wrapperClassName?: string;
  /** 页面主体内容 */
  children?: ReactNode;
}

/**
 * 传统式页面容器组件：
 * - 采用传统页面头：左侧标题（支持图标、说明与返回）、右侧按钮操作区；
 * - 说明默认采用 SVG 问号图标 + Tooltip 浮层展示，杜绝副标题换行撑高页头，确保高度恒定与垂直居中；
 * - 页头内边距由 CSS 变量 --header-padding 统一调控；
 * - 容器主体为容器底色（bg-surface，三档模式自适应：浅色/深色纯白、护眼暖白），支持细边框与阴影；
 * - 严格固定在父视口内（h-full min-h-0 overflow-hidden），主体内容超出仅在主体内部滚动，不撑开页面外壳；
 * - 外层提供底色边距（bg-canvas + 内外边距），实现传统管理后台卡片浮于底色之上的设计风格。
 */
export function PageContainer({
  title,
  description,
  descriptionPlacement = 'tooltip',
  icon,
  actions,
  onBack,
  headerBordered = true,
  padded = true,
  scrollable = true,
  gutter = true,
  footer,
  className,
  bodyClassName,
  headerClassName,
  wrapperClassName,
  children,
}: PageContainerProps) {
  const hasHeader = Boolean(title || actions || description || icon || onBack);

  const cardContent = (
    <section
      className={cn(
        'flex h-full min-h-0 flex-1 flex-col rounded-lg border border-line bg-surface shadow-card overflow-hidden',
        className,
      )}
    >
      {hasHeader ? (
        <header
          className={cn(
            'flex shrink-0 items-center justify-between gap-4',
            headerBordered && 'border-b border-line',
            headerClassName,
          )}
          style={{
            // 四向统一取 --header-padding：主题设置里的「页头内边距」同时决定上下间距，页头高度随之变化
            padding: 'var(--header-padding, 20px)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            {onBack ? (
              <button
                type="button"
                aria-label={localeText('pageContainer.back')}
                onClick={onBack}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded border border-line bg-surface text-ink-2 transition-colors hover:border-brand/50 hover:text-ink-brand"
              >
                <Icon name="arrow-left" size={15} />
              </button>
            ) : null}

            {descriptionPlacement === 'inline' ? (
              <div className="flex min-w-0 items-center gap-2.5">
                <h1 className="flex items-center gap-2 truncate text-base font-semibold text-ink sm:text-lg">
                  {icon ? <Icon name={icon} size={18} className="shrink-0 text-ink-brand" /> : null}
                  <span>{title}</span>
                </h1>
                {description ? (
                  <>
                    <span className="hidden h-3.5 w-px shrink-0 bg-line sm:inline-block" />
                    <p
                      className="hidden max-w-md truncate text-xs text-ink-3 lg:max-w-xl sm:inline-block"
                      title={typeof description === 'string' ? description : undefined}
                    >
                      {description}
                    </p>
                  </>
                ) : null}
              </div>
            ) : descriptionPlacement === 'bottom' ? (
              <div className="flex min-w-0 flex-col justify-center">
                <h1 className="flex items-center gap-2 truncate text-base font-semibold leading-tight text-ink sm:text-lg">
                  {icon ? <Icon name={icon} size={18} className="shrink-0 text-ink-brand" /> : null}
                  <span>{title}</span>
                </h1>
                {description ? (
                  <p
                    className="mt-0.5 max-w-xl truncate text-xs leading-normal text-ink-3 lg:max-w-2xl"
                    title={typeof description === 'string' ? description : undefined}
                  >
                    {description}
                  </p>
                ) : null}
              </div>
            ) : (
              /* 'tooltip' 默认模式：单行对齐，标题右侧 SVG 图标 + Tooltip 浮层展示，杜绝撑高页头 */
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="flex min-w-0 items-center gap-2 truncate text-base font-semibold leading-tight text-ink sm:text-lg">
                  {icon ? <Icon name={icon} size={18} className="shrink-0 text-ink-brand" /> : null}
                  <span className="truncate">{title}</span>
                </h1>
                {description ? (
                  <Tooltip content={description} placement="right">
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label="查看页面说明"
                      className="inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-brand focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                    >
                      <Icon name="help-circle" size={15} />
                    </span>
                  </Tooltip>
                ) : null}
              </div>
            )}
          </div>
          {actions ? (
            <div className="flex shrink-0 items-center gap-2.5">{actions}</div>
          ) : null}
        </header>
      ) : null}

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col',
          scrollable && 'overflow-y-auto',
          bodyClassName,
        )}
        style={padded ? { padding: 'var(--page-padding, 20px)' } : undefined}
      >
        {children}
      </div>

      {footer ? (
        <footer className="shrink-0 border-t border-line px-5 py-3">
          {footer}
        </footer>
      ) : null}
    </section>
  );

  if (!gutter) {
    return cardContent;
  }

  return (
    <div
      className={cn(
        'flex h-full min-h-0 w-full flex-col bg-canvas overflow-hidden',
        wrapperClassName,
      )}
      style={{ padding: 'var(--page-margin, 16px)' }}
    >
      {cardContent}
    </div>
  );
}

/** 别名导出，便于习惯按卡片命名的开发者直接引用 */
export const PageCard = PageContainer;
export type PageCardProps = PageContainerProps;
