'use client';

import Link, { usePathname, useRouter } from '@/lib/nav';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, cn, EmptyState, Heading, Icon, Page, toast } from '@company-brain/design-system';

import { timeAgo } from '@/components/notifications/notification-bell';
import { decideProposal } from '@/lib/agents';
import { client, errorMessage, unwrap } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { KIND, markMentionRead, workQueue, type QueueView, type WorkItem } from '@/lib/inbox';
import { deleteDraft } from '@/lib/insights-ai';
import { discardDraft } from '@/lib/mail';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { shortcutBlocked } from '@/lib/task-nav';
import { useData } from '@/lib/use-data';
import { discardProjectDraft, listProjectDrafts, type Project } from '@/lib/work';
import { useHideTabBar } from '@/components/shell/mobile-chrome';
import { ProjectIcon } from './project-bits';
import { TaskPage } from './task-page';
import { scopedKey } from '@/lib/company';

const VIEWS: Record<QueueView, { title: string; description: string; empty: string; emptyIcon: string }> = {
  inbox: {
    title: 'Inbox',
    description: 'Tasks assigned to you, decisions waiting on you, and mentions.',
    empty: 'Nothing needs you right now.',
    emptyIcon: 'inbox',
  },
  reviews: {
    title: 'Reviews',
    description: 'Approvals and reviews waiting for your decision.',
    empty: 'Nothing is waiting for your decision.',
    emptyIcon: 'rate_review',
  },
  drafts: {
    title: 'Drafts',
    description: 'Your unfinished things: project, mail and studio drafts, and AI proposals waiting for you.',
    empty: 'You have no drafts.',
    emptyIcon: 'edit_note',
  },
};

const SEEN_KEY = 'cb.queue.seen';
const itemKey = (item: WorkItem) => `${item.kind}-${item.id}`;
const taskKeyOf = (item: WorkItem) => (item.kind === 'task' || item.kind === 'task_comment' ? /^\/work\/tasks\/([^/?#]+)/.exec(item.link)?.[1] : undefined);
const discardable = (item: WorkItem) => item.kind === 'studio_draft' || item.kind === 'agent_proposal' || item.kind === 'wiki_draft' || item.kind === 'mail_reply_draft';

/** Items opened on this device, so new ones stand out. Kept short: only what the list still holds. */
function useSeen(keys: string[]) {
  const [seen, setSeen] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      setSeen(new Set(JSON.parse(localStorage.getItem(scopedKey(SEEN_KEY)) ?? '[]') as string[]));
    } catch {
      /* nothing remembered */
    }
  }, []);
  const mark = useCallback(
    (key: string) =>
      setSeen((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev).add(key);
        try {
          const keep = keys.length ? [...next].filter((k) => keys.includes(k) || k === key) : [...next];
          localStorage.setItem(scopedKey(SEEN_KEY), JSON.stringify(keep.slice(-500)));
        } catch {
          /* private mode */
        }
        return next;
      }),
    [keys],
  );
  return { seen, mark };
}

function discard(item: WorkItem) {
  if (item.kind === 'studio_draft') return deleteDraft(item.id);
  if (item.kind === 'wiki_draft') return unwrap(client.DELETE('/api/v1/wiki/pages/{id}', { params: { path: { id: item.id } } }));
  if (item.kind === 'mail_reply_draft') return discardDraft(item.id);
  return decideProposal(item.id, false);
}

