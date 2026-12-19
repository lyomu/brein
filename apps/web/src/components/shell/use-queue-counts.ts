'use client';

import { useEffect } from 'react';

import { queueCounts, type QueueCounts } from '@/lib/inbox';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

/**
 * Live counts for the Inbox, Reviews and Drafts badges (ADR 0038). One cheap request, refreshed when
 * a notification reaches the person, when a task changes, and when they move to another page
 * (they may have just acted on something). Pass `enabled: false` where no badge is shown.
 */
export function useQueueCounts(enabled: boolean, pathname: string): QueueCounts | null {
  const me = useMe();
  const { data, reload } = useData(enabled ? 'work-queue-counts' : null, () => queueCounts(), null);
  useRealtimeEvent((e) => {
    if (!enabled) return;
    if (e.type === 'work.task_changed') void reload();
    if (e.type === 'notification.created' && e.payload.recipientId === me.user.membershipId) void reload();
  });
  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, pathname, reload]);
  return data;
}
