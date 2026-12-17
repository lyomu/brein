'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  cn,
  EmptyState,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap, type AppNotification } from '@/lib/api';
import { useRealtimeEvent } from '@/lib/realtime';
import { sampleInbox } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const icons: Record<string, string> = {
  'team.added': 'groups',
  'role.changed': 'shield_person',
  'reporting.changed': 'account_tree',
  'member.joined': 'person_add',
};

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 7], ['week', 4.35], ['month', 12]];
  let value = seconds;
  for (const [unit, size] of steps) {
    if (Math.abs(value) < size) return relative.format(Math.round(value), unit);
    value /= size;
  }
  return relative.format(Math.round(value), 'year');
}

function Row({ n, onOpen }: { n: AppNotification; onOpen: (n: AppNotification) => void }) {
  const unread = !n.readAt;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(n)}
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
      >
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          <Icon name={icons[n.type] ?? 'notifications'} size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm', unread ? 'font-semibold text-foreground' : 'text-body')}>{n.title}</span>
          {n.body && <span className="block truncate text-xs text-muted-foreground">{n.body}</span>}
          <span className="block text-xs text-muted-foreground">
            {n.actorName ? `${n.actorName} · ` : ''}
            {timeAgo(n.createdAt)}
          </span>
        </span>
        {unread && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
      </button>
    </li>
  );
}

/**
 * The bell: unread count, the latest notifications, mark as read. It refreshes live when the
 * gateway says a notification arrived for you.
 */
export function NotificationBell({ placement = 'bar' }: { placement?: 'bar' | 'rail' }) {
  const me = useMe();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const inbox = useData('notifications', () => unwrap(client.GET('/api/v1/notifications')), sampleInbox);
  const unread = inbox.data?.unread ?? 0;
  const items = inbox.data?.items ?? [];

  useRealtimeEvent((e) => {
    if (e.type === 'notification.created' && e.payload.recipientId === me.user.membershipId) void inbox.reload();
  });

  async function openItem(n: AppNotification) {
    setOpen(false);
    if (!n.readAt) {
      try {
        await unwrap(client.POST('/api/v1/notifications/{id}/read', { params: { path: { id: n.id } } }));
        void inbox.reload();
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
    if (n.link) router.push(n.link);
  }

  async function readAll() {
    try {
      await unwrap(client.POST('/api/v1/notifications/read-all'));
      void inbox.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  const count = unread > 0 && (
    <span
      aria-hidden
      className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-xs font-semibold text-destructive-foreground"
    >
      {unread > 9 ? '9+' : unread}
    </span>
  );

  const trigger =
    placement === 'rail' ? (
      <button
        type="button"
        aria-label={label}
        className="relative flex size-9 items-center justify-center rounded-full text-sidebar-foreground transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name="notifications" size={20} />
        {count}
      </button>
    ) : (
      <Button variant="ghost" size="icon" aria-label={label} className="relative">
        <Icon name="notifications" size={20} />
        {count}
      </Button>
    );

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void inbox.reload();
      }}
    >
      {placement === 'rail' ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">Notifications</TooltipContent>
        </Tooltip>
      ) : (
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      )}
      <PopoverContent
        side={placement === 'rail' ? 'right' : 'bottom'}
        align={placement === 'rail' ? 'end' : 'end'}
        className="w-80 p-0"
        aria-label="Notifications"
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <h2 className="font-display text-sm font-semibold text-foreground">Notifications</h2>
          {unread > 0 && (
            <Button variant="ghost" size="sm" onClick={() => void readAll()}>
              Mark all read
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <div className="p-4">
            <EmptyState icon="notifications" title="You’re all caught up" description="New activity that involves you shows up here." />
          </div>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto" aria-label="Latest notifications">
            {items.map((n) => (
              <Row key={n.id} n={n} onOpen={(x) => void openItem(x)} />
            ))}
          </ul>
        )}
        <div className="border-t border-border px-4 py-2">
          <Button
            variant="link"
            size="sm"
            className="px-0"
            onClick={() => {
              setOpen(false);
              router.push('/account/preferences');
            }}
          >
            Notification settings
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
