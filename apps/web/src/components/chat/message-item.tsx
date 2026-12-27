'use client';

import { useEffect, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { errorMessage } from '@/lib/api';
import {
  REACTIONS, deleteMessage, editMessage, fileUrl, kb, messageLink, pinMessage, previewImageUrl, react, saveMessage,
  type Channel, type ChatFile, type Message,
} from '@/lib/chat';

import { ChatText, plainText, toEditable, toStored } from './chat-markdown';
import { EmojiPicker } from './emoji-picker';

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const fullDate = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function relativeDay(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

const isImage = (f: ChatFile) => /^image\/(png|jpeg|gif|webp)$/.test(f.contentType);

function fileKind(f: ChatFile) {
  const ext = f.name.includes('.') ? f.name.split('.').pop()!.toUpperCase().slice(0, 4) : '';
  if (/pdf/.test(f.contentType)) return { icon: 'picture_as_pdf', label: 'PDF', tone: 'bg-destructive-subtle text-destructive-subtle-foreground' };
  if (/sheet|excel|csv/.test(f.contentType)) return { icon: 'table_chart', label: ext || 'Sheet', tone: 'bg-success-subtle text-success-subtle-foreground' };
  if (/word|document|text/.test(f.contentType)) return { icon: 'description', label: ext || 'Document', tone: 'bg-info-subtle text-info-subtle-foreground' };
  if (/zip|compressed|tar/.test(f.contentType)) return { icon: 'folder_zip', label: ext || 'Archive', tone: 'bg-warning-subtle text-warning-subtle-foreground' };
  if (/video/.test(f.contentType)) return { icon: 'movie', label: ext || 'Video', tone: 'bg-primary-subtle text-primary-subtle-foreground' };
  if (/audio/.test(f.contentType)) return { icon: 'audio_file', label: ext || 'Audio', tone: 'bg-primary-subtle text-primary-subtle-foreground' };
  return { icon: 'draft', label: ext || 'File', tone: 'bg-muted text-body' };
}

export function FileCard({ f }: { f: ChatFile }) {
  const kind = fileKind(f);
  return (
    <a href={fileUrl(f.id)} download={f.name} className="flex w-72 max-w-full items-center gap-3 rounded-lg border border-border bg-card p-2.5 hover:bg-muted">
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-md', kind.tone)}><Icon name={kind.icon} /></span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-foreground">{f.name}</span>
        <span className="block text-xs text-muted-foreground">{kind.label} · {kb(f.size)}</span>
      </span>
      <Icon name="download" size={18} className="ml-auto shrink-0 text-muted-foreground" />
    </a>
  );
}

function Files({ files, onImage }: { files: ChatFile[]; onImage: (f: ChatFile) => void }) {
  const images = files.filter(isImage);
  const others = files.filter((f) => !isImage(f));
  return (
    <div className="mt-1.5 space-y-1.5">
      {images.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {images.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onImage(f)} className="block overflow-hidden rounded-lg border border-border" aria-label={`Open ${f.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(f.id)} alt={f.name} loading="lazy" className={cn('object-cover', images.length === 1 ? 'max-h-72 max-w-sm' : 'size-40')} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && <ul className="flex flex-wrap gap-2">{others.map((f) => <li key={f.id}><FileCard f={f} /></li>)}</ul>}
    </div>
  );
}

function Previews({ m }: { m: Message }) {
  const list = m.previews ?? [];
  if (list.length === 0) return null;
  return (
    <ul className="mt-1.5 space-y-2">
      {list.map((p) => (
        <li key={p.id} className="flex max-w-xl gap-3 border-l-4 border-border pl-3">
          <div className="min-w-0 flex-1">
            {p.siteName && <p className="text-xs font-semibold text-muted-foreground">{p.siteName}</p>}
            <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="block text-sm font-semibold text-primary hover:underline">{p.title}</a>
            {p.description && <p className="line-clamp-3 text-sm text-body">{p.description}</p>}
          </div>
          {p.hasImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewImageUrl(p.id)} alt="" loading="lazy" className="size-20 shrink-0 rounded-md border border-border object-cover" />
          )}
        </li>
      ))}
    </ul>
  );
}

function ToolButton({ label, icon, onClick, children }: { label: string; icon?: string; onClick?: () => void; children?: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} onClick={onClick} className="flex size-8 items-center justify-center rounded-md text-base text-body hover:bg-muted hover:text-foreground">
          {children ?? <Icon name={icon!} size={18} />}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export interface ItemProps {
  m: Message;
  channel: Channel;
  meId: string;
  compact?: boolean;
  highlight?: boolean;
  inThread?: boolean;
  editing?: boolean;
  onEdit?: (id: string | null) => void;
  onOpenThread?: (m: Message) => void;
  onUpdated: (m: Message) => void;
  onImage: (f: ChatFile) => void;
}

export function MessageItem({ m, channel, meId, compact, highlight, inThread, editing, onEdit, onOpenThread, onUpdated, onImage }: ItemProps) {
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState('');
  const archived = channel.archived;
  useEffect(() => {
    if (editing) setDraft(toEditable(m.body, m.mentions));
    // only when the edit box opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const act = async (fn: () => Promise<Message | void>) => {
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'id' in r) onUpdated(r);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const toggleReaction = (emoji: string) => act(() => react(m.id, emoji, !m.reactions.some((r) => r.emoji === emoji && r.mine)));

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(messageLink(channel, m.id), window.location.origin).toString());
      toast('Link copied.');
    } catch {
      toast.error('The link could not be copied.');
    }
  }

  async function saveEdit() {
    const text = draft.trim();
    if (!text) return;
    await act(() => editMessage(m.id, toStored(text, m.mentions ?? [])));
    onEdit?.(null);
  }

  return (
    <li
      id={`msg-${m.id}`}
      aria-label={`${m.authorName}, ${timeOf(m.createdAt)}`}
      // On a phone there is no hover: tapping a message focuses it, which shows its actions.
      tabIndex={-1}
      className={cn(
        'group relative flex gap-2 px-3 outline-none sm:px-5 transition-colors hover:bg-muted/60 focus-within:bg-muted/60',
        compact ? 'py-0.5' : 'mt-2 pt-1.5 pb-0.5',
        m.pinned && 'bg-warning-subtle/40 hover:bg-warning-subtle/60',
        highlight && 'bg-warning-subtle animate-pulse [animation-iteration-count:2]',
      )}
    >
      <div className="w-9 shrink-0">
        {compact ? (
          <time dateTime={m.createdAt} title={fullDate(m.createdAt)} className="invisible block pt-0.5 text-right text-[11px] leading-5 text-muted-foreground group-hover:visible">
            {timeOf(m.createdAt).replace(/\s?[AP]M$/i, '')}
          </time>
        ) : (
          <PersonAvatar membershipId={m.authorId} name={m.authorName} size="md" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {(m.pinned || m.saved) && !compact && (
          <p className="flex gap-3 text-xs text-muted-foreground">
            {m.pinned && <span className="inline-flex items-center gap-1"><Icon name="push_pin" size={14} className="text-warning" /> Pinned</span>}
            {m.saved && <span className="inline-flex items-center gap-1"><Icon name="bookmark" size={14} className="text-primary" /> Saved for later</span>}
          </p>
        )}
        {!compact && (
          <p className="flex items-baseline gap-2">
            <span className="text-sm font-bold text-foreground">{m.authorName}</span>
            <time dateTime={m.createdAt} title={fullDate(m.createdAt)} className="text-xs text-muted-foreground">{timeOf(m.createdAt)}</time>
          </p>
        )}
        {m.deleted ? (
          <p className="text-sm italic text-muted-foreground">This message was deleted.</p>
        ) : editing ? (
          <form onSubmit={(e) => { e.preventDefault(); void saveEdit(); }} className="my-1 rounded-lg border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-ring">
            <label htmlFor={`edit-${m.id}`} className="sr-only">Edit message</label>
            <textarea
              id={`edit-${m.id}`}
              autoFocus
              rows={Math.min(8, Math.max(2, draft.split('\n').length))}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onEdit?.(null);
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void saveEdit(); }
              }}
              className="w-full resize-none bg-transparent text-sm text-foreground outline-none"
            />
            <div className="flex items-center justify-end gap-2">
              <span className="mr-auto text-xs text-muted-foreground">Escape to cancel, Enter to save</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => onEdit?.(null)}>Cancel</Button>
              <Button type="submit" size="sm">Save</Button>
            </div>
          </form>
        ) : (
          m.body && (
            <div className="flex flex-wrap items-baseline gap-x-1">
              <ChatText body={m.body} mentions={m.mentions} meId={meId} className="min-w-0" />
              {m.editedAt && <span className="text-xs text-muted-foreground" title={fullDate(m.editedAt)}>(edited)</span>}
            </div>
          )
        )}
        {!m.deleted && m.files.length > 0 && <Files files={m.files} onImage={onImage} />}
        {!m.deleted && <Previews m={m} />}
        {m.reactions.length > 0 && (
          <ul className="mt-1 flex flex-wrap items-center gap-1" aria-label="Reactions">
            {m.reactions.map((r) => (
              <li key={r.emoji}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-pressed={r.mine}
                      disabled={archived}
                      onClick={() => void toggleReaction(r.emoji)}
                      className={cn(
                        'flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums',
                        r.mine ? 'border-primary bg-primary-subtle text-primary-subtle-foreground' : 'border-border bg-card text-body hover:border-foreground/40',
                      )}
                    >
                      <span className="text-sm leading-none">{r.emoji}</span> {r.count}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{r.names.join(', ')} reacted with {r.emoji}</TooltipContent>
                </Tooltip>
              </li>
            ))}
            {!archived && (
              <li>
                <EmojiPicker onPick={(e) => void toggleReaction(e)} label="Add reaction" align="start">
                  <button type="button" aria-label="Add reaction" className="flex h-6 items-center rounded-full border border-border bg-card px-1.5 text-muted-foreground hover:text-foreground">
                    <Icon name="add_reaction" size={16} />
                  </button>
                </EmojiPicker>
              </li>
            )}
          </ul>
        )}
        {!inThread && m.replyCount > 0 && (
          <button
            type="button"
            onClick={() => onOpenThread?.(m)}
            className="group/thread mt-1 flex w-full max-w-md items-center gap-2 rounded-md border border-transparent p-1 text-left text-xs hover:border-border hover:bg-card"
          >
            <span className="flex -space-x-1">
              {(m.replyPeople ?? []).map((p) => (
                <Avatar key={p.id} size="sm" className="ring-2 ring-background"><AvatarFallback name={p.name} /></Avatar>
              ))}
            </span>
            <span className="font-semibold text-primary">{m.replyCount === 1 ? '1 reply' : `${m.replyCount} replies`}</span>
            {m.lastReplyAt && <span className="text-muted-foreground group-hover/thread:hidden">Last reply {relativeDay(m.lastReplyAt).toLowerCase()} at {timeOf(m.lastReplyAt)}</span>}
            <span className="hidden text-muted-foreground group-hover/thread:inline">View thread</span>
            <Icon name="chevron_right" size={16} className="ml-auto text-muted-foreground opacity-0 touch:opacity-100 group-hover/thread:opacity-100" />
          </button>
        )}
      </div>

      {!m.deleted && !editing && (
        <div
          role="toolbar"
          aria-label="Message actions"
          className="absolute -top-4 right-4 z-10 flex items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 opacity-0 shadow-md transition-opacity focus-within:opacity-100 group-hover:opacity-100 touch:group-focus-within:opacity-100 touch:right-2 has-[[data-state=open]]:opacity-100"
        >
          {!archived && REACTIONS.map((e) => <ToolButton key={e} label={`React with ${e}`} onClick={() => void toggleReaction(e)}>{e}</ToolButton>)}
          {!archived && (
            <EmojiPicker onPick={(e) => void toggleReaction(e)} label="Add reaction">
              <button type="button" aria-label="Find another reaction" className="flex size-8 items-center justify-center rounded-md text-body hover:bg-muted hover:text-foreground">
                <Icon name="add_reaction" size={18} />
              </button>
            </EmojiPicker>
          )}
          {!inThread && <ToolButton label="Reply in thread" icon="forum" onClick={() => onOpenThread?.(m)} />}
          <ToolButton label="Copy link" icon="link" onClick={() => void copyLink()} />
          <ToolButton label={m.saved ? 'Remove from saved' : 'Save for later'} icon={m.saved ? 'bookmark_added' : 'bookmark'} onClick={() => void act(() => saveMessage(m.id, !m.saved))} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="More actions" className="flex size-8 items-center justify-center rounded-md text-body hover:bg-muted hover:text-foreground">
                <Icon name="more_vert" size={18} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {!archived && (
                <DropdownMenuItem onSelect={() => void act(() => pinMessage(m.id, !m.pinned))}>
                  <Icon name="push_pin" size={16} /> {m.pinned ? 'Unpin from conversation' : 'Pin to conversation'}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(plainText(m.body, m.mentions)).then(() => toast('Text copied.'))}>
                <Icon name="content_copy" size={16} /> Copy text
              </DropdownMenuItem>
              {m.canEdit && m.authorId === meId && !archived && (
                <DropdownMenuItem onSelect={() => onEdit?.(m.id)}>
                  <Icon name="edit" size={16} /> Edit message
                </DropdownMenuItem>
              )}
              {m.canDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive" onSelect={() => setConfirm(true)}>
                    <Icon name="delete" size={16} /> Delete message
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Delete message?</DialogTitle>
            <DialogDescription>This can&apos;t be undone. Its files and reactions go too; replies in its thread stay.</DialogDescription>
          </DialogHeader>
          <blockquote className="max-h-32 overflow-hidden rounded-md border border-border p-2 text-sm text-body">{plainText(m.body, m.mentions) || 'A file'}</blockquote>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                void act(async () => {
                  await deleteMessage(m.id);
                  onUpdated({ ...m, deleted: true, body: '', files: [], reactions: [], previews: [], pinned: false, canEdit: false, canDelete: false });
                });
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

