/* Mail: mailboxes, conversations, sending, shared-inbox work and domain setup. Shapes mirror services/api mail. */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { asList, makeCall, preview } from './api-call';
import { apiUrl } from '@/lib/company';

const call = makeCall('/api/v1/mail');

export interface Mailbox { id: string; address: string; kind: 'personal' | 'shared'; ownerId: string | null; displayName: string; imapHost: string; health: 'new' | 'ok' | 'needs_attention'; healthDetail: string; lastSync: string | null; memberCount: number; canManage: boolean; signature: string }
export interface ThreadRow { id: string; mailboxId: string; subject: string; participants: string[]; lastMessageAt: string; messageCount: number; status: 'open' | 'waiting' | 'closed'; assigneeId: string | null; unread: boolean; snippet: string; fromName: string; starred: boolean; hasAttachments: boolean;
  /** When a client's first reply is due under their response targets (ADR 0055); null when no clock runs. */
  replyDueAt?: string | null }
/** The other people in a conversation: everyone but the mailbox itself, unless it only wrote to itself. */
export function others(participants: string[], address: string | undefined): string[] {
  const rest = participants.filter((p) => p.toLowerCase() !== address?.toLowerCase());
  return rest.length > 0 ? rest : participants;
}
export interface MailAttachment { id: string; fileName: string; contentType: string; sizeBytes: number; scanStatus: 'pending' | 'clean' | 'infected' | 'skipped'; contentId: string | null }
export interface MailMessage { id: string; fromAddr: string; fromName: string; to: string[]; cc: string[]; subject: string; sentAt: string; body: string; hasHtml: boolean; html: string | null; flags: string[]; direction: 'in' | 'out'; attachments: MailAttachment[] }
export interface PendingSend { id: string; to: string[]; cc: string[]; subject: string; body: string; bodyHtml: string | null; status: Outgoing['status']; lastError: string | null; createdAt: string; sendAfter: string }
export interface ThreadDetail { thread: ThreadRow; messages: MailMessage[]; outgoing: PendingSend[] }
export interface Note { id: string; authorId: string; authorName: string; body: string; createdAt: string }
export interface MailLink { id: string; type: string; entityId: string; label: string | null; source: 'auto' | 'manual'; visible: boolean }
export interface Presence { membershipId: string; name: string; mode: 'viewing' | 'replying' }
export interface Queued { id: string; status: string; sendAfter: string; dropped: string[] }
export interface DnsRecord { type: string; host: string; value: string; required: boolean; purpose: string; status: 'ok' | 'missing' | 'wrong'; found: string | null }
export interface MailDomain { id: string; domain: string; status: 'pending' | 'verified' | 'broken'; records: DnsRecord[]; lastChecked: string | null }
export interface ServerSettings { imapHost: string; imapPort: number; imapTls: string; smtpHost: string | null; smtpPort: number | null; smtpTls: string; source: string }

export const listMailboxes = () => preview<Mailbox[]>([], async () => asList<Mailbox>(await call('GET', '/mailboxes')));
export interface ThreadFilters { unread?: boolean; attachments?: boolean; before?: string }
export const listThreads = (mailboxId: string, folder: string, q: string, f: ThreadFilters = {}) => {
  const p = new URLSearchParams({ folder });
  if (q.trim()) p.set('q', q.trim());
  if (f.unread) p.set('unread', 'true');
  if (f.attachments) p.set('attachments', 'true');
  if (f.before) p.set('before', f.before);
  return preview<ThreadRow[]>([], async () => asList<ThreadRow>(await call('GET', `/mailboxes/${mailboxId}/threads?${p.toString()}`)));
};
export const getThread = (id: string) => call<ThreadDetail>('GET', `/threads/${id}`);
export const syncMailbox = (id: string) => call<{ received: number; error: string | null }>('POST', `/mailboxes/${id}/sync`, {});
/** Unread conversations per folder role, plus `starred`, `drafts` (yours) and `outgoing` (not yet gone). */
export const mailCounts = (mailboxId: string) => preview<Record<string, number>>({}, () => call<Record<string, number>>('GET', `/mailboxes/${mailboxId}/counts`));
export type ThreadActionName = 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'trash' | 'inbox' | 'junk' | 'delete';
export const threadAction = (threadIds: string[], action: ThreadActionName) => call<{ changed: number }>('POST', '/threads/actions', { threadIds, action });

