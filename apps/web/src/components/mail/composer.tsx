'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, Tooltip, TooltipContent, TooltipTrigger, cn, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  aiDraft,
  discardDraft,
  discardReplyDraft,
  removeUpload,
  saveNewDraft,
  saveReplyDraft,
  sendMail,
  undoSend,
  uploadFile,
  type DraftContent,
  type MailAttachment,
  type Mailbox,
  type Upload,
} from '@/lib/mail';
import { formatBytes, fileIcon, isAddress, textToHtml, type ComposeMode } from '@/lib/mail-compose';

import { MailEditorContent, MailToolbar, useMailEditor } from './mail-editor';
import { RecipientInput } from './recipient-input';

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 20;
const AUTOSAVE_MS = 2500;

/** Everything a composer starts from. `key` is new for every opening. */
export interface ComposeInit {
  key: string;
  mode: ComposeMode;
  mailboxId: string;
  /** Set for replies: the draft is saved against the conversation. */
  threadId?: string | null;
  replyToMessageId?: string | null;
  forwardOf?: string | null;
  /** The forwarded message's attachments; the clean ones go with it. */
  forwardFiles?: MailAttachment[];
  /** Who wrote the message being forwarded, for the note under the editor. */
  forwardFrom?: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  html: string;
  /** An existing new-message draft being resumed. */
  draftId?: string | null;
  uploads?: Upload[];
  /** The earlier message, added under a reply when sent. */
  quote?: { text: string; html: string } | null;
}

interface FileItem { key: string; name: string; size: number; contentType: string; progress: number; upload?: Upload; error?: string }

const TITLES: Record<ComposeMode, string> = { new: 'New message', reply: 'Reply', replyAll: 'Reply all', forward: 'Forward' };

