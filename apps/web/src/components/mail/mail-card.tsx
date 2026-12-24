'use client';

import Link from 'next/link';
import { Button, Card, CardDescription, CardHeader, CardTitle, EmptyState } from '@company-brain/design-system';

import { timeAgo } from '@/components/notifications/notification-bell';
import { listMailboxes, listThreads, others, type ThreadRow } from '@/lib/mail';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const MAX_MAILBOXES = 5;

/** The Overview's mail card: what is unread, what is assigned to you, and the latest conversations waiting for you (ADR 0037). */
export function MailCard() {
  const me = useMe();
  const myId = me.user.membershipId;
  const boxes = useData('overview-mailboxes', listMailboxes, []);
  const list = (Array.isArray(boxes.data) ? boxes.data : []).slice(0, MAX_MAILBOXES);
  const ids = list.map((b) => b.id).join(',');
  const threads = useData(
    boxes.data ? `overview-threads-${ids}` : null,
    async () => (await Promise.all(list.map((b) => listThreads(b.id, 'inbox', '')))).flat(),
    [] as ThreadRow[],
  );
  useRealtimeEvent((e) => {
    if (e.type === 'mail.message_received') void threads.reload();
  });

  const rows = Array.isArray(threads.data) ? threads.data : [];
  const unread = rows.filter((t) => t.unread);
  const mine = rows.filter((t) => t.assigneeId && t.assigneeId === myId && t.status !== 'closed');
  const latest = [...unread].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)).slice(0, 4);
  const connected = list.length > 0;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Mail</CardTitle>
          <CardDescription>{connected ? 'Unread and assigned to you.' : 'Your inbox and shared inboxes.'}</CardDescription>
        </div>
        {connected && <Link href="/mail" className="shrink-0 text-sm font-medium text-primary hover:underline">Open Mail</Link>}
      </CardHeader>
      {boxes.error || threads.error ? (
        <p role="alert" className="text-sm text-destructive">{boxes.error ?? threads.error}</p>
      ) : !boxes.data ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !connected ? (
        <EmptyState
          icon="mail"
          title="No mailbox connected"
          description="Connect a mailbox to see your mail here."
          className="py-8"
          action={<Button asChild size="sm" variant="secondary"><Link href="/mail">Open Mail</Link></Button>}
        />
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3">
            {[{ label: 'Unread', n: unread.length }, { label: 'Assigned to you', n: mine.length }].map((f) => (
              <div key={f.label} className="flex flex-col gap-1 rounded-md bg-secondary px-3 py-2">
                <dt className="text-xs text-muted-foreground">{f.label}</dt>
                <dd className="m-0 font-display text-section font-semibold tabular-nums text-foreground">{f.n}</dd>
              </div>
            ))}
          </dl>
          {latest.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing unread.</p>
          ) : (
            <ul aria-label="Latest unread" className="divide-y divide-border">
              {latest.map((t) => (
                <li key={t.id}>
                  <Link href={`/mail?mailbox=${t.mailboxId}&thread=${t.id}`} className="block rounded-md px-1 py-2.5 hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-xs text-muted-foreground">{others(t.participants, list.find((b) => b.id === t.mailboxId)?.address).join(', ')}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(t.lastMessageAt)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-sm font-medium text-foreground">{t.subject || '(no subject)'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
