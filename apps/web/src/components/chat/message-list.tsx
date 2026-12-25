'use client';

import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from '@company-brain/design-system';

import type { Channel, ChatFile, Message } from '@/lib/chat';

import { MessageItem, relativeDay } from './message-item';

const GROUP_MS = 5 * 60 * 1000;

/** Whether a message joins the one before it (same person, same day, within five minutes). */
function joins(prev: Message | undefined, m: Message) {
  if (!prev || prev.authorId !== m.authorId || prev.deleted || m.deleted) return false;
  if (prev.replyCount > 0 || m.pinned) return false;
  const a = new Date(prev.createdAt);
  const b = new Date(m.createdAt);
  return a.toDateString() === b.toDateString() && b.getTime() - a.getTime() < GROUP_MS;
}

export interface ListProps {
  channel: Channel;
  messages: Message[];
  meId: string;
  /** When the person last read this conversation, as it was when they opened it: draws the New line. */
  readUpTo?: string | null;
  highlightId?: string | null;
  inThread?: boolean;
  hasOlder?: boolean;
  hasNewer?: boolean;
  loading?: boolean;
  editingId: string | null;
  onEdit: (id: string | null) => void;
  onLoadOlder?: () => void;
  onLoadNewer?: () => void;
  onOpenThread?: (m: Message) => void;
  onUpdated: (m: Message) => void;
  onImage: (f: ChatFile) => void;
  header?: ReactNode;
  empty?: ReactNode;
}

export function MessageList(p: ListProps) {
  const { messages, meId } = p;
  const box = useRef<HTMLDivElement>(null);
  const first = useRef<string | null>(null);
  const last = useRef<string | null>(null);
  const height = useRef(0);
  const nearBottom = useRef(true);
  const jumped = useRef<string | null>(null);

  // keeps the view where the reader expects: at the bottom for new messages, still for older ones loaded above, on a linked message
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = messages[0]?.id ?? null;
    const l = messages.at(-1)?.id ?? null;
    if (p.highlightId && jumped.current !== p.highlightId && messages.some((m) => m.id === p.highlightId)) {
      jumped.current = p.highlightId;
      el.ownerDocument.getElementById(`msg-${p.highlightId}`)?.scrollIntoView?.({ block: 'center' });
    } else if (first.current && f !== first.current && l === last.current) {
      el.scrollTop += el.scrollHeight - height.current;
    } else if (l !== last.current && (last.current === null || nearBottom.current || messages.at(-1)?.authorId === meId)) {
      if (!p.highlightId || jumped.current === p.highlightId) el.scrollTop = el.scrollHeight;
    }
    first.current = f;
    last.current = l;
    height.current = el.scrollHeight;
  }, [messages, meId, p.highlightId]);

  function onScroll() {
    const el = box.current;
    if (!el) return;
    nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 240 && p.hasOlder && !p.loading) p.onLoadOlder?.();
    if (nearBottom.current && p.hasNewer && !p.loading) p.onLoadNewer?.();
  }

  const readAt = p.readUpTo ? new Date(p.readUpTo).getTime() : null;
  const firstNew = readAt === null ? -1 : messages.findIndex((m) => m.authorId !== meId && new Date(m.createdAt).getTime() > readAt && !m.deleted);

  return (
    <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto pb-3" aria-busy={p.loading || undefined}>
      {p.hasOlder ? (
        <div className="flex justify-center py-3">
          <button type="button" onClick={p.onLoadOlder} disabled={p.loading} className="text-xs text-muted-foreground hover:text-foreground">
            {p.loading ? 'Loading…' : 'Load earlier messages'}
          </button>
        </div>
      ) : (
        p.header
      )}
      {messages.length === 0 && !p.loading && p.empty}
      <ul aria-label={p.inThread ? 'Replies' : 'Messages'}>
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
          const isNew = i === firstNew;
          return (
            <Fragment key={m.id}>
              {newDay && !p.inThread && (
                <li className="sticky top-0 z-[5] my-2 flex items-center px-5">
                  <span className="h-px flex-1 bg-border" />
                  <span className="rounded-full border border-border bg-background px-3 py-0.5 text-xs font-semibold text-foreground shadow-sm">{relativeDay(m.createdAt)}</span>
                  <span className="h-px flex-1 bg-border" />
                </li>
              )}
              {isNew && (
                <li className="my-1 flex items-center gap-2 px-5">
                  <span className="h-px flex-1 bg-destructive" />
                  <span className="text-xs font-semibold text-destructive">New<span className="sr-only"> messages</span></span>
                </li>
              )}
              <MessageItem
                m={m}
                channel={p.channel}
                meId={meId}
                compact={!newDay && !isNew && joins(prev, m)}
                highlight={m.id === p.highlightId}
                inThread={p.inThread}
                editing={p.editingId === m.id}
                onEdit={p.onEdit}
                onOpenThread={p.onOpenThread}
                onUpdated={p.onUpdated}
                onImage={p.onImage}
              />
            </Fragment>
          );
        })}
      </ul>
      {p.hasNewer && (
        <div className="flex justify-center py-3">
          <button type="button" onClick={p.onLoadNewer} disabled={p.loading} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <Icon name="arrow_downward" size={14} /> Load newer messages
          </button>
        </div>
      )}
    </div>
  );
}
