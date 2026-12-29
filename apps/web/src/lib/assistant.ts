/*
 * Company AI: asks a question and reads the answer as it streams in (server-sent events, ADR 0015).
 * The generated client can't read a stream, so this uses fetch directly, with the same CSRF header
 * the client sends. The event shapes mirror services/api/.../assistant/AssistantController.
 */
import { ApiError } from './api';
import { searchType } from './search';
import { PREVIEW } from './host';
import { apiUrl } from '@/lib/company';

/** A page or record the answer was drawn from. `number` is what [1] in the answer refers to. */
export interface AssistantSource {
  number: number;
  type: 'person' | 'team' | 'department' | 'location' | 'page' | 'project' | 'task' | 'memory' | 'meeting';
  title: string;
  subtitle?: string | null;
  link: string;
}

export interface AssistantTurn {
  role: 'user' | 'assistant';
  text: string;
}

export type AssistantEvent =
  | { type: 'sources'; sources: AssistantSource[] }
  | { type: 'delta'; text: string }
  | { type: 'done'; text: string; cited: number[]; grounded: boolean; conversationId?: string | null }
  | { type: 'error'; code: string; message: string };

/** What the assistant says when it has nothing to go on; mirrors the API's own wording. */
export const CANT_FIND = "I can't find that in what you have access to.";

function readCookie(name: string): string | undefined {
  const raw = document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return raw === undefined ? undefined : decodeURIComponent(raw);
}

export async function csrfToken(): Promise<string | undefined> {
  if (!readCookie('XSRF-TOKEN')) await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  return readCookie('XSRF-TOKEN');
}

/** Splits a server-sent event stream into events, however the network cuts it into chunks. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AssistantEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = parseBlock(block);
        if (event) yield event;
      }
      if (done) break;
    }
    const rest = parseBlock(buffer.trim());
    if (rest) yield rest;
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(block: string): AssistantEvent | null {
  let name = '';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) name = line.slice(6).trim();
    else if (line.startsWith('data:')) data += line.slice(5).trimStart();
  }
  if (!name || !data) return null;
  try {
    return { type: name, ...JSON.parse(data) } as AssistantEvent;
  } catch {
    return null;
  }
}

/**
 * Asks Company AI and returns its events as they arrive. Throws ApiError before any event when the
 * question is refused (not signed in, AI off, too long), so the caller can show it plainly.
 */
export async function* askAssistant(
  question: string,
  history: AssistantTurn[],
  signal?: AbortSignal,
  conversationId?: string | null,
): AsyncGenerator<AssistantEvent> {
  if (PREVIEW) {
    yield* previewAnswer();
    return;
  }
  let res: Response;
  try {
    const token = await csrfToken();
    res = await fetch(apiUrl('/api/v1/assistant/ask'), {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...(token ? { 'x-xsrf-token': token } : {}) },
      body: JSON.stringify({ question, history, ...(conversationId ? { conversationId } : {}) }),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (!res.ok || !res.body) {
    const problem = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, problem.code ?? 'error', problem.detail ?? 'Company AI could not answer. Try again.');
  }
  try {
    yield* readEvents(res.body);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    throw new ApiError(0, 'network', 'The answer was cut off. Try again.');
  }
}

/** A canned answer for preview mode (no backend), so the page can be reviewed. */
async function* previewAnswer(): AsyncGenerator<AssistantEvent> {
  yield {
    type: 'sources',
    sources: [{ number: 1, type: 'page', title: 'Leave policy', subtitle: 'Handbook', link: '/knowledge/wiki' }],
  };
  const text = 'Everyone gets 25 days of annual leave, and up to five days carry over into the next year [1].';
  for (const word of text.split(/(?<= )/)) yield { type: 'delta', text: word };
  yield { type: 'done', text, cited: [1], grounded: true, conversationId: 'preview-chat' };
}

/* ---- Chat history ------------------------------------------------------------------------- */

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  text: string;
  sources: AssistantSource[];
  grounded: boolean;
  /** The approval card this reply proposed (AA-2), if any. */
  proposalId?: string | null;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ConversationMessage[];
}

export const sampleConversations: ConversationSummary[] = [
  { id: 'preview-chat', title: 'What is our leave policy?', updatedAt: '2026-12-18T09:00:00Z' },
];

/** Tells the history list (in the panel or the sheet) to load again. */
export const HISTORY_CHANGED = 'cb:ai-history';

export function announceHistoryChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(HISTORY_CHANGED));
}

async function call<T>(method: 'GET' | 'DELETE', path: string): Promise<T> {
  let res: Response;
  try {
    const token = method === 'GET' ? undefined : await csrfToken();
    res = await fetch(apiUrl(path), {
      method,
      credentials: 'same-origin',
      headers: { accept: 'application/json', ...(token ? { 'x-xsrf-token': token } : {}) },
    });
  } catch {
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, problem.code ?? 'error', problem.detail ?? 'Something went wrong. Try again.');
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const listConversations = () => call<ConversationSummary[]>('GET', '/api/v1/assistant/conversations');
export const loadConversation = (id: string) => call<Conversation>('GET', `/api/v1/assistant/conversations/${encodeURIComponent(id)}`);
export const deleteConversation = (id: string) => call<void>('DELETE', `/api/v1/assistant/conversations/${encodeURIComponent(id)}`);

/** Label and icon for a source. Memory and meetings come from the context engine, not from search. */
export function sourceKind(type: AssistantSource['type']): { label: string; icon: string } {
  if (type === 'memory') return { label: 'Memory', icon: 'psychology' };
  if (type === 'meeting') return { label: 'Meeting', icon: 'event_note' };
  return searchType(type);
}
