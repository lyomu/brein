'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/lib/nav';
import { Button, EmptyState, Icon, cn, toast } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { errorMessage } from '@/lib/api';
import { listChannels, listSaved, markRead, myThreads, roomToken, saveMessage, type Channel, type Hit, type Message } from '@/lib/chat';
import { useRealtimeEvent, useRealtimeSocket } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { BrowseChannels, NewChat, type NewKind } from './chat-dialogs';
import { ChatText } from './chat-markdown';
import { useHideTabBar } from '@/components/shell/mobile-chrome';
import { ChatSidebar, type ChatView } from './chat-sidebar';
import { Conversation } from './conversation';
import { fullDate, relativeDay, timeOf } from './message-item';

export type ChatMode = ChatView;
const ROUTES: Record<ChatView, string> = {
  channels: '/communication/channels',
  dms: '/communication/dms',
  threads: '/communication/threads',
  announcements: '/communication/announcements',
  saved: '/communication/saved',
};

/** Who is typing in a conversation, over the gateway's room channel. Silent when there is no socket. */
function useRoom(channelId: string | null) {
  const socket = useRealtimeSocket();
  const [typers, setTypers] = useState<Record<string, string>>({});
  const room = useRef<ReturnType<NonNullable<typeof socket>['channel']> | null>(null);
  const last = useRef(0);
  const me = useMe();

  useEffect(() => {
    setTypers({});
    if (!socket || !channelId) return;
    let closed = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    void roomToken(channelId)
      .then((t) => {
        if (closed) return;
        const ch = socket.channel(t.topic, { token: t.token });
        ch.on('typing', (p: { member: string; name: string }) => {
          if (p.member === me.user.membershipId) return;
          setTypers((cur) => ({ ...cur, [p.member]: p.name }));
          timers.push(setTimeout(() => setTypers((cur) => { const { [p.member]: _gone, ...rest } = cur; return rest; }), 4000));
        });
        ch.join();
        room.current = ch;
      })
      .catch(() => undefined);
    return () => {
      closed = true;
      timers.forEach(clearTimeout);
      room.current?.leave();
      room.current = null;
    };
  }, [socket, channelId, me.user.membershipId]);

  return {
    typers: Object.values(typers),
    sendTyping: () => {
      const now = Date.now();
      if (room.current && now - last.current > 2000) {
        last.current = now;
        room.current.push('typing', {});
      }
    },
  };
}

