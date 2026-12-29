'use client';

import { hasAiFeature, useMyAi } from '@/lib/ai-controls';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, EmptyState, Icon, Input, Page, cn, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  getDraft,
  listDrafts,
  listMailboxes,
  listOutgoing,
  listThreads,
  mailCounts,
  mailFeatures,
  syncMailbox,
  threadAction,
  undoSend,
  type Draft,
  type ThreadActionName,
  type ThreadRow,
} from '@/lib/mail';
import { textToHtml } from '@/lib/mail-compose';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { Composer, type ComposeInit } from './composer';
import { FOLDERS, FolderRail, type FolderId } from './folder-rail';
import { ShortcutsDialog } from './shortcuts-dialog';
import { useHideTabBar } from '@/components/shell/mobile-chrome';
import { ThreadList } from './thread-list';
import { ThreadView, type ThreadViewHandle } from './thread-view';

const PAGE = 50;
const DONE: Partial<Record<ThreadActionName, (n: number) => string>> = {
  archive: (n) => (n === 1 ? 'Conversation archived.' : `${n} conversations archived.`),
  trash: (n) => (n === 1 ? 'Conversation moved to Trash.' : `${n} conversations moved to Trash.`),
  junk: (n) => (n === 1 ? 'Conversation marked as junk.' : `${n} conversations marked as junk.`),
  inbox: (n) => (n === 1 ? 'Conversation moved to the Inbox.' : `${n} conversations moved to the Inbox.`),
  delete: (n) => (n === 1 ? 'Conversation deleted for good.' : `${n} conversations deleted for good.`),
};
const MOVES: ThreadActionName[] = ['archive', 'trash', 'junk', 'inbox', 'delete'];

