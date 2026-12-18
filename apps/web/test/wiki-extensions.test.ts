import { Editor, type JSONContent } from '@tiptap/core';

import { wikiExtensions } from '@/lib/wiki/extensions';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Small heading' }] },
    { type: 'callout', attrs: { icon: '⚠️', color: 'red' }, content: [p('Careful')] },
    {
      type: 'columns',
      content: [
        { type: 'column', content: [p('Left')] },
        { type: 'column', content: [p('Right')] },
      ],
    },
    {
      type: 'details',
      content: [
        { type: 'detailsSummary', attrs: { level: 2 }, content: [{ type: 'text', text: 'Toggle heading' }] },
        { type: 'detailsContent', content: [p('Hidden')] },
      ],
    },
    {
      type: 'taskList',
      content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('Done')] }],
    },
    { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: 'const a = 1;' }] },
    { type: 'pageLink', attrs: { pageId: 'abc-123', title: 'Handbook' } },
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'red', marks: [{ type: 'textStyle', attrs: { color: 'var(--wiki-red)' } }] }],
    },
  ],
};

function editor(content?: JSONContent | string, contentType?: 'markdown') {
  return new Editor({ extensions: wikiExtensions(), content, ...(contentType ? { contentType } : {}) });
}

describe('wiki extensions', () => {
  it('keeps every block type in the page schema, so nothing is lost on a round trip', () => {
    const e = editor(doc);
    expect(e.getJSON()).toEqual(expect.objectContaining({ type: 'doc' }));
    const types = JSON.stringify(e.getJSON());
    for (const t of ['callout', 'columns', 'column', 'details', 'detailsSummary', 'taskList', 'codeBlock', 'pageLink', 'textStyle']) {
      expect(types).toContain(`"${t}"`);
    }
    expect(JSON.stringify(e.getJSON())).toContain('"level":2');
    e.destroy();
  });

  it('never renders a heading deeper than level 4', () => {
    const e = editor();
    e.commands.setContent({ type: 'doc', content: [{ type: 'heading', attrs: { level: 5 }, content: [{ type: 'text', text: 'x' }] }] });
    expect(e.getHTML()).not.toContain('<h5');
    expect(e.getHTML()).toMatch(/<h[1-4]/);
    e.destroy();
  });

  it('renders the blocks as HTML with the data attributes the page styles rely on', () => {
    const e = editor(doc);
    const html = e.getHTML();
    expect(html).toContain('data-type="callout"');
    expect(html).toContain('data-color="red"');
    expect(html).toContain('data-type="columns"');
    expect(html).toContain('data-level="2"');
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('href="/knowledge/wiki/abc-123"');
    expect(html).toContain('color: var(--wiki-red)');
    e.destroy();
  });

  it('reads the same document back from its own HTML', () => {
    const first = editor(doc);
    const second = editor(first.getHTML());
    expect(JSON.stringify(second.getJSON())).toContain('"callout"');
    expect(JSON.stringify(second.getJSON())).toContain('"column"');
    expect(JSON.stringify(second.getJSON())).toContain('"pageLink"');
    first.destroy();
    second.destroy();
  });

  it('exports Markdown, flattening columns and writing callouts as quotes', () => {
    const e = editor(doc);
    const md = e.getMarkdown();
    expect(md).toContain('#### Small heading');
    expect(md).toContain('> ⚠️ Careful');
    expect(md).toContain('Left');
    expect(md).toContain('Right');
    expect(md).toContain('- [x] Done');
    expect(md).toContain('[Handbook](/knowledge/wiki/abc-123)');
    expect(md).toContain('```javascript');
    e.destroy();
  });

  it('reads Markdown into blocks', () => {
    const e = editor('# Title\n\nSome **bold** text\n\n- [ ] one\n- [x] two\n\n```ts\nlet a = 1;\n```\n', 'markdown');
    const json = JSON.stringify(e.getJSON());
    expect(json).toContain('"heading"');
    expect(json).toContain('"bold"');
    expect(json).toContain('"taskItem"');
    expect(json).toContain('"codeBlock"');
    e.destroy();
  });
});
