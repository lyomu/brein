import { render, screen, within } from '@testing-library/react';
import { Editor, type JSONContent } from '@tiptap/core';
import type { SuggestionProps } from '@tiptap/suggestion';
import * as Docx from 'docx';
import { strFromU8, unzipSync } from 'fflate';
import { useRef } from 'react';

import { filterSlashItems, SlashMenu, type EditorActions, type SlashItem } from '@/components/wiki/slash-menu';
import { cellNumber, chartData } from '@/lib/wiki/chart';
import { buildDocument, footerText, hexColour, paperSize, type DocBlock } from '@/lib/wiki/document';
import { buildDocx } from '@/lib/wiki/document-docx';
import { pdfDefinition } from '@/lib/wiki/document-pdf';
import { toEmbed } from '@/lib/wiki/embeds';
import { wikiExtensions } from '@/lib/wiki/extensions';
import { csvTable, exportTitle, parseCsv } from '@/lib/wiki/import';

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const make = (content: JSONContent[]) => new Editor({ extensions: wikiExtensions(), content: { type: 'doc', content } });

const actions = (over: Partial<EditorActions> = {}): EditorActions => ({
  createSubpage: async () => null,
  pickPage: async () => null,
  pickProject: async () => null,
  editMath: () => undefined,
  comment: () => undefined,
  ...over,
});

describe('the insert menu', () => {
  it('groups blocks in Notion’s sections, with shortcut hints and descriptions', () => {
    const all = filterSlashItems('', actions({ pageId: 'p1', pickFile: async () => null }));
    const sections = [...new Set(all.map((i) => i.section))];
    expect(sections).toEqual(['Basic blocks', 'Media', 'Database', 'Advanced blocks', 'Inline', 'Embeds', 'Import']);
    expect(all.find((i) => i.id === 'h1')?.shortcut).toBe('#');
    expect(all.every((i) => !!i.description)).toBe(true);
    for (const wanted of ['Table', 'Image', 'Video', 'Audio', 'File', 'Web bookmark', 'Table of contents', 'Breadcrumb', 'Synced block', 'Button', 'Code – Mermaid', 'Mention a person', 'Mention a page', 'Date or reminder', 'Emoji', 'Inline equation', '5 columns']) {
      expect(all.map((i) => i.label)).toContain(wanted);
    }
  });

  it('hides what can’t be used here: uploads without a page, the AI block while it is off', () => {
    const none = filterSlashItems('', actions());
    expect(none.map((i) => i.label)).not.toContain('Image');
    expect(none.some((i) => i.label.startsWith('AI'))).toBe(false);
    expect(filterSlashItems('', actions({ aiBlock: true })).some((i) => i.label.startsWith('AI'))).toBe(true);
    expect(filterSlashItems('math').map((i) => i.label)).toEqual(expect.arrayContaining(['Block equation', 'Inline equation']));
  });

  function Harness({ items }: { items: SlashItem[] }) {
    const keys = useRef<(e: KeyboardEvent) => boolean>(() => false);
    const props = { items, query: '', command: vi.fn(), clientRect: () => new DOMRect(40, 40, 0, 20) } as unknown as SuggestionProps<SlashItem, SlashItem>;
    return <SlashMenu props={props} keyHandler={keys} />;
  }

  it('shows section headings, a preview of the highlighted block and a way to close', () => {
    render(<Harness items={filterSlashItems('', actions())} />);
    const list = screen.getByRole('listbox', { name: 'Insert a block' });
    expect(within(list).getAllByText('Basic blocks').length).toBeGreaterThan(0);
    expect(list).toHaveAttribute('aria-activedescendant');
    expect(screen.getByText(/Close menu/)).toBeInTheDocument();
  });
});

describe('blocks', () => {
  it('gives every block its own id, also after a duplicate', () => {
    const e = make([p('One'), p('Two')]);
    e.commands.insertContentAt(e.state.doc.content.size, e.getJSON().content![0]!);
    const ids = (e.getJSON().content ?? []).map((n) => n.attrs?.blockId as string);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    e.destroy();
  });

  it('keeps the new blocks in Markdown and HTML', () => {
    const e = make([
      { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'm1', label: 'Kofi' } }, { type: 'text', text: ' please review' }] },
      { type: 'bookmark', attrs: { url: 'https://example.com/a', title: 'Example' } },
      { type: 'embed', attrs: { url: 'https://youtu.be/dQw4w9WgXcQ', provider: 'YouTube' } },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [p('Team')] }, { type: 'tableHeader', content: [p('Spend')] }] }] },
    ]);
    const md = e.getMarkdown();
    expect(md).toContain('@Kofi');
    expect(md).toContain('[Example](https://example.com/a)');
    expect(md).toContain('[YouTube](https://youtu.be/dQw4w9WgXcQ)');
    expect(e.getHTML()).toContain('<table');
    e.destroy();
  });

  it('only frames sites on the allowed list, using their embed address', () => {
    expect(toEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(toEmbed('https://www.loom.com/share/0123456789abcdef0123456789abcdef')?.provider).toBe('Loom');
    expect(toEmbed('https://evil.example.com/page')).toBeNull();
    expect(toEmbed('http://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(toEmbed('javascript:alert(1)')).toBeNull();
  });

  it('reads numbers from table cells for charts', () => {
    expect(cellNumber('1,200')).toBe(1200);
    expect(cellNumber('€3.5k')).toBe(3500);
    expect(cellNumber('(12)')).toBe(-12);
    expect(cellNumber('n/a')).toBeNull();
    const table = csvTable([['Team', 'Spend'], ['Design', '1,200'], ['Ops', 'n/a'], ['Sales', '300']]);
    expect(chartData(table, 0, 1)).toEqual({ columns: ['Team', 'Spend'], points: [{ label: 'Design', value: 1200 }, { label: 'Sales', value: 300 }] });
  });

  it('imports CSV with quotes and names Notion pages without their ids', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    expect(exportTitle('Team/Handbook 0123456789abcdef0123456789abcdef.md')).toBe('Handbook');
  });
});

