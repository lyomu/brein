'use client';

import Link from 'next/link';
import { cn, Icon } from '@company-brain/design-system';

/**
 * One row of the side panel. The icon stays quieter than its label and keeps its outline when
 * selected, so the row never shifts; the background alone marks where you are.
 */
export function PanelItem({ href, icon, label, active = false, indent = false, count, countLabel = 'waiting' }: {
  href: string;
  icon: string;
  label: string;
  active?: boolean;
  indent?: boolean;
  count?: number;
  countLabel?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex h-8 items-center gap-3 rounded-md px-2.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring',
          indent && 'pl-8',
          active ? 'bg-sidebar-accent text-sidebar-foreground-active' : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground-active',
        )}
      >
        <Icon name={icon} size={18} className="text-sidebar-muted" />
        <span className="flex-1 truncate">{label}</span>
        {count !== undefined && count > 0 && (
          <>
            <span aria-hidden="true" className="text-xs tabular-nums text-sidebar-muted">{count > 99 ? '99+' : count}</span>
            <span className="sr-only">, {count} {countLabel}</span>
          </>
        )}
      </Link>
    </li>
  );
}
