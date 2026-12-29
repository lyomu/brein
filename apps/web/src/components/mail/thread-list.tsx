'use client';

import {
  Avatar,
  AvatarFallback,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from '@company-brain/design-system';

import { StatusBadge } from '@/components/records/parts';
import { others as otherPeople, replyDue, type Draft, type Outgoing, type ThreadActionName, type ThreadRow } from '@/lib/mail';
import { listTime } from '@/lib/mail-compose';

import { FOLDERS, type FolderId } from './folder-rail';

const OUTGOING: Record<Outgoing['status'], { label: string; tone: string }> = {
  queued: { label: 'Waiting to send', tone: 'pending' },
  sending: { label: 'Sending', tone: 'in_progress' },
  sent: { label: 'Sent', tone: 'done' },
  failed: { label: 'Not sent', tone: 'overdue' },
  cancelled: { label: 'Stopped', tone: 'closed' },
};

const EMPTY: Partial<Record<FolderId, { icon: string; text: string }>> = {
  inbox: { icon: 'inbox', text: 'Your inbox is empty. New mail shows up here as soon as it arrives.' },
  starred: { icon: 'star', text: 'Star conversations you want to come back to.' },
  drafts: { icon: 'draft', text: 'No drafts. Unsent messages are saved here as you write.' },
  sent: { icon: 'send', text: 'Nothing sent yet.' },
  archive: { icon: 'archive', text: 'Archived conversations leave the Inbox and wait here.' },
  junk: { icon: 'report', text: 'No junk. Nice.' },
  trash: { icon: 'delete', text: 'Trash is empty.' },
  all: { icon: 'all_inbox', text: 'No mail yet.' },
};

function HoverAction({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }}
          className="flex size-8 items-center justify-center rounded-full text-body hover:bg-card">
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The conversation list of the open folder, with selection and actions on several at once. */
export function ThreadList({
  folder,
  address,
  rows,
  loading,
  error,
  drafts,
  outgoing,
  openId,
  focusId,
  selected,
  filters,
  hasMore,
  onOpen,
  onOpenDraft,
  onSelect,
  onSelectAll,
  onAction,
  onFilters,
  onRefresh,
  onMore,
  onUndoSend,
  onFolder,
}: {
  folder: FolderId;
  address: string;
  rows: ThreadRow[];
  loading: boolean;
  error: string | null;
  drafts: Draft[];
  outgoing: Outgoing[];
  openId: string | null;
  focusId: string | null;
  selected: Set<string>;
  filters: { unread: boolean; attachments: boolean };
  hasMore: boolean;
  onOpen: (id: string) => void;
  onOpenDraft: (d: Draft) => void;
  onSelect: (id: string, on: boolean) => void;
  onSelectAll: (on: boolean) => void;
  onAction: (ids: string[], a: ThreadActionName) => void;
  onFilters: (f: { unread: boolean; attachments: boolean }) => void;
  onRefresh: () => void;
  onMore: () => void;
  onUndoSend: (id: string) => void;
  onFolder: (id: FolderId) => void;
}) {
  const label = FOLDERS.find((f) => f.id === folder)?.label ?? 'Mail';
  const ids = rows.map((r) => r.id);
  const all = ids.length > 0 && ids.every((id) => selected.has(id));
  const some = selected.size > 0;
  const picked = [...selected];
  const outOfInbox = folder === 'archive' || folder === 'trash' || folder === 'junk';

  const toolbar = (
    <div role="toolbar" aria-label={some ? `${selected.size} selected` : `${label} tools`} className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2">
      {folder !== 'outgoing' && (
        <span className="flex size-9 items-center justify-center">
          <Checkbox aria-label={all ? 'Clear the selection' : 'Select all conversations'} checked={all ? true : some ? 'indeterminate' : false}
            onCheckedChange={(v) => onSelectAll(v === true)} disabled={ids.length === 0} />
        </span>
      )}
      {some ? (
        <>
          <span className="px-1 text-sm text-foreground">{selected.size} selected</span>
          {outOfInbox
            ? <HoverAction label="Move to Inbox" icon="move_to_inbox" onClick={() => onAction(picked, 'inbox')} />
            : <HoverAction label="Archive" icon="archive" onClick={() => onAction(picked, 'archive')} />}
          {folder === 'trash'
            ? <HoverAction label="Delete for good" icon="delete_forever" onClick={() => onAction(picked, 'delete')} />
            : <HoverAction label="Delete" icon="delete" onClick={() => onAction(picked, 'trash')} />}
          <HoverAction label="Mark as read" icon="drafts" onClick={() => onAction(picked, 'read')} />
          <HoverAction label="Mark as unread" icon="mark_email_unread" onClick={() => onAction(picked, 'unread')} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="More for the selected conversations" className="flex size-8 items-center justify-center rounded-full text-body hover:bg-muted"><Icon name="more_vert" size={18} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => onAction(picked, 'star')}><Icon name="star" size={18} />Star</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction(picked, 'unstar')}><Icon name="star_border" size={18} />Remove star</DropdownMenuItem>
              {folder !== 'junk' && <DropdownMenuItem onSelect={() => onAction(picked, 'junk')}><Icon name="report" size={18} />Report junk</DropdownMenuItem>}
              {folder !== 'inbox' && !outOfInbox && <DropdownMenuItem onSelect={() => onAction(picked, 'inbox')}><Icon name="move_to_inbox" size={18} />Move to Inbox</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : (
        <>
          <HoverAction label="Check for mail" icon="refresh" onClick={onRefresh} />
          {/* folders, for screens too narrow for the folder list */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="lg:hidden" aria-label={`Folder: ${label}`}><Icon name="folder_open" size={18} />{label}<Icon name="arrow_drop_down" size={18} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {FOLDERS.map((f) => <DropdownMenuItem key={f.id} onSelect={() => onFolder(f.id)}><Icon name={f.icon} size={18} />{f.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="flex-1" />
          {folder !== 'outgoing' && folder !== 'drafts' && (
            <div className="flex items-center gap-1" role="group" aria-label="Filters">
              <button type="button" aria-pressed={filters.unread} onClick={() => onFilters({ ...filters, unread: !filters.unread })}
                className={cn('rounded-full border px-2.5 py-1 text-xs', filters.unread ? 'border-primary bg-primary-subtle text-primary-subtle-foreground' : 'border-border text-body hover:bg-muted')}>
                Unread
              </button>
              <button type="button" aria-pressed={filters.attachments} onClick={() => onFilters({ ...filters, attachments: !filters.attachments })}
                className={cn('flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs', filters.attachments ? 'border-primary bg-primary-subtle text-primary-subtle-foreground' : 'border-border text-body hover:bg-muted')}>
                <Icon name="attach_file" size={14} />Has files
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );

  if (folder === 'outgoing') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {toolbar}
        <ul aria-label="Outgoing messages" className="min-h-0 flex-1 overflow-y-auto">
          {outgoing.map((o) => (
            <li key={o.id} className="space-y-1 border-b border-border px-4 py-3 text-sm">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{o.subject || '(no subject)'}</span>
                <StatusBadge status={OUTGOING[o.status].tone} label={OUTGOING[o.status].label} />
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 truncate">To {o.to.join(', ')}</span>
                {listTime(o.createdAt)}
              </span>
              {o.lastError && o.status !== 'sent' && <p className="text-xs text-destructive">{o.lastError}{o.attempts > 1 && ` (tried ${o.attempts} times)`}</p>}
              {o.status === 'queued' && <Button size="sm" variant="outline" aria-label={`Don't send ${o.subject || 'this message'}`} onClick={() => onUndoSend(o.id)}>Don&apos;t send</Button>}
            </li>
          ))}
          {outgoing.length === 0 && !loading && (
            <li className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-muted-foreground">
              <Icon name="schedule_send" size={32} />Nothing waiting. Messages show here while they are on their way.
            </li>
          )}
        </ul>
      </div>
    );
  }

  const empty = EMPTY[folder];
  return (
    <div className="flex h-full min-h-0 flex-col">
      {toolbar}
      <ul aria-label={`${label} conversations`} className="min-h-0 flex-1 overflow-y-auto">
        {folder === 'drafts' && drafts.map((d) => (
          <li key={`draft-${d.id}`} className="group relative border-b border-border">
            <button type="button" onClick={() => onOpenDraft(d)} className="flex w-full items-start gap-3 px-3 py-3 pl-12 text-left hover:bg-muted">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm">
                  <span className="font-medium text-destructive">{d.threadId ? 'Reply draft' : 'Draft'}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground">{d.to.length ? d.to.join(', ') : '(no recipients)'}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{listTime(d.updatedAt)}</span>
                </span>
                <span className="block truncate text-sm text-foreground">{d.subject || '(no subject)'}</span>
                <span className="block truncate text-xs text-muted-foreground">{d.body.replace(/\s+/g, ' ').slice(0, 140)}</span>
              </span>
            </button>
          </li>
        ))}
        {rows.map((t) => {
          const isOpen = openId === t.id;
          const people = otherPeople(t.participants, address);
          const who = t.fromName || people[0] || '(unknown)';
          const due = replyDue(t.replyDueAt);
          return (
            <li key={t.id} data-thread={t.id}
              className={cn('group relative border-b border-border', isOpen ? 'bg-primary-subtle' : selected.has(t.id) ? 'bg-accent' : t.unread ? 'bg-card' : 'bg-muted/40',
                focusId === t.id && !isOpen && 'ring-2 ring-inset ring-ring')}>
              <span className="absolute left-3 top-3.5 z-10 flex items-center">
                <Checkbox aria-label={`Select ${t.subject || 'conversation'}`} checked={selected.has(t.id)} onCheckedChange={(v) => onSelect(t.id, v === true)} />
              </span>
              <button type="button" onClick={() => onOpen(t.id)} aria-current={isOpen ? 'true' : undefined}
                aria-label={`${t.unread ? 'Unread. ' : ''}${who}: ${t.subject || '(no subject)'}. ${listTime(t.lastMessageAt)}${due ? `. ${due.label}` : ''}`}
                className="flex w-full items-start gap-3 py-3 pl-11 pr-3 text-left hover:bg-muted/70">
                <Avatar size="md" className="mt-0.5 hidden sm:flex"><AvatarFallback name={who} /></Avatar>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm">
                    <span className={cn('min-w-0 flex-1 truncate', t.unread ? 'font-semibold text-foreground' : 'text-body')}>
                      {who}{t.messageCount > 1 && <span className="ml-1 text-xs font-normal text-muted-foreground">{t.messageCount}</span>}
                    </span>
                    {t.hasAttachments && <Icon name="attach_file" size={16} className="text-muted-foreground" />}
                    <span className={cn('shrink-0 text-xs group-hover:invisible group-focus-within:invisible', t.unread ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{listTime(t.lastMessageAt)}</span>
                  </span>
                  <span className={cn('block truncate text-sm', t.unread ? 'font-semibold text-foreground' : 'text-foreground')}>{t.subject || '(no subject)'}</span>
                  <span className="block truncate text-xs text-muted-foreground">{t.snippet}</span>
                  {due && <span className="mt-1 inline-block"><StatusBadge status={due.overdue ? 'overdue' : 'pending'} label={due.label} /></span>}
                </span>
              </button>
              <span className="absolute bottom-2.5 right-3">
                <button type="button" aria-label={t.starred ? `Remove star from ${t.subject}` : `Star ${t.subject}`} aria-pressed={t.starred}
                  onClick={() => onAction([t.id], t.starred ? 'unstar' : 'star')}
                  className={cn('flex size-7 items-center justify-center rounded-full hover:bg-card', t.starred ? 'text-warning' : 'text-muted-foreground opacity-0 touch:opacity-100 focus:opacity-100 group-hover:opacity-100')}>
                  <Icon name="star" filled={t.starred} size={18} />
                </button>
              </span>
              <span className="invisible absolute right-2 top-1.5 flex items-center rounded-full bg-muted shadow-sm group-focus-within:visible group-hover:visible">
                {outOfInbox
                  ? <HoverAction label="Move to Inbox" icon="move_to_inbox" onClick={() => onAction([t.id], 'inbox')} />
                  : <HoverAction label="Archive" icon="archive" onClick={() => onAction([t.id], 'archive')} />}
                <HoverAction label={folder === 'trash' ? 'Delete for good' : 'Delete'} icon={folder === 'trash' ? 'delete_forever' : 'delete'} onClick={() => onAction([t.id], folder === 'trash' ? 'delete' : 'trash')} />
                <HoverAction label={t.unread ? 'Mark as read' : 'Mark as unread'} icon={t.unread ? 'drafts' : 'mark_email_unread'} onClick={() => onAction([t.id], t.unread ? 'read' : 'unread')} />
              </span>
            </li>
          );
        })}
        {loading && rows.length === 0 && [0, 1, 2, 3, 4].map((i) => (
          <li key={`s${i}`} aria-hidden className="flex gap-3 border-b border-border px-4 py-3">
            <span className="size-8 animate-pulse rounded-full bg-muted" />
            <span className="flex-1 space-y-2"><span className="block h-3 w-1/2 animate-pulse rounded bg-muted" /><span className="block h-3 w-4/5 animate-pulse rounded bg-muted" /></span>
          </li>
        ))}
        {error && <li role="alert" className="p-4 text-sm text-destructive">{error}</li>}
        {!loading && !error && rows.length === 0 && (folder !== 'drafts' || drafts.length === 0) && (
          <li className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm text-muted-foreground">
            <Icon name={filters.unread || filters.attachments ? 'filter_alt_off' : empty?.icon ?? 'mail'} size={36} />
            {filters.unread || filters.attachments ? 'Nothing matches these filters.' : empty?.text ?? 'No conversations here.'}
          </li>
        )}
        {hasMore && (
          <li className="p-3 text-center">
            <Button size="sm" variant="ghost" onClick={onMore}>Load more</Button>
          </li>
        )}
      </ul>
    </div>
  );
}
