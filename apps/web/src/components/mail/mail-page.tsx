'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, EmptyState, Input, Label, Textarea, toast } from '@company-brain/design-system';

import { MessageBody } from '@/components/mail/message-body';
import { errorMessage } from '@/lib/api';
import {
  addNote,
  attachmentUrl,
  assignThread,
  deleteMessage,
  getThread,
  heartbeat,
  listLinks,
  listMailboxes,
  listNotes,
  listThreads,
  sendMail,
  saveReplyDraft,
  getReplyDraft,
  setFlag,
  setThreadStatus,
  syncMailbox,
  threadToTask,
  undoSend,
  type Presence,
  type ThreadDetail,
} from '@/lib/mail';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';
const FOLDERS = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'sent', label: 'Sent' },
  { id: 'archive', label: 'Archive' },
  { id: 'all', label: 'All mail' },
];

function when(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString();
}

/** Mail: the conversations of the mailboxes the person may open, with reply, undo send and shared-inbox tools. */
export function MailPage() {
  const me = useMe();
  const mailboxes = useData('mailboxes', () => listMailboxes(), []);
  const boxes = Array.isArray(mailboxes.data) ? mailboxes.data : [];
  // Work → Drafts links here with ?mailbox=<id>&folder=drafts.
  const linked = useSearchParams();
  const [boxId, setBoxId] = useState(linked.get('mailbox') ?? '');
  const box = boxes.find((b) => b.id === boxId) ?? boxes[0];
  const [folder, setFolder] = useState(FOLDERS.find((f) => f.id === linked.get('folder'))?.id ?? 'inbox');
  const [q, setQ] = useState('');
  const threads = useData(box ? `threads-${box.id}-${folder}-${q}` : null, () => listThreads(box!.id, folder, q), []);
  const rows = Array.isArray(threads.data) ? threads.data : [];
  const [open, setOpen] = useState<string | null>(linked.get('thread'));
  const detail = useData(open ? `thread-${open}` : null, () => getThread(open!), null as ThreadDetail | null);
  const d = detail.data && 'thread' in detail.data ? detail.data : null;
  const notes = useData(open && box?.kind === 'shared' ? `notes-${open}` : null, () => listNotes(open!), []);
  const links = useData(open ? `links-${open}` : null, () => listLinks(open!), []);
  const projects = useData('work-projects', () => listProjects(), []);
  const [reply, setReply] = useState('');
  // The person's own saved reply to the open conversation (Work → Drafts links here with ?thread=<id>).
  const saved = useData(open ? `reply-draft-${open}` : null, () => getReplyDraft(open!), null as Awaited<ReturnType<typeof getReplyDraft>>);
  const savedBody = saved.data?.body ?? null;
  useEffect(() => { setReply(savedBody ?? ''); }, [open, savedBody]);
  const [note, setNote] = useState('');
  const [project, setProject] = useState('');
  const [others, setOthers] = useState<Presence[]>([]);
  const [pending, setPending] = useState<{ id: string; text: string } | null>(null);
  const replying = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useRealtimeEvent((e) => {
    if (e.type === 'mail.message_received') {
      void threads.reload();
      if (open) void detail.reload();
    }
  });

  useEffect(() => {
    if (!open || box?.kind !== 'shared') return;
    const beat = () => void heartbeat(open, replying.current ? 'replying' : 'viewing').then((p) => setOthers(Array.isArray(p) ? p : [])).catch(() => setOthers([]));
    beat();
    const t = setInterval(beat, 15000);
    return () => clearInterval(t);
  }, [open, box?.kind]);

  async function run(p: Promise<unknown>, after?: () => void) {
    try {
      await p;
      after?.();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  function replyTarget() {
    if (!d) return null;
    const last = [...d.messages].reverse().find((m) => m.direction === 'in') ?? d.messages[d.messages.length - 1];
    if (!last) return null;
    return { last, to: last.direction === 'in' ? [last.fromAddr] : last.to, subject: d.thread.subject.toLowerCase().startsWith('re:') ? d.thread.subject : `Re: ${d.thread.subject}` };
  }

  async function saveDraft() {
    const t = replyTarget();
    if (!d || !t) return;
    try {
      await saveReplyDraft(d.thread.id, { to: t.to, subject: t.subject, body: reply, replyToMessageId: t.last.id });
      toast('Draft saved. Find it in Work → Drafts.');
      void saved.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!d || !box) return;
    const last = [...d.messages].reverse().find((m) => m.direction === 'in') ?? d.messages[d.messages.length - 1];
    if (!last) return;
    const to = last.direction === 'in' ? [last.fromAddr] : last.to;
    try {
      const q = await sendMail(box.id, { to, subject: d.thread.subject.toLowerCase().startsWith('re:') ? d.thread.subject : `Re: ${d.thread.subject}`, body: reply, replyToMessageId: last.id });
      setPending({ id: q.id, text: `Sending to ${to.join(', ')}…` });
      setReply('');
      void saved.reload();
      replying.current = false;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setPending(null), 8000);
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  if (mailboxes.data && boxes.length === 0) {
    return (
      <div className="p-6">
        <h1 className="text-sm font-semibold text-foreground">Mail</h1>
        <EmptyState title="No mailbox connected" description="Connect your work email, or ask a manager to connect a shared inbox, in Administration > Mail." />
      </div>
    );
  }

  const myId = (me as { membershipId?: string } | null)?.membershipId ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Mail</h1>
        <Label htmlFor="mail-box" className="sr-only">Mailbox</Label>
        <select id="mail-box" className={`${field} w-56`} value={box?.id ?? ''} onChange={(e) => { setBoxId(e.target.value); setOpen(null); }}>
          {boxes.map((b) => <option key={b.id} value={b.id}>{b.address}{b.kind === 'shared' ? ' (shared)' : ''}</option>)}
        </select>
        {box?.health === 'needs_attention' && <span role="status" className="text-xs text-destructive">Needs attention: {box.healthDetail}</span>}
        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => box && void run(syncMailbox(box.id), () => void threads.reload())}>Check for mail</Button>
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[22rem_1fr]">
        <div className="flex min-h-0 flex-col border-r border-border">
          <div className="flex gap-1 border-b border-border p-2" role="tablist" aria-label="Folders">
            {FOLDERS.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={folder === f.id} onClick={() => setFolder(f.id)} className={`rounded px-2 py-1 text-xs ${folder === f.id ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted'}`}>{f.label}</button>
            ))}
          </div>
          <div className="border-b border-border p-2">
            <Label htmlFor="mail-search" className="sr-only">Search mail</Label>
            <Input id="mail-search" placeholder="Search mail" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {rows.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setOpen(t.id)} aria-current={open === t.id} className="block w-full border-b border-border px-3 py-2 text-left hover:bg-muted">
                  <span className="flex items-center gap-2 text-xs">
                    <span className={`min-w-0 flex-1 truncate ${t.unread ? 'font-semibold text-foreground' : 'text-body'}`}>{t.subject || '(no subject)'}</span>
                    <span className="text-muted-foreground">{when(t.lastMessageAt)}</span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{t.participants.slice(0, 3).join(', ')}{t.messageCount > 1 ? ` · ${t.messageCount}` : ''}</span>
                  <span className="block truncate text-xs text-muted-foreground">{t.snippet}</span>
                </button>
              </li>
            ))}
            {rows.length === 0 && <li className="p-4 text-xs text-muted-foreground">No conversations here.</li>}
          </ul>
        </div>
        <div className="min-h-0 overflow-y-auto p-4">
          {!d && <p className="text-xs text-muted-foreground">Choose a conversation to read it.</p>}
          {d && (
            <section aria-label={d.thread.subject} className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 text-sm text-foreground">{d.thread.subject || '(no subject)'}</h2>
                {box?.kind === 'shared' && (
                  <>
                    <Label htmlFor="mail-status" className="sr-only">Status</Label>
                    <select id="mail-status" className={`${field} w-28`} value={d.thread.status} onChange={(e) => void run(setThreadStatus(d.thread.id, e.target.value), () => void detail.reload())}>
                      <option value="open">Open</option>
                      <option value="waiting">Waiting</option>
                      <option value="closed">Closed</option>
                    </select>
                    <Button size="sm" variant="secondary" onClick={() => myId && void run(assignThread(d.thread.id, d.thread.assigneeId === myId ? null : myId), () => void detail.reload())}>
                      {d.thread.assigneeId === myId ? 'Unassign me' : d.thread.assigneeId ? 'Take over' : 'Assign to me'}
                    </Button>
                  </>
                )}
              </div>
              {others.length > 0 && (
                <p role="status" className="rounded border border-border bg-muted px-3 py-2 text-xs text-foreground">
                  {others.map((o) => `${o.name} is ${o.mode === 'replying' ? 'replying' : 'viewing this'}`).join('. ')}.
                </p>
              )}
              <ul className="space-y-3">
                {d.messages.map((m) => (
                  <li key={m.id} className="rounded border border-border p-3">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-foreground">{m.fromName || m.fromAddr}</span>
                      <span className="text-muted-foreground">to {m.to.join(', ')}</span>
                      <span className="ml-auto text-muted-foreground">{new Date(m.sentAt).toLocaleString()}</span>
                    </div>
                    <MessageBody messageId={m.id} text={m.body} html={m.html} from={m.fromName || m.fromAddr} attachments={m.attachments} />
                    {m.attachments.length > 0 && (
                      <ul aria-label="Attachments" className="mt-2 flex flex-wrap gap-1">
                        {m.attachments.map((a) => (
                          <li key={a.id} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-body">
                            {a.scanStatus === 'clean' ? (
                              <a href={attachmentUrl(a.id)} className="text-foreground underline" download>{a.fileName}</a>
                            ) : (
                              <span>{a.fileName} · {a.scanStatus === 'infected' ? 'blocked, a virus was found' : a.scanStatus === 'pending' ? 'waiting for the virus scan' : 'not available to download'}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-2 flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => void run(setFlag(m.id, 'seen', !m.flags.includes('seen')), () => void detail.reload())}>{m.flags.includes('seen') ? 'Mark unread' : 'Mark read'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => void run(setFlag(m.id, 'flagged', !m.flags.includes('flagged')), () => void detail.reload())}>{m.flags.includes('flagged') ? 'Unstar' : 'Star'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => void run(deleteMessage(m.id), () => { setOpen(null); void threads.reload(); })}>Delete</Button>
                    </div>
                  </li>
                ))}
              </ul>
              <form onSubmit={send} className="space-y-2">
                <Label htmlFor="mail-reply">Reply</Label>
                <Textarea id="mail-reply" required rows={4} value={reply} onFocus={() => { replying.current = true; }} onBlur={() => { replying.current = false; }} onChange={(e) => setReply(e.target.value)} />
                <div className="flex items-center gap-2">
                  <Button size="sm" type="submit" disabled={!reply.trim()}>Send</Button>
                  <Button size="sm" type="button" variant="outline" disabled={!reply.trim()} onClick={() => void saveDraft()}>Save draft</Button>
                  {pending && (
                    <span role="status" className="text-xs text-muted-foreground">
                      {pending.text}{' '}
                      <button type="button" className="text-foreground underline" onClick={() => void run(undoSend(pending.id), () => { setPending(null); toast('Not sent.'); })}>Undo</button>
                    </span>
                  )}
                </div>
              </form>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <h3 className="text-xs text-foreground">Linked</h3>
                  <ul className="mt-1 space-y-1">
                    {(Array.isArray(links.data) ? links.data : []).map((l) => (
                      <li key={l.id} className="flex items-center gap-2 text-xs">
                        <span className="text-muted-foreground capitalize">{l.type}</span>
                        <span className="min-w-0 flex-1 truncate text-foreground">{l.label ?? 'Private item'}</span>
                        <Button size="sm" variant="ghost" aria-label={`Remove link to ${l.label ?? 'private item'}`} onClick={() => void run(import('@/lib/mail').then((m) => m.removeLink(l.id)), () => void links.reload())}>Remove</Button>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex items-end gap-2">
                    <div className="flex-1">
                      <Label htmlFor="mail-project">Make a task in</Label>
                      <select id="mail-project" className={field} value={project} onChange={(e) => setProject(e.target.value)}>
                        <option value="">Choose a project</option>
                        {(Array.isArray(projects.data) ? projects.data : []).filter((p) => p.access === 'owner' || p.access === 'editor').map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
                      </select>
                    </div>
                    <Button size="sm" variant="secondary" disabled={!project} onClick={() => void run(threadToTask(d.thread.id, project), () => { setProject(''); void links.reload(); toast('Task created.'); })}>Create task</Button>
                  </div>
                </div>
                {box?.kind === 'shared' && (
                  <div>
                    <h3 className="text-xs text-foreground">Internal notes (never sent)</h3>
                    <ul className="mt-1 space-y-1">
                      {(Array.isArray(notes.data) ? notes.data : []).map((n) => (
                        <li key={n.id} className="rounded bg-muted px-2 py-1 text-xs"><span className="text-foreground">{n.authorName}: </span><span className="text-body">{n.body}</span></li>
                      ))}
                    </ul>
                    <form className="mt-2 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(addNote(d.thread.id, note), () => { setNote(''); void notes.reload(); }); }}>
                      <div className="flex-1"><Label htmlFor="mail-note">Add a note</Label><Input id="mail-note" required value={note} onChange={(e) => setNote(e.target.value)} /></div>
                      <Button size="sm" type="submit" variant="secondary">Add</Button>
                    </form>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
