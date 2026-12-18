import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Editor, type JSONContent } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';

import { fileName, pageMarkdown, standaloneHtml, WIKI_LIGHT } from '@/lib/wiki/export';
import { wikiExtensions } from '@/lib/wiki/extensions';
import { fromBase64 } from '@/lib/wiki/live-page';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = req?.method ?? init?.method ?? 'GET';
    const text = req ? await req.clone().text() : undefined;
    calls.push({ method, path: new URL(url, 'http://localhost').pathname, body: text ? JSON.parse(text) : undefined });
    const body = method === 'POST' && url.endsWith('/pages') ? { id: 'new-page', title: '' } : { stateSeq: 0 };
    return new Response(JSON.stringify(body), { status: 201, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { calls };
});

import { importAsPage, readImport } from '@/lib/wiki/import';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plan' }] },
    p('Some text'),
    { type: 'pageLink', attrs: { pageId: 'abc', title: 'Handbook' } },
    {
      type: 'details',
      content: [
        { type: 'detailsSummary', attrs: { level: null }, content: [{ type: 'text', text: 'More' }] },
        { type: 'detailsContent', content: [p('Hidden text')] },
      ],
    },
    { type: 'blockMath', attrs: { latex: 'E = mc^2' } },
  ],
};
const editorWith = (content: JSONContent) => new Editor({ extensions: wikiExtensions(), content });

describe('exporting a page', () => {
  it('makes safe file names', () => {
    expect(fileName('Q3 plan: "draft" / v2', 'md')).toBe('Q3 plan draft v2.md');
    expect(fileName('', 'html')).toBe('Untitled.html');
    expect(fileName('a'.repeat(200), 'md').length).toBeLessThanOrEqual(83);
  });

  it('writes Markdown with the title first', () => {
    const e = editorWith(doc);
    const md = pageMarkdown(e, 'Roadmap');
    expect(md.startsWith('# Roadmap\n\n')).toBe(true);
    expect(md).toContain('## Plan');
    expect(md).toContain('[Handbook](/knowledge/wiki/abc)');
    expect(md).toContain('E = mc^2');
    expect(md).toContain('<details>\n<summary>More</summary>\n\nHidden text\n\n</details>');
    e.destroy();
  });

  it('writes a stand-alone HTML file: no scripts, toggles opened, links and equations as plain text', () => {
    const e = editorWith(doc);
    const html = standaloneHtml('Roadmap <b>', e.getHTML() + '<script>alert(1)</script>');
    expect(html).not.toContain('<script');
    expect(html).toContain('<title>Roadmap &lt;b&gt;</title>');
    expect(html).toContain('<details open');
    expect(html).toContain('Hidden text');
    expect(html).toContain('📄 Handbook');
    expect(html).not.toContain('/knowledge/wiki/abc');
    expect(html).toContain('<code>E = mc^2</code>');
    expect(html).toContain('class="page-title"');
    e.destroy();
  });

  it('keeps the exported light colours in step with the design tokens', () => {
    const css = readFileSync(join(__dirname, '../../../packages/design-system/src/styles/tokens.css'), 'utf8');
    const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
    for (const [name, value] of Object.entries(WIKI_LIGHT)) {
      expect(root, name).toContain(`${name}: ${value};`);
    }
  });
});

describe('importing a file', () => {
  const file = (text: string, name: string) => new File([text], name);

  it('reads Markdown, taking a leading heading as the title', async () => {
    const page = await readImport(file('# Team handbook\n\nWelcome **all**\n\n- [ ] read this\n', 'ignored.md'));
    expect(page.title).toBe('Team handbook');
    expect(JSON.stringify(page.content)).toContain('taskItem');
    expect(JSON.stringify(page.content)).not.toContain('Team handbook');
    expect(page.text).toContain('Welcome all');
  });

  it('uses the file name when there is no heading', async () => {
    expect((await readImport(file('Just text', 'Meeting notes.txt'))).title).toBe('Meeting notes');
  });

  it('reads HTML and drops scripts', async () => {
    const page = await readImport(file('<h1>Guide</h1><p>Hello</p><script>alert(1)</script>', 'guide.html'));
    expect(page.title).toBe('Guide');
    expect(page.text).toBe('Hello');
  });

  it('produces a live document that opens with the same content', async () => {
    const page = await readImport(file('# Title\n\nHello world', 'x.md'));
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, fromBase64(page.state));
    const e = new Editor({ extensions: [...wikiExtensions(), Collaboration.configure({ document: ydoc })] });
    expect(e.getText()).toContain('Hello world');
    e.destroy();
  });

  it('refuses unsupported and oversized files', async () => {
    await expect(readImport(file('x', 'photo.png'))).rejects.toThrow(/Markdown, text, HTML or Word/);
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.md');
    await expect(readImport(big)).rejects.toThrow(/too large/);
  });

  it('creates the page, then saves the content as its first snapshot', async () => {
    api.calls.length = 0;
    const made = await importAsPage(file('# Imported\n\nBody text', 'imported.md'), 'parent-1');
    expect(made).toEqual({ id: 'new-page', title: 'Imported' });
    // (The client also fetches a CSRF token first; that isn't what is being checked here.)
    const wiki = api.calls.filter((c) => c.path.startsWith('/api/v1/wiki'));
    expect(wiki.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/v1/wiki/pages',
      'POST /api/v1/wiki/pages/new-page/snapshot',
    ]);
    expect(wiki[0]!.body).toEqual({ parentId: 'parent-1', title: 'Imported' });
    const snap = wiki[1]!.body!;
    expect(snap.upToSeq).toBe(0);
    expect(String(snap.text)).toContain('Body text');
    expect(JSON.parse(String(snap.content)).type).toBe('doc');
  });
});
