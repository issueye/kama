import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface AppHeaderProps {
  brand?: { title: string; logo?: ReactNode; logoBackground?: boolean };
  collapsed?: boolean;
  children: ReactNode;
  className?: string;
  brandClassName?: string;
  contentClassName?: string;
}

export function AppHeader({
  brand,
  collapsed = false,
  children,
  className,
  brandClassName,
  contentClassName,
}: AppHeaderProps) {
  return (
    <header
      data-app-header
      className={cn('flex h-header shrink-0 border-b border-line bg-surface', className)}
    >
      {brand ? (
        <div
          data-app-header-brand
          className={cn(
            'flex h-full shrink-0 items-center gap-2 border-r border-line px-4',
            collapsed ? 'w-14 justify-center px-0' : 'w-[212px]',
            brandClassName,
          )}
        >
          <span
            className={cn(
              'flex size-7 shrink-0 items-center justify-center',
              brand.logoBackground === false ? '' : 'rounded-md bg-brand text-brand-fg',
            )}
          >
            {brand.logo}
          </span>
          {collapsed ? null : (
            <span className="min-w-0 flex-1 truncate text-16 font-semibold tracking-tight text-ink">
              {brand.title}
            </span>
          )}
        </div>
      ) : null}
      <div
        className={cn('flex h-full min-w-0 flex-1 items-center', contentClassName)}
        style={{
          paddingLeft: 'var(--header-padding, 16px)',
          paddingRight: 'var(--header-padding, 16px)',
        }}
      >
        {children}
      </div>
    </header>
  );
}
