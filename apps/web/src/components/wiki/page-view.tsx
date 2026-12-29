'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link, { useRouter } from '@/lib/nav';
import type { Editor } from '@tiptap/react';
import { avatarColourIndex, Button, cn, EmptyState, Heading, Icon, Sheet, SheetBody, SheetContent, SheetTitle, toast } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { client, errorMessage, unwrap, type WikiPage } from '@/lib/api';
import { PREVIEW } from '@/lib/host';
import { useRealtimeSocket } from '@/lib/realtime';
import { sampleWikiPages } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { cachePage, isAvailableOffline, offlineScope, pendingStore, readCachedPage, setAvailableOffline } from '@/lib/wiki/offline';
import { markdownToContent, SKILLS, type WikiAiSkill, type WikiAiTask } from '@/lib/wiki/ai';
import { applySuggestion, listReactions, listSuggestions, type Reaction, type Suggestion } from '@/lib/wiki/social';
import { atLeast, livePageApi, pageTitle } from '@/lib/wiki/api';
import { useAppearance } from '@/lib/wiki/appearance';
import { exportPage, pageMarkdown } from '@/lib/wiki/export';
import { importAsPage } from '@/lib/wiki/import';
import { LivePage, type SaveStatus, type Viewer } from '@/lib/wiki/live-page';

import { AnalyticsSheet } from './analytics-sheet';
import { CommentsPanel } from './comments-panel';
import { HistorySheet } from './history-sheet';
import { PageEditor } from './page-editor';
import { AiCard } from './ai-card';
import { PageProjects } from './page-projects';
import { ReactionBar } from './reactions';
import { SuggestCard } from './suggestions';
import { PageMenu } from './page-menu';
import { PagePicker, type PickedPage } from './page-picker';
import { ProjectPicker, type PickedProject } from './project-picker';
import { ShareDialog } from './share-dialog';
import { useCreatePage } from './wiki-home';
import { WikiTree } from './wiki-tree';

/** One wiki page, open for everyone with access to edit together. */
export function PageView({ pageId }: { pageId: string }) {
  const me = useMe();
  const scope = offlineScope(me.user.membershipId);
  const [page, setPage] = useState<WikiPage | null>(null);
  /** When set, the page came from this device's saved copy because the server couldn't be reached. */
  const [savedCopy, setSavedCopy] = useState<number | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const load = useCallback(async () => {
    if (PREVIEW) {
      setPage(previewPage(pageId));
      return;
    }
    try {
      const fresh = await unwrap(client.GET('/api/v1/wiki/pages/{id}', { params: { path: { id: pageId } } }));
      setPage(fresh);
      setSavedCopy(null);
      setError(null);
      if (isAvailableOffline(scope, pageId)) void cachePage(scope, fresh);
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      // No connection: reopen the copy kept on this device, if the person chose to keep this page.
      const kept = status === 0 && isAvailableOffline(scope, pageId) ? await readCachedPage(scope, pageId) : null;
      if (kept) {
        setPage(kept.page);
        setSavedCopy(kept.savedAt);
        setError(null);
      } else {
        setError({ status, message: errorMessage(e) });
      }
    }
  }, [pageId, scope]);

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
  // A fresh live session per page, access level and lock state, so nothing leaks between them.
  return <OpenPage key={`${page.id}:${page.access}:${page.archived}:${page.locked}`} page={page} reload={load} savedCopy={savedCopy} scope={scope} />;
}

/** "Edited just now", "Edited 5 min ago", "Edited today at 11:53", or the date. */
export function editedLabel(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'Edited just now';
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (at.toDateString() === now.toDateString()) return `Edited today at ${time}`;
  return `Edited ${at.toLocaleDateString(undefined, { dateStyle: 'medium' })}`;
}