/** Short age for the list: 5m, 3h, 2d, 4w. */
function age(at: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000));
  if (mins < 60) return `${Math.max(1, mins)}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  if (mins < 60 * 24 * 14) return `${Math.round(mins / 1440)}d`;
  return `${Math.round(mins / 10080)}w`;
}

/**
 * Work → Inbox, Reviews or Drafts (ADR 0038): the list on the left, the item you pick open beside it,
 * so you can work down the list without leaving it. Tasks open in full in the pane; other items show
 * a summary with the way to where they live. The pick is in the address (`?item=`), J/K or the arrow
 * keys move through the list, and on a small screen the item takes the whole screen.
 */
export function WorkQueuePage({ view }: { view: QueueView }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const params = useSearchParams();
  const { data, error, reload } = useData(`work-queue-${view}`, () => workQueue(view), null);
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void reload();
    if (e.type === 'notification.created' && e.payload.recipientId === me.user.membershipId) void reload();
  });
  const copy = VIEWS[view];
  const items = useMemo(() => data?.items ?? [], [data]);
  const projectDrafts = useData(view === 'drafts' ? 'work-project-drafts' : null, () => listProjectDrafts(), [] as Project[]);
  const drafts = view === 'drafts' && Array.isArray(projectDrafts.data) ? projectDrafts.data : [];
  const keys = useMemo(() => items.map(itemKey), [items]);
  const { seen, mark } = useSeen(keys);

  const selectedKey = params?.get('item') ?? '';
  // Keep the open item while it leaves the list (a mention marked read, a task finished).
  const [held, setHeld] = useState<WorkItem | null>(null);
  const selected = items.find((i) => itemKey(i) === selectedKey) ?? (held && itemKey(held) === selectedKey ? held : null);
  // On a phone the open item takes the whole screen, tab bar included; Back returns to the list.
  useHideTabBar(!!selected);
  const listRef = useRef<HTMLUListElement>(null);

  const select = useCallback(
    (key: string | null) => {
      const next = new URLSearchParams(params?.toString() ?? '');
      if (key) next.set('item', key);
      else next.delete('item');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  async function act(p: Promise<unknown>) {
    try {
      await p;
      await reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  // Opening an item reads it: remembered here, and a mention is marked read on the server.
  useEffect(() => {
    if (!selected) return;
    setHeld(selected);
    mark(itemKey(selected));
    if (selected.kind === 'mention' && !seen.has(itemKey(selected))) void markMentionRead(selected.id).catch(() => undefined);
    listRef.current?.querySelector(`[data-key="${CSS.escape(itemKey(selected))}"]`)?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, selected?.id]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (shortcutBlocked(e) || items.length === 0) return;
      const at = items.findIndex((i) => itemKey(i) === selectedKey);
      const down = e.key === 'j' || e.key === 'ArrowDown';
      const up = e.key === 'k' || e.key === 'ArrowUp';
      if (down || up) {
        const to = at === -1 ? 0 : Math.min(items.length - 1, Math.max(0, at + (down ? 1 : -1)));
        e.preventDefault();
        select(itemKey(items[to]!));
      } else if (e.key === 'Escape' && selected && !taskKeyOf(selected)) {
        select(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selectedKey, selected, select]);

  const empty = data && !data.incomplete && items.length === 0 && drafts.length === 0;

  return (
    <Page title={copy.title} description={copy.description} body="fill" className={cn(selected && 'max-md:[&>header]:hidden max-md:[&>div]:border-t-0')}>
      <div className="flex h-full min-h-0">
        <div className={cn('flex min-h-0 w-full flex-col border-border md:w-[380px] md:shrink-0 md:border-r', selected && 'hidden md:flex')}>
          {error && <p role="alert" className="px-4 pt-3 text-sm text-destructive">{error}</p>}
          {data?.incomplete && (
            <p role="status" className="px-4 pt-3 text-sm text-muted-foreground">
              Some items could not be loaded, so this list may be incomplete.{' '}
              <Button size="sm" variant="ghost" onClick={() => void reload()}>Try again</Button>
            </p>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto py-1.5">
            {drafts.length > 0 && (
              <ul aria-label="Project drafts" className="mb-1.5 border-b border-border px-1.5 pb-1.5">
                {drafts.map((p) => (
                  <li key={p.id} className="group relative flex items-center gap-3 rounded-md px-2.5 py-2 hover:bg-secondary/60">
                    <ProjectIcon icon={p.icon} color={p.color} size={18} />
                    <Link href={`/work/projects?draft=${p.id}`} aria-label={`Resume: ${p.name}`} className="min-w-0 flex-1 focus-visible:outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring">
                      <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">Project draft{p.summary ? ` · ${p.summary}` : ''}</span>
                    </Link>
                    <Button size="sm" variant="ghost" className="relative z-10 opacity-0 touch:opacity-100 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Discard: ${p.name}`}
                      onClick={() => window.confirm(`Discard the draft “${p.name}”?`) && void act(discardProjectDraft(p.id).then(() => projectDrafts.reload()))}>
                      Discard
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {empty && <div className="p-4"><EmptyState icon={copy.emptyIcon} title={copy.empty} description="New items appear here as they arrive." /></div>}
            {items.length > 0 && (
              <ul ref={listRef} aria-label={copy.title} className="space-y-px px-1.5">
                {items.map((item) => (
                  <Row
                    key={itemKey(item)}
                    item={item}
                    active={itemKey(item) === selectedKey}
                    unread={!seen.has(itemKey(item))}
                    onOpen={() => select(itemKey(item))}
                    onRead={() => void act(markMentionRead(item.id))}
                    onDiscard={() => void act(discard(item))}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className={cn('min-h-0 min-w-0 flex-1', !selected && 'hidden md:block')}>
          {selected ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex shrink-0 items-center border-b border-border px-2 py-1.5 md:hidden">
                <Button variant="ghost" size="md" className="h-10" onClick={() => select(null)}><Icon name="arrow_back" size={16} /> {copy.title}</Button>
              </div>
              <div className="min-h-0 flex-1">
                {taskKeyOf(selected) ? (
                  <TaskPage key={selected.id} taskKey={taskKeyOf(selected)!} embedded onClose={() => select(null)} />
                ) : (
                  <Preview item={selected} onClose={() => select(null)} onRead={() => void act(markMentionRead(selected.id))} onDiscard={() => void act(discard(selected)).then(() => select(null))} />
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-xs space-y-2">
                <Icon name={copy.emptyIcon} size={32} className="text-faint-foreground" />
                <p className="text-sm text-muted-foreground">{items.length ? 'Pick something from the list to read it here.' : 'Items open here when they arrive.'}</p>
                {items.length > 0 && <p className="text-xs text-faint-foreground"><kbd className="font-sans">J</kbd> / <kbd className="font-sans">K</kbd> to move through the list</p>}
              </div>
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}

function Row({ item, active, unread, onOpen, onRead, onDiscard }: {
  item: WorkItem;
  active: boolean;
  unread: boolean;
  onOpen: () => void;
  onRead: () => void;
  onDiscard: () => void;
}) {
  const kind = KIND[item.kind];
  return (
    <li
      data-key={itemKey(item)}
      className={cn('group relative flex gap-3 rounded-md px-2.5 py-2 transition-colors', active ? 'bg-secondary' : 'hover:bg-secondary/60')}
    >
      <span className="relative mt-0.5 shrink-0">
        <Icon name={kind.icon} size={18} className={unread ? 'text-body' : 'text-faint-foreground'} />
        {unread && <span aria-hidden="true" className="absolute -left-1.5 top-1.5 size-1.5 rounded-full bg-primary" />}
      </span>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? 'true' : undefined}
        aria-label={`${unread ? 'New: ' : ''}${item.title}`}
        className="min-w-0 flex-1 text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        <span className="flex items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-semibold text-foreground' : 'text-body')}>{item.title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground group-hover:invisible" title={new Date(item.at).toLocaleString()}>{age(item.at)}</span>
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {kind.label}
          {item.detail ? ` · ${item.detail}` : ''}
          {item.due ? ` · due ${shortDate(item.due)}` : ''}
        </span>
      </button>
      <span className="absolute right-1.5 top-1.5 z-10 hidden items-center gap-0.5 rounded-md bg-secondary group-hover:flex group-focus-within:flex">
        <Button asChild size="icon-sm" variant="ghost">
          <Link href={item.link} aria-label={`${item.category === 'draft' ? 'Resume' : 'Open'}: ${item.title}`}><Icon name="open_in_new" size={16} /></Link>
        </Button>
        {item.kind === 'mention' && (
          <Button size="icon-sm" variant="ghost" onClick={onRead} aria-label={`Mark read: ${item.title}`}><Icon name="done" size={16} /></Button>
        )}
        {discardable(item) && (
          <Button size="icon-sm" variant="ghost" onClick={onDiscard} aria-label={`Discard: ${item.title}`}><Icon name="delete" size={16} /></Button>
        )}
      </span>
    </li>
  );
}

/** An item that isn't a task: what it is, and the way to where it lives. */
function Preview({ item, onClose, onRead, onDiscard }: { item: WorkItem; onClose: () => void; onRead: () => void; onDiscard: () => void }) {
  const kind = KIND[item.kind];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="hidden h-12 shrink-0 items-center justify-between border-b border-border px-5 text-xs text-muted-foreground md:flex">
        <span className="inline-flex items-center gap-1.5"><Icon name={kind.icon} size={14} /> {kind.label}</span>
        <Button variant="ghost" size="icon-sm" aria-label="Close (Esc)" onClick={onClose}><Icon name="close" size={18} /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <Heading as="h2" size="page">{item.title}</Heading>
        <dl className="mt-4 grid max-w-md grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">What</dt>
          <dd className="text-foreground">{kind.label}</dd>
          {item.detail && (
            <>
              <dt className="text-muted-foreground">Details</dt>
              <dd className="text-foreground">{item.detail}</dd>
            </>
          )}
          {item.due && (
            <>
              <dt className="text-muted-foreground">Due</dt>
              <dd className="text-foreground">{shortDate(item.due)}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Arrived</dt>
          <dd className="text-foreground" title={new Date(item.at).toLocaleString()}>{timeAgo(item.at)}</dd>
        </dl>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button asChild>
            <Link href={item.link}>{item.category === 'draft' ? 'Resume' : item.category === 'approval' || item.category === 'review' ? 'Open to decide' : 'Open'}</Link>
          </Button>
          {item.kind === 'mention' && <Button variant="ghost" onClick={onRead}>Mark read</Button>}
          {discardable(item) && <Button variant="ghost" onClick={onDiscard}>Discard</Button>}
        </div>
      </div>
    </div>
  );
}