export function ChatPage({ mode }: { mode: ChatMode }) {
  const me = useMe();
  const meId = me.user.membershipId;
  const params = useSearchParams();
  const router = useRouter();
  const [sel, setSel] = useState<string | null>(params?.get('c') ?? null);
  const [jump, setJump] = useState<string | null>(params?.get('m') ?? null);
  const [thread, setThread] = useState<Message | null>(null);
  const [creating, setCreating] = useState<NewKind | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const channels = useData('chat-channels', () => listChannels(), []);
  const all = Array.isArray(channels.data) ? channels.data : [];
  const current = all.find((c) => c.id === sel) ?? null;
  // An open conversation has its composer at the bottom: on a phone it takes the tab bar's place.
  useHideTabBar(!!current);
  const { typers, sendTyping } = useRoom(sel);

  // the "+" menu's New message arrives here with ?new=1; the address is tidied so a refresh doesn't ask again
  const wantsNew = params?.get('new') === '1';
  useEffect(() => {
    if (!wantsNew) return;
    setCreating(mode === 'channels' ? 'channel' : 'message');
    window.history.replaceState(null, '', window.location.pathname);
  }, [wantsNew, mode]);

  // a link to another conversation (a notification, a search result) picks it here
  const linked = params?.get('c') ?? null;
  const linkedMessage = params?.get('m') ?? null;
  useEffect(() => {
    if (!linked) return;
    setSel(linked);
    setJump(linkedMessage);
  }, [linked, linkedMessage]);

  // a thread asked for along with its conversation (from the Threads list) opens once the conversation does
  const pendingThread = useRef<Message | null>(null);
  useEffect(() => {
    setThread(pendingThread.current);
    pendingThread.current = null;
    if (sel) void markRead(sel).then(() => channels.reload()).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useRealtimeEvent((e) => {
    if (e.type !== 'chat.message') return;
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void channels.reload(), 300);
  });

  function open(c: Channel, messageId: string | null = null) {
    setSel(c.id);
    setJump(messageId);
    const path = window.location.pathname;
    window.history.replaceState(null, '', `${path}?c=${c.id}${messageId ? `&m=${messageId}` : ''}`);
  }

  function openById(channelId: string, messageId: string | null) {
    setSel(channelId);
    setJump(messageId);
    window.history.replaceState(null, '', `${window.location.pathname}?c=${channelId}${messageId ? `&m=${messageId}` : ''}`);
  }

  function showView(v: 'threads' | 'saved') {
    if (v === mode) {
      setSel(null);
      setJump(null);
      window.history.replaceState(null, '', window.location.pathname);
    } else {
      router.push(ROUTES[v]);
    }
  }

  function back() {
    setSel(null);
    setJump(null);
    window.history.replaceState(null, '', window.location.pathname);
  }

  const listView = !current && (mode === 'threads' || mode === 'saved');

  return (
    <div className="flex h-full min-h-0">
      <ChatSidebar
        channels={all}
        meId={meId}
        view={mode}
        selected={sel}
        onPick={(c) => open(c)}
        onView={showView}
        onNewMessage={() => setCreating('message')}
        onNewChannel={() => setCreating(mode === 'announcements' ? 'announcement' : 'channel')}
        onBrowse={() => setBrowsing(true)}
        onHit={(h: Hit) => openById(h.channelId, h.messageId)}
        className={cn('w-full shrink-0 md:flex md:w-64 xl:w-72', current || listView ? 'hidden' : 'flex')}
      />

      <main aria-label="Conversation" className={cn('min-w-0 flex-1 flex-col md:flex', current || listView ? 'flex' : 'hidden')}>
        {channels.error && <p role="alert" className="px-4 pt-3 text-sm text-destructive">{channels.error}</p>}
        {current ? (
          <Conversation
            key={`${current.id}:${jump ?? ''}`}
            channel={current}
            meId={meId}
            jumpTo={jump}
            typers={typers}
            onTyping={sendTyping}
            onChannelsChanged={() => void channels.reload()}
            onBack={back}
            thread={thread}
            onOpenThread={setThread}
          />
        ) : mode === 'threads' ? (
          <ThreadsView channels={all} meId={meId} onBack={back} onOpen={(t) => { pendingThread.current = t.root; if (t.channelId === sel) setThread(t.root); openById(t.channelId, null); }} />
        ) : mode === 'saved' ? (
          <SavedView meId={meId} onBack={back} onOpen={(channelId, messageId) => openById(channelId, messageId)} />
        ) : (
          <Welcome mode={mode} onNewMessage={() => setCreating('message')} onBrowse={() => setBrowsing(true)} onNewChannel={() => setCreating('channel')} />
        )}
      </main>

      <NewChat
        kind={creating ?? 'message'}
        open={creating !== null}
        onOpenChange={(v) => !v && setCreating(null)}
        onDone={(c) => { setCreating(null); setBrowsing(false); void channels.reload(); open(c); }}
      />
      <BrowseChannels
        open={browsing}
        onOpenChange={setBrowsing}
        channels={all}
        onOpen={(c) => { setBrowsing(false); open(c); }}
        onCreate={() => { setBrowsing(false); setCreating('channel'); }}
        onJoined={() => void channels.reload()}
      />
    </div>
  );
}

function Welcome({ mode, onNewMessage, onBrowse, onNewChannel }: { mode: ChatMode; onNewMessage: () => void; onBrowse: () => void; onNewChannel: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <span className="flex size-16 items-center justify-center rounded-2xl bg-primary-subtle text-primary-subtle-foreground"><Icon name="forum" size={32} /></span>
      <div className="max-w-sm space-y-1">
        <h2 className="text-xl font-bold text-foreground">{mode === 'dms' ? 'Your direct messages' : mode === 'announcements' ? 'Announcements' : 'Pick up a conversation'}</h2>
        <p className="text-sm text-body">Choose a channel or a person on the left, or start something new.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onNewMessage}><Icon name="edit_square" size={16} /> New message</Button>
        <Button variant="secondary" onClick={onBrowse}><Icon name="explore" size={16} /> Browse channels</Button>
        <Button variant="ghost" onClick={onNewChannel}><Icon name="add" size={16} /> Create a channel</Button>
      </div>
    </div>
  );
}

function ListHeader({ title, icon, onBack, children }: { title: string; icon: string; onBack: () => void; children?: React.ReactNode }) {
  return (
    <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-4">
      <Button size="icon-sm" variant="ghost" className="md:hidden" aria-label="Back to conversations" onClick={onBack}><Icon name="arrow_back" /></Button>
      <Icon name={icon} size={20} className="text-muted-foreground" />
      <h2 className="text-base font-bold text-foreground">{title}</h2>
      {children}
    </header>
  );
}

