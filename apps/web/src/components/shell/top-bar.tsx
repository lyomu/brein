'use client';

import { useState } from 'react';
import { Button, Icon, Sheet, SheetContent, SheetTitle, toast } from '@company-brain/design-system';

import { AccountMenu } from './account-menu';
import { Brand, SidebarNav } from './sidebar-nav';
import { WorkspaceMenu } from './workspace-menu';

/**
 * Slim bar above the content, on the same surface as the sidebar. The
 * workspace menu and account menu live in the sidebar on desktop; on small
 * screens they appear here.
 */
export function TopBar({ onOpenCommand }: { onOpenCommand: () => void }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-4 md:px-6">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}>
        <Icon name="menu" size={22} />
      </Button>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-72 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand />
          <div className="flex px-3 pt-3">
            <WorkspaceMenu />
          </div>
          <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Command centre trigger, styled as a search field */}
      <button
        type="button"
        onClick={onOpenCommand}
        className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-input hover:text-body focus-visible:ring-2 focus-visible:ring-ring md:mx-auto md:max-w-xl"
      >
        <Icon name="search" size={18} />
        <span className="flex-1 truncate text-left">Search or ask Company AI…</span>
        <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 font-sans text-xs sm:inline">⌘K</kbd>
      </button>

      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="Notifications" onClick={() => toast('No new notifications.')}>
          <Icon name="notifications" size={20} />
        </Button>
        <div className="md:hidden">
          <AccountMenu side="bottom" />
        </div>
      </div>
    </header>
  );
}
