'use client';

import {
  Avatar,
  AvatarFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from '@company-brain/design-system';

import { MessageBody } from '@/components/mail/message-body';
import { attachmentUrl, type MailAttachment, type MailMessage } from '@/lib/mail';
import { fileIcon, formatBytes, fullTime, listTime } from '@/lib/mail-compose';

function names(list: string[], mailbox: string): string {
  return list.map((a) => (a.toLowerCase() === mailbox.toLowerCase() ? 'me' : a)).join(', ');
}

function AttachmentCard({ a }: { a: MailAttachment }) {
  const ok = a.scanStatus === 'clean';
  const why = a.scanStatus === 'infected' ? 'Blocked: a virus was found' : a.scanStatus === 'pending' ? 'Waiting for the virus scan' : 'Not available to download';
  const inner = (
    <>
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-md', ok ? 'bg-primary-subtle text-primary-subtle-foreground' : 'bg-muted text-muted-foreground')}>
        <Icon name={a.scanStatus === 'infected' ? 'gpp_bad' : fileIcon(a.contentType, a.fileName)} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{a.fileName}</span>
        <span className={cn('block truncate text-xs', a.scanStatus === 'infected' ? 'text-destructive' : 'text-muted-foreground')}>{ok ? formatBytes(a.sizeBytes) : why}</span>
      </span>
      {ok && <Icon name="download" size={18} className="text-muted-foreground" />}
    </>
  );
  return (
    <li>
      {ok ? (
        <a href={attachmentUrl(a.id)} download={a.fileName} aria-label={`Download ${a.fileName}, ${formatBytes(a.sizeBytes)}`}
          className="flex w-60 items-center gap-2 rounded-lg border border-border bg-card p-2 hover:border-primary hover:bg-muted">
          {inner}
        </a>
      ) : (
        <span className="flex w-60 items-center gap-2 rounded-lg border border-dashed border-border bg-card p-2">{inner}</span>
      )}
    </li>
  );
}

/** One message in a conversation: a one-line summary when folded, the full message when open. */
export function MessageCard({
  message: m,
  mailbox,
  expanded,
  onToggle,
  onReply,
  onReplyAll,
  onForward,
  onUnread,
  onDelete,
}: {
  message: MailMessage;
  mailbox: string;
  expanded: boolean;
  onToggle: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onUnread: () => void;
  onDelete: () => void;
}) {
  const from = m.fromName || m.fromAddr;
  const files = m.attachments.filter((a) => !a.contentId);
  const unread = m.direction === 'in' && !m.flags.includes('seen');

  if (!expanded) {
    return (
      <li>
        <button type="button" onClick={onToggle} aria-expanded={false} aria-label={`${from}, ${listTime(m.sentAt)}: ${m.body.slice(0, 80)}`}
          className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-left hover:bg-muted">
          <Avatar size="sm"><AvatarFallback name={from} /></Avatar>
          <span className={cn('w-40 shrink-0 truncate text-sm', unread ? 'font-semibold text-foreground' : 'text-foreground')}>{from}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{m.body.replace(/\s+/g, ' ').slice(0, 200)}</span>
          {files.length > 0 && <Icon name="attach_file" size={16} label={`${files.length} attachments`} className="text-muted-foreground" />}
          <span className="shrink-0 text-xs text-muted-foreground">{listTime(m.sentAt)}</span>
        </button>
      </li>
    );
  }

  return (
    <li>
      <article aria-label={`Message from ${from}`} className="rounded-lg border border-border bg-card shadow-sm">
        <header className="flex items-start gap-3 px-4 pt-4">
          <Avatar size="lg"><AvatarFallback name={from} /></Avatar>
          <div className="min-w-0 flex-1">
            <button type="button" onClick={onToggle} aria-expanded className="block max-w-full truncate text-left">
              <span className="font-semibold text-foreground">{from}</span>
              {m.fromName && <span className="ml-1.5 text-sm text-muted-foreground">&lt;{m.fromAddr}&gt;</span>}
            </button>
            <Popover>
              <PopoverTrigger className="flex max-w-full items-center gap-0.5 rounded text-xs text-muted-foreground hover:text-foreground">
                <span className="truncate">to {names(m.to, mailbox)}{m.cc.length > 0 && `, cc ${names(m.cc, mailbox)}`}</span>
                <Icon name="arrow_drop_down" size={16} />
              </PopoverTrigger>
              <PopoverContent align="start" className="w-96 text-xs">
                <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1.5">
                  <dt className="text-right text-muted-foreground">from</dt><dd className="break-all text-foreground">{m.fromName ? `${m.fromName} <${m.fromAddr}>` : m.fromAddr}</dd>
                  <dt className="text-right text-muted-foreground">to</dt><dd className="break-all text-foreground">{m.to.join(', ') || '—'}</dd>
                  {m.cc.length > 0 && <><dt className="text-right text-muted-foreground">cc</dt><dd className="break-all text-foreground">{m.cc.join(', ')}</dd></>}
                  <dt className="text-right text-muted-foreground">date</dt><dd className="text-foreground">{fullTime(m.sentAt)}</dd>
                  <dt className="text-right text-muted-foreground">subject</dt><dd className="text-foreground">{m.subject || '(no subject)'}</dd>
                </dl>
              </PopoverContent>
            </Popover>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <time dateTime={m.sentAt} tabIndex={0} className="mt-0.5 shrink-0 text-xs text-muted-foreground">{listTime(m.sentAt)}</time>
            </TooltipTrigger>
            <TooltipContent>{fullTime(m.sentAt)}</TooltipContent>
          </Tooltip>
          {m.flags.includes('flagged') && <Icon name="star" filled size={18} label="Starred" className="mt-0.5 text-warning" />}
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={`Reply to ${from}`} onClick={onReply} className="flex size-8 items-center justify-center rounded-md text-body hover:bg-muted">
                <Icon name="reply" size={18} />
              </button>
            </TooltipTrigger>
            <TooltipContent>Reply</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`More for the message from ${from}`} className="flex size-8 items-center justify-center rounded-md text-body hover:bg-muted">
                <Icon name="more_vert" size={18} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onReply}><Icon name="reply" size={18} />Reply</DropdownMenuItem>
              <DropdownMenuItem onSelect={onReplyAll}><Icon name="reply_all" size={18} />Reply all</DropdownMenuItem>
              <DropdownMenuItem onSelect={onForward}><Icon name="forward" size={18} />Forward</DropdownMenuItem>
              <DropdownMenuSeparator />
              {m.direction === 'in' && <DropdownMenuItem onSelect={onUnread}><Icon name="mark_email_unread" size={18} />Mark as unread</DropdownMenuItem>}
              <DropdownMenuItem variant="danger" onSelect={onDelete}><Icon name="delete" size={18} />Delete this message</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <div className="px-4 pb-4 pl-[4.25rem] pt-2">
          <MessageBody messageId={m.id} text={m.body} html={m.html} from={from} attachments={m.attachments} />
          {files.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">{files.length === 1 ? '1 attachment' : `${files.length} attachments`}</p>
              <ul aria-label="Attachments" className="flex flex-wrap gap-2">
                {files.map((a) => <AttachmentCard key={a.id} a={a} />)}
              </ul>
            </div>
          )}
        </div>
      </article>
    </li>
  );
}
