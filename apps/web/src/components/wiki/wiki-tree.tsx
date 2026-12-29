'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from '@/lib/nav';
import { Icon, cn } from '@company-brain/design-system';

import type { WikiPageNode } from '@/lib/api';
import { pageTitle } from '@/lib/wiki/api';
import { planMove, siblings, type DropZone, type MovePlan } from '@/lib/wiki/tree-move';

/** Pages as a collapsible tree. Pages under the current one open by default. */
export function WikiTree({
  pages,
  currentId,
  onAddChild,
  onMove,
  label = 'Pages',
}: {
  pages: WikiPageNode[];
  currentId?: string;
  onAddChild?: (parentId: string) => void;
  /** When given, rows can be dragged to reorder them or to drop one inside another. */
  onMove?: (id: string, plan: MovePlan) => void;
  label?: string;
}) {
  const children = useMemo(() => {
    const map = new Map<string | null, WikiPageNode[]>();
    for (const key of new Set(pages.map((p) => p.parentId ?? null))) map.set(key, siblings(pages, key));
    return map;
  }, [pages]);

  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; zone: DropZone } | null>(null);

  function zoneAt(e: React.DragEvent<HTMLElement>): DropZone {
    const box = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - box.top) / (box.height || 1);
    return y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside';
  }

  function drop(targetId: string, zone: DropZone) {
    const id = dragId;
    setDragId(null);
    setOver(null);
    if (!id || !onMove) return;
    const plan = planMove(pages, id, targetId, zone);
    if (!plan) return;
    if (plan.parentId) setOpen((prev) => new Set(prev).add(plan.parentId as string));
    onMove(id, plan);
  }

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

  // Navigating to a page opens the branch that leads to it, and keeps whatever else was open.
  useEffect(() => {
    if (!currentId) return;
    const byId = new Map(pages.map((p) => [p.id, p]));
    const ids: string[] = [];
    for (let at = byId.get(currentId)?.parentId; at; at = byId.get(at)?.parentId) ids.push(at);
    if (ids.length) setOpen((prev) => (ids.every((i) => prev.has(i)) ? prev : new Set([...prev, ...ids])));
  }, [currentId, pages]);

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
                draggable={!!onMove}
                onDragStart={(e) => {
                  setDragId(p.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', p.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOver(null);
                }}
                onDragOver={(e) => {
                  if (!dragId || !planMove(pages, dragId, p.id, zoneAt(e))) return;
                  e.preventDefault();
                  const zone = zoneAt(e);
                  if (over?.id !== p.id || over.zone !== zone) setOver({ id: p.id, zone });
                }}
                onDragLeave={() => setOver((o) => (o?.id === p.id ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(p.id, zoneAt(e));
                }}
                className={cn(
                  'group relative flex h-8 items-center gap-1 rounded-md pr-1 text-sm hover:bg-secondary',
                  p.id === currentId && 'bg-secondary font-semibold text-foreground',
                  dragId === p.id && 'opacity-50',
                  over?.id === p.id && over.zone === 'inside' && 'bg-primary/10 ring-1 ring-primary',
                  over?.id === p.id && over.zone === 'before' && 'before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded before:bg-primary',
                  over?.id === p.id && over.zone === 'after' && 'after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded after:bg-primary',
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
                  {p.draft && <span className="shrink-0 text-xs text-sidebar-muted">Draft</span>}
                </Link>
                {onAddChild && (
                  <button
                    type="button"
                    aria-label={`Add a page inside ${pageTitle(p.title)}`}
                    onClick={() => onAddChild(p.id)}
                    className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 touch:opacity-100 group-hover:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100"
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
