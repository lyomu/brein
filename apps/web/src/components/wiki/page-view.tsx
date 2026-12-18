'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Editor } from '@tiptap/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Icon,
  avatarColourIndex,
  cn,
  toast,
} from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { client, errorMessage, unwrap, type WikiPage } from '@/lib/api';
import { PREVIEW } from '@/lib/host';
import { useRealtimeSocket } from '@/lib/realtime';
import { sampleWikiPages } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { atLeast, livePageApi, pageTitle } from '@/lib/wiki/api';
import { LivePage, type SaveStatus, type Viewer } from '@/lib/wiki/live-page';

import { CommentsPanel } from './comments-panel';
import { HistorySheet } from './history-sheet';
import { PageEditor } from './page-editor';
import { PagePicker, type PickedPage } from './page-picker';
import { ShareDialog } from './share-dialog';
import { useCreatePage } from './wiki-home';
import { WikiTree } from './wiki-tree';

/** One wiki page, open for everyone with access to edit together. */
export function PageView({ pageId }: { pageId: string }) {
  const [page, setPage] = useState<WikiPage | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const load = useCallback(async () => {
    if (PREVIEW) {
      setPage(previewPage(pageId));
      return;
    }
    try {
      setPage(await unwrap(client.GET('/api/v1/wiki/pages/{id}', { params: { path: { id: pageId } } })));
      setError(null);
    } catch (e) {
      setError({ status: (e as { status?: number }).status ?? 0, message: errorMessage(e) });
    }
  }, [pageId]);

  useEffect(() => {
    setPage(null);
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="p-8">
        <EmptyState
          icon={error.status === 404 ? 'lock' : 'error'}
          title={error.status === 404 ? "This page isn't available" : "This page didn't load"}
          description={
            error.status === 404 ? "It may have been deleted, or it hasn't been shared with you." : error.message
          }
          action={
            <Button variant="secondary" asChild>
              <Link href="/knowledge/wiki">Back to the wiki</Link>
            </Button>
          }
        />
      </div>
    );
  }
  if (!page) return <p className="p-8 text-sm text-muted-foreground">Opening page…</p>;
  // A fresh live session per page and access level, so nothing leaks between them.
  return <OpenPage key={`${page.id}:${page.access}:${page.archived}`} page={page} reload={load} />;
}

