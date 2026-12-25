'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Badge,
  Button,
  Checkbox,
  CheckField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Heading,
  Icon,
  Input,
  Label,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { PeoplePicker } from '@/components/people/people-picker';
import { PersonAvatar } from '@/components/people/person-avatar';
import { client, errorMessage, unwrap } from '@/lib/api';
import {
  REACTIONS, addToChannel, createChannel, createGroup, deleteMessage, editMessage, fileUrl, getChannel, getThread, joinChannel, kb, leaveChannel, listChannels, listMessages,
  markRead, myThreads, openDm, postMessage, react, roomToken, searchChat, updateChannel, uploadFile, when,
  type Channel, type ChatFile, type Hit, type Message,
} from '@/lib/chat';
import { useRealtimeEvent, useRealtimeSocket } from '@/lib/realtime';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

export type ChatMode = 'channels' | 'dms' | 'threads' | 'announcements';
const TITLES: Record<ChatMode, string> = { channels: 'Channels', dms: 'Direct messages', threads: 'Threads', announcements: 'Announcements' };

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
  const params = useSearchParams();
  const [sel, setSel] = useState<string | null>(params?.get('c') ?? null);
  const [threadRoot, setThreadRoot] = useState<Message | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [creating, setCreating] = useState(false);

  // The "+" menu's New message arrives here with ?new=1; the address is tidied so a refresh doesn't ask again.
  const wantsNew = mode === 'dms' && params?.get('new') === '1';
  useEffect(() => {
    if (!wantsNew) return;
    setCreating(true);
    window.history.replaceState(null, '', window.location.pathname);
  }, [wantsNew]);

  const channels = useData('chat-channels', () => listChannels(), []);
  const threads = useData(mode === 'threads' ? 'chat-threads' : null, () => myThreads(), []);
  const all = Array.isArray(channels.data) ? channels.data : [];
  const shown = all.filter((c) => (mode === 'dms' ? c.kind !== 'channel' : mode === 'announcements' ? c.announcement : c.kind === 'channel'));
  const current = all.find((c) => c.id === sel) ?? null;
  const messages = useData(sel ? `chat-messages-${sel}` : null, () => listMessages(sel!), []);
  const thread = useData(threadRoot ? `chat-thread-${threadRoot.id}` : null, () => getThread(threadRoot!.id), []);
  const { typers, sendTyping } = useRoom(sel);

  useRealtimeEvent((e) => {
    if (e.type !== 'chat.message') return;
    void channels.reload();
    if (e.payload.channelId === sel) {
      void messages.reload();
      void markRead(String(sel)).catch(() => undefined);
    }
    if (threadRoot && (e.payload.parentId === threadRoot.id || e.payload.messageId === threadRoot.id)) void thread.reload();
    if (mode === 'threads') void threads.reload();
  });

  useEffect(() => {
    if (sel) void markRead(sel).then(() => channels.reload()).catch(() => undefined);
    setThreadRoot(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim().length < 2) return setHits(null);
    try {
      setHits(await searchChat(q.trim()));
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  const list = Array.isArray(messages.data) ? messages.data : [];
  const replies = Array.isArray(thread.data) ? thread.data : [];
  const ts = Array.isArray(threads.data) ? threads.data : [];

  return (
    <div className="flex h-full min-h-0">
      <aside aria-label={TITLES[mode]} className="flex w-72 shrink-0 flex-col border-r border-border">
        <header className="flex shrink-0 items-center justify-between px-4 pb-3 pt-5">
          <Heading size="page">{TITLES[mode]}</Heading>
          {mode !== 'threads' && (
            <Button size="icon-sm" variant="ghost" aria-label={mode === 'dms' ? 'New message' : 'New channel'} onClick={() => setCreating(true)}>
              <Icon name="add" />
            </Button>
          )}
        </header>
        <form onSubmit={search} role="search" className="border-b border-border px-4 pb-3">
          <Label htmlFor="chat-search" className="sr-only">Search messages</Label>
          <Input id="chat-search" placeholder="Search messages" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {hits && (
            <section aria-label="Search results" className="border-b border-border p-2">
              <p className="mb-1 text-xs text-muted-foreground">{hits.length === 0 ? 'Nothing found.' : `${hits.length} found`}</p>
              <ul className="space-y-1">
                {hits.map((h) => (
                  <li key={h.messageId}>
                    <button type="button" className="w-full rounded-md p-2 text-left text-sm hover:bg-muted" onClick={() => { setSel(h.channelId); setHits(null); }}>
                      <span className="font-medium text-foreground">{h.channelName || 'Direct message'}</span>
                      <span className="block truncate text-muted-foreground">{h.authorName}: {h.snippet.replace(/<[^>]+>/g, '')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {mode === 'threads' ? (
            <ul className="p-2">
              {ts.length === 0 && <li className="p-2 text-xs text-muted-foreground">No threads yet. Reply to a message to start one.</li>}
              {ts.map((t) => (
                <li key={t.root.id}>
                  <button type="button" className="w-full rounded-md p-2 text-left text-sm hover:bg-muted" onClick={() => { setSel(t.channelId); setThreadRoot(t.root); }}>
                    <span className="font-medium text-foreground">{t.channelName}</span>
                    <span className="block truncate text-muted-foreground">{t.root.authorName}: {t.root.body}</span>
                    <span className="text-muted-foreground">{t.root.replyCount} {t.root.replyCount === 1 ? 'reply' : 'replies'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="p-2">
              {shown.length === 0 && (
                <li>
                  <EmptyState
                    className="py-8"
                    icon={mode === 'dms' ? 'chat' : 'tag'}
                    title={mode === 'dms' ? 'No conversations yet' : 'Nothing here yet'}
                    description={mode === 'dms' ? 'Message one person, or several at once.' : 'Create a channel to get people talking.'}
                    cta={{ label: mode === 'dms' ? 'New message' : 'New channel', onClick: () => setCreating(true) }}
                  />
                </li>
              )}
              {shown.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={c.id === sel ? 'true' : undefined}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted ${c.id === sel ? 'bg-muted' : ''}`}
                    onClick={() => setSel(c.id)}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Icon name={c.kind === 'dm' ? 'person' : c.kind === 'group' ? 'group' : c.isPrivate ? 'lock' : c.announcement ? 'campaign' : 'tag'} />
                      <span className={`truncate ${c.unread > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>{c.name}</span>
                    </span>
                    {c.unread > 0 && !c.muted && <Badge>{c.unread}</Badge>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <section aria-label="Conversation" className="flex min-w-0 flex-1 flex-col">
        {!current ? (
          <div className="p-6"><EmptyState icon="forum" title="Pick a conversation" description="Choose a channel or person on the left, or start a new one." /></div>
        ) : (
          <Conversation
            channel={current}
            messages={list}
            error={messages.error}
            typers={typers}
            onTyping={sendTyping}
            onChanged={() => { void messages.reload(); void channels.reload(); }}
            onOpenThread={setThreadRoot}
            meId={me.user.membershipId}
          />
        )}
      </section>

      <NewChat mode={mode} open={creating} onOpenChange={setCreating} onDone={(c) => { setCreating(false); void channels.reload(); setSel(c.id); }} />

      {threadRoot && current && (
        <aside aria-label="Thread" className="flex w-80 shrink-0 flex-col border-l border-border">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-3">
            <Heading size="section">Thread</Heading>
            <Button size="icon-sm" variant="ghost" aria-label="Close thread" onClick={() => setThreadRoot(null)}><Icon name="close" /></Button>
          </header>
          <MessageList channelId={current.id} messages={replies} onChanged={() => { void thread.reload(); void messages.reload(); }} onOpenThread={() => undefined} meId={me.user.membershipId} inThread />
          {current.canPost && (
            <Composer channel={current} parentId={threadRoot.id} placeholder="Reply" onSent={() => { void thread.reload(); void messages.reload(); }} onTyping={sendTyping} />
          )}
        </aside>
      )}
    </div>
  );
}

function NewChat({ mode, open, onOpenChange, onDone }: { mode: ChatMode; open: boolean; onOpenChange: (open: boolean) => void; onDone: (c: Channel) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        {/* Mounted only while open, so it starts empty each time. */}
        <NewChatForm mode={mode} onCancel={() => onOpenChange(false)} onDone={onDone} />
      </DialogContent>
    </Dialog>
  );
}

function NewChatForm({ mode, onCancel, onDone }: { mode: ChatMode; onCancel: () => void; onDone: (c: Channel) => void }) {
  const me = useMe();
  const people = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [name, setName] = useState('');
  const [priv, setPriv] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const dms = mode === 'dms';
  const others = (Array.isArray(people.data) ? people.data : []).filter((p) => p.membershipId !== me.user.membershipId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (dms) onDone(picked.length === 1 ? await openDm(picked[0]!) : await createGroup(picked, name.trim() || undefined));
      else onDone(await createChannel({ name, isPrivate: priv, announcement: mode === 'announcements' }));
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label={dms ? 'New message' : 'New channel'} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{dms ? 'New message' : 'New channel'}</DialogTitle>
        <DialogDescription>{dms ? 'Pick one person, or several for a group.' : 'Channels keep a topic in one place.'}</DialogDescription>
      </DialogHeader>
      {dms ? (
        <>
          <PeoplePicker people={others} picked={picked} onChange={setPicked} />
          {picked.length > 1 && (
            <Field id="chat-group-name" label="Group name (optional)">
              <Input id="chat-group-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
        </>
      ) : (
        <>
          <Field id="chat-new-name" label="Name">
            <Input id="chat-new-name" value={name} autoFocus required onChange={(e) => setName(e.target.value)} />
          </Field>
          <CheckField id="chat-new-private" label="Private (invite only)">
            <Checkbox id="chat-new-private" checked={priv} onCheckedChange={(v) => setPriv(v === true)} />
          </CheckField>
        </>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy || (dms ? picked.length === 0 : !name.trim())}>{dms ? 'Start' : 'Create'}</Button>
      </DialogFooter>
    </form>
  );
}

function Conversation({ channel, messages, error, typers, onTyping, onChanged, onOpenThread, meId }: {
  channel: Channel; messages: Message[]; error: string | null; typers: string[]; onTyping: () => void; onChanged: () => void; onOpenThread: (m: Message) => void; meId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      onChanged();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="min-w-0">
          <Heading size="section" className="truncate">{channel.name}</Heading>
          {channel.topic && <p className="truncate text-xs text-muted-foreground">{channel.topic}</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          {channel.kind !== 'dm' && <Button size="sm" variant="ghost" onClick={() => setShowPeople(true)}><Icon name="group" size={16} /> People</Button>}
          {channel.kind === 'channel' && !channel.joined && !channel.isPrivate && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => joinChannel(channel.id))}>Join</Button>}
          {channel.kind !== 'dm' && channel.joined && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => leaveChannel(channel.id))}>Leave</Button>}
          {channel.joined && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => updateChannel(channel.id, { muted: !channel.muted }))}>{channel.muted ? 'Unmute' : 'Mute'}</Button>}
          {channel.admin && channel.kind === 'channel' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => updateChannel(channel.id, { archived: !channel.archived }))}>{channel.archived ? 'Restore' : 'Archive'}</Button>}
        </div>
      </header>
      <Dialog open={showPeople} onOpenChange={setShowPeople}>
        <DialogContent size="sm"><ChannelPeople channel={channel} onClose={() => setShowPeople(false)} onChanged={onChanged} /></DialogContent>
      </Dialog>
      {error && <p role="alert" className="px-4 pt-2 text-sm text-destructive">{error}</p>}
      <MessageList channelId={channel.id} messages={messages} onChanged={onChanged} onOpenThread={onOpenThread} meId={meId} />
      <p className="h-5 px-4 text-xs text-muted-foreground" aria-live="polite">{typers.length > 0 ? `${typers.join(', ')} ${typers.length === 1 ? 'is' : 'are'} typing…` : ''}</p>
      {channel.canPost ? (
        <Composer channel={channel} placeholder={`Message ${channel.name}`} onSent={onChanged} onTyping={onTyping} />
      ) : (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">{channel.archived ? 'This channel is archived.' : channel.announcement ? 'Only admins post here.' : 'Join to post.'}</p>
      )}
    </>
  );
}

/** Who is in a channel or group. Its admins can add more people. */
function ChannelPeople({ channel, onClose, onChanged }: { channel: Channel; onClose: () => void; onChanged: () => void }) {
  const mayAdd = channel.admin && !channel.archived;
  const people = useData(mayAdd ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const full = useData(`chat-channel-${channel.id}`, () => getChannel(channel.id), channel);
  const here = Array.isArray(full.data?.members) ? full.data.members : [];
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await addToChannel(channel.id, picked);
      toast(picked.length === 1 ? 'Added 1 person.' : `Added ${picked.length} people.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={add} aria-label="People" className="space-y-5">
      <DialogHeader>
        <DialogTitle>People in {channel.name}</DialogTitle>
        <DialogDescription>{mayAdd ? 'New people can read earlier messages too.' : 'Only an admin of this channel can add people.'}</DialogDescription>
      </DialogHeader>
      {full.error && <p role="alert" className="text-sm text-destructive">{full.error}</p>}
      <ul aria-label="Already here" className="max-h-48 space-y-2 overflow-y-auto">
        {here.map((p) => <li key={p.id} className="flex items-center gap-3 text-sm text-foreground"><PersonAvatar membershipId={p.id} name={p.name} size="sm" /> {p.name}</li>)}
      </ul>
      {mayAdd && (
        <div className="space-y-3 border-t border-border pt-5">
          <Heading as="h3" size="card">Add people</Heading>
          {people.error && <p role="alert" className="text-sm text-destructive">{people.error}</p>}
          {full.data && <PeoplePicker people={Array.isArray(people.data) ? people.data : []} exclude={here.map((p) => p.id)} picked={picked} onChange={setPicked} />}
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
        {mayAdd && <Button type="submit" disabled={busy || picked.length === 0}>Add</Button>}
      </DialogFooter>
    </form>
  );
}

function MessageList({ channelId, messages, onChanged, onOpenThread, meId, inThread }: {
  channelId: string; messages: Message[]; onChanged: () => void; onOpenThread: (m: Message) => void; meId: string; inThread?: boolean;
}) {
  const end = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  // braces matter: newer browsers return a Promise from scrollIntoView, and an effect must return nothing or a cleanup
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, channelId]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      onChanged();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
      {messages.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">No messages yet. Say hello.</p>}
      <ul className="space-y-3">
        {messages.map((m) => (
          <li key={m.id} className="group text-sm">
            <p className="flex items-baseline gap-2">
              <span className="font-semibold text-foreground">{m.authorName}</span>
              <time className="text-muted-foreground" dateTime={m.createdAt}>{when(m.createdAt)}</time>
              {m.editedAt && !m.deleted && <span className="text-muted-foreground">(edited)</span>}
            </p>
            {m.deleted ? (
              <p className="italic text-muted-foreground">This message was deleted.</p>
            ) : editing === m.id ? (
              <form onSubmit={(e) => { e.preventDefault(); void act(async () => { await editMessage(m.id, text); setEditing(null); }); }} className="space-y-1">
                <Label htmlFor={`edit-${m.id}`} className="sr-only">Edit message</Label>
                <Textarea id={`edit-${m.id}`} value={text} onChange={(e) => setText(e.target.value)} />
                <div className="flex gap-1"><Button type="submit" size="sm">Save</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
              </form>
            ) : (
              <p className="whitespace-pre-wrap text-foreground">{m.body}</p>
            )}
            {m.files.length > 0 && <FileChips files={m.files} />}
            {m.reactions.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-1" aria-label="Reactions">
                {m.reactions.map((r) => (
                  <li key={r.emoji}>
                    <button
                      type="button"
                      aria-pressed={r.mine}
                      title={r.names.join(', ')}
                      className={`rounded-full border px-2 py-0.5 ${r.mine ? 'border-foreground bg-muted' : 'border-border'}`}
                      onClick={() => act(() => react(m.id, r.emoji, !r.mine))}
                    >
                      {r.emoji} {r.count}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!m.deleted && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {REACTIONS.map((emoji) => (
                  <Button key={emoji} size="sm" variant="ghost" aria-label={`React ${emoji} to ${m.authorName}'s message`} onClick={() => act(() => react(m.id, emoji, !m.reactions.some((r) => r.emoji === emoji && r.mine)))}>{emoji}</Button>
                ))}
                {!inThread && <Button size="sm" variant="ghost" onClick={() => onOpenThread(m)}>{m.replyCount > 0 ? `${m.replyCount} ${m.replyCount === 1 ? 'reply' : 'replies'}` : 'Reply'}</Button>}
                {m.canEdit && m.authorId === meId && <Button size="sm" variant="ghost" onClick={() => { setEditing(m.id); setText(m.body); }}>Edit</Button>}
                {m.canDelete && <Button size="sm" variant="ghost" onClick={() => act(() => deleteMessage(m.id))}>Delete</Button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div ref={end} />
    </div>
  );
}

function FileChips({ files }: { files: ChatFile[] }) {
  return (
    <ul className="mt-1 flex flex-wrap gap-2">
      {files.map((f) => (
        <li key={f.id}>
          {/^image\/(png|jpeg|gif|webp)$/.test(f.contentType) ? (
            <a href={fileUrl(f.id)} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(f.id)} alt={f.name} className="max-h-40 rounded-md border border-border" />
            </a>
          ) : (
            <a href={fileUrl(f.id)} download={f.name} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-foreground hover:bg-muted">
              <Icon name="attach_file" /> {f.name} <span className="text-muted-foreground">{kb(f.size)}</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function Composer({ channel, parentId, placeholder, onSent, onTyping }: { channel: Channel; parentId?: string; placeholder: string; onSent: () => void; onTyping: () => void }) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const label = useMemo(() => (parentId ? 'Reply' : 'Message'), [parentId]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() && files.length === 0) return;
    setBusy(true);
    try {
      await postMessage(channel.id, { body, parentId, fileIds: files.map((f) => f.id) });
      setBody('');
      setFiles([]);
      onSent();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function attach(list: FileList | null) {
    if (!list?.[0]) return;
    try {
      const f = await uploadFile(channel.id, list[0]);
      setFiles((cur) => [...cur, f]);
    } catch (err) {
      toast(errorMessage(err));
    }
    if (input.current) input.current.value = '';
  }

  return (
    <form onSubmit={send} className="space-y-1 border-t border-border p-3">
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1 text-sm">
          {files.map((f) => (
            <li key={f.id} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5">
              {f.name}
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))}><Icon name="close" /></button>
            </li>
          ))}
        </ul>
      )}
      <Label htmlFor={`compose-${parentId ?? channel.id}`} className="sr-only">{label}</Label>
      <Textarea
        id={`compose-${parentId ?? channel.id}`}
        value={body}
        placeholder={placeholder}
        onChange={(e) => { setBody(e.target.value); onTyping(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <div className="flex items-center justify-between">
        <div>
          <input ref={input} id={`file-${parentId ?? channel.id}`} type="file" aria-label="Attach a file" className="sr-only" onChange={(e) => void attach(e.target.files)} />
          <Button type="button" size="sm" variant="ghost" onClick={() => input.current?.click()}><Icon name="attach_file" /> Attach</Button>
        </div>
        <Button type="submit" size="sm" disabled={busy}>Send</Button>
      </div>
    </form>
  );
}