function ThreadsView({ channels, meId, onBack, onOpen }: {
  channels: Channel[]; meId: string; onBack: () => void; onOpen: (t: { channelId: string; root: Message }) => void;
}) {
  const threads = useData('chat-threads', () => myThreads(), []);
  useRealtimeEvent((e) => {
    if (e.type === 'chat.message' && e.payload.parentId) void threads.reload();
  });
  const list = Array.isArray(threads.data) ? threads.data : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListHeader title="Threads" icon="forum" onBack={onBack} />
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 p-4">
        {threads.error && <p role="alert" className="text-sm text-destructive">{threads.error}</p>}
        {list.length === 0 && !threads.error ? (
          <EmptyState className="py-16" icon="forum" title="No threads yet" description="Threads you start or reply to show up here, newest first." />
        ) : (
          <ul aria-label="Your threads" className="mx-auto max-w-3xl space-y-3">
            {list.map((t) => {
              const channel = channels.find((c) => c.id === t.channelId);
              return (
                <li key={t.root.id} className="rounded-xl border border-border bg-card shadow-sm">
                  <button type="button" onClick={() => onOpen(t)} className="block w-full p-4 text-left hover:bg-muted/40">
                    <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                      <Icon name={t.kind === 'channel' ? 'tag' : 'chat'} size={14} /> {t.channelName || channel?.name || 'Direct message'}
                    </p>
                    <div className="mt-2 flex gap-3">
                      <PersonAvatar membershipId={t.root.authorId} name={t.root.authorName} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-baseline gap-2">
                          <span className="text-sm font-bold text-foreground">{t.root.authorName}</span>
                          <time className="text-xs text-muted-foreground" dateTime={t.root.createdAt} title={fullDate(t.root.createdAt)}>{relativeDay(t.root.createdAt)}</time>
                        </p>
                        <ChatText body={t.root.body} mentions={t.root.mentions} meId={meId} className="line-clamp-3" />
                        <p className="mt-2 text-xs font-semibold text-primary">
                          {t.root.replyCount === 1 ? '1 reply' : `${t.root.replyCount} replies`}
                          {t.root.lastReplyAt && <span className="font-normal text-muted-foreground"> · last {relativeDay(t.root.lastReplyAt).toLowerCase()} at {timeOf(t.root.lastReplyAt)}</span>}
                        </p>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function SavedView({ meId, onBack, onOpen }: { meId: string; onBack: () => void; onOpen: (channelId: string, messageId: string) => void }) {
  const saved = useData('chat-saved', () => listSaved(), []);
  const list = Array.isArray(saved.data) ? saved.data : [];

  async function remove(id: string) {
    try {
      await saveMessage(id, false);
      await saved.reload();
      toast('Removed from saved.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListHeader title="Saved for later" icon="bookmark" onBack={onBack}>
        <span className="text-xs text-muted-foreground">Only you see what you save.</span>
      </ListHeader>
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 p-4">
        {saved.error && <p role="alert" className="text-sm text-destructive">{saved.error}</p>}
        {list.length === 0 && !saved.error ? (
          <EmptyState className="py-16" icon="bookmark" title="Nothing saved yet" description="Save a message from its actions to come back to it here." />
        ) : (
          <ul aria-label="Saved messages" className="mx-auto max-w-3xl space-y-3">
            {list.map((s) => (
              <li key={s.message.id} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                    <Icon name={s.kind === 'channel' ? 'tag' : 'chat'} size={14} /> {s.channelName || 'Direct message'}
                    <span className="font-normal">· saved {relativeDay(s.savedAt).toLowerCase()}</span>
                  </p>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => onOpen(s.message.channelId, s.message.id)}>Open</Button>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${s.message.authorName}'s message from saved`} onClick={() => void remove(s.message.id)}>
                      <Icon name="bookmark_remove" size={16} />
                    </Button>
                  </div>
                </div>
                <div className="mt-2 flex gap-3">
                  <PersonAvatar membershipId={s.message.authorId} name={s.message.authorName} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span className="text-sm font-bold text-foreground">{s.message.authorName}</span>
                      <time className="text-xs text-muted-foreground" dateTime={s.message.createdAt} title={fullDate(s.message.createdAt)}>{relativeDay(s.message.createdAt)} at {timeOf(s.message.createdAt)}</time>
                    </p>
                    <ChatText body={s.message.body} mentions={s.message.mentions} meId={meId} />
                    {s.message.files.length > 0 && <p className="mt-1 text-xs text-muted-foreground"><Icon name="attach_file" size={14} /> {s.message.files.length === 1 ? '1 file' : `${s.message.files.length} files`}</p>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
