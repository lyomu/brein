import * as React from 'react';
import { Slot } from 'radix-ui';

import { cn } from '../lib/utils';

/** Tabs that are pages of their own: each one is a link with an address, so Back and sharing work. */
function TabNav({ label, className, children, ...props }: React.ComponentProps<'nav'> & { label: string }) {
  return (
    <nav aria-label={label} data-slot="tab-nav" className={cn('overflow-x-auto', className)} {...props}>
      <ul className="flex min-w-max border-b border-border">{children}</ul>
    </nav>
  );
}

/** One tab; pass the router's link as the child. */
function TabNavItem({ current, children }: { current: boolean; children: React.ReactElement }) {
  return (
    <li>
      <Slot.Root
        aria-current={current ? 'page' : undefined}
        className={cn(
          '-mb-px block whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          current ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-body',
        )}
      >
        {children}
      </Slot.Root>
    </li>
  );
}

export { TabNav, TabNavItem };
