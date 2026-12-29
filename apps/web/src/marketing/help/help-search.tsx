'use client';

import { useId, useMemo, useState } from 'react';

import { Icon } from '@company-brain/design-system';

import { type SearchEntry, searchGuides } from '@/help/search';
import Link from '@/lib/nav';

/** The help centre's search box. Results show as you type; nothing leaves the browser. */
export function HelpSearch({ entries }: { entries: SearchEntry[] }) {
  const [query, setQuery] = useState('');
  const id = useId();
  const results = useMemo(() => searchGuides(query, entries), [query, entries]);
  const typed = query.trim().length > 0;

  return (
    <div className="w-full max-w-2xl">
      <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
        <label htmlFor={`${id}-q`} className="sr-only">
          Search the help centre
        </label>
        <Icon name="search" size={22} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground" />
        <input
          id={`${id}-q`}
          type="search"
          autoComplete="off"
          placeholder="Search, for example “email” or “invite”"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-describedby={`${id}-count`}
          className="h-14 w-full rounded-lg border border-border bg-card pr-4 pl-12 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />
      </form>
      <p id={`${id}-count`} role="status" className="sr-only">
        {typed ? (results.length === 0 ? 'No guides found.' : `${results.length} ${results.length === 1 ? 'guide' : 'guides'} found.`) : ''}
      </p>
      {typed && (
        <div className="mt-3 rounded-lg border border-border bg-card">
          {results.length === 0 ? (
            <p className="px-4 py-4 text-sm text-body">No guide matches yet. Try another word, or write to us using the contact card below.</p>
          ) : (
            <ul aria-label="Search results" className="divide-y divide-border">
              {results.map((r) => (
                <li key={r.slug}>
                  <Link href={`/help/${r.slug}`} className="flex flex-col gap-1 px-4 py-3 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    <span className="font-medium text-foreground">{r.title}</span>
                    <span className="text-sm text-body">{r.summary}</span>
                    <span className="site-label text-muted-foreground">{r.category}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