/** Shortcuts never fire while typing, or inside a dialog, menu or list of suggestions. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || Boolean(el.closest('[contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]'));
}

/** Mail: folders, the conversation list and the open conversation, with writing in a window or inline. */
export function MailPage() {
  const me = useMe();
  const linked = useSearchParams();
  const mailboxes = useData('mailboxes', () => listMailboxes(), []);
  const boxes = Array.isArray(mailboxes.data) ? mailboxes.data : [];
  const [boxId, setBoxId] = useState(linked.get('mailbox') ?? '');
  const box = boxes.find((b) => b.id === boxId) ?? boxes[0];
  const [folder, setFolder] = useState<FolderId>((FOLDERS.find((f) => f.id === linked.get('folder'))?.id ?? 'inbox') as FolderId);
  const [open, setOpen] = useState<string | null>(linked.get('thread'));
  useHideTabBar(!!open);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({ unread: false, attachments: false });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [more, setMore] = useState<ThreadRow[]>([]);
  const [lastPage, setLastPage] = useState(0);
  const [focus, setFocus] = useState(-1);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const view = useRef<ThreadViewHandle>(null);

  // search runs a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const listKey = box && folder !== 'outgoing' ? `threads-${box.id}-${folder}-${query}-${filters.unread}-${filters.attachments}` : null;
  const threads = useData(listKey, () => listThreads(box!.id, folder, query, filters), []);
  const first = Array.isArray(threads.data) ? threads.data : [];
  const rows = [...first, ...more.filter((m) => !first.some((f) => f.id === m.id))];
  const counts = useData(box ? `counts-${box.id}` : null, () => mailCounts(box!.id), {});
  const features = useData('mail-features', () => mailFeatures(), { ai: false });
  const myAi = useMyAi();
  const drafts = useData(box && folder === 'drafts' ? `drafts-${box.id}` : null, () => listDrafts(box!.id), []);
  const outbox = useData(box && folder === 'outgoing' ? `outbox-${box.id}` : null, () => listOutgoing(box!.id), []);

  useEffect(() => {
    setMore([]);
    setLastPage(0);
    setSelected(new Set());
    setFocus(-1);
  }, [listKey]);

  // keep the address bar in step, so a conversation can be linked and reloaded
  useEffect(() => {
    if (!box) return;
    const p = new URLSearchParams({ mailbox: box.id, folder });
    if (open) p.set('thread', open);
    const next = `${window.location.pathname}?${p.toString()}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', next);
  }, [box, folder, open]);

  // links from elsewhere (search, Work → Drafts) open what they point at
  const linkedThread = linked.get('thread');
  const linkedDraft = linked.get('draft');
  useEffect(() => {
    if (linkedThread) setOpen(linkedThread);
  }, [linkedThread]);
  useEffect(() => {
    if (!linkedDraft) return;
    void getDraft(linkedDraft).then(openDraft).catch((e) => toast(errorMessage(e)));
  }, [linkedDraft]);

  const refresh = useCallback(() => {
    void threads.reload();
    void counts.reload();
    if (folder === 'drafts') void drafts.reload();
    if (folder === 'outgoing') void outbox.reload();
  }, [threads, counts, drafts, outbox, folder]);

  useRealtimeEvent((e) => {
    if (e.type === 'mail.message_received') refresh();
  });

  function openDraft(d: Draft) {
    if (d.threadId) {
      // a reply draft reopens in its conversation
      setBoxId(d.mailboxId);
      setOpen(d.threadId);
      return;
    }
    setCompose({
      key: `draft-${d.id}`, mode: d.forwardOf ? 'forward' : 'new', mailboxId: d.mailboxId, forwardOf: d.forwardOf, draftId: d.id,
      to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, html: d.bodyHtml ?? textToHtml(d.body), uploads: d.uploads,
    });
  }

  function newMessage() {
    if (!box) return;
    setCompose({ key: crypto.randomUUID(), mode: 'new', mailboxId: box.id, to: [], cc: [], bcc: [], subject: '', html: '' });
  }

  // A link such as a customer's contact (/mail?compose=1&to=…) opens a new message to them, once.
  const composed = useRef(false);
  useEffect(() => {
    if (composed.current || !box || linked.get('compose') !== '1') return;
    composed.current = true;
    const to = (linked.get('to') ?? '').split(',').map((a) => a.trim()).filter((a) => /^[^@\s]+@[^@\s]+$/.test(a));
    setCompose({ key: crypto.randomUUID(), mode: 'new', mailboxId: box.id, to, cc: [], bcc: [], subject: linked.get('subject') ?? '', html: '' });
  }, [box, linked]);

  async function act(ids: string[], action: ThreadActionName) {
    if (!ids.length) return;
    try {
      await threadAction(ids, action);
      const msg = DONE[action]?.(ids.length);
      if (msg) {
        const undo: ThreadActionName | null = action === 'archive' || action === 'trash' || action === 'junk' ? 'inbox' : null;
        toast(msg, undo ? { action: { label: 'Undo', onClick: () => void threadAction(ids, undo).then(refresh).catch((e) => toast(errorMessage(e))) } } : undefined);
      }
      if (MOVES.includes(action) && open && ids.includes(open)) setOpen(null);
      setSelected(new Set());
      refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function loadMore() {
    const last = rows[rows.length - 1];
    if (!box || !last) return;
    try {
      const page = await listThreads(box.id, folder, query, { ...filters, before: last.lastMessageAt });
      setMore((prev) => [...prev, ...page]);
      setLastPage(page.length);
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  function chooseFolder(f: FolderId) {
    setFolder(f);
    setOpen(null);
  }

  // keyboard shortcuts in the style of Gmail (? lists them)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = open ?? rows[focus]?.id ?? null;
      const chosen = () => (selected.size ? [...selected] : target ? [target] : []);
      const go = (i: number) => {
        if (!rows.length) return;
        const n = Math.max(0, Math.min(rows.length - 1, i));
        setFocus(n);
        if (open) setOpen(rows[n]!.id);
        document.querySelector(`[data-thread="${rows[n]!.id}"]`)?.scrollIntoView({ block: 'nearest' });
      };
      const at = open ? rows.findIndex((r) => r.id === open) : focus;
      let handled = true;
      switch (e.key) {
        case 'c': newMessage(); break;
        case '/': search.current?.focus(); break;
        case '?': setShortcuts(true); break;
        case 'j': go(at + 1); break;
        case 'k': go(at - 1); break;
        case 'Enter': case 'o': if (!open && rows[focus]) setOpen(rows[focus].id); else handled = false; break;
        case 'u': if (open) setOpen(null); else handled = false; break;
        case 'x': {
          const id = rows[focus]?.id;
          if (id) setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
          else handled = false;
          break;
        }
        case 'r': if (open) view.current?.reply(); else handled = false; break;
        case 'a': if (open) view.current?.replyAll(); else handled = false; break;
        case 'f': if (open) view.current?.forward(); else handled = false; break;
        case 'e': void act(chosen(), folder === 'archive' ? 'inbox' : 'archive'); break;
        case '#': void act(chosen(), folder === 'trash' ? 'delete' : 'trash'); break;
        case 's': { const row = rows.find((r) => r.id === target); if (row) void act([row.id], row.starred ? 'unstar' : 'star'); else handled = false; break; }
        case 'I': void act(chosen(), 'read'); break;
        case 'U': void act(chosen(), 'unread'); break;
        default: handled = false;
      }
      if (handled) e.preventDefault();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (mailboxes.data && boxes.length === 0) {
    return (
      <Page title="Mail">
        <EmptyState icon="mail" title="No mailbox connected" description="Connect your work email, or ask a manager to connect a shared inbox, in Administration > Mail." />
      </Page>
    );
  }

  const countsData = counts.data && typeof counts.data === 'object' ? counts.data : {};

  return (
    <Page
      title="Mail"
      body="fill"
      actions={(
        <form role="search" className="relative w-full sm:w-96" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
          <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="mail-search" className="sr-only">Search mail</label>
          <Input ref={search} id="mail-search" type="search" placeholder="Search mail" className="rounded-full pl-9" value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); } }} />
        </form>
      )}
    >
      {/* Three panes from lg up; on narrower screens the list and the open conversation take turns. */}
      <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] lg:grid-cols-[15rem_minmax(20rem,26rem)_minmax(0,1fr)] 2xl:grid-cols-[16rem_30rem_minmax(0,1fr)]">
        <FolderRail
          className="hidden lg:flex"
          boxes={boxes}
          box={box}
          folder={folder}
          counts={countsData}
          onBox={(id) => { setBoxId(id); setOpen(null); }}
          onFolder={chooseFolder}
          onCompose={newMessage}
          onShortcuts={() => setShortcuts(true)}
          onSignatureSaved={() => void mailboxes.reload()}
        />
        <div className={cn('min-h-0 min-w-0 border-border lg:block lg:border-r', open ? 'hidden' : 'block')}>
          <ThreadList
            folder={folder}
            address={box?.address ?? ''}
            rows={rows}
            loading={!threads.data && !threads.error && folder !== 'outgoing'}
            error={threads.error}
            drafts={Array.isArray(drafts.data) ? drafts.data : []}
            outgoing={Array.isArray(outbox.data) ? outbox.data : []}
            openId={open}
            focusId={rows[focus]?.id ?? null}
            selected={selected}
            filters={filters}
            hasMore={(more.length === 0 ? first.length : lastPage) >= PAGE}
            onOpen={(id) => { setOpen(id); setFocus(rows.findIndex((r) => r.id === id)); }}
            onOpenDraft={openDraft}
            onSelect={(id, on) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; })}
            onSelectAll={(on) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set())}
            onAction={(ids, a) => void act(ids, a)}
            onFilters={setFilters}
            onRefresh={() => box && void syncMailbox(box.id).then((r) => { if (r?.error) toast(r.error); refresh(); }).catch((e) => toast(errorMessage(e)))}
            onMore={() => void loadMore()}
            onUndoSend={(id) => void undoSend(id).then(() => { toast('Not sent.'); refresh(); }).catch((e) => toast(errorMessage(e)))}
            onFolder={chooseFolder}
          />
        </div>
        <div className={cn('min-h-0 min-w-0 bg-background lg:block', open ? 'block' : 'hidden')}>
          {open && box ? (
            <ThreadView
              key={open}
              ref={view}
              threadId={open}
              mailbox={box}
              folder={folder}
              ai={Boolean(features.data?.ai) && hasAiFeature(myAi, 'mail')}
              myId={me.user.membershipId}
              onBack={() => setOpen(null)}
              onChanged={refresh}
              onCompose={setCompose}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
              <Icon name="mark_email_read" size={48} />
              <p className="text-sm">Choose a conversation to read it.</p>
              <p className="text-xs">Press <kbd className="rounded border border-border px-1">?</kbd> for keyboard shortcuts.</p>
            </div>
          )}
        </div>
      </div>

      {/* phones: the list only, as an open conversation has its own Reply and Forward */}
      {box && !compose && !open && (
        <Button size="lg" className="fixed bottom-6 right-4 z-30 rounded-2xl shadow-lg max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:hidden" onClick={newMessage}>
          <Icon name="edit" size={20} />Compose
        </Button>
      )}
      {compose && box && (
        <Composer
          key={compose.key}
          init={compose}
          mailbox={boxes.find((b) => b.id === compose.mailboxId) ?? box}
          layout="window"
          ai={Boolean(features.data?.ai) && hasAiFeature(myAi, 'mail')}
          onClose={() => setCompose(null)}
          onSent={refresh}
          onDraftChange={() => { void counts.reload(); if (folder === 'drafts') void drafts.reload(); }}
        />
      )}
      <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
    </Page>
  );
}
