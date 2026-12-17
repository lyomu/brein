'use client';

import { cn, Icon } from '@company-brain/design-system';

import { Brand, SidebarNav } from './sidebar-nav';

/** The original design: one labelled sidebar (md and up) that collapses to icons. */
export function ClassicSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        'hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-60',
      )}
    >
      <Brand collapsed={collapsed} />
      <SidebarNav collapsed={collapsed} />
      <div className="border-t border-sidebar-border px-2 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={cn(
            'flex h-9 w-full items-center gap-3 rounded-lg px-3 text-sm text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-primary',
            collapsed && 'justify-center px-0',
          )}
        >
          <Icon name={collapsed ? 'left_panel_open' : 'left_panel_close'} size={20} />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