function OpenPage({ page, reload }: { page: WikiPage; reload: () => Promise<void> }) {
  const me = useMe();
  const router = useRouter();
  const socket = useRealtimeSocket();
  const canEdit = atLeast(page.access, 'editor') && !page.archived;
  const canComment = atLeast(page.access, 'commenter');
  const color = `var(--avatar-${avatarColourIndex(me.user.name)})`;
  // The live session lives exactly as long as this effect (React may mount twice in development).
  const opened = useRef(page);
  const [live, setLive] = useState<LivePage | null>(null);
  useEffect(() => {
    const p = opened.current;
    const session = new LivePage(
      { state: p.state, stateSeq: p.stateSeq, updates: p.updates },
      PREVIEW ? previewApi() : livePageApi(p.id),
      canEdit,
    );
    setLive(session);
    return () => session.destroy();
  }, [canEdit]);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [viewers, setViewers] = useState<Viewer[]>([]);
  const [title, setTitle] = useState(page.title);
  const [panel, setPanel] = useState<'comments' | 'history' | null>(null);
  const [sharing, setSharing] = useState(false);
  const [commentsVersion, setCommentsVersion] = useState(0);
  const editorRef = useRef<Editor | null>(null);
  const [picker, setPicker] = useState<{ resolve: (page: PickedPage | null) => void } | null>(null);
  const tree = useData('wiki-pages', () => unwrap(client.GET('/api/v1/wiki/pages')), sampleWikiPages);
  const { create } = useCreatePage();

  const reloadTree = tree.reload;
  const onPageEvent = useRef<(type: string) => void>(() => {});
  onPageEvent.current = (type) => {
    if (type === 'wiki.page_changed') {
      void reload();
      void reloadTree();
    }
    if (type === 'wiki.comments_changed') setCommentsVersion((v) => v + 1);
  };
  useEffect(() => {
    if (!live) return;
    live.onStatus = setStatus;
    live.onViewers = setViewers;
    live.onPageEvent = (type) => onPageEvent.current(type);
  }, [live]);

  useEffect(() => {
    if (socket && live) live.connect(socket, { name: me.user.name, color });
  }, [socket, live, me.user.name, color]);

  // Someone else renamed the page: follow, unless you're typing in the title.
  const titleFocused = useRef(false);
  useEffect(() => {
    if (!titleFocused.current) setTitle(page.title);
  }, [page.title]);

  // Save the title a moment after typing stops.
  useEffect(() => {
    if (!canEdit || title === page.title || PREVIEW) return;
    const t = setTimeout(async () => {
      try {
        await unwrap(client.PUT('/api/v1/wiki/pages/{id}/title', { params: { path: { id: page.id } }, body: { title } }));
        void reloadTree();
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }, 500);
    return () => clearTimeout(t);
  }, [title, page.title, page.id, canEdit, reloadTree]);

  // What the "/" menu and selection toolbar can ask of the page around the editor.
  const editorActions = useMemo(
    () => ({
      createSubpage: async (): Promise<PickedPage | null> => {
        if (PREVIEW) return { id: 'preview-new', title: '' };
        try {
          const made = await unwrap(client.POST('/api/v1/wiki/pages', { body: { parentId: page.id, title: '' } }));
          void reloadTree();
          return { id: made.id, title: made.title };
        } catch (e) {
          toast.error(errorMessage(e));
          return null;
        }
      },
      pickPage: () => new Promise<PickedPage | null>((resolve) => setPicker({ resolve })),
      comment: () => setPanel('comments'),
    }),
    [page.id, reloadTree],
  );

  const others = viewers.filter((v) => v.membershipId !== me.user.membershipId);

  async function remove() {
    try {
      await unwrap(client.DELETE('/api/v1/wiki/pages/{id}', { params: { path: { id: page.id } } }));
      toast.success('Moved to the trash.', { description: 'You can restore it from the wiki home.' });
      router.push(page.parentId ? `/knowledge/wiki/${page.parentId}` : '/knowledge/wiki');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function restore() {
    try {
      await unwrap(client.POST('/api/v1/wiki/pages/{id}/restore', { params: { path: { id: page.id } } }));
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const quote = () => {
    const e = editorRef.current;
    if (!e) return '';
    const { from, to } = e.state.selection;
    return e.state.doc.textBetween(from, to, ' ').trim().slice(0, 500);
  };

  return (
    <div className="flex min-h-full">
      <aside aria-label="Wiki pages" className="hidden w-60 shrink-0 border-r border-border p-2 xl:block">
        <Link href="/knowledge/wiki" className="mb-1 flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <Icon name="menu_book" size={16} /> Wiki
        </Link>
        {tree.data && (
          <WikiTree pages={tree.data} currentId={page.id} onAddChild={me.user.kind === 'guest' ? undefined : (id) => void create(id)} />
        )}
      </aside>

      <article className="mx-auto w-full max-w-3xl min-w-0 flex-1 space-y-4 p-4 md:p-8">
        <header className="space-y-3">
          <div className="flex items-center gap-2">
            <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
              <ol className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                <li>
                  <Link href="/knowledge/wiki" className="hover:text-foreground">
                    Wiki
                  </Link>
                </li>
                {page.path.map((c) => (
                  <li key={c.id} className="flex items-center gap-1 truncate">
                    <Icon name="chevron_right" size={14} />
                    <Link href={`/knowledge/wiki/${c.id}`} className="truncate hover:text-foreground">
                      {pageTitle(c.title)}
                    </Link>
                  </li>
                ))}
              </ol>
            </nav>
            <SaveState status={status} canEdit={canEdit} />
            {others.length > 0 && (
              <div className="flex -space-x-1.5" aria-label={`Also here: ${others.map((v) => v.name).join(', ')}`} role="img">
                {others.slice(0, 5).map((v) => (
                  <PersonAvatar key={v.membershipId} membershipId={v.membershipId} name={v.name} size="sm" />
                ))}
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={() => setSharing(true)}>
              <Icon name={page.workspaceAccess === 'none' ? 'lock' : 'group'} size={16} /> Share
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Comments"
              aria-pressed={panel === 'comments'}
              onClick={() => setPanel(panel === 'comments' ? null : 'comments')}
            >
              <Icon name="chat_bubble" size={18} />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="More page actions">
                  <Icon name="more_horiz" size={18} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setPanel('history')}>
                  <Icon name="history" size={16} /> Version history
                </DropdownMenuItem>
                {canEdit && (
                  <DropdownMenuItem onSelect={() => void create(page.id)}>
                    <Icon name="note_add" size={16} /> Add a page inside
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <DropdownMenuItem onSelect={() => void remove()} className="text-destructive">
                    <Icon name="delete" size={16} /> Move to trash
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {page.archived && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-border bg-warning-subtle px-3 py-2 text-sm text-foreground">
              <Icon name="delete" size={16} /> This page is in the trash.
              {atLeast(page.access, 'editor') && (
                <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void restore()}>
                  Restore
                </Button>
              )}
            </div>
          )}

          <input
            aria-label="Page title"
            value={title}
            readOnly={!canEdit}
            placeholder="Untitled"
            maxLength={300}
            onFocus={() => (titleFocused.current = true)}
            onBlur={() => (titleFocused.current = false)}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                editorRef.current?.commands.focus('start');
              }
            }}
            className="w-full bg-transparent text-page-title font-bold text-foreground outline-none placeholder:text-muted-foreground/50"
          />
          <p className="text-xs text-muted-foreground">
            {page.updatedBy ? `Edited by ${page.updatedBy}` : `Created by ${page.createdBy}`} ·{' '}
            {new Date(page.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
            {!canEdit && !page.archived && ` · You can ${canComment ? 'comment' : 'view'}`}
          </p>
        </header>

        {live && (
          <PageEditor
            live={live}
            me={{ name: me.user.name, color }}
            canComment={canComment && !page.archived}
            actions={editorActions}
            onReady={(e) => (editorRef.current = e)}
          />
        )}

        {page.children.length > 0 && (
          <section aria-label="Pages inside" className="space-y-1 border-t border-border pt-4">
            <h2 className="text-xs font-semibold text-muted-foreground">Pages inside</h2>
            <ul className="grid gap-1 sm:grid-cols-2">
              {page.children.map((c) => (
                <li key={c.id}>
                  <Link href={`/knowledge/wiki/${c.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-body hover:bg-secondary hover:text-foreground">
                    <Icon name={c.visibility === 'private' ? 'lock' : 'description'} size={16} className="text-muted-foreground" />
                    <span className="truncate">{pageTitle(c.title)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>

      <CommentsPanel
        open={panel === 'comments'}
        onClose={() => setPanel(null)}
        pageId={page.id}
        canComment={canComment && !page.archived}
        isOwner={page.access === 'owner'}
        version={commentsVersion}
        quote={quote}
      />
      <HistorySheet
        open={panel === 'history'}
        onClose={() => setPanel(null)}
        pageId={page.id}
        canEdit={canEdit}
        onRestore={(content) => {
          const e = editorRef.current;
          if (!e) return;
          // Replacing the content is itself an edit, so everyone sees it and it can be undone.
          e.commands.setContent(content);
          void live?.saveSnapshot();
          toast.success('Version restored.', { description: 'Undo with Ctrl+Z if you change your mind.' });
          setPanel(null);
        }}
      />
      <PagePicker
        open={picker !== null}
        title="Link to a page"
        exclude={new Set([page.id])}
        onOpenChange={(open) => {
          if (!open) {
            picker?.resolve(null);
            setPicker(null);
          }
        }}
        onPick={(p) => picker?.resolve(p)}
      />
      <ShareDialog open={sharing} onOpenChange={setSharing} pageId={page.id} onSaved={() => void reload()} />
    </div>
  );
}

function SaveState({ status, canEdit }: { status: SaveStatus; canEdit: boolean }) {
  if (!canEdit) return null;
  const text = { saved: 'Saved', saving: 'Saving…', offline: 'Offline, retrying…' }[status];
  return (
    <span role="status" className={cn('shrink-0 text-xs', status === 'offline' ? 'text-warning' : 'text-muted-foreground')}>
      {text}
    </span>
  );
}

/* Preview mode: a local-only page over the sample tree. */
function previewApi() {
  let seq = 0;
  return {
    load: async () => ({ state: null, stateSeq: 0, updates: [] }),
    append: async () => ++seq,
    since: async () => [],
    snapshot: async () => {},
    token: async () => Promise.reject(new Error('preview')),
  };
}

function previewPage(id: string): WikiPage {
  const node = sampleWikiPages.find((p) => p.id === id) ?? sampleWikiPages[0]!;
  return {
    id: node.id,
    title: node.title,
    parentId: node.parentId ?? null,
    path: [],
    access: 'owner',
    workspaceAccess: node.visibility === 'private' ? 'none' : 'editor',
    state: null,
    stateSeq: 0,
    updates: [],
    children: sampleWikiPages.filter((p) => p.parentId === node.id),
    createdBy: 'Amara Okafor',
    createdAt: node.updatedAt,
    updatedBy: null,
    updatedAt: node.updatedAt,
    archived: false,
    locked: false,
    lockedBy: null,
    favourite: false,
    notifyMode: 'comments',
  };
}