function OpenPage({ page, reload, savedCopy, scope }: { page: WikiPage; reload: () => Promise<void>; savedCopy: number | null; scope: string }) {
  const me = useMe();
  const [offlineOn, setOfflineOn] = useState(() => isAvailableOffline(scope, page.id));
  const [treeOpen, setTreeOpen] = useState(false);
  const router = useRouter();
  const socket = useRealtimeSocket();
  const isMember = me.user.kind !== 'guest';
  const editable = atLeast(page.access, 'editor') && !page.archived;
  const canEdit = editable && !page.locked;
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
      PREVIEW ? {} : { store: pendingStore(scope, p.id) },
    );
    // Edits saved on this device that never reached the server are sent now.
    void session.restorePending().then((found) => found && toast.message('Sending changes you made while offline…'));
    setLive(session);
    return () => session.destroy();
  }, [canEdit, scope]);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [viewers, setViewers] = useState<Viewer[]>([]);
  const [title, setTitle] = useState(page.title);
  const [panel, setPanel] = useState<'comments' | 'history' | 'analytics' | null>(null);
  const [sharing, setSharing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [commentsVersion, setCommentsVersion] = useState(0);
  const [appearance, setAppearance] = useAppearance();
  const editorRef = useRef<Editor | null>(null);
  // A page an approved AI action created (AA-1) carries its text as Markdown until someone who can edit opens it.
  const seeded = useRef(false);
  const [picker, setPicker] = useState<{ resolve: (page: PickedPage | null) => void } | null>(null);
  const [projectPicker, setProjectPicker] = useState<{ resolve: (project: PickedProject | null) => void } | null>(null);
  const tree = useData('wiki-pages', () => unwrap(client.GET('/api/v1/wiki/pages')), sampleWikiPages);
  const wikiFeatures = useData('wiki-features', () => unwrap(client.GET('/api/v1/wiki/features')), { aiBlock: false });
  const favourites = useData('wiki-favourites', () => unwrap(client.GET('/api/v1/wiki/favourites')), []);
  const { create } = useCreatePage();

  const reloadTree = tree.reload;
  const onPageEvent = useRef<(type: string) => void>(() => {});
  onPageEvent.current = (type) => {
    if (type === 'wiki.page_changed') {
      void reload();
      void reloadTree();
    }
    if (type === 'wiki.comments_changed') setCommentsVersion((v) => v + 1);
    if (type === 'wiki.reactions_changed') setSocialVersion((v) => v + 1);
    if (type === 'wiki.suggestions_changed') setSocialVersion((v) => v + 1);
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

  // Count this visit once per time the page is opened.
  useEffect(() => {
    if (!PREVIEW) void client.POST('/api/v1/wiki/pages/{id}/view', { params: { path: { id: page.id } } });
  }, [page.id]);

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

  const others = viewers.filter((v) => v.membershipId !== me.user.membershipId);

  /** Runs an API call for a page action, showing why it failed. */
  const attempt = useCallback(async (fn: () => Promise<unknown>, done?: () => void) => {
    try {
      await fn();
      done?.();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, []);

  const path = { params: { path: { id: page.id } } };
  const remove = () =>
    attempt(
      () => unwrap(client.DELETE('/api/v1/wiki/pages/{id}', path)),
      () => {
        toast.success('Moved to the trash.', { description: 'You can restore it from the wiki home.' });
        router.push(page.parentId ? `/knowledge/wiki/${page.parentId}` : '/knowledge/wiki');
      },
    );
  const restore = () => attempt(() => unwrap(client.POST('/api/v1/wiki/pages/{id}/restore', path)), () => void reload());
  const setLocked = (locked: boolean) =>
    attempt(
      () => unwrap(locked ? client.PUT('/api/v1/wiki/pages/{id}/lock', path) : client.DELETE('/api/v1/wiki/pages/{id}/lock', path)),
      () => {
        toast.success(locked ? 'Page locked.' : 'Page unlocked.');
        void reload();
      },
    );
  const setDraft = (draft: boolean) =>
    attempt(
      () => unwrap(client.POST(draft ? '/api/v1/wiki/pages/{id}/unpublish' : '/api/v1/wiki/pages/{id}/publish', path)),
      () => {
        toast.success(draft ? 'Moved back to drafts. Only you can see it.' : 'Published. People it is shared with can now see it.');
        void reload();
        void reloadTree();
      },
    );
  const toggleFavourite = () =>
    attempt(
      () => unwrap(page.favourite ? client.DELETE('/api/v1/wiki/pages/{id}/favourite', path) : client.PUT('/api/v1/wiki/pages/{id}/favourite', path)),
      () => {
        void reload();
        void favourites.reload();
      },
    );
  const copy = (text: string, done: string) =>
    attempt(
      () => navigator.clipboard.writeText(text),
      () => toast.success(done),
    );

  // Everything inside this page, so "Move to" can't put a page inside itself.
  const descendants = useMemo(() => {
    const ids = new Set([page.id]);
    const all = tree.data ?? [];
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of all) {
        if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) {
          ids.add(p.id);
          grew = true;
        }
      }
    }
    return ids;
  }, [tree.data, page.id]);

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
      pickProject: () => new Promise<PickedProject | null>((resolve) => setProjectPicker({ resolve })),
      comment: () => setPanel('comments'),
      pageId: page.id,
      aiBlock: (wikiFeatures.data?.aiBlock ?? false),
      onPagesChanged: () => void reloadTree(),
    }),
    [page.id, reloadTree, (wikiFeatures.data?.aiBlock ?? false)],
  );
  const editorPage = useMemo(() => ({ id: page.id, title, path: page.path }), [page.id, title, page.path]);

  const [aiTask, setAiTask] = useState<WikiAiTask | null>(null);
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [socialVersion, setSocialVersion] = useState(0);
  const loadSocial = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([listReactions(page.id), listSuggestions(page.id)]);
      setReactions(r ?? []);
      setSuggestions(s ?? []);
    } catch {
      /* reactions and suggestions are extras; the page works without them */
    }
  }, [page.id]);
  useEffect(() => {
    void loadSocial();
  }, [loadSocial, socialVersion]);
  // Page-wide skills read the page on the server; edits to the page go through the editor.
  const pageAi = (skill: WikiAiSkill) => {
    const e = editorRef.current;
    // A skill that changes the page works on the body as text, so the result can replace it.
    if (SKILLS[skill].changes && e) {
      const text = e.state.doc.textBetween(0, e.state.doc.content.size, '\n').trim();
      setAiTask({ skill, scope: 'selection', text, range: { from: 0, to: e.state.doc.content.size } });
    } else setAiTask({ skill, scope: 'page' });
  };

  const quote = () => {
    const e = editorRef.current;
    if (!e) return '';
    const { from, to } = e.state.selection;
    return e.state.doc.textBetween(from, to, ' ').trim().slice(0, 500);
  };

  const pageUrl = `${typeof window === 'undefined' ? '' : window.location.origin}/knowledge/wiki/${page.id}`;

  // The page tree: beside the page on wide screens, in a sheet (the Pages button) on phones and tablets.
  const pagesTree = (
    <>
        <Link href="/knowledge/wiki" className="flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <Icon name="menu_book" size={16} /> Wiki
        </Link>
        {favourites.data && favourites.data.length > 0 && (
          <WikiTree pages={favourites.data.map((f) => ({ ...f, parentId: null }))} currentId={page.id} label="Favourites" />
        )}
        {tree.data && (
          <WikiTree pages={tree.data} currentId={page.id} onAddChild={isMember ? (id) => void create(id) : undefined} />
        )}
    </>
  );

  return (
    <div className="flex min-h-full">
      <aside aria-label="Wiki pages" className="hidden w-60 shrink-0 space-y-3 border-r border-border p-2 xl:block">
        {pagesTree}
      </aside>

      <article
        className={cn('wiki-page mx-auto w-full min-w-0 flex-1 space-y-4 p-4 md:p-8', appearance.wide ? 'max-w-none' : 'max-w-3xl')}
        data-font={appearance.font}
        data-small={appearance.small}
        data-wide={appearance.wide}
      >
        <header className="space-y-3">
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="icon-sm" className="-ml-1 xl:hidden" aria-label="Wiki pages" onClick={() => setTreeOpen(true)}>
              <Icon name="account_tree" size={18} />
            </Button>
            <Sheet open={treeOpen} onOpenChange={setTreeOpen}>
              <SheetContent side="left" className="gap-0 p-0">
                <SheetTitle className="sr-only">Wiki pages</SheetTitle>
                <SheetBody className="space-y-3 px-2 py-3" onClick={(e) => (e.target as HTMLElement).closest('a') && setTreeOpen(false)}>{pagesTree}</SheetBody>
              </SheetContent>
            </Sheet>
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
            <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{editedLabel(page.updatedAt)}</span>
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
            <Button variant="ghost" size="icon-sm" aria-label="Copy link" onClick={() => void copy(pageUrl, 'Link copied.')}>
              <Icon name="link" size={18} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={page.favourite ? 'Remove from favourites' : 'Add to favourites'}
              aria-pressed={page.favourite}
              onClick={() => void toggleFavourite()}
            >
              <Icon name="star" size={18} filled={page.favourite} className={page.favourite ? 'text-warning' : undefined} />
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
            <PageMenu
              page={page}
              appearance={appearance}
              flags={{ canEdit, canLock: editable, canDuplicate: isMember }}
              handlers={{
                copyLink: () => void copy(pageUrl, 'Link copied.'),
                copyContents: () => {
                  const e = editorRef.current;
                  if (e) void copy(pageMarkdown(e, title), 'Page contents copied as Markdown.');
                },
                duplicate: () =>
                  void attempt(
                    () => unwrap(client.POST('/api/v1/wiki/pages/{id}/duplicate', path)).then((c) => router.push(`/knowledge/wiki/${c.id}`)),
                    () => toast.success('Page duplicated.'),
                  ),
                move: () => setMoving(true),
                ai: pageAi,
                availableOffline: offlineOn,
                setAvailableOffline: (on) => {
                  setOfflineOn(on);
                  void setAvailableOffline(scope, page, page.id, on);
                  toast.success(on ? 'This page is kept on this device for offline use.' : 'Removed from offline use on this device.');
                },
                history: () => setPanel('history'),
                analytics: () => setPanel('analytics'),
                notify: (mode) =>
                  void attempt(
                    () => unwrap(client.PUT('/api/v1/wiki/pages/{id}/notifications', { ...path, body: { mode } })),
                    () => void reload(),
                  ),
                lock: (locked) => void setLocked(locked),
                setDraft: (draft) => void setDraft(draft),
                trash: () => void remove(),
                exportAs: (format) => {
                  const e = editorRef.current;
                  if (!e) return;
                  if (format === 'pdf' || format === 'docx') toast.message(format === 'pdf' ? 'Making the PDF…' : 'Making the Word file…');
                  exportPage(e, title, format, { author: page.updatedBy ?? page.createdBy, editedAt: page.updatedAt }).catch((err: unknown) => toast.error(errorMessage(err)));
                },
                importFile: (file) =>
                  void attempt(
                    async () => {
                      const made = await importAsPage(file, page.id);
                      toast.success(`Imported “${pageTitle(made.title)}” inside this page.`);
                      void reloadTree();
                      router.push(`/knowledge/wiki/${made.id}`);
                    },
                  ),
                appearance: setAppearance,
              }}
            />
          </div>

          {savedCopy !== null && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-border bg-secondary px-3 py-2 text-sm text-foreground">
              <Icon name="cloud_off" size={16} /> You&apos;re offline. This is the copy saved on this device at{' '}
              {new Date(savedCopy).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Your changes are kept and sent when you reconnect.
              <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void reload()}>Try again</Button>
            </div>
          )}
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
          {page.draft && !page.archived && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-border bg-secondary px-3 py-2 text-sm text-foreground">
              <Icon name="edit_note" size={16} /> This is a draft. Only you can see it until you publish it.
              {editable && (
                <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void setDraft(false)}>
                  Publish
                </Button>
              )}
            </div>
          )}
          {page.locked && !page.archived && (
            <div role="status" className="flex items-center gap-2 rounded-lg border border-border bg-secondary px-3 py-2 text-sm text-foreground">
              <Icon name="lock" size={16} /> This page is locked{page.lockedBy ? ` by ${page.lockedBy}` : ''}, so nobody can change it.
              {editable && (
                <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void setLocked(false)}>
                  Unlock
                </Button>
              )}
            </div>
          )}

          <input
            aria-label="Page title"
            value={title}
            readOnly={!canEdit}
            placeholder="New page"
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
          {!canEdit && !page.archived && !page.locked && (
            <p className="text-xs text-muted-foreground">You can {canComment ? 'comment' : 'view'} this page.</p>
          )}
          <PageProjects pageId={page.id} />
        </header>

        <ReactionBar pageId={page.id} reactions={reactions} canReact={canComment && !page.archived} onChanged={() => void loadSocial()} />

        {live && (
          <PageEditor
            live={live}
            me={{ name: me.user.name, color, membershipId: me.user.membershipId }}
            page={editorPage}
            onShare={() => setSharing(true)}
            canComment={canComment && !page.archived}
            actions={editorActions}
            onAi={setAiTask}
            onSuggest={setSuggesting}
            onReady={(e) => {
              editorRef.current = e;
              const seed = (page as WikiPage & { seed?: string | null }).seed;
              if (seed && canEdit && !seeded.current && e.isEmpty) {
                seeded.current = true;
                e.commands.setContent(markdownToContent(seed));
                void live.saveSnapshot();
              }
            }}
          />
        )}

        {page.children.length > 0 && (
          <section aria-label="Pages inside" className="space-y-1 border-t border-border pt-4">
            <Heading as="h2" size="card" className="text-muted-foreground">Pages inside</Heading>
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
        reactions={reactions}
        onReactionsChanged={() => void loadSocial()}
        suggestions={suggestions}
        canDecide={canEdit}
        onAcceptSuggestion={(s) => (editorRef.current ? applySuggestion(editorRef.current, s.original, s.proposed) : false)}
        onSuggestionsChanged={() => void loadSocial()}
      />
      {suggesting && <SuggestCard pageId={page.id} original={suggesting} onDone={() => void loadSocial()} onClose={() => setSuggesting(null)} />}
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
      <AnalyticsSheet open={panel === 'analytics'} onClose={() => setPanel(null)} pageId={page.id} />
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
      <ProjectPicker
        open={projectPicker !== null}
        onOpenChange={(open) => {
          if (!open) {
            projectPicker?.resolve(null);
            setProjectPicker(null);
          }
        }}
        onPick={(p) => projectPicker?.resolve(p)}
      />
      <PagePicker
        open={moving}
        title="Move to"
        allowTopLevel={isMember}
        exclude={descendants}
        onOpenChange={setMoving}
        onPick={(target) =>
          void attempt(
            () => unwrap(client.POST('/api/v1/wiki/pages/{id}/move', { ...path, body: { parentId: target?.id ?? null } })),
            () => {
              toast.success(target ? `Moved inside “${pageTitle(target.title)}”.` : 'Moved to the top level.');
              void reload();
              void reloadTree();
            },
          )
        }
      />
      {aiTask && (
        <AiCard
          key={`${aiTask.skill}-${aiTask.range?.from ?? 'page'}`}
          pageId={page.id}
          editor={editorRef.current}
          task={aiTask}
          canEdit={canEdit}
          onClose={() => setAiTask(null)}
        />
      )}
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
    draft: false,
  };
}
