/*
 * Wiki AI skills: runs a skill on selected text or a whole page and reads the result as it streams
 * in. Nothing is written to the page here; the result is shown for review and applied through the
 * editor, the way typing is. Mirrors services/api/.../wiki/WikiAiController.
 */
import { Editor, type JSONContent } from '@tiptap/core';

import { ApiError } from '../api';
import { csrfToken, readEvents } from '../assistant';
import { PREVIEW } from '../host';
import { wikiExtensions } from './extensions';
import { apiUrl } from '@/lib/company';

export type WikiAiSkill = 'improve' | 'proofread' | 'reformat' | 'edit' | 'explain' | 'summarise' | 'actions' | 'ask';

export const SKILLS: Record<WikiAiSkill, { label: string; changes: boolean; needsWords: boolean }> = {
  improve: { label: 'Improve writing', changes: true, needsWords: false },
  proofread: { label: 'Proofread', changes: true, needsWords: false },
  reformat: { label: 'Reformat', changes: true, needsWords: false },
  edit: { label: 'Edit with AI', changes: true, needsWords: true },
  explain: { label: 'Explain', changes: false, needsWords: false },
  summarise: { label: 'Summarise page', changes: false, needsWords: false },
  actions: { label: 'Action items', changes: false, needsWords: false },
  ask: { label: 'Ask about this page', changes: false, needsWords: true },
};

export interface WikiAiTask {
  /** "write" is the AI block's own skill (ADR 0046), not offered in the page's AI menu. */
  skill: WikiAiSkill | 'write';
  scope: 'selection' | 'page';
  /** The selected text, for the selection scope. */
  text?: string;
  /** The person's own words, for "edit" and "ask". */
  instruction?: string;
  /** Where the selection was, so the result can replace it if the page hasn't changed there. */
  range?: { from: number; to: number };
}

export type WikiAiEvent = { type: 'delta'; text: string } | { type: 'done'; text: string } | { type: 'error'; code: string; message: string };

/** Runs the skill and yields events as they arrive. Throws ApiError when refused before streaming. */
export async function* runWikiAi(pageId: string, task: WikiAiTask, signal?: AbortSignal): AsyncGenerator<WikiAiEvent> {
  if (PREVIEW) {
    const text = 'This is a sample AI result for preview mode.';
    for (const word of text.split(/(?<= )/)) yield { type: 'delta', text: word };
    yield { type: 'done', text };
    return;
  }
  let res: Response;
  try {
    const token = await csrfToken();
    res = await fetch(apiUrl(`/api/v1/wiki/pages/${encodeURIComponent(pageId)}/ai`), {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...(token ? { 'x-xsrf-token': token } : {}) },
      body: JSON.stringify({ skill: task.skill, scope: task.scope, text: task.text, instruction: task.instruction }),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (!res.ok || !res.body) {
    const problem = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, problem.code ?? 'error', problem.detail ?? 'AI could not do this. Try again.');
  }
  try {
    for await (const e of readEvents(res.body)) {
      if (e.type === 'delta' || e.type === 'done' || e.type === 'error') yield e as WikiAiEvent;
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    throw new ApiError(0, 'network', 'The result was cut off. Try again.');
  }
}

/** Turns the model's Markdown into editor content, the same parse the page importer uses. */
export function markdownToContent(markdown: string): JSONContent {
  const editor = new Editor({ extensions: wikiExtensions(), content: markdown, contentType: 'markdown' });
  try {
    return editor.getJSON();
  } finally {
    editor.destroy();
  }
}

/**
 * Puts an AI result into the page through editor commands, so it travels the same path as typing
 * (Yjs, then the server, which re-checks permission and lock). `replace` swaps the selection, but
 * only if the text there is still what the AI was given; otherwise it returns false.
 */
export function applyResult(editor: Editor, task: WikiAiTask, markdown: string, mode: 'replace' | 'below'): boolean {
  const content = markdownToContent(markdown);
  const nodes = content.content ?? [];
  if (!nodes.length || !task.range) return false;
  const { from, to } = task.range;
  if (to > editor.state.doc.content.size) return false;
  if (mode === 'replace') {
    const current = editor.state.doc.textBetween(from, to, '\n');
    if (task.text !== undefined && current.trim() !== task.text.trim()) return false;
    return editor.chain().focus().insertContentAt({ from, to }, nodes).run();
  }
  const after = editor.state.doc.resolve(to).after(1);
  return editor.chain().focus().insertContentAt(Math.min(after, editor.state.doc.content.size), nodes).run();
}
