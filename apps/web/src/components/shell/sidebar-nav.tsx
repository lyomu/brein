'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { activeHref, navGroups } from './nav';

/** The nav list, shared by the desktop sidebar and the mobile sheet. */
export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname() ?? '/';
  const active = activeHref(pathname);

  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3">
      {navGroups.map((group, gi) => (
        <div key={gi} className={cn(gi > 0 && 'mt-3 border-t border-sidebar-border pt-3')}>
          {group.label && !collapsed && (
            <p className="mb-2 px-3 text-xs font-medium text-sidebar-muted">
              {group.label}
            </p>
          )}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const isActive = item.href === active;
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary',
                    isActive
                      ? 'bg-sidebar-accent text-sidebar-foreground-active'
                      : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground-active',
                    collapsed && 'justify-center px-0',
                  )}
                >
                  <Icon name={item.icon} size={20} filled={isActive} />
                  {/* Collapsed, the label stays in the DOM as the link's accessible name. */}
                  <span className={collapsed ? 'sr-only' : 'truncate'}>{item.label}</span>
                </Link>
              );
              return (
                <li key={item.id}>
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{link}</TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={cn('flex h-16 items-center gap-3 border-b border-sidebar-border px-4', collapsed && 'justify-center px-0')}>
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Icon name="neurology" size={18} />
      </div>
      {!collapsed && <span className="truncate font-display text-sm font-semibold text-sidebar-foreground-active">Company Brain</span>}
    </div>
  );
}
