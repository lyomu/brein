'use client';

import { useState } from 'react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Icon,
  Sheet,
  SheetContent,
  SheetTitle,
  toast,
} from '@company-brain/design-system';

import { useMe } from '@/lib/session';
import { switchWorkspace } from '@/lib/workspaces';

import { AccountMenu } from './account-menu';
import { Brand, SidebarNav } from './sidebar-nav';
import { ThemeToggle } from './theme-toggle';

/** The original top bar: organisation switcher, search, theme, notifications and account. */
export function ClassicTopBar({ onOpenCommand }: { onOpenCommand: () => void }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const me = useMe();
  const org = me.tenant;

  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-background px-4 md:px-6">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}>
        <Icon name="menu" size={22} />
      </Button>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-64 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Brand />
          <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
        </SheetContent>
      </Sheet>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="md" className="gap-2 px-3" aria-label={`Organisation: ${org.name}`}>
            <span className="flex size-5 items-center justify-center rounded bg-primary-subtle text-2xs font-semibold text-primary-subtle-foreground">
              {org.name[0]}
            </span>
            <span className="hidden max-w-40 truncate sm:inline">{org.name}</span>
            <Icon name="unfold_more" size={16} className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {me.workspaces.map((o) => (
            <DropdownMenuItem key={o.slug} onSelect={() => !o.current && void switchWorkspace(o.slug, o.name)}>
              <span className="flex size-6 items-center justify-center rounded bg-secondary text-xs font-semibold">{o.name[0]}</span>
              <span className="flex-1">
                <span className="block font-medium">{o.name}</span>
                <span className="block text-xs text-muted-foreground">{o.kind === 'guest' ? 'Guest' : 'Member'}</span>
              </span>
              {o.current && <Icon name="check" size={16} label="Current workspace" className="!text-primary" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        type="button"
        onClick={onOpenCommand}
        className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-input hover:text-body focus-visible:ring-2 focus-visible:ring-ring md:max-w-md"
      >
        <Icon name="search" size={18} />
        <span className="flex-1 truncate text-left">Search or ask Company AI…</span>
        <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 font-sans text-xs sm:inline">⌘K</kbd>
      </button>

      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        <Button variant="ghost" size="icon" aria-label="Notifications" onClick={() => toast('No new notifications.')}>
          <Icon name="notifications" size={20} />
        </Button>
        <div className="ml-1">
          <AccountMenu side="bottom" />
        </div>
      </div>
    </header>
  );
}
