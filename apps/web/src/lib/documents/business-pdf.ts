import { moneyIn } from '@/lib/money';
import { loadPdfMake, noEmoji } from '@/lib/wiki/document-pdf';
import { footerText, paperSize } from '@/lib/wiki/document';

/**
 * Quotes, purchase orders, invoices and contracts as PDF documents for pdfmake: who it is from and to, its
 * number and dates, the lines, the totals, then notes and terms, with our own footer and page numbers. Built
 * as a file rather than printed from the page, so the browser adds no date, web address or page count.
 */

export interface BusinessLine {
  description: string;
  quantity: number;
  unit?: string;
  unitPriceCents: number;
  discountBp?: number;
  taxRateBp?: number;
  /** The line's amount as the document shows it. */
  amountCents: number;
}

export interface BusinessDocument {
  /** What it is, printed above the number: Quote, Purchase order, Invoice, Contract. */
  kind: string;
  /** Q-0003, PO-12, INV-0001. */
  number: string;
  title: string;
  currency: string;
  from: { name: string; lines?: string[] };
  to: { label: string; name: string; lines?: string[] };
  /** Number, dates and status, beside the header. */
  meta: [string, string][];
  /** sales: discount per line; purchase: tax rate per line. */
  columns?: 'sales' | 'purchase';
  lines: BusinessLine[];
  totals: { label: string; cents: number; strong?: boolean }[];
  /** Notes, terms, delivery: each printed under its heading when it has text. */
  sections: { title: string; text: string }[];
}

type Content = Record<string, unknown> | string;

const MARGIN = 56.7;
const TEXT = '#1a1a1a';
const MUTED = '#666666';
const RULE = '#d4d4d4';

const clean = (s: string) => noEmoji(s ?? '').trim();
const qty = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const percent = (bp: number) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;

function party(label: string, name: string, lines: string[] = []): Content {
  return {
    stack: [
      { text: label.toUpperCase(), style: 'label' },
      { text: clean(name), bold: true },
      ...lines.map(clean).filter(Boolean).map((l) => ({ text: l, color: MUTED })),
    ],
  };
}

function lineTable(doc: BusinessDocument): Content | null {
  if (!doc.lines.length) return null;
  const sales = doc.columns !== 'purchase';
  const hasExtra = doc.lines.some((l) => (sales ? l.discountBp : l.taxRateBp));
  const head = ['Item', 'Quantity', 'Unit price', ...(hasExtra ? [sales ? 'Discount' : 'Tax'] : []), 'Amount'].map((t, i) => ({ text: t, bold: true, alignment: i === 0 ? 'left' : 'right', fillColor: '#f4f4f5' }));
  const body = doc.lines.map((l) => [
    { text: clean(l.description) },
    { text: `${qty(l.quantity)}${l.unit ? ` ${clean(l.unit)}` : ''}`, alignment: 'right' },
    { text: moneyIn(l.unitPriceCents, doc.currency), alignment: 'right' },
    ...(hasExtra ? [{ text: (sales ? l.discountBp : l.taxRateBp) ? percent((sales ? l.discountBp : l.taxRateBp)!) : '–', alignment: 'right' }] : []),
    { text: moneyIn(l.amountCents, doc.currency), alignment: 'right' },
  ]);
  return {
    table: { headerRows: 1, dontBreakRows: true, widths: ['*', 'auto', 'auto', ...(hasExtra ? ['auto'] : []), 'auto'], body: [head, ...body] },
    layout: { hLineColor: () => RULE, vLineWidth: () => 0, hLineWidth: (i: number) => (i === 0 ? 0 : 0.6), paddingTop: () => 5, paddingBottom: () => 5, paddingLeft: () => 6, paddingRight: () => 6 },
    margin: [0, 8, 0, 10],
  };
}

