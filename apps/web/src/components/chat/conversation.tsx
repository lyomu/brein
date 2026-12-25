'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Icon,
  cn,
  toast,
} from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { errorMessage } from '@/lib/api';
import {
  fileUrl, getChannel, getMessage, getThread, joinChannel, leaveChannel, listMessages, listPins, listShared, markRead, updateChannel,
  type Channel, type ChatFile, type Message, type Person, type Shared,
} from '@/lib/chat';
import { usePresence, useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';

import { ChannelPeople } from './chat-dialogs';
import { Composer } from './composer';
import { MessageList } from './message-list';
import { FileCard, MessageItem, fullDate, relativeDay, timeOf } from './message-item';

const PAGE = 50;

/** Sorted by when they were sent; a newer copy of a message replaces the older one. */
function merge(list: Message[], incoming: Message[]) {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function channelIcon(c: Channel) {
  return c.kind === 'group' ? 'group' : c.isPrivate ? 'lock' : c.announcement ? 'campaign' : 'tag';
}

/** The other person in a direct message. */
export function otherPerson(c: Channel, meId: string): Person | undefined {
  return c.kind === 'dm' ? c.members.find((p) => p.id !== meId) : undefined;
}

function PresenceLine({ id }: { id: string }) {
  const p = usePresence(id);
  return <span className="text-xs text-muted-foreground">{p === 'online' ? 'Active now' : p === 'away' ? 'Away' : p === 'busy' ? 'Busy' : 'Offline'}</span>;
}

type Tab = 'messages' | 'pins' | 'files';

export interface ConversationProps {
  channel: Channel;
  meId: string;
  jumpTo: string | null;
  typers: string[];
  onTyping: () => void;
  onChannelsChanged: () => void;
  onBack: () => void;
  thread: Message | null;
  onOpenThread: (m: Message | null) => void;
}

export function Conversation({ channel, meId, jumpTo, typers, onTyping, onChannelsChanged, onBack, thread, onOpenThread }: ConversationProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [hasNewer, setHasNewer] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('messages');
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [image, setImage] = useState<ChatFile | null>(null);
  const [dragging, setDragging] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(jumpTo);
  // the New line stays where it was when the conversation opened, as the person reads on
  const [readUpTo] = useState(channel.lastReadAt ?? null);
  const dropRef = useRef<((files: File[]) => void) | null>(null);
  const full = useData(`chat-channel-${channel.id}`, () => getChannel(channel.id), channel);
  const people = Array.isArray(full.data?.members) ? full.data.members : [];
  const other = otherPerson(channel, meId);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listMessages(channel.id, jumpTo ? { around: jumpTo, limit: PAGE } : { limit: PAGE });
      setMessages(list);
      setHasOlder(list.length >= (jumpTo ? PAGE / 2 : PAGE));
      setHasNewer(Boolean(jumpTo) && list.length > 0);
      setError(null);
      if (jumpTo && !list.some((m) => m.id === jumpTo)) {
        // a reply: its thread opens with the reply picked out
        const target = await getMessage(jumpTo).catch(() => null);
        if (target?.parentId) {
          const root = list.find((m) => m.id === target.parentId) ?? (await getMessage(target.parentId).catch(() => null));
          if (root) onOpenThread(root);
        }
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
    // the conversation loads once when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel.id, jumpTo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 2500);
    return () => clearTimeout(t);
  }, [highlight]);

  async function loadOlder() {
    const first = messages[0];
    if (!first || loading) return;
    setLoading(true);
    try {
      const list = await listMessages(channel.id, { before: first.createdAt, limit: PAGE });
      setMessages((cur) => merge(cur, list));
      setHasOlder(list.length >= PAGE);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function loadNewer() {
    const last = messages.at(-1);
    if (!last || loading) return;
    setLoading(true);
    try {
      const list = await listMessages(channel.id, { after: last.createdAt, limit: PAGE });
      setMessages((cur) => merge(cur, list));
      setHasNewer(list.length >= PAGE);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  const upsert = useCallback((m: Message) => {
    if (m.parentId) return;
    setMessages((cur) => merge(cur, [m]));
  }, []);

  const pins = useData(tab === 'pins' ? `chat-pins-${channel.id}` : null, () => listPins(channel.id), [] as Message[]);
  const shared = useData(tab === 'files' ? `chat-shared-${channel.id}` : null, () => listShared(channel.id), { files: [], links: [] } as Shared);

  // another person's message, edit or reaction: only that message is fetched again
  useRealtimeEvent((e) => {
    if (e.type !== 'chat.message' || e.payload.channelId !== channel.id) return;
    const id = String(e.payload.messageId ?? '');
    const parent = String(e.payload.parentId ?? '');
    if (!id) return;
    void getMessage(id)
      .then((m) => {
        upsert(m);
        if (parent) return getMessage(parent).then(upsert);
        return undefined;
      })
      .catch(() => undefined);
    if (tab === 'pins') void pins.reload();
    void markRead(channel.id).catch(() => undefined);
  });

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      onChannelsChanged();
      void full.reload();
      if (done) toast(done);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const lastMine = [...messages].reverse().find((m) => m.authorId === meId && m.canEdit && !m.deleted);
  const preview = channel.kind === 'channel' && !channel.joined;
  const name = channel.kind === 'channel' ? channel.name : channel.name;

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!channel.canPost || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(e) => {
        if (!channel.canPost) return;
        e.preventDefault();
        setDragging(false);
        const list = Array.from(e.dataTransfer.files);
        if (list.length > 0) {
          setTab('messages');
          dropRef.current?.(list);
        }
      }}
    >
      <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        <Button size="icon-sm" variant="ghost" className="md:hidden" aria-label="Back to conversations" onClick={onBack}><Icon name="arrow_back" /></Button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {other ? <PersonAvatar membershipId={other.id} name={other.name} size="md" /> : <Icon name={channelIcon(channel)} size={20} className="shrink-0 text-muted-foreground" />}
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-foreground">{name}</h2>
            {other ? <PresenceLine id={other.id} /> : channel.topic && <p className="truncate text-xs text-muted-foreground" title={channel.topic}>{channel.topic}</p>}
          </div>
        </div>
        {channel.kind !== 'dm' && people.length > 0 && (
          <button type="button" onClick={() => setPeopleOpen(true)} aria-label={`${people.length} ${people.length === 1 ? 'person' : 'people'} in ${name}`}
            className="hidden items-center gap-1.5 rounded-md border border-border px-1.5 py-1 hover:bg-muted sm:flex">
            <span className="flex -space-x-1.5">
              {people.slice(0, 3).map((p) => <Avatar key={p.id} size="sm" className="ring-2 ring-background"><AvatarFallback name={p.name} /></Avatar>)}
            </span>
            <span className="text-xs font-semibold text-body">{people.length}</span>
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Conversation settings"><Icon name="more_vert" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(window.location.href.split('&m=')[0]!).then(() => toast('Link copied.'))}>
              <Icon name="link" size={16} /> Copy link
            </DropdownMenuItem>
            {channel.kind !== 'dm' && <DropdownMenuItem onSelect={() => setPeopleOpen(true)}><Icon name="group" size={16} /> People</DropdownMenuItem>}
            {channel.joined && (
              <DropdownMenuItem onSelect={() => void run(() => updateChannel(channel.id, { muted: !channel.muted }), channel.muted ? 'Notifications on.' : 'Muted.')}>
                <Icon name={channel.muted ? 'notifications' : 'notifications_off'} size={16} /> {channel.muted ? 'Unmute' : 'Mute'}
              </DropdownMenuItem>
            )}
            {channel.admin && channel.kind === 'channel' && (
              <DropdownMenuItem onSelect={() => void run(() => updateChannel(channel.id, { archived: !channel.archived }), channel.archived ? 'Channel restored.' : 'Channel archived.')}>
                <Icon name={channel.archived ? 'unarchive' : 'archive'} size={16} /> {channel.archived ? 'Restore channel' : 'Archive channel'}
              </DropdownMenuItem>
            )}
            {channel.kind !== 'dm' && channel.joined && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-destructive" onSelect={() => void run(() => leaveChannel(channel.id), `You left ${name}.`)}>
                  <Icon name="logout" size={16} /> Leave
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <nav aria-label="Conversation views" className="flex shrink-0 gap-1 border-b border-border px-4">
        {([['messages', 'Messages', 'chat'], ['pins', 'Pins', 'push_pin'], ['files', 'Files and links', 'attach_file']] as const).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
            className={cn('-mb-px flex items-center gap-1.5 border-b-2 px-2 py-2 text-sm', tab === id ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            <Icon name={icon} size={16} /> {label}
          </button>
        ))}
      </nav>

      {error && <p role="alert" className="px-4 pt-2 text-sm text-destructive">{error}</p>}

      {tab === 'messages' && (
        <>
          <MessageList
            channel={channel}
            messages={messages}
            meId={meId}
            readUpTo={readUpTo}
            highlightId={highlight}
            hasOlder={hasOlder}
            hasNewer={hasNewer}
            loading={loading}
            editingId={editing}
            onEdit={setEditing}
            onLoadOlder={() => void loadOlder()}
            onLoadNewer={() => void loadNewer()}
            onOpenThread={(m) => onOpenThread(m)}
            onUpdated={upsert}
            onImage={setImage}
            header={
              !loading && (
                <div className="px-5 pb-2 pt-8">
                  {other ? <PersonAvatar membershipId={other.id} name={other.name} size="lg" /> : <span className="flex size-12 items-center justify-center rounded-xl bg-muted"><Icon name={channelIcon(channel)} size={26} /></span>}
                  <h3 className="mt-3 text-xl font-bold text-foreground">{other ? other.name : channel.kind === 'channel' ? `#${channel.name}` : name}</h3>
                  <p className="mt-1 text-sm text-body">
                    {other
                      ? `This is the beginning of your direct messages with ${other.name}.`
                      : channel.kind === 'group'
                        ? 'This is the beginning of this group conversation.'
                        : `This is the very beginning of the ${channel.name} channel.${channel.topic ? ` ${channel.topic}` : ''}`}
                  </p>
                </div>
              )
            }
            empty={<p className="px-5 text-sm text-muted-foreground">No messages yet. Say hello.</p>}
          />
          <p className="h-5 shrink-0 truncate px-5 text-xs text-muted-foreground" aria-live="polite">
            {typers.length > 0 ? `${typers.slice(0, 3).join(', ')} ${typers.length === 1 ? 'is' : 'are'} typing…` : ''}
          </p>
          {channel.canPost && !preview ? (
            <Composer
              channel={channel}
              people={people}
              meId={meId}
              placeholder={other ? `Message ${other.name}` : channel.kind === 'channel' ? `Message #${channel.name}` : `Message ${name}`}
              onSent={(m) => { upsert(m); onChannelsChanged(); }}
              onTyping={onTyping}
              onEditLast={lastMine ? () => setEditing(lastMine.id) : undefined}
              dropRef={dropRef}
            />
          ) : (
            <div className="mx-4 mb-3 flex flex-col items-center gap-2 rounded-xl border border-border bg-muted/40 p-4 text-center">
              {preview && !channel.archived ? (
                <>
                  <p className="text-sm text-body">You&apos;re reading <span className="font-semibold text-foreground">#{channel.name}</span>. Join to post and get its updates.</p>
                  <Button size="sm" onClick={() => void run(() => joinChannel(channel.id), `You joined #${channel.name}.`)}>Join channel</Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{channel.archived ? 'This channel is archived. You can still read it.' : channel.announcement ? 'Only admins post in this announcement channel.' : 'You can’t post here.'}</p>
              )}
            </div>
          )}
          <div className="h-2 shrink-0" />
        </>
      )}

      {tab === 'pins' && (
        <div className="min-h-0 flex-1 overflow-y-auto py-2">
          {pins.error && <p role="alert" className="px-5 text-sm text-destructive">{pins.error}</p>}
          {Array.isArray(pins.data) && pins.data.length === 0 ? (
            <EmptyState className="py-12" icon="push_pin" title="Nothing pinned yet" description="Pin important messages from a message's menu so everyone can find them here." />
          ) : (
            <ul aria-label="Pinned messages">
              {(Array.isArray(pins.data) ? pins.data : []).map((m) => (
                <div key={m.id} className="border-b border-border pb-2">
                  <MessageItem m={m} channel={channel} meId={meId} inThread onUpdated={() => void pins.reload().then(() => void load())} onImage={setImage} />
                  <button type="button" onClick={() => { setTab('messages'); setHighlight(m.id); }} className="ml-16 text-xs font-semibold text-primary hover:underline">
                    Show in conversation
                  </button>
                </div>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'files' && (
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {shared.error && <p role="alert" className="text-sm text-destructive">{shared.error}</p>}
          <section aria-labelledby="shared-files">
            <h3 id="shared-files" className="mb-2 text-sm font-semibold text-foreground">Files</h3>
            {(shared.data?.files ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No files shared yet.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {(shared.data?.files ?? []).map((f) => (
                  <li key={f.file.id} className="space-y-1">
                    <FileCard f={f.file} />
                    <p className="text-xs text-muted-foreground">{f.authorName} · {relativeDay(f.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="shared-links">
            <h3 id="shared-links" className="mb-2 text-sm font-semibold text-foreground">Links</h3>
            {(shared.data?.links ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No links shared yet.</p> : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {(shared.data?.links ?? []).map((l) => (
                  <li key={`${l.messageId}-${l.url}`} className="flex items-center gap-3 px-3 py-2">
                    <Icon name="link" size={18} className="shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-sm font-medium text-primary hover:underline">{l.title || l.url}</a>
                      <p className="truncate text-xs text-muted-foreground">{l.siteName || new URL(l.url).host} · {l.authorName} · {relativeDay(l.createdAt)}</p>
                    </div>
                    <button type="button" onClick={() => { setTab('messages'); setHighlight(l.messageId); }} className="shrink-0 text-xs font-semibold text-primary hover:underline">Show</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/90">
          <Icon name="upload_file" size={36} className="text-primary" />
          <p className="text-sm font-semibold text-foreground">Drop files to share in {other ? other.name : channel.kind === 'channel' ? `#${channel.name}` : name}</p>
        </div>
      )}

      <ChannelPeople channel={channel} open={peopleOpen} onOpenChange={setPeopleOpen} onChanged={() => { onChannelsChanged(); void full.reload(); }} />

      <Dialog open={image !== null} onOpenChange={(v) => !v && setImage(null)}>
        <DialogContent size="lg" className="p-2">
          <DialogTitle className="sr-only">{image?.name ?? 'Picture'}</DialogTitle>
          {image && (
            <figure className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(image.id)} alt={image.name} className="mx-auto max-h-[75vh] rounded-md object-contain" />
              <figcaption className="flex items-center justify-between px-2 pb-1 text-sm text-body">
                <span className="truncate">{image.name}</span>
                <a href={fileUrl(image.id)} download={image.name} className="inline-flex items-center gap-1 text-primary hover:underline"><Icon name="download" size={16} /> Download</a>
              </figcaption>
            </figure>
          )}
        </DialogContent>
      </Dialog>

      {thread && (
        <ThreadPane
          key={thread.id}
          root={thread}
          channel={channel}
          people={people}
          meId={meId}
          highlight={jumpTo}
          onTyping={onTyping}
          onClose={() => onOpenThread(null)}
          onRootChanged={upsert}
          onImage={setImage}
        />
      )}
    </div>
  );
}

function ThreadPane({ root, channel, people, meId, highlight, onTyping, onClose, onRootChanged, onImage }: {
  root: Message; channel: Channel; people: Person[]; meId: string; highlight: string | null; onTyping: () => void; onClose: () => void;
  onRootChanged: (m: Message) => void; onImage: (f: ChatFile) => void;
}) {
  const [list, setList] = useState<Message[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await getThread(root.id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [root.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvent((e) => {
    if (e.type !== 'chat.message') return;
    if (e.payload.parentId === root.id || e.payload.messageId === root.id) void load();
  });

  const top = list[0] ?? root;
  const replies = list.slice(1);
  const update = (m: Message) => {
    setList((cur) => merge(cur, [m]));
    if (!m.parentId) onRootChanged(m);
  };

  return (
    <aside aria-label="Thread" className="fixed inset-0 z-40 flex flex-col bg-background lg:absolute lg:inset-y-0 lg:left-auto lg:right-0 lg:w-[26rem] lg:border-l lg:border-border lg:shadow-xl xl:static xl:w-[26rem] xl:shadow-none">
      <header className="flex min-h-14 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-foreground">Thread</h2>
          <p className="truncate text-xs text-muted-foreground">{channel.kind === 'channel' ? `#${channel.name}` : channel.name}</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Close thread" onClick={onClose}><Icon name="close" /></Button>
      </header>
      {error && <p role="alert" className="px-4 pt-2 text-sm text-destructive">{error}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul aria-label="First message" className="pt-2">
          <MessageItem m={top} channel={channel} meId={meId} inThread onUpdated={update} onImage={onImage} editing={editing === top.id} onEdit={setEditing} />
        </ul>
        {replies.length > 0 && (
          <div className="my-2 flex items-center gap-2 px-5">
            <span className="text-xs text-muted-foreground">{replies.length === 1 ? '1 reply' : `${replies.length} replies`}</span>
            <span className="h-px flex-1 bg-border" />
          </div>
        )}
        <MessageList
          channel={channel}
          messages={replies}
          meId={meId}
          inThread
          highlightId={highlight}
          editingId={editing}
          onEdit={setEditing}
          onUpdated={update}
          onImage={onImage}
        />
      </div>
      {channel.canPost && channel.joined !== false ? (
        <div className="shrink-0 pb-3 pt-1">
          <Composer
            channel={channel}
            people={people}
            meId={meId}
            parentId={top.id}
            placeholder="Reply…"
            label="Reply"
            onSent={(m) => { update(m); void getMessage(top.id).then(update).catch(() => undefined); }}
            onTyping={onTyping}
          />
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">{`Thread started ${fullDate(top.createdAt)} at ${timeOf(top.createdAt)}`}</p>
    </aside>
  );
}
