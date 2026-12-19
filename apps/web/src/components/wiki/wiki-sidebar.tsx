'use client';

import { usePathname } from 'next/navigation';
import { Icon } from '@company-brain/design-system';

import { client, unwrap } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleWikiPages } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';
import { useMovePage } from '@/lib/wiki/use-move-page';

import { useCreatePage } from './wiki-home';
import { WikiTree } from './wiki-tree';

/** The page tree for the left panel: pages nest like folders, drag to reorder or nest. */
export function WikiSidebar() {
  const pathname = usePathname() ?? '';
  const pages = useData('wiki-pages', () => unwrap(client.GET('/api/v1/wiki/pages')), sampleWikiPages);
  const { create, busy } = useCreatePage();
  const move = useMovePage(pages.reload);
  const currentId = /^\/knowledge\/wiki\/([^/]+)/.exec(pathname)?.[1];

  useRealtimeEvent((e) => {
    if (e.type.startsWith('wiki.page')) void pages.reload();
  });

  return (
    <div className="mt-6">
      <div className="mb-1 flex items-center justify-between px-2.5">
        <p className="text-xs font-medium text-sidebar-muted">Pages</p>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => void create(undefined, true)}
            disabled={busy}
            aria-label="New draft"
            title="New draft: only you can see it until you publish it"
            className="flex size-6 items-center justify-center rounded text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="edit_note" size={16} />
          </button>
          <button
            type="button"
            onClick={() => void create()}
            disabled={busy}
            aria-label="New page"
            className="flex size-6 items-center justify-center rounded text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="add" size={16} />
          </button>
        </div>
      </div>
      {!pages.data?.length ? (
        <p className="px-2.5 text-xs text-sidebar-muted">{pages.data ? 'No pages yet.' : 'Loading…'}</p>
      ) : (
        <WikiTree
          pages={pages.data}
          currentId={currentId}
          onAddChild={(parentId) => void create(parentId)}
          onMove={(id, plan) => void move(id, plan)}
          label="Wiki pages"
        />
      )}
    </div>
  );
}
