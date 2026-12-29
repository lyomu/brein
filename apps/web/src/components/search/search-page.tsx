'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/lib/nav';
import { EmptyState, Icon, Input, Segmented } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import type { SearchType } from '@/lib/api';
import { SEARCH_TYPES, hasWords, useSearch } from '@/lib/search';

import { SearchResultRow } from './search-result-row';

type Filter = 'all' | SearchType;

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  ...SEARCH_TYPES.map((t) => ({ value: t.type as Filter, label: t.plural })),
];

/** Full workspace search: everything you're allowed to see, narrowed by kind. */
export function SearchPage() {
  const router = useRouter();
  const [query, setQuery] = useState(useSearchParams().get('q') ?? '');
  const [filter, setFilter] = useState<Filter>('all');
  const search = useSearch(query, { types: filter === 'all' ? undefined : [filter], limit: 50 });
  const q = query.trim();

  // Keep the address in step, so a search can be shared or reopened.
  useEffect(() => {
    const t = setTimeout(() => router.replace(q ? `/search?q=${encodeURIComponent(q)}` : '/search', { scroll: false }), 400);
    return () => clearTimeout(t);
  }, [q, router]);

  const count = search.results.length;

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Search" description="Pages, people, teams, departments and places you can see." />
      <div className="space-y-3">
        <div className="relative">
          <Icon
            name="search"
            size={18}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            autoFocus
            aria-label="Search your workspace"
            placeholder="Search your workspace"
            className="h-10 pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Segmented label="Show" value={filter} options={FILTERS} onChange={setFilter} />
      </div>

      <p className="sr-only" aria-live="polite">
        {hasWords(q) && !search.loading ? `${count} ${count === 1 ? 'result' : 'results'}` : ''}
      </p>

      {search.error && (
        <p role="alert" className="text-sm text-destructive">
          {search.error}
        </p>
      )}

      {!hasWords(q) ? (
        <EmptyState
          icon="search"
          title="Search your workspace"
          description="Find wiki pages by their words, people by name, job title, email or place, teams by name, and mail in the mailboxes you can open."
        />
      ) : !search.loading && count === 0 && !search.error ? (
        <EmptyState icon="search_off" title={`Nothing matches “${q}”`} description="Check the spelling, or try fewer words." />
      ) : (
        <ul aria-label="Search results" aria-busy={search.loading} className="space-y-0.5">
          {search.results.map((r) => (
            <li key={`${r.type}-${r.id}`}>
              <SearchResultRow result={r} />
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
