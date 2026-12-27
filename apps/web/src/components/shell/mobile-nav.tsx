'use client';

import { Sheet, SheetContent, SheetTitle } from '@company-brain/design-system';

import { Brand, SidebarNav } from './sidebar-nav';
import { WorkspaceMenu } from './workspace-menu';

/** Everything in the sidebar, in a sheet from the left: opened by More in the phone tab bar. */
export function MobileNav({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[85vw] max-w-80 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <Brand />
        <div className="flex px-3 pt-3">
          <WorkspaceMenu />
        </div>
        <SidebarNav onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
