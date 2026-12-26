import { Editor, type JSONContent } from '@tiptap/core';
import { prosemirrorJSONToYDoc } from '@tiptap/y-tiptap';
import * as Y from 'yjs';

import { client, unwrap } from '../api';
import { addFile } from '../files';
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

/** Splits CSV text into rows of cells (quotes, doubled quotes and line breaks inside quotes are handled). */
export function parseCsv(text: string, max = 1000): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  const delimiter = (src.split('\n')[0] ?? '').split(';').length > (src.split('\n')[0] ?? '').split(',').length ? ';' : ',';
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
      if (rows.length >= max) return rows;
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/** A table block from CSV rows: the first row is the header. */
export function csvTable(rows: string[][]): JSONContent {
  const width = Math.min(20, Math.max(1, ...rows.map((r) => r.length)));
  const cell = (type: 'tableHeader' | 'tableCell', text: string): JSONContent => ({
    type,
    content: [{ type: 'paragraph', content: text.trim() ? [{ type: 'text', text: text.trim().slice(0, 2000) }] : [] }],
  });
  return {
    type: 'table',
    content: rows.map((r, i) => ({
      type: 'tableRow',
      content: Array.from({ length: width }, (_, c) => cell(i === 0 ? 'tableHeader' : 'tableCell', r[c] ?? '')),
    })),
  };
}

/** Reads a CSV file into a table block. */
export async function readCsv(file: File): Promise<JSONContent> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 5 MB, which is too large to import.');
  const rows = parseCsv(await file.text());
  if (rows.length === 0) throw new Error('That CSV file is empty.');
  return csvTable(rows);
}

/** Saves content as a new page's first snapshot. */
async function savePage(parentId: string | null, title: string, build: (pageId: string) => Promise<JSONContent>) {
  const made = await unwrap(client.POST('/api/v1/wiki/pages', { body: { parentId, title: title.slice(0, 300) } }));
  const json = await build(made.id);
  const editor = new Editor({ extensions: wikiExtensions(), content: json });
  try {
    const content = editor.getJSON();
    const ydoc = prosemirrorJSONToYDoc(editor.schema, content, 'default');
    await unwrap(
      client.POST('/api/v1/wiki/pages/{id}/snapshot', {
        params: { path: { id: made.id } },
        body: { state: toBase64(Y.encodeStateAsUpdate(ydoc)), upToSeq: 0, content: JSON.stringify(content), text: editor.getText({ blockSeparator: '\n' }) },
      }),
    );
  } finally {
    editor.destroy();
  }
  return { id: made.id, title };
}

export const ZIP_ACCEPT = '.zip';
const MAX_ZIP_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_PAGES = 500;
const FILE_HOST = 'https://cb-file.invalid/';

export type ZipImport = { pages: { id: string; title: string }[]; skipped: string[] };

