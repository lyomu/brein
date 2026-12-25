'use client';

import { useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  cn,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { searchChat, type Channel, type Hit } from '@/lib/chat';
import { usePresence } from '@/lib/realtime';

import { channelIcon, otherPerson } from './conversation';

export type ChatView = 'channels' | 'dms' | 'threads' | 'announcements' | 'saved';

function PresenceDot({ id }: { id: string }) {
  const p = usePresence(id);
  return (
    <span
      aria-hidden
      className={cn('absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-sidebar', p === 'online' ? 'bg-[var(--presence-online)]' : p === 'away' ? 'bg-[var(--presence-away)]' : p === 'busy' ? 'bg-[var(--presence-busy)]' : 'bg-[var(--presence-offline)]')}
    />
  );
}

function Row({ c, meId, active, onPick }: { c: Channel; meId: string; active: boolean; onPick: (c: Channel) => void }) {
  const other = otherPerson(c, meId);
  const unread = c.unread > 0 && !c.muted;
  const count = c.kind !== 'channel' && unread;
  return (
    <li>
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={() => onPick(c)}
        className={cn(
          'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm',
          active ? 'bg-primary text-primary-foreground' : 'text-body hover:bg-sidebar-hover',
          c.muted && !active && 'opacity-60',
        )}
      >
        {other ? (
          <span className="relative shrink-0">
            <Avatar size="sm"><AvatarFallback name={other.name} /></Avatar>
            <PresenceDot id={other.id} />
          </span>
        ) : c.kind === 'group' ? (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-2xs font-semibold text-body">{c.members.length}</span>
        ) : (
          <Icon name={channelIcon(c)} size={16} className="shrink-0" />
        )}
        <span className={cn('min-w-0 flex-1 truncate', unread && !active && 'font-bold text-foreground')}>{c.name}</span>
        {c.muted && <Icon name="notifications_off" size={14} className="shrink-0" />}
        {count && (
          <span className={cn('rounded-full px-1.5 text-2xs font-bold tabular-nums', active ? 'bg-primary-foreground text-primary' : 'bg-destructive text-destructive-foreground')}>
            {c.unread > 99 ? '99+' : c.unread}<span className="sr-only"> unread</span>
          </span>
        )}
      </button>
    </li>
  );
}

function Section({ id, title, children, action }: { id: string; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section aria-labelledby={`chat-sec-${id}`} className="mt-3">
      <div className="group flex items-center gap-1 px-1">
        <button id={`chat-sec-${id}`} type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex flex-1 items-center gap-1 rounded-md px-1 py-1 text-left text-xs font-semibold text-muted-foreground hover:text-foreground">
          <Icon name={open ? 'arrow_drop_down' : 'arrow_right'} size={18} /> {title}
        </button>
        {action}
      </div>
      {open && <ul className="mt-0.5 space-y-px">{children}</ul>}
    </section>
  );
}

export interface SidebarProps {
  channels: Channel[];
  meId: string;
  view: ChatView;
  selected: string | null;
  onPick: (c: Channel) => void;
  onView: (v: 'threads' | 'saved') => void;
  onNewMessage: () => void;
  onNewChannel: () => void;
  onBrowse: () => void;
  onHit: (h: Hit) => void;
  className?: string;
}

export function ChatSidebar({ channels, meId, view, selected, onPick, onView, onNewMessage, onNewChannel, onBrowse, onHit, className }: SidebarProps) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const announcements = channels.filter((c) => c.kind === 'channel' && c.announcement && (c.joined || c.id === selected));
  const rooms = channels.filter((c) => c.kind === 'channel' && !c.announcement && (c.joined || c.id === selected));
  const people = channels.filter((c) => c.kind !== 'channel').sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim().length < 2) return setHits(null);
    try {
      setHits(await searchChat(q.trim()));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <nav aria-label="Conversations" className={cn('flex min-h-0 flex-col border-r border-border bg-sidebar', className)}>
      <header className="flex h-14 shrink-0 items-center justify-between px-4">
        <h1 className="text-lg font-bold text-foreground">Chat</h1>
        <Button size="icon-sm" variant="ghost" aria-label="New message" onClick={onNewMessage}><Icon name="edit_square" /></Button>
      </header>
      <form onSubmit={search} role="search" className="px-3 pb-2">
        <div className="relative">
          <Icon name="search" size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="chat-search" className="sr-only">Search messages</label>
          <Input id="chat-search" type="search" placeholder="Search messages" className="h-8 pl-8" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setHits(null); }} />
        </div>
      </form>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {hits ? (
          <section aria-label="Search results" className="pt-1">
            <div className="flex items-center justify-between px-2 pb-1">
              <p className="text-xs text-muted-foreground">{hits.length === 0 ? 'Nothing found.' : hits.length === 1 ? '1 message' : `${hits.length} messages`}</p>
              <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => { setHits(null); setQ(''); }}>Clear</button>
            </div>
            <ul className="space-y-1">
              {hits.map((h) => (
                <li key={h.messageId}>
                  <button type="button" className="w-full rounded-md p-2 text-left text-sm hover:bg-sidebar-hover" onClick={() => onHit(h)}>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Icon name={h.kind === 'channel' ? 'tag' : 'chat'} size={14} /> {h.channelName || 'Direct message'}
                    </span>
                    <span className="block truncate text-foreground"><span className="font-semibold">{h.authorName}:</span> {h.snippet.replace(/<[^>]+>/g, '')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <>
            <ul className="space-y-px">
              {([['threads', 'Threads', 'forum'], ['saved', 'Saved', 'bookmark']] as const).map(([v, label, icon]) => (
                <li key={v}>
                  <button
                    type="button"
                    aria-current={view === v && !selected ? 'page' : undefined}
                    onClick={() => onView(v)}
                    className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm', view === v && !selected ? 'bg-primary text-primary-foreground' : 'text-body hover:bg-sidebar-hover')}
                  >
                    <Icon name={icon} size={16} /> {label}
                  </button>
                </li>
              ))}
            </ul>

            {announcements.length > 0 && (
              <Section id="announcements" title="Announcements">
                {announcements.map((c) => <Row key={c.id} c={c} meId={meId} active={c.id === selected} onPick={onPick} />)}
              </Section>
            )}

            <Section
              id="channels"
              title="Channels"
              action={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label="Add channels" className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-hover hover:text-foreground">
                      <Icon name="add" size={16} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={onNewChannel}><Icon name="add" size={16} /> Create a channel</DropdownMenuItem>
                    <DropdownMenuItem onSelect={onBrowse}><Icon name="explore" size={16} /> Browse channels</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            >
              {rooms.map((c) => <Row key={c.id} c={c} meId={meId} active={c.id === selected} onPick={onPick} />)}
              <li>
                <button type="button" onClick={onBrowse} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-sidebar-hover hover:text-foreground">
                  <Icon name="explore" size={16} /> Browse channels
                </button>
              </li>
            </Section>

            <Section
              id="dms"
              title="Direct messages"
              action={
                <button type="button" aria-label="New direct message" onClick={onNewMessage} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-hover hover:text-foreground">
                  <Icon name="add" size={16} />
                </button>
              }
            >
              {people.map((c) => <Row key={c.id} c={c} meId={meId} active={c.id === selected} onPick={onPick} />)}
              {people.length === 0 && <li className="px-2 py-1 text-xs text-muted-foreground">No direct messages yet.</li>}
              <li>
                <button type="button" onClick={onNewMessage} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-sidebar-hover hover:text-foreground">
                  <Icon name="person_add" size={16} /> Message someone
                </button>
              </li>
            </Section>
          </>
        )}
      </div>
    </nav>
  );
}
