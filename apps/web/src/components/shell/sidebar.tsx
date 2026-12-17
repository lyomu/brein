'use client';

import { ModulePanel } from './module-panel';
import { Rail } from './rail';

/**
 * Desktop navigation (md and up): the icon rail plus the contextual panel,
 * both on the page's own background so the shell reads as one surface.
 * On small screens the nav opens in a sheet from the top bar.
 */
export function Sidebar({
  collapsed,
  onToggle,
  onOpenCommand,
}: {
  /** Panel hidden, rail only. */
  collapsed: boolean;
  onToggle: () => void;
  onOpenCommand: () => void;
}) {
  return (
    <aside aria-label="Sidebar" className="hidden h-full shrink-0 md:flex">
      <Rail panelOpen={!collapsed} onTogglePanel={onToggle} />
      {!collapsed && <ModulePanel onOpenCommand={onOpenCommand} />}
    </aside>
  );
}
