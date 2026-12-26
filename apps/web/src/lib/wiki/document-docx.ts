import type * as Docx from 'docx';

import { footerText, paperSize, type DocBlock, type Inline, type WikiDocument } from './document';

/**
 * A page as a Word document: real headings, lists and tables, so it edits well in Word. Same layout as
 * the PDF: 2 cm margins, the title and a byline, a footer with "page n of m" and no web address.
 * The docx library is passed in, so it is loaded only when someone exports.
 */

const TWIPS_PER_CM = 567;
const hex = (c: string) => c.replace('#', '').toUpperCase();

export function buildDocx(D: typeof Docx, doc: WikiDocument, locale?: string): Docx.Document {
  const size = paperSize(locale);
  const page = size === 'A4' ? { width: 11906, height: 16838 } : { width: 12240, height: 15840 };
  const margin = 2 * TWIPS_PER_CM;
  /** Text width in pixels (96 dpi), for sizing pictures. */
  const textPx = ((page.width - 2 * margin) / 1440) * 96;
  let numberedLists = 0;

  const runs = (inlines: Inline[], extra: Partial<Docx.IRunOptions> = {}): Docx.ParagraphChild[] => {
    const out: Docx.ParagraphChild[] = [];
    for (const i of inlines) {
      if ('br' in i) {
        out.push(new D.TextRun({ break: 1 }));
        continue;
      }
      if (!i.text) continue;
      const opts: Docx.IRunOptions = {
        text: i.text,
        ...extra,
        ...(i.bold ? { bold: true } : {}),
        ...(i.italic ? { italics: true } : {}),
        ...(i.underline && !i.link ? { underline: {} } : {}),
        ...(i.strike ? { strike: true } : {}),
        ...(i.code ? { font: 'Consolas', shading: { type: D.ShadingType.CLEAR, fill: 'F0F0F0', color: 'auto' } } : {}),
        ...(i.color && !i.link ? { color: hex(i.color) } : {}),
        ...(i.background && !i.code ? { shading: { type: D.ShadingType.CLEAR, fill: hex(i.background), color: 'auto' } } : {}),
      };
      out.push(i.link ? new D.ExternalHyperlink({ link: i.link, children: [new D.TextRun({ ...opts, style: 'Hyperlink' })] }) : new D.TextRun(opts));
    }
    return out;
  };

  type Child = Docx.Paragraph | Docx.Table;
  type Ctx = { level: number; indent: number; shading?: string; quote?: boolean; muted?: boolean };

  const paragraphOpts = (ctx: Ctx): Partial<Docx.IParagraphOptions> => ({
    ...(ctx.indent ? { indent: { left: ctx.indent } } : {}),
    ...(ctx.shading ? { shading: { type: D.ShadingType.CLEAR, fill: hex(ctx.shading), color: 'auto' } } : {}),
    ...(ctx.quote ? { border: { left: { style: D.BorderStyle.SINGLE, size: 18, color: '1A1A1A', space: 8 } } } : {}),
  });

  const blocks = (list: DocBlock[], ctx: Ctx): Child[] => list.flatMap((b) => block(b, ctx));

  const block = (b: DocBlock, ctx: Ctx): Child[] => {
    const extra = ctx.muted ? { color: '666666' } : {};
    switch (b.kind) {
      case 'heading':
        return [new D.Paragraph({ heading: [D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4][b.level - 1], children: runs(b.inlines), ...paragraphOpts(ctx) })];
      case 'paragraph':
        return [new D.Paragraph({ children: runs(b.inlines, extra), spacing: { after: 120 }, ...paragraphOpts(ctx) })];
      case 'list': {
        const instance = b.style === 'number' ? ++numberedLists : 0;
        return b.items.flatMap((it) => {
          const [first, ...rest] = it.blocks;
          const head = first && (first.kind === 'paragraph' || first.kind === 'heading') ? first.inlines : [];
          const marker: Partial<Docx.IParagraphOptions> =
            b.style === 'bullet'
              ? { bullet: { level: Math.min(ctx.level, 8) } }
              : b.style === 'number'
                ? { numbering: { reference: 'cb-number', level: Math.min(ctx.level, 3), instance } }
                : { indent: { left: ctx.indent + 360 * (ctx.level + 1), hanging: 300 } };
          const checkbox = b.style === 'todo' ? [new D.TextRun({ text: it.checked ? '☒ ' : '☐ ', font: 'Segoe UI Symbol' })] : [];
          const done = b.style === 'todo' && it.checked ? { color: '666666', strike: true } : {};
          const lines: Child[] = [new D.Paragraph({ ...marker, children: [...checkbox, ...runs(head, done)], spacing: { after: 60 } })];
          const remaining = first && head.length === 0 && first.kind !== 'paragraph' && first.kind !== 'heading' ? it.blocks : rest;
          return [...lines, ...blocks(remaining, { ...ctx, level: ctx.level + 1, indent: ctx.indent + (b.style === 'todo' ? 360 : 0) })];
        });
      }
      case 'quote':
        return blocks(b.blocks, { ...ctx, quote: true, indent: ctx.indent + 240, muted: true });
      case 'callout': {
        const icon = b.icon ? [new D.Paragraph({ children: [new D.TextRun(b.icon)], ...paragraphOpts({ ...ctx, shading: b.background }) })] : [];
        return [...icon, ...blocks(b.blocks, { ...ctx, shading: b.background })];
      }
      case 'code':
        return (b.text || ' ').split('\n').map(
          (line) =>
            new D.Paragraph({
              children: [new D.TextRun({ text: line || ' ', font: 'Consolas', size: 19 })],
              spacing: { after: 0, line: 260 },
              ...paragraphOpts({ ...ctx, shading: '#F4F4F5' }),
            }),
        );
      case 'table':
        return [
          new D.Table({
            width: { size: 100, type: D.WidthType.PERCENTAGE },
            rows: b.rows.map(
              (r) =>
                new D.TableRow({
                  tableHeader: r.header,
                  cantSplit: true,
                  children: r.cells.map(
                    (cell) =>
                      new D.TableCell({
                        width: { size: Math.floor(100 / b.columns), type: D.WidthType.PERCENTAGE },
                        ...(r.header ? { shading: { type: D.ShadingType.CLEAR, fill: 'F4F4F5', color: 'auto' } } : {}),
                        margins: { top: 60, bottom: 60, left: 100, right: 100 },
                        children: (() => {
                          const inner = blocks(cell.map((c) => (r.header && c.kind === 'paragraph' ? { ...c, inlines: c.inlines.map((i) => ('br' in i ? i : { ...i, bold: true })) } : c)), { level: 0, indent: 0 });
                          return inner.length ? inner : [new D.Paragraph('')];
                        })(),
                      }),
                  ),
                }),
            ),
          }),
          new D.Paragraph({ children: [], spacing: { after: 120 } }),
        ];
      case 'image': {
        const width = Math.min(textPx * (b.width / 100), b.image.width);
        const height = Math.round((width / b.image.width) * b.image.height);
        return [
          new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.ImageRun({ type: 'png', data: b.image.png, transformation: { width: Math.round(width), height } })] }),
          ...(b.caption ? [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ text: b.caption, size: 18, color: '666666' })], spacing: { after: 160 } })] : []),
        ];
      }
      case 'divider':
        return [new D.Paragraph({ children: [], border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'D4D4D4', space: 1 } }, spacing: { after: 160 } })];
    }
  };

  const byline = [doc.author, doc.edited].filter(Boolean).join(' · ');
  const [before, after] = splitFooter(doc.title);
  return new D.Document({
    creator: doc.author || 'Company Brain',
    title: doc.title,
    numbering: {
      config: [
        {
          reference: 'cb-number',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: [D.LevelFormat.DECIMAL, D.LevelFormat.LOWER_LETTER, D.LevelFormat.LOWER_ROMAN, D.LevelFormat.DECIMAL][level]!,
            text: `%${level + 1}.`,
            alignment: D.AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    styles: { default: { document: { run: { font: 'Calibri', size: 22, color: '1A1A1A' } } } },
    sections: [
      {
        properties: { page: { size: page, margin: { top: margin, right: margin, bottom: margin, left: margin, footer: TWIPS_PER_CM } } },
        footers: {
          default: new D.Footer({
            children: [
              new D.Paragraph({
                alignment: D.AlignmentType.CENTER,
                children: [
                  new D.TextRun({ text: before, size: 16, color: '666666' }),
                  new D.TextRun({ children: [D.PageNumber.CURRENT], size: 16, color: '666666' }),
                  new D.TextRun({ text: after, size: 16, color: '666666' }),
                  new D.TextRun({ children: [D.PageNumber.TOTAL_PAGES], size: 16, color: '666666' }),
                ],
              }),
            ],
          }),
        },
        children: [
          new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun(doc.title)] }),
          ...(byline ? [new D.Paragraph({ children: [new D.TextRun({ text: byline, size: 18, color: '666666' })], spacing: { after: 360 } })] : []),
          ...blocks(doc.blocks, { level: 0, indent: 0 }),
        ],
      },
    ],
  });
}

/** "Title · page " and " of ", around the two page-number fields. */
function splitFooter(title: string): [string, string] {
  const sample = footerText(title, 1111, 2222);
  const a = sample.indexOf('1111');
  const b = sample.indexOf('2222');
  return [sample.slice(0, a), sample.slice(a + 4, b)];
}

/** Builds the .docx with the docx library, loaded only now, and downloads it. */
export async function downloadDocx(doc: WikiDocument, name: string) {
  const D = await import('docx');
  const blob = await D.Packer.toBlob(buildDocx(D, doc));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
