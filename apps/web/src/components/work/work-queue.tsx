'use client';

import Link from 'next/link';
import { Button, EmptyState, Icon, List, ListRow, Page, toast } from '@company-brain/design-system';

import { timeAgo } from '@/components/notifications/notification-bell';
import { decideProposal } from '@/lib/agents';
import { client, errorMessage, unwrap } from '@/lib/api';
import { deleteDraft } from '@/lib/insights-ai';
import { discardDraft } from '@/lib/mail';
import { KIND, markMentionRead, workQueue, type QueueView, type WorkItem } from '@/lib/inbox';
import { shortDate } from '@/lib/dates';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { discardProjectDraft, listProjectDrafts, type Project } from '@/lib/work';
import { ProjectIcon } from './project-bits';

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
  const projectDrafts = useData(view === 'drafts' ? 'work-project-drafts' : null, () => listProjectDrafts(), [] as Project[]);
  const drafts = view === 'drafts' && Array.isArray(projectDrafts.data) ? projectDrafts.data : [];

  async function act(p: Promise<unknown>) {
    try {
      await p;
      await reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Page title={copy.title} description={copy.description}>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {data?.incomplete && (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            Some items could not be loaded, so this list may be incomplete.{' '}
            <Button size="sm" variant="ghost" onClick={() => void reload()}>Try again</Button>
          </p>
        )}
        {drafts.length > 0 && (
          <List aria-label="Project drafts" className="mb-4">
            {drafts.map((p) => (
              <ListRow
                key={p.id}
                leading={<ProjectIcon icon={p.icon} color={p.color} size={18} />}
                title={<Link href={`/work/projects?draft=${p.id}`} className="rounded hover:underline focus-visible:ring-2 focus-visible:ring-ring">{p.name}</Link>}
                detail={`Project draft${p.summary ? ` · ${p.summary}` : ''}`}
                meta={p.createdAt ? <span className="hidden sm:inline">{timeAgo(p.createdAt)}</span> : undefined}
                actions={
                  <>
                    <Button asChild size="sm" variant="secondary">
                      <Link href={`/work/projects?draft=${p.id}`} aria-label={`Resume: ${p.name}`}>Resume</Link>
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Discard: ${p.name}`} onClick={() => window.confirm(`Discard the draft “${p.name}”?`) && void act(discardProjectDraft(p.id).then(() => projectDrafts.reload()))}>
                      Discard
                    </Button>
                  </>
                }
              />
            ))}
          </List>
        )}
        {data && !data.incomplete && items.length === 0 && drafts.length === 0 && <EmptyState icon={copy.emptyIcon} title={copy.empty} description="New items appear here as they arrive." />}
        {items.length > 0 && (
          <List aria-label={copy.title}>
            {items.map((item) => (
              <Row
                key={`${item.kind}-${item.id}`}
                item={item}
                onRead={() => void act(markMentionRead(item.id))}
                onDiscard={() => void act(discard(item))}
              />
            ))}
          </List>
        )}
      </Page>
  );
}

function discard(item: WorkItem) {
  if (item.kind === 'studio_draft') return deleteDraft(item.id);
  if (item.kind === 'wiki_draft') return unwrap(client.DELETE('/api/v1/wiki/pages/{id}', { params: { path: { id: item.id } } }));
  if (item.kind === 'mail_reply_draft') return discardDraft(item.id);
  return decideProposal(item.id, false);
}

function Row({ item, onRead, onDiscard }: { item: WorkItem; onRead: () => void; onDiscard: () => void }) {
  const kind = KIND[item.kind];
  return (
    <ListRow
      leading={<Icon name={kind.icon} size={18} className="text-muted-foreground" />}
      title={
        <Link href={item.link} className="rounded hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {item.title}
        </Link>
      }
      detail={
        <>
          {kind.label}
          {item.detail ? ` · ${item.detail}` : ''}
          {item.due ? ` · due ${shortDate(item.due)}` : ''}
        </>
      }
      meta={<span className="hidden sm:inline">{timeAgo(item.at)}</span>}
      actions={
        <>
      <Button asChild size="sm" variant="secondary">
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
        </>
      }
    />
  );
}