/** What the composer sends. Only `to` and `subject` are required. */
export interface Compose {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string; body: string; bodyHtml?: string | null;
  replyToMessageId?: string | null; forwardOf?: string | null; uploadIds?: string[]; draftId?: string | null; idempotencyKey?: string;
}
export const sendMail = (mailboxId: string, b: Compose) => call<Queued>('POST', `/mailboxes/${mailboxId}/send`, b);

export interface Upload { id: string; fileName: string; contentType: string; sizeBytes: number }
export interface Draft {
  id: string; mailboxId: string; threadId: string | null; replyToMessageId: string | null; forwardOf: string | null;
  to: string[]; cc: string[]; bcc: string[]; subject: string; body: string; bodyHtml: string | null; uploads: Upload[]; updatedAt: string;
}
/** @deprecated name kept for older callers: a draft reply is a {@link Draft} with a threadId. */
export type ReplyDraft = Draft;
export interface DraftContent { to?: string[]; cc?: string[]; bcc?: string[]; subject?: string; body?: string; bodyHtml?: string | null; replyToMessageId?: string | null; forwardOf?: string | null; uploadIds?: string[] }
export const saveReplyDraft = (threadId: string, b: DraftContent) => call<Draft>('PUT', `/threads/${threadId}/draft`, b);
/** The person's own saved reply to a conversation, or null when there is none. */
export const getReplyDraft = (threadId: string) => preview<Draft | null>(null, () => call<Draft>('GET', `/threads/${threadId}/draft`).catch(() => null));
export const discardReplyDraft = (threadId: string) => call<void>('DELETE', `/threads/${threadId}/draft`);
export const listDrafts = (mailboxId: string) => preview<Draft[]>([], async () => asList<Draft>(await call('GET', `/mailboxes/${mailboxId}/drafts`)));
export const getDraft = (id: string) => call<Draft>('GET', `/drafts/${id}`);
/** Saves a new-message draft under an id the composer chose, so autosave can repeat safely. */
export const saveNewDraft = (id: string, mailboxId: string, b: DraftContent) => call<Draft>('PUT', `/drafts/${id}`, { ...b, mailboxId });
/** Discards one of your drafts, a new message or a reply, by its own id. */
export const discardDraft = (id: string) => call<void>('DELETE', `/drafts/${id}`);

/** Uploads a file to attach while writing, reporting progress from 0 to 1. */
export async function uploadFile(mailboxId: string, file: File, onProgress?: (done: number) => void): Promise<Upload> {
  const token = await csrfToken();
  return await new Promise<Upload>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl(`/api/v1/mail/mailboxes/${mailboxId}/uploads`));
    xhr.withCredentials = true;
    if (token) xhr.setRequestHeader('x-xsrf-token', token);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'The file could not be uploaded. Check your connection and try again.'));
    xhr.onload = () => {
      let body: { code?: string; detail?: string } & Partial<Upload> = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as Upload);
      else reject(new ApiError(xhr.status, body.code ?? 'error', body.detail ?? (xhr.status === 413 ? 'That file is too large. Files can add up to 25 MB a message.' : 'The file could not be uploaded.')));
    };
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}
export const removeUpload = (id: string) => call<void>('DELETE', `/uploads/${id}`);

