/*
 * Reactions and suggested edits on a wiki page. The generated client doesn't know these endpoints
 * until it is next regenerated, so this uses fetch with the same CSRF header. Shapes mirror
 * services/api/.../wiki/WikiReactions and WikiSuggestions.
 */
import type { Editor } from '@tiptap/core';

import { ApiError } from '../api';
import { csrfToken } from '../assistant';
import { PREVIEW } from '../host';
import { apiUrl } from '@/lib/company';

/** The reactions people may use; the server accepts only these. */
export const REACTIONS: { emoji: string; name: string }[] = [
  { emoji: '👍', name: 'Thumbs up' },
  { emoji: '❤️', name: 'Heart' },
  { emoji: '🎉', name: 'Celebrate' },
  { emoji: '😄', name: 'Smile' },
  { emoji: '😮', name: 'Surprised' },
  { emoji: '🙏', name: 'Thanks' },
  { emoji: '👀', name: 'Looking' },
  { emoji: '✅', name: 'Done' },
];

export interface Reaction {
  commentId: string | null;
  emoji: string;
  count: number;
  mine: boolean;
}

export interface Suggestion {
  id: string;
  authorId: string;
  authorName: string;
  original: string;
  proposed: string;
  note: string | null;
  status: 'open' | 'accepted' | 'rejected';
  decidedBy: string | null;
  createdAt: string;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = method === 'GET' ? undefined : await csrfToken();
  let res: Response;
  try {
    res = await fetch(apiUrl(`/api/v1/wiki${path}`), {
      method,
      credentials: 'same-origin',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { 'x-xsrf-token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, problem.code ?? 'error', problem.detail ?? 'That did not work. Try again.');
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const listReactions = (pageId: string) => (PREVIEW ? Promise.resolve<Reaction[]>([]) : call<Reaction[]>('GET', `/pages/${pageId}/reactions`));
export const setReaction = (pageId: string, emoji: string, commentId: string | null, on: boolean) =>
  call<void>(on ? 'PUT' : 'DELETE', `/pages/${pageId}/reactions`, { emoji, commentId });

export const listSuggestions = (pageId: string) => (PREVIEW ? Promise.resolve<Suggestion[]>([]) : call<Suggestion[]>('GET', `/pages/${pageId}/suggestions`));
export const addSuggestion = (pageId: string, original: string, proposed: string, note?: string) =>
  call<Suggestion>('POST', `/pages/${pageId}/suggestions`, { original, proposed, note: note || null });
export const decideSuggestion = (id: string, accept: boolean) => call<void>('POST', `/suggestions/${id}/decide`, { accept });
export const withdrawSuggestion = (id: string) => call<void>('DELETE', `/suggestions/${id}`);

/**
 * Puts a suggestion's text into the page through the editor, the way typing goes in (so live
 * co-editors see it and the server still checks permission and lock). Finds the original text
 * within a single paragraph; returns false when it has moved or changed, so nothing is applied.
 */
export function applySuggestion(editor: Editor, original: string, proposed: string): boolean {
  let range: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (range || !node.isTextblock) return !range;
    const at = node.textContent.indexOf(original);
    if (at >= 0) range = { from: pos + 1 + at, to: pos + 1 + at + original.length };
    return false;
  });
  if (!range) return false;
  const chain = editor.chain().focus();
  return proposed ? chain.insertContentAt(range, { type: 'text', text: proposed }).run() : chain.deleteRange(range).run();
}
