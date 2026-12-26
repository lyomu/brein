import { footerText, paperSize, type DocBlock, type Inline, type WikiDocument } from './document';

/**
 * A page as a PDF document definition for pdfmake (vector text, its bundled Roboto font). The layout is a
 * document's, not a printed web page's: paper margins, the title and a byline, our own footer with page
 * numbers and no web address. Kept apart from pdfmake itself so it can be tested without it.
 */

type Content = Record<string, unknown> | string | Content[];

/** 2 cm in PDF points. */
const MARGIN = 56.7;
const TEXT = '#1a1a1a';
const MUTED = '#666666';
const RULE = '#d4d4d4';

/** Roboto has no emoji, which would print as empty boxes. */
export const noEmoji = (s: string) => s.replace(/\p{Extended_Pictographic}\uFE0F?(\u200D\p{Extended_Pictographic}\uFE0F?)*/gu, '').replace(/[\uFE0F\u200D]/g, '');

function runs(inlines: Inline[]): Content[] {
  const out: Content[] = [];
  for (const i of inlines) {
    if ('br' in i) {
      out.push('\n');
      continue;
    }
    const text = noEmoji(i.text);
    if (!text) continue;
    const decoration = [i.underline || i.link ? 'underline' : '', i.strike ? 'lineThrough' : ''].filter(Boolean);
    out.push({
      text,
      ...(i.bold ? { bold: true } : {}),
      ...(i.italic ? { italics: true } : {}),
      ...(decoration.length ? { decoration: decoration.length === 1 ? decoration[0] : decoration } : {}),
      ...(i.link ? { link: i.link, color: '#1d4ed8' } : i.color ? { color: i.color } : {}),
      ...(i.code ? { background: '#f0f0f0', fontSize: 9.5 } : i.background ? { background: i.background } : {}),
    });
  }
  return out;
}

const box = (checked: boolean): Content => ({
  canvas: [
    { type: 'rect', x: 0, y: 2.5, w: 8, h: 8, r: 1.5, lineWidth: 0.8, lineColor: MUTED },
    ...(checked ? [{ type: 'polyline', lineWidth: 1.2, lineColor: TEXT, points: [{ x: 1.8, y: 6.5 }, { x: 3.6, y: 8.5 }, { x: 6.5, y: 4.2 }] }] : []),
  ],
  width: 14,
});

function blocks(list: DocBlock[], width: number): Content[] {
  return list.map((b) => block(b, width));
}

