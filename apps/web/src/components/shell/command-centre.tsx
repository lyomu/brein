'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
  Icon,
  toast,
} from '@company-brain/design-system';

import { navItems } from './nav';

/**
 * The universal command centre (blueprint §7.5). Placeholder actions for now:
 * "Ask" and "Create" toast instead of acting, until the API exists.
 */
export function CommandCentre({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  function run(action: () => void) {
    onOpenChange(false);
    setQuery('');
    action();
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search, create, or ask Company AI…" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>
        <CommandGroup heading="Company AI">
          <CommandItem
            value={`ask ${query}`}
            onSelect={() => run(() => toast.info('Company AI is not connected yet.'))}
          >
            <Icon name="auto_awesome" size={18} />
            {query ? <span className="truncate">Ask: “{query}”</span> : 'Ask Company AI'}
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Create">
          {[
            { label: 'New task', icon: 'add_task' },
            { label: 'New page', icon: 'note_add' },
            { label: 'New project', icon: 'create_new_folder' },
          ].map((c) => (
            <CommandItem key={c.label} onSelect={() => run(() => toast(`${c.label}: coming soon.`))}>
              <Icon name={c.icon} size={18} />
              {c.label}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Go to">
          {navItems.map((item) => (
            <CommandItem key={item.id} onSelect={() => run(() => router.push(item.href))}>
              <Icon name={item.icon} size={18} />
              {item.label}
            </CommandItem>
          ))}
          <CommandItem onSelect={() => run(() => router.push('/gallery'))}>
            <Icon name="palette" size={18} />
            Design gallery
            <CommandShortcut>dev</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
