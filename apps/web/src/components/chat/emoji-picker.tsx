'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Icon, Input, Popover, PopoverContent, PopoverTrigger, cn } from '@company-brain/design-system';

import { ALL_EMOJI, EMOJI } from './emoji-data';

const RECENT_KEY = 'cb.chat.recent-emoji';

function recent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 16) : [];
  } catch {
    return [];
  }
}

function remember(emoji: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...recent().filter((e) => e !== emoji)].slice(0, 16)));
  } catch {
    // private browsing: nothing to keep
  }
}

/** A searchable emoji grid in a popover; recently used ones come first. */
export function EmojiPicker({ onPick, children, label = 'Add emoji', align = 'end' }: { onPick: (emoji: string) => void; children: ReactNode; label?: string; align?: 'start' | 'end' | 'center' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [used, setUsed] = useState<string[]>([]);

  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return null;
    return ALL_EMOJI.filter(([, words]) => words.split(' ').some((w) => w.startsWith(t)) || words.includes(t)).slice(0, 80);
  }, [q]);

  const pick = (emoji: string) => {
    remember(emoji);
    onPick(emoji);
    setOpen(false);
  };

  const cell = (emoji: string, words: string) => (
    <li key={emoji}>
      <button
        type="button"
        title={`:${words.split(' ')[0]}:`}
        aria-label={words.split(' ')[0]}
        onClick={() => pick(emoji)}
        className="flex size-8 items-center justify-center rounded-md text-xl hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
      >
        {emoji}
      </button>
    </li>
  );

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (v) { setUsed(recent()); setQ(''); } }}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-80 p-0" aria-label={label}>
        <div className="border-b border-border p-2">
          <label htmlFor="emoji-search" className="sr-only">Search emoji</label>
          <Input id="emoji-search" autoFocus placeholder="Search emoji" value={q} onChange={(e) => setQ(e.target.value)} className="h-8" />
        </div>
        <div className="max-h-72 overflow-y-auto p-2">
          {found ? (
            found.length === 0 ? <p className="p-4 text-center text-sm text-muted-foreground">No emoji found.</p> : <ul className="grid grid-cols-8 gap-0.5">{found.map(([e, w]) => cell(e, w))}</ul>
          ) : (
            <>
              {used.length > 0 && (
                <section aria-label="Recently used">
                  <h3 className="px-1 pb-1 text-xs font-medium text-muted-foreground">Recently used</h3>
                  <ul className="mb-2 grid grid-cols-8 gap-0.5">{used.map((e) => cell(e, ALL_EMOJI.find(([x]) => x === e)?.[1] ?? 'emoji'))}</ul>
                </section>
              )}
              {EMOJI.map((group) => (
                <section key={group.id} aria-label={group.label} id={`emoji-${group.id}`}>
                  <h3 className="sticky top-0 bg-popover px-1 py-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
                  <ul className="mb-2 grid grid-cols-8 gap-0.5">{group.items.map(([e, w]) => cell(e, w))}</ul>
                </section>
              ))}
            </>
          )}
        </div>
        {!found && (
          <nav aria-label="Emoji groups" className="flex justify-between border-t border-border px-2 py-1">
            {EMOJI.map((group) => (
              <button
                key={group.id}
                type="button"
                aria-label={group.label}
                title={group.label}
                className={cn('flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground')}
                onClick={() => document.getElementById(`emoji-${group.id}`)?.scrollIntoView?.({ block: 'start' })}
              >
                <Icon name={group.icon} size={16} />
              </button>
            ))}
          </nav>
        )}
      </PopoverContent>
    </Popover>
  );
}