function totals(doc: BusinessDocument): Content | null {
  if (!doc.totals.length) return null;
  return {
    columns: [
      { width: '*', text: '' },
      {
        width: 220,
        table: {
          widths: ['*', 'auto'],
          body: doc.totals.map((t) => [
            { text: t.label, color: t.strong ? TEXT : MUTED, bold: !!t.strong },
            { text: `${t.cents < 0 ? '−' : ''}${moneyIn(Math.abs(t.cents), doc.currency)}`, alignment: 'right', bold: !!t.strong },
          ]),
        },
        layout: { hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === node.table.body.length - 1 && doc.totals.at(-1)?.strong ? 0.8 : 0), vLineWidth: () => 0, hLineColor: () => TEXT, paddingLeft: () => 0, paddingRight: () => 0 },
      },
    ],
    margin: [0, 0, 0, 14],
  };
}

export function businessPdfDefinition(doc: BusinessDocument, locale?: string) {
  const label = `${doc.number} ${doc.title}`.trim();
  const content: Content[] = [
    {
      columns: [
        { width: '*', stack: [{ text: doc.kind.toUpperCase(), style: 'label' }, { text: clean(doc.number), style: 'number' }, { text: clean(doc.title), margin: [0, 2, 0, 0] }] },
        {
          width: 'auto',
          table: { body: doc.meta.filter(([, v]) => v).map(([k, v]) => [{ text: k, color: MUTED }, { text: clean(v), alignment: 'right' }]) },
          layout: 'noBorders',
        },
      ],
      margin: [0, 0, 0, 22],
    },
    { columns: [party('From', doc.from.name, doc.from.lines), party(doc.to.label, doc.to.name, doc.to.lines)], columnGap: 24, margin: [0, 0, 0, 16] },
  ];
  const table = lineTable(doc);
  if (table) content.push(table);
  const sums = totals(doc);
  if (sums) content.push(sums);
  for (const s of doc.sections) {
    const text = clean(s.text);
    if (!text) continue;
    content.push({ text: s.title.toUpperCase(), style: 'label', margin: [0, 6, 0, 2] }, { text, margin: [0, 0, 0, 8] });
  }
  return {
    pageSize: paperSize(locale),
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    info: { title: clean(label), creator: 'Company Brain' },
    footer: (page: number, pages: number) => ({ text: clean(footerText(doc.number, page, pages)), alignment: 'center', fontSize: 8, color: MUTED, margin: [MARGIN, 24, MARGIN, 0] }),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 10, lineHeight: 1.3, color: TEXT },
    styles: {
      label: { fontSize: 8, color: MUTED, characterSpacing: 0.6, margin: [0, 0, 0, 2] },
      number: { fontSize: 20, bold: true },
    },
  };
}

/** A file name a desktop keeps: "Q-0003 Annual plan.pdf". */
export function businessFileName(doc: Pick<BusinessDocument, 'number' | 'title'>) {
  const base = `${doc.number} ${doc.title}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${base || 'document'}.pdf`;
}

async function create(doc: BusinessDocument) {
  return (await loadPdfMake()).createPdf(businessPdfDefinition(doc));
}

export async function downloadBusinessPdf(doc: BusinessDocument) {
  await (await create(doc)).download(businessFileName(doc));
}

/**
 * Prints the PDF itself from a hidden frame, so what comes out is the document and not the web page. When
 * the browser won't print a PDF from a frame, the PDF opens in a new tab to print from there.
 */
export async function printBusinessPdf(doc: BusinessDocument) {
  const blob = await (await create(doc)).getBlob();
  const url = URL.createObjectURL(blob);
  const frame = Object.assign(document.createElement('iframe'), { src: url, title: `${doc.number} for printing` });
  frame.setAttribute('aria-hidden', 'true');
  // Not display: none or visibility: hidden, which stop the browser's PDF viewer from loading in the frame.
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0', pointerEvents: 'none' });
  const cleanUp = () => setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60_000);
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, '_blank', 'noopener');
    }
    cleanUp();
  };
  document.body.appendChild(frame);
}
