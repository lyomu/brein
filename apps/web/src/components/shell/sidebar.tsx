'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { ModulePanel } from './module-panel';
import { Rail } from './rail';

/**
 * Desktop navigation (md and up): the icon rail plus the contextual panel,
 * The rail sits on the frame; the panel and the page are surfaces raised off it.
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
  const pathname = usePathname() ?? '/';
  // Mail and chat bring their own list of folders and conversations, so the panel stays closed there
  // unless asked for, without changing the choice saved for the rest of the app.
  const ownNav = pathname === '/mail' || pathname.startsWith('/mail/') || pathname.startsWith('/communication');
  const [openHere, setOpenHere] = useState(false);
  const open = ownNav ? openHere : !collapsed;
  return (
    <aside aria-label="Sidebar" className="hidden h-full shrink-0 md:flex">
      <Rail panelOpen={open} onTogglePanel={ownNav ? () => setOpenHere((v) => !v) : onToggle} />
      {open && <ModulePanel onOpenCommand={onOpenCommand} />}
    </aside>
  );
}