describe('PDF and Word export', () => {
  const page: JSONContent = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Spend' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Read the ' }, { type: 'text', text: 'policy', marks: [{ type: 'link', attrs: { href: '/knowledge/wiki/p2' } }] }, { type: 'mention', attrs: { id: 'm', label: 'Ama' } }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('Done')] }] },
      { type: 'details', content: [{ type: 'detailsSummary', content: [{ type: 'text', text: 'More' }] }, { type: 'detailsContent', content: [p('Hidden on screen')] }] },
      { type: 'table', attrs: { blockId: 'tbl' }, content: [
        { type: 'tableRow', content: [{ type: 'tableHeader', content: [p('Team')] }, { type: 'tableHeader', content: [p('Spend')] }] },
        { type: 'tableRow', content: [{ type: 'tableCell', content: [p('Design')] }, { type: 'tableCell', content: [p('1200')] }] },
      ] },
      { type: 'chart', attrs: { tableId: 'tbl', labelCol: 0, valueCol: 1, kind: 'bar', title: 'Spend by team' } },
      { type: 'embed', attrs: { url: 'https://youtu.be/dQw4w9WgXcQ', provider: 'YouTube' } },
      { type: 'aiBlock', attrs: { prompt: 'x' } },
    ],
  };
  const ctx = { title: 'Budget', author: 'Amara Okafor', editedAt: '2026-12-20T10:00:00Z', origin: 'https://eins.example.com', locale: 'en-GB' };

  it('turns a page into a plain document: toggles open, links absolute, a chart as its numbers', async () => {
    const doc = await buildDocument(page, ctx);
    expect(doc.title).toBe('Budget');
    expect(doc.edited).toBe('Last edited 20 December 2026');
    const kinds = doc.blocks.map((b) => b.kind);
    expect(kinds.filter((k) => k === 'table')).toHaveLength(2); // the table, and the chart's numbers
    const para = doc.blocks[1] as Extract<DocBlock, { kind: 'paragraph' }>;
    expect(para.inlines).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'policy', link: 'https://eins.example.com/knowledge/wiki/p2' }), expect.objectContaining({ text: '@Ama' })]));
    expect(JSON.stringify(doc)).toContain('Hidden on screen');
    expect(JSON.stringify(doc)).toContain('https://youtu.be/dQw4w9WgXcQ');
    expect(JSON.stringify(doc)).not.toContain('"prompt"');
    expect(hexColour('var(--wiki-red)')).toBe('#b91c1c');
    expect(hexColour('url(evil)')).toBeUndefined();
  });

  it('lays the PDF out as a document: paper size, margins, byline and our own footer', async () => {
    const def = pdfDefinition(await buildDocument(page, ctx), 'en-GB');
    expect(def.pageSize).toBe('A4');
    expect(def.pageMargins).toEqual([56.7, 56.7, 56.7, 56.7]);
    expect(def.footer(2, 5).text).toBe('Budget · page 2 of 5');
    expect(JSON.stringify(def.content)).toContain('Amara Okafor · Last edited 20 December 2026');
    expect(paperSize('en-US')).toBe('LETTER');
    expect(footerText('T', 1, 1)).toBe('T · page 1 of 1');
  });

  it('writes a real Word file with headings, the table and the page-number footer', async () => {
    const file = buildDocx(Docx, await buildDocument(page, ctx), 'en-GB');
    const zip = unzipSync(new Uint8Array(await Docx.Packer.toArrayBuffer(file)));
    const body = strFromU8(zip['word/document.xml']!);
    expect(body).toContain('Budget');
    expect(body).toContain('Heading1');
    expect(body).toContain('<w:tbl>');
    expect(body).toContain('Design');
    const footer = Object.keys(zip).find((k) => k.startsWith('word/footer'));
    expect(strFromU8(zip[footer!]!)).toMatch(/PAGE[\s\S]*NUMPAGES/);
  });
});
