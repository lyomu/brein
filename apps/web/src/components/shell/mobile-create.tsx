'use client';

import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Icon } from '@company-brain/design-system';

import { useCreateItems } from './create';

/** The "+" menu on a phone, where the sidebar that holds it on larger screens is hidden. */
export function MobileCreate() {
  const items = useCreateItems();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Create">
          <Icon name="add" size={22} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {items.map((c) => (
          <DropdownMenuItem key={c.label} onSelect={c.run}>
            <Icon name={c.icon} size={18} />
            {c.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