function IconButton({ label, icon, onClick, className, disabled }: { label: string; icon: string; onClick: () => void; className?: string; disabled?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} disabled={disabled} onClick={onClick}
          className={cn('flex size-8 items-center justify-center rounded-md text-body hover:bg-muted disabled:opacity-50', className)}>
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Writes a new message, a reply, a reply to all or a forward. Inline under a conversation for
 * replies; a window at the bottom right for the rest (minimise, full screen, close keeps a draft).
 * Saves a draft a moment after each change. Send waits a few seconds so it can be undone.
 */
export function Composer({
  init,
  mailbox,
  layout,
  ai,
  onClose,
  onSent,
  onDraftChange,
}: {
  init: ComposeInit;
  mailbox: Mailbox;
  layout: 'inline' | 'window';
  ai?: boolean;
  onClose: () => void;
  onSent?: () => void;
  onDraftChange?: () => void;
}) {
  const [to, setTo] = useState(init.to);
  const [cc, setCc] = useState(init.cc);
  const [bcc, setBcc] = useState(init.bcc);
  const [showCc, setShowCc] = useState(init.cc.length > 0);
  const [showBcc, setShowBcc] = useState(init.bcc.length > 0);
  const [subject, setSubject] = useState(init.subject);
  const [files, setFiles] = useState<FileItem[]>((init.uploads ?? []).map((u) => ({ key: u.id, name: u.fileName, size: u.sizeBytes, contentType: u.contentType, progress: 1, upload: u })));
  const [withQuote, setWithQuote] = useState(true);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(init.draftId ? 'saved' : 'idle');
  const [sending, setSending] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [minimised, setMinimised] = useState(false);
  const [maximised, setMaximised] = useState(false);
  const [dragging, setDragging] = useState(false);
  const draftId = useRef(init.draftId ?? crypto.randomUUID());
  const saved = useRef(Boolean(init.draftId));
  const dirty = useRef(false);
  const [changes, setChanges] = useState(0);
  const sendKey = useRef(crypto.randomUUID());
  const fileInput = useRef<HTMLInputElement>(null);
  const touch = useCallback(() => {
    dirty.current = true;
    setChanges((n) => n + 1);
  }, []);
  const editor = useMailEditor({ initialHtml: init.html, placeholder: init.mode === 'forward' ? 'Add a note' : 'Write your message', onChange: touch, label: 'Message' });
  const title = TITLES[init.mode];
  const isReply = Boolean(init.threadId) && init.mode !== 'forward';

  function content(): DraftContent {
    const empty = !editor || editor.isEmpty;
    return {
      to, cc, bcc, subject,
      body: empty ? '' : editor!.getText({ blockSeparator: '\n\n' }),
      bodyHtml: empty ? null : editor!.getHTML(),
      replyToMessageId: init.replyToMessageId ?? null,
      forwardOf: init.forwardOf ?? null,
      uploadIds: files.filter((f) => f.upload).map((f) => f.upload!.id),
    };
  }

  function hasContent(c: DraftContent) {
    // a reply starts with its recipients filled in, so only what the person wrote or attached counts
    if (isReply) return Boolean(c.body?.trim() || c.uploadIds?.length);
    return Boolean(c.body?.trim() || c.to?.length || c.cc?.length || c.bcc?.length || c.uploadIds?.length || (init.mode === 'new' && c.subject?.trim()));
  }

  const save = useCallback(async (quiet = true) => {
    if (!dirty.current) return true;
    const c = content();
    if (!hasContent(c)) return true;
    dirty.current = false;
    setStatus('saving');
    try {
      if (isReply) await saveReplyDraft(init.threadId!, c);
      else await saveNewDraft(draftId.current, init.mailboxId, c);
      saved.current = true;
      setStatus('saved');
      onDraftChange?.();
      return true;
    } catch (err) {
      dirty.current = true;
      setStatus('error');
      if (!quiet) toast(errorMessage(err));
      return false;
    }
  }, [to, cc, bcc, subject, files, editor, isReply]);

  // autosave a moment after the last change
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [changes, save]);

  useEffect(() => {
    if (to !== init.to || cc !== init.cc || bcc !== init.bcc || subject !== init.subject) touch();
  }, [to, cc, bcc, subject]);

  async function close() {
    if (dirty.current && hasContent(content())) {
      const ok = await save(false);
      if (ok) toast('Draft saved.');
    }
    onClose();
  }

  async function discard() {
    try {
      if (saved.current) {
        if (isReply) await discardReplyDraft(init.threadId!);
        else await discardDraft(draftId.current);
      }
      for (const f of files) if (f.upload) void removeUpload(f.upload.id).catch(() => undefined);
      dirty.current = false;
      onDraftChange?.();
      toast('Draft discarded.');
      onClose();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    let total = files.reduce((n, f) => n + f.size, 0);
    const accepted: FileItem[] = [];
    for (const file of incoming) {
      if (files.length + accepted.length >= MAX_FILES) {
        toast(`A message can carry up to ${MAX_FILES} files.`);
        break;
      }
      if (total + file.size > MAX_BYTES) {
        toast(`${file.name} is too large. Files can add up to 25 MB a message.`);
        continue;
      }
      total += file.size;
      accepted.push({ key: crypto.randomUUID(), name: file.name, size: file.size, contentType: file.type || 'application/octet-stream', progress: 0 });
    }
    if (!accepted.length) return;
    setFiles((prev) => [...prev, ...accepted]);
    accepted.forEach((item, i) => {
      const file = incoming.find((f) => f.name === item.name && f.size === item.size) ?? incoming[i]!;
      uploadFile(init.mailboxId, file, (p) => setFiles((prev) => prev.map((f) => (f.key === item.key ? { ...f, progress: p } : f))))
        .then((u) => {
          setFiles((prev) => prev.map((f) => (f.key === item.key ? { ...f, progress: 1, upload: u } : f)));
          touch();
        })
        .catch((err) => setFiles((prev) => prev.map((f) => (f.key === item.key ? { ...f, error: errorMessage(err) } : f))));
    });
  }

  function removeFile(item: FileItem) {
    setFiles((prev) => prev.filter((f) => f.key !== item.key));
    if (item.upload) void removeUpload(item.upload.id).catch(() => undefined);
    touch();
  }

  async function draftWithAi() {
    if (!init.threadId) return;
    setDrafting(true);
    try {
      const r = await aiDraft(init.threadId, editor && !editor.isEmpty ? editor.getText() : undefined);
      editor?.chain().focus().setContent(textToHtml(r.text)).run();
      touch();
      toast('Draft written. Check it before you send: AI can get things wrong.');
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setDrafting(false);
    }
  }

  async function send() {
    setProblem(null);
    const all = [...to, ...cc, ...bcc];
    const bad = all.find((a) => !isAddress(a));
    if (!to.length) return setProblem('Add at least one recipient.');
    if (bad) return setProblem(`${bad} is not an email address.`);
    if (!subject.trim()) return setProblem('Add a subject.');
    if (files.some((f) => !f.upload && !f.error)) return setProblem('Wait for the files to finish uploading.');
    if (files.some((f) => f.error)) return setProblem('Remove the files that failed to upload, or try them again.');
    const c = content();
    if (!c.body?.trim() && !c.uploadIds?.length && !init.forwardOf) return setProblem('Write a message, or attach a file.');
    let body = c.body ?? '';
    let bodyHtml = c.bodyHtml ?? null;
    if (init.quote && withQuote && isReply) {
      body = `${body}\n\n${init.quote.text}`;
      bodyHtml = `${bodyHtml ?? textToHtml(c.body ?? '')}<br>${init.quote.html}`;
    }
    setSending(true);
    try {
      const q = await sendMail(init.mailboxId, {
        to, cc, bcc, subject: subject.trim(), body, bodyHtml,
        replyToMessageId: init.replyToMessageId ?? null, forwardOf: init.forwardOf ?? null,
        uploadIds: c.uploadIds, draftId: isReply ? null : draftId.current, idempotencyKey: sendKey.current,
      });
      dirty.current = false;
      if (q.dropped?.length) toast(`Not sent to ${q.dropped.join(', ')}: they bounced or reported spam before.`);
      toast('Sending…', {
        duration: 8000,
        action: {
          label: 'Undo',
          onClick: () => {
            void undoSend(q.id)
              .then(async () => {
                // put it back in Drafts, with its files, so nothing is lost
                if (isReply) await saveReplyDraft(init.threadId!, c);
                else await saveNewDraft(crypto.randomUUID(), init.mailboxId, c);
                onDraftChange?.();
                toast('Not sent. It is back in Drafts.');
              })
              .catch((err) => toast(errorMessage(err)));
          },
        },
      });
      onSent?.();
      onDraftChange?.();
      onClose();
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send();
    } else if (e.key === 'Escape' && layout === 'window' && !e.defaultPrevented) {
      e.stopPropagation();
      void close();
    }
  }

  const statusText = status === 'saving' ? 'Saving…' : status === 'saved' ? 'Draft saved' : status === 'error' ? 'Not saved' : '';
  const fwd = (init.forwardFiles ?? []).filter((a) => !a.contentId);

  const fields = (
    <>
      <RecipientInput label="To" value={to} onChange={setTo} autoFocus={init.mode === 'new' || init.mode === 'forward'}
        trailing={(
          <span className="mt-1 flex shrink-0 gap-1 text-sm">
            {!showCc && <button type="button" className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => setShowCc(true)}>Cc</button>}
            {!showBcc && <button type="button" className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => setShowBcc(true)}>Bcc</button>}
          </span>
        )}
      />
      {showCc && <RecipientInput label="Cc" value={cc} onChange={setCc} />}
      {showBcc && <RecipientInput label="Bcc" value={bcc} onChange={setBcc} />}
      {(!isReply || init.mode === 'forward') && (
        <div className="flex items-center gap-2 border-b border-border px-3">
          <label htmlFor={`subject-${init.key}`} className="sr-only">Subject</label>
          <input id={`subject-${init.key}`} placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)}
            className="h-10 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground" />
        </div>
      )}
    </>
  );

  const body = (
    <div
      className={cn('relative flex min-h-0 flex-1 flex-col', dragging && 'ring-2 ring-inset ring-primary')}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
    >
      {fields}
      <MailEditorContent editor={editor} className="flex-1" />
      {init.quote && isReply && (
        <div className="px-4 pb-2">
          <button type="button" aria-expanded={withQuote} className="rounded-md bg-secondary px-2 py-0.5 text-xs text-body hover:bg-muted" onClick={() => setWithQuote((v) => !v)}>
            {withQuote ? 'The earlier message is included below your reply' : 'The earlier message is left out'}
          </button>
        </div>
      )}
      {init.mode === 'forward' && init.forwardOf && (
        <p className="mx-4 mb-2 flex items-center gap-2 rounded-md bg-secondary px-2 py-1 text-xs text-body">
          <Icon name="forward" size={16} className="text-muted-foreground" />
          {init.forwardFrom ? `The message from ${init.forwardFrom} is added below your note, formatted as it was, with its pictures.` : 'The forwarded message is added below your note, formatted as it was, with its pictures.'}
        </p>
      )}
      {mailbox.signature && (
        <p className="whitespace-pre-line px-4 pb-2 text-xs text-muted-foreground" aria-label="Signature, added when sent">-- {'\n'}{mailbox.signature}</p>
      )}
      {(files.length > 0 || fwd.length > 0) && (
        <ul aria-label="Attached files" className="flex flex-wrap gap-2 px-4 pb-3">
          {fwd.map((a) => (
            <li key={a.id} className="flex max-w-60 items-center gap-2 rounded-md border border-border bg-secondary px-2 py-1.5 text-xs">
              <Icon name={fileIcon(a.contentType, a.fileName)} size={18} className="text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-foreground">{a.fileName}</span>
                <span className="block text-muted-foreground">{a.scanStatus === 'clean' ? 'Forwarded with the message' : 'Not forwarded: not scanned clean'}</span>
              </span>
            </li>
          ))}
          {files.map((f) => (
            <li key={f.key} className={cn('flex max-w-60 items-center gap-2 rounded-md border px-2 py-1.5 text-xs', f.error ? 'border-destructive bg-destructive-subtle' : 'border-border bg-card')}>
              <Icon name={fileIcon(f.contentType, f.name)} size={18} className="text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-foreground">{f.name}</span>
                {f.error
                  ? <span className="block text-destructive-subtle-foreground">{f.error}</span>
                  : f.upload
                    ? <span className="block text-muted-foreground">{formatBytes(f.size)}</span>
                    : (
                      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Uploading ${f.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(f.progress * 100)}>
                        <span className="block h-full bg-primary transition-all" style={{ width: `${Math.round(f.progress * 100)}%` }} />
                      </span>
                    )}
              </span>
              <button type="button" aria-label={`Remove ${f.name}`} className="flex size-6 items-center justify-center rounded hover:bg-muted" onClick={() => removeFile(f)}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {dragging && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center bg-primary-subtle/80 text-sm font-medium text-primary-subtle-foreground">
          Drop files to attach them
        </div>
      )}
    </div>
  );

  const footer = (
    <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
      <Button size="sm" onClick={() => void send()} disabled={sending}>
        <Icon name="send" size={16} />
        {sending ? 'Sending…' : 'Send'}
      </Button>
      <MailToolbar editor={editor} />
      <IconButton label="Attach files" icon="attach_file" onClick={() => fileInput.current?.click()} />
      <input ref={fileInput} type="file" multiple className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
      {ai && init.threadId && init.mode !== 'forward' && (
        <Button size="sm" variant="ghost" disabled={drafting} onClick={() => void draftWithAi()}>
          <Icon name="auto_awesome" size={16} />
          {drafting ? 'Writing…' : 'Draft with AI'}
        </Button>
      )}
      <span className="ml-auto text-xs text-muted-foreground" role="status" aria-live="polite">{statusText}</span>
      <IconButton label="Discard draft" icon="delete" onClick={() => void discard()} />
    </div>
  );

  const problemLine = problem && <p role="alert" className="border-t border-border bg-destructive-subtle px-4 py-2 text-sm text-destructive-subtle-foreground">{problem}</p>;

  if (layout === 'inline') {
    return (
      <section aria-label={title} className="flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2 px-3 pt-2 text-sm text-muted-foreground">
          <Icon name={init.mode === 'replyAll' ? 'reply_all' : 'reply'} size={18} />
          <span className="font-medium text-foreground">{title}</span>
          <span className="ml-auto" />
          <IconButton label="Close and keep the draft" icon="close" onClick={() => void close()} />
        </div>
        {body}
        {problemLine}
        {footer}
      </section>
    );
  }

  return (
    <>
      {maximised && !minimised && <div aria-hidden className="fixed inset-0 z-40 bg-black/30" onClick={() => setMaximised(false)} />}
      <section
        role="dialog"
        aria-modal={maximised && !minimised}
        aria-label={title}
        onKeyDown={onKeyDown}
        className={cn(
          'fixed z-50 flex flex-col overflow-hidden border border-border bg-card shadow-2xl',
          minimised ? 'bottom-0 right-4 w-72 rounded-t-lg'
            : maximised ? 'inset-4 rounded-lg md:inset-x-[10%] md:inset-y-10'
              : 'bottom-0 right-0 h-[min(38rem,calc(100dvh-4rem))] w-full rounded-t-lg sm:right-4 sm:w-[min(42rem,calc(100vw-2rem))]',
        )}
      >
        <div className="flex shrink-0 items-center gap-1 bg-sidebar px-3 py-1.5">
          <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground" onClick={() => setMinimised((v) => !v)}>
            {subject.trim() || title}
          </button>
          <IconButton label={minimised ? 'Open' : 'Minimise'} icon={minimised ? 'open_in_full' : 'minimize'} onClick={() => setMinimised((v) => !v)} />
          {!minimised && <IconButton label={maximised ? 'Exit full screen' : 'Full screen'} icon={maximised ? 'close_fullscreen' : 'open_in_full'} onClick={() => setMaximised((v) => !v)} />}
          <IconButton label="Close and keep the draft" icon="close" onClick={() => void close()} />
        </div>
        {!minimised && (
          <>
            {body}
            {problemLine}
            {footer}
          </>
        )}
      </section>
    </>
  );
}
