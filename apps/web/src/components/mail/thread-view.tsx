'use client';

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Heading,
  Icon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  aiSummary,
  deleteMessage,
  getReplyDraft,
  getThread,
  heartbeat,
  setFlag,
  threadAction,
  undoSend,
  type Mailbox,
  type MailMessage,
  type Presence,
  type ThreadActionName,
  type ThreadDetail,
} from '@/lib/mail';
import { escapeHtml, forwardSubject, fullTime, listTime, quoted, replyRecipients, replySubject, replyTarget, textToHtml } from '@/lib/mail-compose';
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';

import { Composer, type ComposeInit } from './composer';
import { MessageCard } from './message-card';
import { ThreadDetails } from './thread-details';

export interface ThreadViewHandle {
  reply: () => void;
  replyAll: () => void;
  forward: () => void;
  act: (a: ThreadActionName) => void;
}

const STATUS: Record<string, { label: string; variant: 'info' | 'warning' | 'neutral' }> = {
  open: { label: 'Open', variant: 'info' },
  waiting: { label: 'Waiting', variant: 'warning' },
  closed: { label: 'Closed', variant: 'neutral' },
};

function ToolButton({ label, icon, onClick, filled, className }: { label: string; icon: string; onClick: () => void; filled?: boolean; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} onClick={onClick} className={cn('flex size-9 items-center justify-center rounded-md text-body hover:bg-muted', className)}>
          <Icon name={icon} filled={filled} size={20} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Opens a printable copy of the conversation: text only, escaped, in a new tab. */
function printThread(d: ThreadDetail) {
  const w = window.open('', '_blank');
  if (!w) return;
  const body = d.messages.map((m) => `<section><p><strong>${escapeHtml(m.fromName || m.fromAddr)}</strong> &lt;${escapeHtml(m.fromAddr)}&gt;<br>
    To: ${escapeHtml(m.to.join(', '))}${m.cc.length ? `<br>Cc: ${escapeHtml(m.cc.join(', '))}` : ''}<br>${escapeHtml(fullTime(m.sentAt))}</p>${textToHtml(m.body)}</section>`).join('<hr>');
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(d.thread.subject)}</title>
    <style>body{font:14px/1.5 Arial,sans-serif;max-width:760px;margin:2rem auto;color:#111}hr{border:0;border-top:1px solid #ccc;margin:1.5rem 0}</style></head>
    <body><h1 style="font-size:20px">${escapeHtml(d.thread.subject || '(no subject)')}</h1>${body}</body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

/** The open conversation: actions, its messages (older ones folded), replies in progress and the reply box. */
export function ThreadView({
  threadId,
  mailbox,
  folder,
  ai,
  myId,
  onBack,
  onChanged,
  onCompose,
  ref,
}: {
  threadId: string;
  mailbox: Mailbox;
  folder: string;
  ai: boolean;
  myId: string | null | undefined;
  onBack: () => void;
  onChanged: () => void;
  onCompose: (init: ComposeInit) => void;
  ref?: Ref<ThreadViewHandle>;
}) {
  const detail = useData(`thread-${threadId}`, () => getThread(threadId), null as ThreadDetail | null);
  const d = detail.data && 'thread' in detail.data ? detail.data : null;
  const draft = useData(`reply-draft-${threadId}`, () => getReplyDraft(threadId), null as Awaited<ReturnType<typeof getReplyDraft>>);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [reply, setReply] = useState<ComposeInit | null>(null);
  const [details, setDetails] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [summarising, setSummarising] = useState(false);
  const [others, setOthers] = useState<Presence[]>([]);
  const replying = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const markedRead = useRef<string | null>(null);

  useRealtimeEvent((e) => {
    if (e.type === 'mail.message_received') void detail.reload();
  });

  // a fresh conversation: newest and unread messages open, focus on the subject, unread marked read
  useEffect(() => {
    setReply(null);
    setSummary(null);
    setExpanded(new Set());
    markedRead.current = null;
  }, [threadId]);

  useEffect(() => {
    if (!d || d.thread.id !== threadId) return;
    setExpanded((prev) => {
      if (prev.size) return prev;
      const open = new Set(d.messages.filter((m) => m.direction === 'in' && !m.flags.includes('seen')).map((m) => m.id));
      const last = d.messages[d.messages.length - 1];
      if (last) open.add(last.id);
      return open;
    });
    if (markedRead.current !== threadId) {
      markedRead.current = threadId;
      heading.current?.focus();
      if (d.thread.unread) void threadAction([threadId], 'read').then(onChanged).catch(() => undefined);
    }
  }, [d, threadId]);

  // a saved reply opens the reply box again
  useEffect(() => {
    const r = draft.data;
    if (!r || !d || reply || r.threadId !== threadId) return;
    const target = d.messages.find((m) => m.id === r.replyToMessageId) ?? replyTarget(d);
    setReply({
      key: `draft-${r.id}`, mode: r.cc.length ? 'replyAll' : 'reply', mailboxId: mailbox.id, threadId, replyToMessageId: r.replyToMessageId,
      to: r.to, cc: r.cc, bcc: r.bcc, subject: r.subject || replySubject(d.thread.subject), html: r.bodyHtml ?? textToHtml(r.body), uploads: r.uploads,
      quote: target ? quoted(target) : null,
    });
  }, [draft.data, d]);

  // shared inboxes: tell colleagues you are here, and see who else is
  useEffect(() => {
    if (mailbox.kind !== 'shared') return;
    const beat = () => void heartbeat(threadId, replying.current ? 'replying' : 'viewing').then((p) => setOthers(Array.isArray(p) ? p : [])).catch(() => setOthers([]));
    beat();
    const t = setInterval(beat, 15000);
    return () => clearInterval(t);
  }, [threadId, mailbox.kind]);

  useEffect(() => {
    replying.current = reply !== null;
  }, [reply]);

  function startReply(all: boolean, m?: MailMessage) {
    if (!d) return;
    const target = m ?? replyTarget(d);
    if (!target) return;
    const r = replyRecipients(target, mailbox.address, all);
    setReply({
      key: crypto.randomUUID(), mode: all ? 'replyAll' : 'reply', mailboxId: mailbox.id, threadId, replyToMessageId: target.id,
      to: r.to, cc: r.cc, bcc: [], subject: replySubject(d.thread.subject), html: '', quote: quoted(target),
    });
  }

  function startForward(m?: MailMessage) {
    if (!d) return;
    const target = m ?? d.messages[d.messages.length - 1];
    if (!target) return;
    onCompose({
      key: crypto.randomUUID(), mode: 'forward', mailboxId: mailbox.id, forwardOf: target.id, forwardFiles: target.attachments,
      forwardFrom: target.fromName || target.fromAddr,
      to: [], cc: [], bcc: [], subject: forwardSubject(target.subject || d.thread.subject), html: '',
    });
  }

  async function act(action: ThreadActionName) {
    try {
      await threadAction([threadId], action);
      const done: Partial<Record<ThreadActionName, string>> = {
        archive: 'Conversation archived.', trash: 'Conversation moved to Trash.', junk: 'Conversation marked as junk.', inbox: 'Conversation moved to the Inbox.',
        delete: 'Conversation deleted for good.', unread: 'Marked as unread.',
      };
      if (done[action]) {
        toast(done[action]!, action === 'archive' || action === 'trash' || action === 'junk'
          ? { action: { label: 'Undo', onClick: () => void threadAction([threadId], 'inbox').then(onChanged).catch((e) => toast(errorMessage(e))) } }
          : undefined);
      }
      onChanged();
      if (['archive', 'trash', 'junk', 'inbox', 'delete', 'unread'].includes(action)) onBack();
      else void detail.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  useImperativeHandle(ref, () => ({
    reply: () => startReply(false),
    replyAll: () => startReply(true),
    forward: () => startForward(),
    act: (a) => void act(a),
  }));

  async function summarise() {
    setSummarising(true);
    try {
      setSummary((await aiSummary(threadId)).text);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setSummarising(false);
    }
  }

  const people = useMemo(() => new Set(d?.messages.flatMap((m) => [m.fromAddr, ...m.to, ...m.cc].map((a) => a.toLowerCase())) ?? []), [d]);
  const canReplyAll = people.size > 2;

  if (detail.error && !d) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p role="alert" className="text-sm text-destructive">{detail.error}</p>
        <Button size="sm" variant="secondary" onClick={onBack}>Back to the list</Button>
      </div>
    );
  }
  if (!d) return <div className="space-y-3 p-6" aria-busy="true" aria-label="Loading the conversation">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />)}</div>;

  const starred = d.messages.some((m) => m.flags.includes('flagged'));
  const outOfInbox = folder === 'archive' || folder === 'trash' || folder === 'junk';
  const status = STATUS[d.thread.status];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="toolbar" aria-label="Conversation actions" className="flex shrink-0 items-center gap-0.5 border-b border-border px-2 py-1.5">
        <ToolButton label="Back to the list" icon="arrow_back" onClick={onBack} className="lg:hidden" />
        {outOfInbox
          ? <ToolButton label="Move to Inbox" icon="move_to_inbox" onClick={() => void act('inbox')} />
          : <ToolButton label="Archive (e)" icon="archive" onClick={() => void act('archive')} />}
        {folder !== 'junk' && <ToolButton label="Report junk" icon="report" onClick={() => void act('junk')} />}
        {folder === 'trash'
          ? <ToolButton label="Delete for good" icon="delete_forever" onClick={() => void act('delete')} />
          : <ToolButton label="Delete (#)" icon="delete" onClick={() => void act('trash')} />}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <ToolButton label="Mark as unread" icon="mark_email_unread" onClick={() => void act('unread')} />
        <ToolButton label={starred ? 'Remove star (s)' : 'Star (s)'} icon="star" filled={starred} className={starred ? 'text-warning' : undefined} onClick={() => void act(starred ? 'unstar' : 'star')} />
        <span className="flex-1" />
        {ai && (
          <Button size="sm" variant="ghost" disabled={summarising} onClick={() => void summarise()}>
            <Icon name="auto_awesome" size={16} />
            {summarising ? 'Summarising…' : 'Summarise'}
          </Button>
        )}
        <ToolButton label="Details" icon="info" onClick={() => setDetails(true)} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="More actions" className="flex size-9 items-center justify-center rounded-md text-body hover:bg-muted"><Icon name="more_vert" size={20} /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => startReply(false)}><Icon name="reply" size={18} />Reply</DropdownMenuItem>
            {canReplyAll && <DropdownMenuItem onSelect={() => startReply(true)}><Icon name="reply_all" size={18} />Reply all</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => startForward()}><Icon name="forward" size={18} />Forward</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setDetails(true)}><Icon name="add_task" size={18} />Make a task or link…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => printThread(d)}><Icon name="print" size={18} />Print</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <section aria-labelledby="mail-subject" className="mx-auto max-w-4xl space-y-4 px-4 py-5 md:px-6">
          <div className="flex flex-wrap items-start gap-2">
            <Heading id="mail-subject" ref={heading} tabIndex={-1} size="section" className="min-w-0 flex-1 outline-none">{d.thread.subject || '(no subject)'}</Heading>
            {mailbox.kind === 'shared' && status && <Badge variant={status.variant} dot>{status.label}</Badge>}
            {mailbox.kind === 'shared' && d.thread.assigneeId && <Badge variant="outline">{d.thread.assigneeId === myId ? 'Assigned to you' : 'Assigned'}</Badge>}
          </div>
          {others.length > 0 && (
            <p role="status" className="flex items-center gap-2 rounded-md border border-warning bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">
              <Icon name="group" size={18} />
              {others.map((o) => `${o.name} is ${o.mode === 'replying' ? 'replying' : 'reading this'}`).join('. ')}.
            </p>
          )}
          {summary && (
            <aside aria-label="Summary" className="rounded-lg border border-primary/30 bg-primary-subtle p-4 text-sm">
              <div className="mb-1 flex items-center gap-2 font-medium text-primary-subtle-foreground">
                <Icon name="auto_awesome" size={16} />Summary
                <button type="button" aria-label="Close the summary" className="ml-auto rounded p-0.5 hover:bg-card" onClick={() => setSummary(null)}><Icon name="close" size={16} /></button>
              </div>
              <p className="whitespace-pre-line text-foreground">{summary}</p>
              <p className="mt-2 text-xs text-muted-foreground">Written by AI from this conversation. It can be wrong.</p>
            </aside>
          )}
          <ul className="space-y-2" aria-label="Messages">
            {d.messages.map((m) => (
              <MessageCard
                key={m.id}
                message={m}
                mailbox={mailbox.address}
                expanded={expanded.has(m.id)}
                onToggle={() => setExpanded((prev) => { const next = new Set(prev); if (next.has(m.id)) next.delete(m.id); else next.add(m.id); return next; })}
                onReply={() => startReply(false, m)}
                onReplyAll={() => startReply(true, m)}
                onForward={() => startForward(m)}
                onUnread={() => void setFlag(m.id, 'seen', false).then(() => { onChanged(); onBack(); }).catch((e) => toast(errorMessage(e)))}
                onDelete={() => void deleteMessage(m.id).then(() => { toast('Message moved to Trash.'); onChanged(); void detail.reload(); }).catch((e) => toast(errorMessage(e)))}
              />
            ))}
            {d.outgoing.filter((o) => o.status !== 'cancelled').map((o) => (
              <li key={o.id}>
                <article aria-label="Your reply" className={cn('rounded-lg border bg-card p-4', o.status === 'failed' ? 'border-destructive' : 'border-dashed border-border')}>
                  <div className="flex items-center gap-2 text-sm">
                    <Icon name={o.status === 'failed' ? 'error' : o.status === 'sent' ? 'check_circle' : 'schedule_send'} size={18}
                      className={o.status === 'failed' ? 'text-destructive' : o.status === 'sent' ? 'text-success' : 'text-muted-foreground'} />
                    <span className="font-medium text-foreground">You</span>
                    <span className="truncate text-muted-foreground">to {o.to.join(', ')}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {o.status === 'queued' ? 'Waiting to send' : o.status === 'sending' ? 'Sending…' : o.status === 'sent' ? `Sent ${listTime(o.createdAt)}` : 'Not sent'}
                    </span>
                    {o.status === 'queued' && (
                      <Button size="sm" variant="ghost" onClick={() => void undoSend(o.id).then(() => { toast('Not sent. It is back in Drafts.'); void detail.reload(); }).catch((e) => toast(errorMessage(e)))}>Undo</Button>
                    )}
                  </div>
                  <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-body">{o.body}</p>
                  {o.status === 'failed' && o.lastError && <p role="alert" className="mt-2 text-sm text-destructive">{o.lastError}</p>}
                </article>
              </li>
            ))}
          </ul>

          {reply ? (
            <Composer
              key={reply.key}
              init={reply}
              mailbox={mailbox}
              layout="inline"
              ai={ai}
              onClose={() => { setReply(null); void draft.reload(); }}
              onSent={() => { void detail.reload(); onChanged(); }}
              onDraftChange={onChanged}
            />
          ) : (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button variant="secondary" onClick={() => startReply(false)}><Icon name="reply" size={18} />Reply</Button>
              {canReplyAll && <Button variant="secondary" onClick={() => startReply(true)}><Icon name="reply_all" size={18} />Reply all</Button>}
              <Button variant="secondary" onClick={() => startForward()}><Icon name="forward" size={18} />Forward</Button>
            </div>
          )}
        </section>
      </div>

      <ThreadDetails open={details} onOpenChange={setDetails} thread={d.thread} mailbox={mailbox} myId={myId} onChanged={() => { void detail.reload(); onChanged(); }} />
    </div>
  );
}
