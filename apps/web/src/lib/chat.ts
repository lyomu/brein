/* Native chat. Shapes mirror services/api chat. Messages live in the API; the gateway carries nudges, typing and presence. */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/chat');

export interface Person { id: string; name: string }
export interface Channel { id: string; kind: 'channel' | 'group' | 'dm'; name: string; topic: string; isPrivate: boolean; announcement: boolean; archived: boolean; joined: boolean; admin: boolean; muted: boolean; unread: number; lastMessageAt: string | null; canPost: boolean; members: Person[] }
export interface Reaction { emoji: string; count: number; mine: boolean; names: string[] }
export interface ChatFile { id: string; name: string; contentType: string; size: number }
export interface Message { id: string; channelId: string; authorId: string; authorName: string; parentId: string | null; body: string; deleted: boolean; editedAt: string | null; createdAt: string; replyCount: number; lastReplyAt: string | null; reactions: Reaction[]; files: ChatFile[]; canEdit: boolean; canDelete: boolean }
export interface Hit { messageId: string; channelId: string; channelName: string; kind: string; authorName: string; snippet: string; createdAt: string; parentId: string | null }
export interface ThreadSummary { root: Message; channelId: string; channelName: string; kind: string }

export const listChannels = () => preview<Channel[]>([], async () => asList<Channel>(await call('GET', '/channels')));
export const createChannel = (b: { name: string; topic?: string; isPrivate?: boolean; announcement?: boolean; memberIds?: string[] }) => call<Channel>('POST', '/channels', b);
export const openDm = (personId: string) => call<Channel>('POST', '/direct', { personId });
export const createGroup = (memberIds: string[], name?: string) => call<Channel>('POST', '/groups', { memberIds, name });
export const joinChannel = (id: string) => call<Channel>('POST', `/channels/${id}/join`, {});
export const leaveChannel = (id: string) => call<void>('POST', `/channels/${id}/leave`, {});
export const updateChannel = (id: string, b: { name?: string; topic?: string; archived?: boolean; muted?: boolean; announcement?: boolean }) => call<Channel>('PATCH', `/channels/${id}`, b);
/** One conversation with everyone in it; the list of channels leaves their members out. */
export const getChannel = (id: string) => call<Channel>('GET', `/channels/${id}`);
export const addToChannel = (id: string, memberIds: string[]) => call<Channel>('POST', `/channels/${id}/members`, { memberIds });
export const markRead = (id: string) => call<void>('POST', `/channels/${id}/read`, {});
export const listMessages = (id: string) => preview<Message[]>([], async () => asList<Message>(await call('GET', `/channels/${id}/messages`)));
export const getThread = (id: string) => preview<Message[]>([], async () => asList<Message>(await call('GET', `/messages/${id}/thread`)));
export const myThreads = () => preview<ThreadSummary[]>([], async () => asList<ThreadSummary>(await call('GET', '/threads')));
export const postMessage = (id: string, b: { body?: string; parentId?: string; fileIds?: string[]; mentionIds?: string[] }) => call<Message>('POST', `/channels/${id}/messages`, b);
export const editMessage = (id: string, body: string) => call<Message>('PATCH', `/messages/${id}`, { body });
export const deleteMessage = (id: string) => call<void>('DELETE', `/messages/${id}`);
export const react = (id: string, emoji: string, on: boolean) => call<Message>('PUT', `/messages/${id}/reaction`, { emoji, on });
export const searchChat = (q: string) => call<Hit[]>('GET', `/search?q=${encodeURIComponent(q)}`).then((l) => asList<Hit>(l));
export const roomToken = (id: string) => call<{ token: string; topic: string; expiresInSeconds: number }>('POST', `/channels/${id}/realtime`, {});
export const fileUrl = (id: string) => `/api/v1/chat/files/${id}`;

/** The file's bytes are the request body. */
export async function uploadFile(channelId: string, file: File): Promise<ChatFile> {
  const token = await csrfToken();
  const r = await fetch(`/api/v1/chat/channels/${channelId}/files?name=${encodeURIComponent(file.name)}&type=${encodeURIComponent(file.type || 'application/octet-stream')}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/octet-stream', ...(token ? { 'x-xsrf-token': token } : {}) },
    body: file,
  });
  if (!r.ok) {
    const problem = (await r.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(r.status, problem.code ?? 'error', problem.detail ?? 'The file did not upload.');
  }
  return (await r.json()) as ChatFile;
}

export const REACTIONS = ['👍', '❤️', '😂', '🎉', '👀'];
export const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
