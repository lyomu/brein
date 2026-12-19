'use client';

import Link from 'next/link';
import { Card, CardDescription, CardHeader, CardTitle, EmptyState } from '@company-brain/design-system';

import { listMailboxes, listThreads, type ThreadRow } from '@/lib/mail';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const MAX_MAILBOXES = 5;

/** The Overview's mail card: what is unread, what is assigned to you, and the latest conversations waiting for you (ADR 0037). */
export function MailCard() {
  const me = useMe();
  const myId = (me as { membershipId?: string } | null)?.membershipId ?? null;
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
      <CardHeader>
        <CardTitle>Mail</CardTitle>
        <CardDescription>{connected ? 'Unread and assigned to you.' : 'Your inbox and shared inboxes.'}</CardDescription>
      </CardHeader>
      {!boxes.data ? (
        <p className="px-4 pb-4 text-xs text-muted-foreground">Loading…</p>
      ) : !connected ? (
        <EmptyState
          icon="mail"
          title="No mailbox connected"
          description="Connect a mailbox to see your mail here."
          className="py-8"
          action={<Link href="/mail" className="text-xs text-foreground underline">Open Mail</Link>}
        />
      ) : (
        <div className="space-y-3 px-4 pb-4">
          <dl className="flex gap-6">
            <div>
              <dt className="text-xs text-muted-foreground">Unread</dt>
              <dd className="text-sm text-foreground">{unread.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Assigned to you</dt>
              <dd className="text-sm text-foreground">{mine.length}</dd>
            </div>
          </dl>
          {latest.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nothing unread.</p>
          ) : (
            <ul aria-label="Latest unread" className="space-y-1">
              {latest.map((t) => (
                <li key={t.id} className="truncate text-xs">
                  <Link href="/mail" className="text-foreground hover:underline">{t.subject || '(no subject)'}</Link>
                  <span className="text-muted-foreground"> · {t.participants[0] ?? ''}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/mail" className="text-xs text-foreground underline">Open Mail</Link>
        </div>
      )}
    </Card>
  );
}
