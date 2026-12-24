'use client';

import Link from 'next/link';
import { Button, EmptyState, Icon, toast } from '@company-brain/design-system';

import { timeAgo } from '@/components/notifications/notification-bell';
import { decideProposal } from '@/lib/agents';
import { client, errorMessage, unwrap } from '@/lib/api';
import { deleteDraft } from '@/lib/insights-ai';
import { discardReplyDraft } from '@/lib/mail';
import { KIND, markMentionRead, workQueue, type QueueView, type WorkItem } from '@/lib/inbox';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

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
    description: 'Your unfinished things: mail drafts, studio drafts and AI proposals waiting for you.',
    empty: 'You have no drafts.',
    emptyIcon: 'edit_note',
  },
};

/** Work → Inbox, Reviews or Drafts: one list, every item linking to where it lives (ADR 0038). */
export function WorkQueuePage({ view }: { view: QueueView }) {
  const me = useMe();
  const { data, error, reload } = useData(`work-queue-${view}`, () => workQueue(view), null);
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void reload();
    if (e.type === 'notification.created' && e.payload.recipientId === me.user.membershipId) void reload();
  });
  const copy = VIEWS[view];
  const items = data?.items ?? [];

  async function act(p: Promise<unknown>) {
    try {
      await p;
      await reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">{copy.title}</h1>
        <p className="hidden truncate text-xs text-muted-foreground sm:block">{copy.description}</p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data?.incomplete && (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            Some items could not be loaded, so this list may be incomplete.{' '}
            <Button size="sm" variant="ghost" onClick={() => void reload()}>Try again</Button>
          </p>
        )}
        {data && !data.incomplete && items.length === 0 && <EmptyState icon={copy.emptyIcon} title={copy.empty} description="New items appear here as they arrive." />}
        {items.length > 0 && (
          <ul aria-label={copy.title}>
            {items.map((item) => (
              <Row
                key={`${item.kind}-${item.id}`}
                item={item}
                onRead={() => void act(markMentionRead(item.id))}
                onDiscard={() => void act(discard(item))}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function discard(item: WorkItem) {
  if (item.kind === 'studio_draft') return deleteDraft(item.id);
  if (item.kind === 'wiki_draft') return unwrap(client.DELETE('/api/v1/wiki/pages/{id}', { params: { path: { id: item.id } } }));
  if (item.kind === 'mail_reply_draft') return discardReplyDraft(new URL(item.link, 'http://x').searchParams.get('thread') ?? '');
  return decideProposal(item.id, false);
}

function Row({ item, onRead, onDiscard }: { item: WorkItem; onRead: () => void; onDiscard: () => void }) {
  const kind = KIND[item.kind];
  return (
    <li className="flex items-center gap-3 border-b border-border px-3 py-2">
      <Icon name={kind.icon} size={18} className="shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <Link href={item.link} className="block truncate text-sm text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {item.title}
        </Link>
        <p className="truncate text-xs text-muted-foreground">
          {kind.label}
          {item.detail ? ` · ${item.detail}` : ''}
          {item.due ? ` · due ${item.due}` : ''}
        </p>
      </div>
      <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{timeAgo(item.at)}</span>
      <Button asChild size="sm" variant="outline">
        <Link href={item.link} aria-label={`${item.category === 'draft' ? 'Resume' : 'Open'}: ${item.title}`}>
          {item.category === 'draft' ? 'Resume' : 'Open'}
        </Link>
      </Button>
      {(item.kind === 'studio_draft' || item.kind === 'agent_proposal' || item.kind === 'wiki_draft' || item.kind === 'mail_reply_draft') && (
        <Button size="sm" variant="ghost" onClick={onDiscard} aria-label={`Discard: ${item.title}`}>
          Discard
        </Button>
      )}
      {item.kind === 'mention' && (
        <Button size="sm" variant="ghost" onClick={onRead} aria-label={`Mark read: ${item.title}`}>
          Mark read
        </Button>
      )}
    </li>
  );
}