function block(b: DocBlock, width: number): Content {
  switch (b.kind) {
    case 'heading':
      return { text: runs(b.inlines), style: `h${b.level}` };
    case 'paragraph':
      return { text: b.inlines.length ? runs(b.inlines) : ' ', margin: [0, 0, 0, 6] };
    case 'list': {
      const items = b.items.map((it) => (it.blocks.length === 1 ? block(it.blocks[0]!, width - 16) : { stack: blocks(it.blocks, width - 16) }));
      if (b.style === 'todo')
        return { stack: b.items.map((it, n) => ({ columns: [box(!!it.checked), { stack: [items[n]!], ...(it.checked ? { color: MUTED } : {}) }], columnGap: 4 })), margin: [0, 0, 0, 4] };
      return { [b.style === 'number' ? 'ol' : 'ul']: items, margin: [0, 0, 0, 4] };
    }
    case 'quote':
      return {
        table: { widths: ['*'], body: [[{ stack: blocks(b.blocks, width - 12), color: '#404040' }]] },
        layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 ? 2 : 0), vLineColor: () => TEXT, paddingLeft: () => 10, paddingTop: () => 0, paddingBottom: () => 0 },
        margin: [0, 2, 0, 8],
      };
    case 'callout': {
      const icon = noEmoji(b.icon);
      const body = blocks(b.blocks, width - 24);
      return {
        table: { widths: ['*'], body: [[{ stack: icon ? [{ columns: [{ text: icon, width: 'auto' }, { stack: body }], columnGap: 6 }] : body, fillColor: b.background }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 10, paddingRight: () => 10, paddingTop: () => 8, paddingBottom: () => 2 },
        margin: [0, 2, 0, 8],
      };
    }
    case 'code':
      return {
        table: { widths: ['*'], body: [[{ text: b.text || ' ', fontSize: 9, preserveLeadingSpaces: true, fillColor: '#f4f4f5' }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 6, paddingBottom: () => 6 },
        margin: [0, 2, 0, 8],
      };
    case 'table':
      return {
        table: {
          headerRows: b.rows[0]?.header ? 1 : 0,
          dontBreakRows: true,
          widths: Array(b.columns).fill('*'),
          body: b.rows.map((r) =>
            r.cells.map((cell) => ({ stack: cell.length ? blocks(cell, width / b.columns) : [' '], ...(r.header ? { bold: true, fillColor: '#f4f4f5' } : {}) })),
          ),
        },
        layout: { hLineColor: () => RULE, vLineColor: () => RULE, hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingTop: () => 4, paddingBottom: () => 0 },
        fontSize: 9.5,
        margin: [0, 2, 0, 10],
      };
    case 'image': {
      const fit = Math.min(width * (b.width / 100), b.image.width);
      return {
        stack: [
          { image: b.image.dataUrl, width: fit, alignment: 'center' },
          ...(b.caption ? [{ text: noEmoji(b.caption), style: 'caption' }] : []),
        ],
        margin: [0, 4, 0, 10],
        unbreakable: true,
      };
    }
    case 'divider':
      return { canvas: [{ type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.6, lineColor: RULE }], margin: [0, 8, 0, 10] };
  }
}

export function pdfDefinition(doc: WikiDocument, locale?: string) {
  const size = paperSize(locale);
  const pageWidth = size === 'A4' ? 595.28 : 612;
  const width = pageWidth - 2 * MARGIN;
  const byline = [doc.author, doc.edited].filter(Boolean).join(' · ');
  return {
    pageSize: size,
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    info: { title: doc.title, author: doc.author || undefined, creator: 'Company Brain' },
    footer: (page: number, pages: number) => ({ text: noEmoji(footerText(doc.title, page, pages)), alignment: 'center', fontSize: 8, color: MUTED, margin: [MARGIN, 24, MARGIN, 0] }),
    content: [
      { text: noEmoji(doc.title), style: 'title' },
      ...(byline ? [{ text: byline, style: 'byline' }] : []),
      ...blocks(doc.blocks, width),
    ],
    defaultStyle: { font: 'Roboto', fontSize: 10.5, lineHeight: 1.3, color: TEXT },
    styles: {
      title: { fontSize: 26, bold: true, lineHeight: 1.15, margin: [0, 0, 0, 4] },
      byline: { fontSize: 9, color: MUTED, margin: [0, 0, 0, 18] },
      h1: { fontSize: 18, bold: true, margin: [0, 14, 0, 6] },
      h2: { fontSize: 15, bold: true, margin: [0, 12, 0, 4] },
      h3: { fontSize: 12.5, bold: true, margin: [0, 10, 0, 4] },
      h4: { fontSize: 11, bold: true, margin: [0, 8, 0, 4] },
      caption: { fontSize: 9, color: MUTED, alignment: 'center', margin: [0, 4, 0, 0] },
    },
  };
}

/** pdfmake with its bundled fonts, loaded only when a PDF is made. Shared with business documents. */
export async function loadPdfMake() {
  const [{ default: pdfMake }, { default: vfs }] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  pdfMake.addVirtualFileSystem(vfs);
  return pdfMake;
}

async function create(doc: WikiDocument) {
  return (await loadPdfMake()).createPdf(pdfDefinition(doc));
}

/** Builds the PDF with pdfmake, loaded only now, and downloads it. */
export async function downloadPdf(doc: WikiDocument, name: string) {
  await (await create(doc)).download(name);
}

/** The PDF as a file in memory, for Print. */
export async function pdfBlob(doc: WikiDocument): Promise<Blob> {
  return (await create(doc)).getBlob();
}
