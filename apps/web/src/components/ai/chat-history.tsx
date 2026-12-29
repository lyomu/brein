'use client';

import { useEffect } from 'react';
import Link, { useRouter } from '@/lib/nav';
import { useSearchParams } from 'next/navigation';
import { cn, Icon, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  HISTORY_CHANGED,
  announceHistoryChanged,
  deleteConversation,
  listConversations,
  sampleConversations,
  type ConversationSummary,
} from '@/lib/assistant';
import { useData } from '@/lib/use-data';

/** Today, yesterday, or the date, so a list of chats reads at a glance. */
function when(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * The person's own Company AI chats, newest first. Opening one puts its id in the address
 * (?c=...), which the page reads; deleting the open one starts a fresh chat.
 */
export function ChatHistory({ onOpen, className }: { onOpen?: () => void; className?: string }) {
  const router = useRouter();
  const activeId = useSearchParams().get('c');
  const chats = useData('ai-conversations', listConversations, sampleConversations);

  // The page announces a new or changed chat; load the list again when it does.
  useEffect(() => {
    const reload = () => void chats.reload();
    window.addEventListener(HISTORY_CHANGED, reload);
    return () => window.removeEventListener(HISTORY_CHANGED, reload);
  }, [chats]);

  async function remove(chat: ConversationSummary) {
    try {
      await deleteConversation(chat.id);
      announceHistoryChanged();
      if (chat.id === activeId) router.push('/ai');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const list = chats.data ?? [];
  return (
    <div className={className}>
      <p className="mb-1 px-2.5 text-sm font-medium text-sidebar-muted">Chats</p>
      {chats.error && (
        <p role="alert" className="px-2.5 text-sm text-destructive">
          {chats.error}
        </p>
      )}
      {chats.data && list.length === 0 && !chats.error && (
        <p className="px-2.5 py-1 text-sm text-sidebar-muted">Your chats will appear here.</p>
      )}
      <ul aria-label="Your chats" className="space-y-0.5">
        {list.map((chat) => {
          const active = chat.id === activeId;
          return (
            <li key={chat.id} className="group relative">
              <Link
                href={`/ai?c=${encodeURIComponent(chat.id)}`}
                aria-current={active ? 'page' : undefined}
                onClick={onOpen}
                className={cn(
                  'flex h-9 items-center gap-2 rounded-md pr-9 pl-2.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-sidebar-accent font-medium text-sidebar-foreground-active'
                    : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-sidebar-foreground-active',
                )}
              >
                <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                <span className="shrink-0 text-sm text-sidebar-muted">{when(chat.updatedAt)}</span>
              </Link>
              <button
                type="button"
                onClick={() => void remove(chat)}
                aria-label={`Delete chat: ${chat.title}`}
                className="absolute top-1 right-1 flex size-7 items-center justify-center rounded text-sidebar-muted opacity-0 touch:opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-sidebar-hover hover:text-sidebar-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="delete" size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
