import { Editor, type JSONContent } from '@tiptap/core';
import { prosemirrorJSONToYDoc } from '@tiptap/y-tiptap';
import * as Y from 'yjs';

import { client, unwrap } from '../api';
import { wikiExtensions } from './extensions';
import { toBase64 } from './live-page';

export const IMPORT_ACCEPT = '.md,.markdown,.txt,.html,.htm,.docx';
const MAX_BYTES = 5 * 1024 * 1024;

export type ImportedPage = { title: string; state: string; content: JSONContent; text: string };

/** Reads a Markdown, text, HTML or Word file into page content (not yet saved anywhere). */
export async function readImport(file: File): Promise<ImportedPage> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 5 MB, which is too large to import.');
  const name = file.name.replace(/\.[^.]+$/, '').trim();
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();

  let content: string;
  let type: 'markdown' | 'html';
  let title = name;
  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    content = value;
    type = 'html';
  } else if (ext === 'html' || ext === 'htm') {
    const doc = new DOMParser().parseFromString(await file.text(), 'text/html');
    doc.querySelectorAll('script, style, iframe, object, embed, link, meta').forEach((el) => el.remove());
    content = doc.body.innerHTML;
    type = 'html';
  } else if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
    content = await file.text();
    type = 'markdown';
  } else {
    throw new Error('Choose a Markdown, text, HTML or Word (.docx) file.');
  }

  // A leading top-level heading is the page's title, so it isn't repeated in the body.
  if (type === 'markdown') {
    const m = content.match(/^\s*#\s+(.+?)\s*(?:\r?\n|$)/);
    if (m) {
      title = m[1]!.trim();
      content = content.slice(m[0].length);
    }
  } else {
    const holder = document.createElement('div');
    holder.innerHTML = content;
    const first = holder.querySelector('h1');
    if (first && holder.firstElementChild === first) {
      title = first.textContent?.trim() || title;
      first.remove();
      content = holder.innerHTML;
    }
  }

  const editor = new Editor({ extensions: wikiExtensions(), content, contentType: type });
  try {
    const json = editor.getJSON();
    const ydoc = prosemirrorJSONToYDoc(editor.schema, json, 'default');
    return {
      title: title.slice(0, 300),
      state: toBase64(Y.encodeStateAsUpdate(ydoc)),
      content: json,
      text: editor.getText({ blockSeparator: '\n' }),
    };
  } finally {
    editor.destroy();
  }
}

/** Creates a page from the file, under `parentId` (or at the top), and returns its id. */
export async function importAsPage(file: File, parentId: string | null): Promise<{ id: string; title: string }> {
  const page = await readImport(file);
  const made = await unwrap(client.POST('/api/v1/wiki/pages', { body: { parentId, title: page.title } }));
  // The whole content goes in as the page's first snapshot, so it is not limited by the size of one edit.
  await unwrap(
    client.POST('/api/v1/wiki/pages/{id}/snapshot', {
      params: { path: { id: made.id } },
      body: { state: page.state, upToSeq: 0, content: JSON.stringify(page.content), text: page.text },
    }),
  );
  return { id: made.id, title: page.title };
}
