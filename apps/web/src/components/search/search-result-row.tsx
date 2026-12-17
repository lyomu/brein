import Link from 'next/link';
import { Icon } from '@company-brain/design-system';

import type { SearchResult } from '@/lib/api';
import { searchType } from '@/lib/search';

/** One search result as a link: what it is, its name, and a line of context. */
export function SearchResultRow({ result }: { result: SearchResult }) {
  const kind = searchType(result.type);
  return (
    <Link
      href={result.link}
      className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
        <Icon name={kind.icon} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{result.title}</span>
        {result.subtitle && <span className="block truncate text-xs text-muted-foreground">{result.subtitle}</span>}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{kind.label}</span>
    </Link>
  );
}
