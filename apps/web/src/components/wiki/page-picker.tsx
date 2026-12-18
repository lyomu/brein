'use client';

import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Icon,
} from '@company-brain/design-system';

import { client, unwrap } from '@/lib/api';
import { sampleWikiPages } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';
import { pageTitle } from '@/lib/wiki/api';

export type PickedPage = { id: string; title: string };

/**
 * Choose one of the wiki pages you can see. Used by "Move to" and by "Link to page". Pages in
 * `exclude` (for a move: the page itself and everything inside it) are left out.
 */
export function PagePicker({
  open,
  onOpenChange,
  onPick,
  title = 'Choose a page',
  exclude,
  allowTopLevel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (page: PickedPage | null) => void;
  title?: string;
  exclude?: ReadonlySet<string>;
  /** Offers "Top level" as a choice (picks null), for moving a page out to the top. */
  allowTopLevel?: boolean;
}) {
  // Load the pages only while the picker is open.
  const tree = useData(open ? 'wiki-pages' : null, () => unwrap(client.GET('/api/v1/wiki/pages')), sampleWikiPages);
  const pages = (tree.data ?? []).filter((p) => !exclude?.has(p.id));
  const byId = new Map((tree.data ?? []).map((p) => [p.id, p]));

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title={title} description="Search your wiki pages by title.">
      <CommandInput placeholder="Search pages…" />
      <CommandList>
        <CommandEmpty>No pages match.</CommandEmpty>
        {allowTopLevel && (
          <CommandItem
            value="top level wiki root"
            onSelect={() => {
              onPick(null);
              onOpenChange(false);
            }}
          >
            <Icon name="menu_book" size={18} className="text-muted-foreground" /> Top level of the wiki
          </CommandItem>
        )}
        {pages.map((p) => {
          const parent = p.parentId ? byId.get(p.parentId) : undefined;
          return (
            <CommandItem
              key={p.id}
              value={`${pageTitle(p.title)} ${parent ? pageTitle(parent.title) : ''} ${p.id}`}
              onSelect={() => {
                onPick({ id: p.id, title: p.title });
                onOpenChange(false);
              }}
            >
              <Icon name={p.visibility === 'private' ? 'lock' : 'description'} size={18} className="text-muted-foreground" />
              <span className="truncate">{pageTitle(p.title)}</span>
              {parent && <span className="ml-auto truncate text-xs text-muted-foreground">in {pageTitle(parent.title)}</span>}
            </CommandItem>
          );
        })}
      </CommandList>
    </CommandDialog>
  );
}
