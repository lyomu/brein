'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Icon, cn } from '@company-brain/design-system';

import type { WikiPageNode } from '@/lib/api';
import { pageTitle } from '@/lib/wiki/api';

/** Pages as a collapsible tree. Pages under the current one open by default. */
export function WikiTree({
  pages,
  currentId,
  onAddChild,
  label = 'Pages',
}: {
  pages: WikiPageNode[];
  currentId?: string;
  onAddChild?: (parentId: string) => void;
  label?: string;
}) {
  const children = useMemo(() => {
    const map = new Map<string | null, WikiPageNode[]>();
    for (const p of pages) {
      const key = p.parentId ?? null;
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    return map;
  }, [pages]);

  // Open the branch that leads to the current page.
  const [open, setOpen] = useState<Set<string>>(() => {
    const byId = new Map(pages.map((p) => [p.id, p]));
    const ids = new Set<string>();
    let at = currentId ? byId.get(currentId) : undefined;
    while (at) {
      ids.add(at.id);
      at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    return ids;
  });

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  function render(parent: string | null, depth: number): React.ReactNode {
    const list = children.get(parent);
    if (!list?.length) return null;
    return (
      <ul role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? label : undefined} className="space-y-px">
        {list.map((p) => {
          const kids = children.get(p.id)?.length ?? 0;
          const expanded = open.has(p.id);
          return (
            <li key={p.id} role="treeitem" aria-expanded={kids ? expanded : undefined} aria-selected={p.id === currentId}>
              <div
                className={cn(
                  'group flex h-8 items-center gap-1 rounded-md pr-1 text-sm hover:bg-secondary',
                  p.id === currentId && 'bg-secondary font-semibold text-foreground',
                )}
                style={{ paddingLeft: 4 + depth * 14 }}
              >
                <button
                  type="button"
                  aria-label={expanded ? `Collapse ${pageTitle(p.title)}` : `Expand ${pageTitle(p.title)}`}
                  onClick={() => toggle(p.id)}
                  className={cn('flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground', !kids && 'invisible')}
                  tabIndex={kids ? 0 : -1}
                >
                  <Icon name={expanded ? 'expand_more' : 'chevron_right'} size={16} />
                </button>
                <Link href={`/knowledge/wiki/${p.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-body hover:text-foreground">
                  <Icon name={p.visibility === 'private' ? 'lock' : 'description'} size={16} className="shrink-0 text-muted-foreground" />
                  <span className={cn('truncate', !p.title.trim() && 'text-muted-foreground')}>{pageTitle(p.title)}</span>
                </Link>
                {onAddChild && (
                  <button
                    type="button"
                    aria-label={`Add a page inside ${pageTitle(p.title)}`}
                    onClick={() => onAddChild(p.id)}
                    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100"
                  >
                    <Icon name="add" size={16} />
                  </button>
                )}
              </div>
              {expanded && render(p.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  return <nav aria-label={label}>{render(null, 0)}</nav>;
}
