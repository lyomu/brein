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

import { useCreatePage } from '@/components/wiki/wiki-home';
import { hasWords, searchType, useSearch } from '@/lib/search';

import { navItems } from './nav';

/**
 * The universal command centre (blueprint §7.5). Typing searches the workspace and "New page"
 * starts a wiki page; "Ask" opens Company AI with the question; the "Create" items other than a page toast until tasks exist.
 */
export function CommandCentre({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const search = useSearch(query, { limit: 8 });
  const newPage = useCreatePage();
  const q = query.trim();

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
        {hasWords(q) && (
          <>
            <CommandGroup heading={search.loading ? 'Searching…' : 'Results'}>
              {search.results.map((r) => {
                const kind = searchType(r.type);
                return (
                  // The query is in each value so the menu's own filter never hides a server result.
                  <CommandItem
                    key={`${r.type}-${r.id}`}
                    value={`result ${q} ${r.type} ${r.id}`}
                    onSelect={() => run(() => router.push(r.link))}
                  >
                    <Icon name={kind.icon} size={18} />
                    <span className="truncate">{r.title}</span>
                    {r.subtitle && <span className="truncate text-muted-foreground">{r.subtitle}</span>}
                    <CommandShortcut>{kind.label}</CommandShortcut>
                  </CommandItem>
                );
              })}
              <CommandItem
                value={`all results ${q}`}
                onSelect={() => run(() => router.push(`/search?q=${encodeURIComponent(q)}`))}
              >
                <Icon name="search" size={18} />
                <span className="truncate">See all results for “{q}”</span>
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
          </>
        )}
        <CommandGroup heading="Company AI">
          <CommandItem
            value={`ask ${query}`}
            onSelect={() => run(() => router.push(query.trim() ? `/ai?q=${encodeURIComponent(query.trim())}` : '/ai'))}
          >
            <Icon name="auto_awesome" size={18} />
            {query ? <span className="truncate">Ask: “{query}”</span> : 'Ask Company AI'}
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Create">
          <CommandItem onSelect={() => run(() => void newPage.create())}>
            <Icon name="note_add" size={18} />
            New page
          </CommandItem>
          {[
            { label: 'New task', icon: 'add_task' },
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
