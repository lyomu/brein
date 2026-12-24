'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, EmptyState, Heading, Icon, toast } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleWikiPages } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { pageTitle } from '@/lib/wiki/api';
import { IMPORT_ACCEPT, importAsPage } from '@/lib/wiki/import';
import { useMovePage } from '@/lib/wiki/use-move-page';

import { WikiTree } from './wiki-tree';

/** Creates a page (inside another, or at the top) and opens it. */
export function useCreatePage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function create(parentId?: string, draft = false) {
    setBusy(true);
    try {
      const page = await unwrap(client.POST('/api/v1/wiki/pages', { body: { parentId: parentId ?? null, title: '', draft } }));
      router.push(`/knowledge/wiki/${page.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { create, busy };
}

/** The wiki's front page: every page you can see, as a tree, and the trash. */
export function WikiHome() {
  const me = useMe();
  const isGuest = me.user.kind === 'guest';
  const pages = useData('wiki-pages', () => unwrap(client.GET('/api/v1/wiki/pages')), sampleWikiPages);
  const trash = useData('wiki-trash', () => unwrap(client.GET('/api/v1/wiki/trash')), []);
  const favourites = useData('wiki-favourites', () => unwrap(client.GET('/api/v1/wiki/favourites')), []);
  const { create, busy } = useCreatePage();
  const move = useMovePage(pages.reload);
  const [showTrash, setShowTrash] = useState(false);
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  useRealtimeEvent((e) => {
    if (e.type.startsWith('wiki.page')) {
      void pages.reload();
      void trash.reload();
      void favourites.reload();
    }
  });

  async function importFile(file: File) {
    setImporting(true);
    try {
      const made = await importAsPage(file, null);
      toast.success(`Imported “${pageTitle(made.title)}”.`);
      router.push(`/knowledge/wiki/${made.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setImporting(false);
    }
  }

  async function restore(id: string) {
    try {
      await unwrap(client.POST('/api/v1/wiki/pages/{id}/restore', { params: { path: { id } } }));
      toast.success('Page restored.');
      void pages.reload();
      void trash.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        title="Wiki"
        description="Your company's pages: policies, how-tos and team spaces. Everyone can edit together."
        actions={
          !isGuest && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => fileInput.current?.click()} loading={importing}>
                <Icon name="upload_file" size={18} /> Import
              </Button>
              <Button onClick={() => void create()} loading={busy}>
                <Icon name="add" size={18} /> New page
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept={IMPORT_ACCEPT}
                hidden
                aria-label="Choose a file to import"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void importFile(file);
                }}
              />
            </div>
          )
        }
      />
      {pages.error && (
        <p role="alert" className="text-sm text-destructive">
          {pages.error}
        </p>
      )}
      {pages.data && pages.data.length === 0 ? (
        <EmptyState
          icon="menu_book"
          title="No pages yet"
          description={isGuest ? 'Nothing has been shared with you yet.' : 'Start with a handbook, a team space or meeting notes.'}
          action={
            !isGuest && (
              <Button onClick={() => void create()} loading={busy}>
                New page
              </Button>
            )
          }
        />
      ) : (
        pages.data && (
          <>
            {(favourites.data?.length ?? 0) > 0 && (
              <section className="space-y-1">
                <Heading as="h2" size="card" className="text-muted-foreground">Favourites</Heading>
                <Card className="p-2">
                  <WikiTree pages={(favourites.data ?? []).map((f) => ({ ...f, parentId: null }))} label="Favourites" />
                </Card>
              </section>
            )}
            <Card className="p-2">
              <WikiTree pages={pages.data} onMove={isGuest ? undefined : (id, plan) => void move(id, plan)} onAddChild={isGuest ? undefined : (id) => void create(id)} />
            </Card>
          </>
        )
      )}

      {(trash.data?.length ?? 0) > 0 && (
        <section className="space-y-2">
          <button
            type="button"
            aria-expanded={showTrash}
            onClick={() => setShowTrash((v) => !v)}
            className="flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <Icon name={showTrash ? 'expand_more' : 'chevron_right'} size={16} />
            Trash ({trash.data?.length})
          </button>
          {showTrash && (
            <ul aria-label="Deleted pages" className="space-y-1">
              {trash.data?.map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
                  <Icon name="delete" size={16} className="text-muted-foreground" />
                  <span className="flex-1 truncate text-body">{pageTitle(p.title)}</span>
                  <Button variant="ghost" size="sm" onClick={() => void restore(p.id)}>
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </PageContainer>
  );
}