/** A page name from an export's file name: Notion adds a 32-character id, Confluence a number. */
export function exportTitle(fileName: string): string {
  const base = (fileName.split('/').pop() ?? fileName).replace(/\.[^.]+$/, '');
  return base.replace(/\s+[0-9a-f]{32}$/i, '').replace(/_\d{5,}$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled';
}

/**
 * Imports a Notion or Confluence export (a zip of Markdown or HTML pages) as pages under `parentId`.
 * Folders become pages inside the page of the same name; pictures in the zip are uploaded to the page
 * that uses them. Returns the top-level pages made and what was skipped.
 */
export async function importZip(file: File, parentId: string | null): Promise<ZipImport> {
  if (file.size > MAX_ZIP_BYTES) throw new Error('That zip is over 50 MB, which is too large to import.');
  const { unzipSync, strFromU8 } = await import('fflate');
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const names = Object.keys(entries).filter((n) => !n.endsWith('/') && !n.startsWith('__MACOSX/'));
  const pages = names.filter((n) => /\.(md|markdown|html?)$/i.test(n)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const skipped: string[] = [];
  if (pages.length > MAX_ZIP_PAGES) {
    skipped.push(...pages.slice(MAX_ZIP_PAGES).map((n) => `${n} (over ${MAX_ZIP_PAGES} pages)`));
    pages.length = MAX_ZIP_PAGES;
  }
  if (pages.length === 0) throw new Error('No Markdown or HTML pages were found in that zip.');

  const made = new Map<string, string>(); // page path without extension → page id
  const top: { id: string; title: string }[] = [];
  const dir = (p: string) => p.split('/').slice(0, -1).join('/');
  const resolve = (from: string, rel: string) => {
    const parts = dir(from).split('/').filter(Boolean);
    for (const bit of decodeURIComponent(rel.split(/[?#]/)[0] ?? '').split('/')) {
      if (bit === '..') parts.pop();
      else if (bit && bit !== '.') parts.push(bit);
    }
    return parts.join('/');
  };

  for (const path of pages) {
    if (/(^|\/)index\.html?$/i.test(path) && pages.length > 1) {
      skipped.push(`${path} (the export's index)`);
      continue;
    }
    // the parent is the page whose name matches this file's folder (Notion), else the import's parent
    const folder = dir(path);
    const parent = made.get(folder) ?? made.get(folder.replace(/\/$/, '')) ?? parentId;
    const isHtml = /\.html?$/i.test(path);
    let text = strFromU8(entries[path]!);
    let title = exportTitle(path);
    try {
      const page = await savePage(parent, title, async (pageId) => {
        // pictures in the zip are uploaded to this page and pointed at by a placeholder address
        const pictures = new Map<string, string>();
        const upload = async (rel: string) => {
          if (/^[a-z]+:/i.test(rel)) return null;
          const at = resolve(path, rel);
          const bytes = entries[at];
          if (!bytes) return null;
          if (!pictures.has(at)) {
            const name = at.split('/').pop() ?? 'picture';
            const type = /\.png$/i.test(name) ? 'image/png' : /\.gif$/i.test(name) ? 'image/gif' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
            try {
              const saved = await addFile('wiki_page', pageId, new File([bytes as BlobPart], name, { type }));
              pictures.set(at, saved.id);
            } catch {
              skipped.push(`${at} (picture too large or not accepted)`);
              return null;
            }
          }
          return `${FILE_HOST}${pictures.get(at)}`;
        };
        if (isHtml) {
          const doc = new DOMParser().parseFromString(text, 'text/html');
          doc.querySelectorAll('script, style, iframe, object, embed, link, meta, nav, #breadcrumb-section, #footer').forEach((el) => el.remove());
          const h1 = doc.querySelector('h1, title');
          if (h1?.textContent?.trim()) title = h1.textContent.trim();
          doc.querySelector('h1')?.remove();
          for (const img of Array.from(doc.querySelectorAll('img[src]'))) {
            const url = await upload(img.getAttribute('src') ?? '');
            if (url) img.setAttribute('src', url);
          }
          text = (doc.querySelector('#main-content') ?? doc.body).innerHTML;
        } else {
          const m = text.match(/^\s*#\s+(.+?)\s*(?:\r?\n|$)/);
          if (m) {
            title = m[1]!.trim();
            text = text.slice(m[0].length);
          }
          const found = Array.from(text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g));
          for (const f of found) {
            const url = await upload(f[2]!);
            if (url) text = text.replace(f[0], `![${f[1]}](${url})`);
          }
        }
        const editor = new Editor({ extensions: wikiExtensions(), content: text, contentType: isHtml ? 'html' : 'markdown' });
        try {
          return pointAtFiles(editor.getJSON());
        } finally {
          editor.destroy();
        }
      });
      if (title !== page.title) await unwrap(client.PUT('/api/v1/wiki/pages/{id}/title', { params: { path: { id: page.id } }, body: { title: title.slice(0, 300) } }));
      made.set(path.replace(/\.[^.]+$/, ''), page.id);
      if (parent === parentId) top.push({ id: page.id, title });
    } catch (e) {
      skipped.push(`${path} (${e instanceof Error ? e.message : 'not imported'})`);
    }
  }
  for (const n of names) if (!pages.includes(n) && !/\.(png|jpe?g|gif|webp)$/i.test(n)) skipped.push(`${n} (not a page)`);
  return { pages: top, skipped };
}

/** Turns placeholder picture addresses into files on the page. */
function pointAtFiles(node: JSONContent): JSONContent {
  if (node.type === 'mediaBlock' && typeof node.attrs?.src === 'string' && node.attrs.src.startsWith(FILE_HOST)) {
    return { ...node, attrs: { ...node.attrs, fileId: node.attrs.src.slice(FILE_HOST.length), src: '', kind: 'image' } };
  }
  return node.content ? { ...node, content: node.content.map(pointAtFiles) } : node;
}