export interface Contact { address: string; name: string }
export const suggestContacts = (q: string) => preview<Contact[]>([], async () => asList<Contact>(await call('GET', `/contacts?q=${encodeURIComponent(q)}`)));
export const setSignature = (mailboxId: string, signature: string) => call<Mailbox>('PUT', `/mailboxes/${mailboxId}/signature`, { signature });
export const mailFeatures = () => preview<{ ai: boolean }>({ ai: false }, () => call<{ ai: boolean }>('GET', '/features').catch(() => ({ ai: false })));
export const aiSummary = (threadId: string) => call<{ text: string }>('POST', `/threads/${threadId}/ai/summary`, {});
export const aiDraft = (threadId: string, instruction?: string) => call<{ text: string }>('POST', `/threads/${threadId}/ai/draft`, { instruction: instruction ?? null });
export interface MailboxMember { membershipId: string; name: string }
export const listMailboxMembers = (id: string) => preview<MailboxMember[]>([], async () => asList<MailboxMember>(await call('GET', `/mailboxes/${id}/members`)));
export const setMailboxMembers = (id: string, members: string[]) => call<Mailbox>('PUT', `/mailboxes/${id}/members`, { members });
export interface Outgoing { id: string; to: string[]; subject: string; status: 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled'; route: string; attempts: number; lastError: string | null; createdAt: string }
export const listOutgoing = (mailboxId: string) => preview<Outgoing[]>([], async () => asList<Outgoing>(await call('GET', `/mailboxes/${mailboxId}/outbox`)));
export const undoSend = (id: string) => call<void>('DELETE', `/outbound/${id}`);
export const setFlag = (messageId: string, flag: 'seen' | 'flagged', on: boolean) => call<void>('PATCH', `/messages/${messageId}/flag`, { flag, on });
export const deleteMessage = (id: string) => call<void>('DELETE', `/messages/${id}`);
export const assignThread = (id: string, assigneeId: string | null) => call<void>('PUT', `/threads/${id}/assignee`, { assigneeId });
export const setThreadStatus = (id: string, status: string) => call<void>('PUT', `/threads/${id}/status`, { status });
export const listNotes = (id: string) => preview<Note[]>([], async () => asList<Note>(await call('GET', `/threads/${id}/notes`)));
export const addNote = (id: string, body: string) => call<Note>('POST', `/threads/${id}/notes`, { body });
export const listLinks = (id: string) => preview<MailLink[]>([], async () => asList<MailLink>(await call('GET', `/threads/${id}/links`)));
export const removeLink = (id: string) => call<void>('DELETE', `/links/${id}`);
export const threadToTask = (id: string, projectId: string, title?: string) => call<MailLink>('POST', `/threads/${id}/task`, { projectId, title });
export const heartbeat = (id: string, mode: 'viewing' | 'replying') => call<Presence[]>('POST', `/threads/${id}/presence`, { mode });

export const listDomains = () => preview<MailDomain[]>([], async () => asList<MailDomain>(await call('GET', '/domains')));
export const addDomain = (domain: string) => call<MailDomain>('POST', '/domains', { domain });
export const checkDomain = (id: string) => call<MailDomain>('POST', `/domains/${id}/check`, {});
export const removeDomain = (id: string) => call<void>('DELETE', `/domains/${id}`);
export const discoverServer = (address: string) => call<ServerSettings>('POST', '/discover', { address });
/** The API's Mailboxes.Connect: the servers as one object; username only when the sign-in name isn't the address. */
export interface MailboxConnect { address: string; kind: string; username: string | null; password: string; server: ServerSettings }
export const connectMailbox = (b: MailboxConnect) => call<Mailbox>('POST', '/mailboxes', b);
export const disconnectMailbox = (id: string) => call<void>('DELETE', `/mailboxes/${id}`);
export const webhookUrls = () => call<{ postmark: string; ses: string }>('GET', '/webhook-urls');

export interface MailboxHealth { id: string; address: string; kind: 'personal' | 'shared'; health: 'new' | 'ok' | 'needs_attention'; healthDetail: string; lastSync: string | null; lagSeconds: number | null; behind: boolean; live: boolean; queued: number; failedLastDay: number; sentLastDay: number; attachmentsWaiting: number; attachmentsBlocked: number }
export interface MailHealthView { mailboxes: MailboxHealth[]; suppressedAddresses: number; bouncesLastWeek: number; oldestQueuedSeconds: number | null; domainsBroken: number; scannerConfigured: boolean; fileStoreEnabled: boolean; liveUpdatesEnabled: boolean; brainDomainIsPlaceholder: boolean }
export const mailHealth = () => call<MailHealthView>('GET', '/health');
export const attachmentUrl = (id: string) => apiUrl(`/api/v1/mail/attachments/${id}`);

/** "Reply due in 3 h" or "Reply overdue", for a client's conversation with response targets. */
export function replyDue(at: string | null | undefined, now = Date.now()): { label: string; overdue: boolean } | null {
  if (!at) return null;
  const minutes = Math.round((new Date(at).getTime() - now) / 60_000);
  if (minutes <= 0) return { label: 'Reply overdue', overdue: true };
  if (minutes < 60) return { label: `Reply due in ${minutes} min`, overdue: false };
  if (minutes < 48 * 60) return { label: `Reply due in ${Math.round(minutes / 60)} h`, overdue: false };
  return { label: `Reply due in ${Math.round(minutes / 1440)} days`, overdue: false };
}
