'use client';

import { cn, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { useCreate } from './create';
import { Brand, SidebarNav } from './sidebar-nav';
import { WorkspaceMenu } from './workspace-menu';

function HeaderButton({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * One labelled sidebar (md and up): the workspace menu, search and New on top, then every module
 * opening to its own pages. Collapses to icons, where each module shows its pages in a flyout.
 */
export function ClassicSidebar({ collapsed, onToggle, onOpenCommand }: { collapsed: boolean; onToggle: () => void; onOpenCommand: () => void }) {
  const create = useCreate();
  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        'hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      {collapsed ? (
        <Brand collapsed />
      ) : (
        <div className="flex h-14 items-center gap-1 px-3">
          <WorkspaceMenu />
          <HeaderButton label="Search (⌘K)" icon="search" onClick={onOpenCommand} />
          <HeaderButton label="New task" icon="edit_square" onClick={create.task} />
        </div>
      )}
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
