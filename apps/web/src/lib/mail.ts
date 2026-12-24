/* Mail: mailboxes, conversations, sending, shared-inbox work and domain setup. Shapes mirror services/api mail. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/mail');

export interface Mailbox { id: string; address: string; kind: 'personal' | 'shared'; ownerId: string | null; displayName: string; imapHost: string; health: 'new' | 'ok' | 'needs_attention'; healthDetail: string; lastSync: string | null; memberCount: number; canManage: boolean }
export interface ThreadRow { id: string; mailboxId: string; subject: string; participants: string[]; lastMessageAt: string; messageCount: number; status: 'open' | 'waiting' | 'closed'; assigneeId: string | null; unread: boolean; snippet: string }
/** The other people in a conversation: everyone but the mailbox itself, unless it only wrote to itself. */
export function others(participants: string[], address: string | undefined): string[] {
  const rest = participants.filter((p) => p.toLowerCase() !== address?.toLowerCase());
  return rest.length > 0 ? rest : participants;
}
export interface MailAttachment { id: string; fileName: string; contentType: string; sizeBytes: number; scanStatus: 'pending' | 'clean' | 'infected' | 'skipped'; contentId: string | null }
export interface MailMessage { id: string; fromAddr: string; fromName: string; to: string[]; cc: string[]; subject: string; sentAt: string; body: string; hasHtml: boolean; html: string | null; flags: string[]; direction: 'in' | 'out'; attachments: MailAttachment[] }
export interface ThreadDetail { thread: ThreadRow; messages: MailMessage[] }
export interface Note { id: string; authorId: string; authorName: string; body: string; createdAt: string }
export interface MailLink { id: string; type: string; entityId: string; label: string | null; source: 'auto' | 'manual'; visible: boolean }
export interface Presence { membershipId: string; name: string; mode: 'viewing' | 'replying' }
export interface Queued { id: string; status: string; sendAfter: string; dropped: string[] }
export interface DnsRecord { type: string; host: string; value: string; required: boolean; purpose: string; status: 'ok' | 'missing' | 'wrong'; found: string | null }
export interface MailDomain { id: string; domain: string; status: 'pending' | 'verified' | 'broken'; records: DnsRecord[]; lastChecked: string | null }
export interface ServerSettings { imapHost: string; imapPort: number; imapTls: string; smtpHost: string | null; smtpPort: number | null; smtpTls: string; source: string }

export const listMailboxes = () => preview<Mailbox[]>([], async () => asList<Mailbox>(await call('GET', '/mailboxes')));
export const listThreads = (mailboxId: string, folder: string, q: string) =>
  preview<ThreadRow[]>([], async () => asList<ThreadRow>(await call('GET', `/mailboxes/${mailboxId}/threads?folder=${encodeURIComponent(folder)}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`)));
export const getThread = (id: string) => call<ThreadDetail>('GET', `/threads/${id}`);
export const syncMailbox = (id: string) => call<{ received: number; error: string | null }>('POST', `/mailboxes/${id}/sync`, {});
export const sendMail = (mailboxId: string, b: { to: string[]; subject: string; body: string; replyToMessageId?: string }) => call<Queued>('POST', `/mailboxes/${mailboxId}/send`, b);
export interface ReplyDraft { id: string; threadId: string; replyToMessageId: string | null; to: string[]; subject: string; body: string; updatedAt: string }
export const saveReplyDraft = (threadId: string, b: { to: string[]; subject: string; body: string; replyToMessageId?: string }) => call<ReplyDraft>('PUT', `/threads/${threadId}/draft`, b);
/** The person's own saved reply to a conversation, or null when there is none. */
export const getReplyDraft = (threadId: string) => preview<ReplyDraft | null>(null, () => call<ReplyDraft>('GET', `/threads/${threadId}/draft`).catch(() => null));
export const discardReplyDraft = (threadId: string) => call<void>('DELETE', `/threads/${threadId}/draft`);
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
export const connectMailbox = (b: Record<string, unknown>) => call<Mailbox>('POST', '/mailboxes', b);
export const disconnectMailbox = (id: string) => call<void>('DELETE', `/mailboxes/${id}`);
export const webhookUrls = () => call<{ postmark: string; ses: string }>('GET', '/webhook-urls');

export interface MailboxHealth { id: string; address: string; kind: 'personal' | 'shared'; health: 'new' | 'ok' | 'needs_attention'; healthDetail: string; lastSync: string | null; lagSeconds: number | null; behind: boolean; live: boolean; queued: number; failedLastDay: number; sentLastDay: number; attachmentsWaiting: number; attachmentsBlocked: number }
export interface MailHealthView { mailboxes: MailboxHealth[]; suppressedAddresses: number; bouncesLastWeek: number; oldestQueuedSeconds: number | null; domainsBroken: number; scannerConfigured: boolean; fileStoreEnabled: boolean; liveUpdatesEnabled: boolean; brainDomainIsPlaceholder: boolean }
export const mailHealth = () => call<MailHealthView>('GET', '/health');
export const attachmentUrl = (id: string) => `/api/v1/mail/attachments/${id}`;
