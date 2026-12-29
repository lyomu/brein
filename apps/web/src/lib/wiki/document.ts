import type { JSONContent } from '@tiptap/core';
import { gitHubEmojis } from '@tiptap/extension-emoji';

import { pageTitle } from './api';
import { chartData } from './chart';
import { WIKI_LIGHT } from './export';
import { dataViewHref, dataViewTitle, mediaUrl } from './nodes';
import { apiUrl } from '@/lib/company';

/**
 * A page as a plain document, for the PDF and Word writers (ADR 0046). It knows nothing about either
 * format: each writer walks this model. Things a file can't hold become what reads best on paper:
 * toggles open, columns stacked, equations and diagrams as their source, embeds and live views as links,
 * a chart as the table of its numbers.
 */

export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** An absolute web address. */
  link?: string;
  /** #rrggbb */
  color?: string;
  background?: string;
};
/** A line break inside a paragraph. */
export type Inline = Run | { br: true };

export type ListItem = { checked?: boolean; blocks: DocBlock[] };
export type TableRow = { header: boolean; cells: DocBlock[][] };

export type DocBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; inlines: Inline[] }
  | { kind: 'paragraph'; inlines: Inline[] }
  | { kind: 'list'; style: 'bullet' | 'number' | 'todo'; items: ListItem[] }
  | { kind: 'quote'; blocks: DocBlock[] }
  | { kind: 'callout'; icon: string; background: string; blocks: DocBlock[] }
  | { kind: 'code'; text: string; language: string }
  | { kind: 'table'; columns: number; rows: TableRow[] }
  | { kind: 'image'; image: LoadedImage; caption: string; width: number }
  | { kind: 'divider' };

export type LoadedImage = { png: Uint8Array; dataUrl: string; width: number; height: number };

export type WikiDocument = {
  title: string;
  author: string;
  /** "Last edited 26 December 2026", or empty. */
  edited: string;
  blocks: DocBlock[];
};

export type DocumentContext = {
  title: string;
  author?: string | null;
  editedAt?: string | null;
  /** Makes links such as /knowledge/wiki/… absolute. */
  origin: string;
  /** Loads a picture from the page as PNG; null when it can't be read. */
  loadImage?: (url: string) => Promise<LoadedImage | null>;
  /** The content of a synced block's original, or null when the reader can't open it. */
  fetchBlock?: (pageId: string, blockId: string) => Promise<JSONContent | null>;
  locale?: string;
};

const EMOJI = new Map(gitHubEmojis.map((e) => [e.name, e.emoji ?? '']));

const textOf = (n: JSONContent | undefined): string =>
  !n ? '' : n.type === 'text' ? (n.text ?? '') : (n.content ?? []).map(textOf).join('');

/** A wiki colour (var(--wiki-red)) or a plain hex as #rrggbb; anything else is dropped. */
export function hexColour(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  const named = v.match(/^var\((--wiki-[a-z]+(?:-bg)?)\)$/);
  if (named) return WIKI_LIGHT[named[1]!];
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined;
}

export async function buildDocument(content: JSONContent, ctx: DocumentContext): Promise<WikiDocument> {
  const locale = ctx.locale ?? (typeof navigator === 'undefined' ? 'en-GB' : navigator.language);
  const absolute = (href: string) => {
    if (/^(https?:|mailto:)/i.test(href)) return href;
    if (href.startsWith('/')) return `${ctx.origin}${href}`;
    return '';
  };
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d));
  };
  const all = content.content ?? [];
  const tables = new Map<string, JSONContent>();
  const headings: { level: number; text: string }[] = [];
  const scan = (n: JSONContent) => {
    if (n.type === 'table' && typeof n.attrs?.blockId === 'string') tables.set(n.attrs.blockId, n);
    if (n.type === 'heading') headings.push({ level: Number(n.attrs?.level) || 1, text: textOf(n) });
    (n.content ?? []).forEach(scan);
  };
  all.forEach(scan);

  const inlines = (nodes: JSONContent[] | undefined): Inline[] => {
    const out: Inline[] = [];
    for (const n of nodes ?? []) {
      if (n.type === 'hardBreak') {
        out.push({ br: true });
        continue;
      }
      if (n.type === 'text') {
        const run: Run = { text: n.text ?? '' };
        for (const m of n.marks ?? []) {
          if (m.type === 'bold') run.bold = true;
          else if (m.type === 'italic') run.italic = true;
          else if (m.type === 'underline') run.underline = true;
          else if (m.type === 'strike') run.strike = true;
          else if (m.type === 'code') run.code = true;
          else if (m.type === 'link') {
            const href = absolute(String(m.attrs?.href ?? ''));
            if (href) run.link = href;
          } else if (m.type === 'textStyle') {
            run.color = hexColour(m.attrs?.color) ?? run.color;
            run.background = hexColour(m.attrs?.backgroundColor) ?? run.background;
          } else if (m.type === 'highlight') run.background = hexColour(m.attrs?.color) ?? '#fef9c3';
        }
        out.push(run);
        continue;
      }
      const a = n.attrs ?? {};
      if (n.type === 'mention') out.push({ text: `@${a.label ?? ''}`, bold: true });
      else if (n.type === 'pageMention') out.push({ text: pageTitle(String(a.title ?? '')), link: absolute(`/knowledge/wiki/${a.pageId}`), underline: true });
      else if (n.type === 'dateChip') out.push({ text: a.date ? day(String(a.date)) + (a.time ? ` ${a.time}` : '') : 'No date' });
      else if (n.type === 'emoji') out.push({ text: EMOJI.get(String(a.name)) || `:${a.name}:` });
      else if (n.type === 'inlineMath') out.push({ text: String(a.latex ?? ''), code: true });
      else if (n.content) out.push(...inlines(n.content));
    }
    return out;
  };

  const para = (text: string, extra: Partial<Run> = {}): DocBlock => ({ kind: 'paragraph', inlines: [{ text, ...extra }] });
  const linkLine = (label: string, href: string, note = ''): DocBlock => ({
    kind: 'paragraph',
    inlines: [{ text: label, link: absolute(href) || undefined, underline: !!absolute(href) }, ...(note ? [{ text: ` — ${note}`, color: '#666666' }] : [])],
  });

  const blocks = async (nodes: JSONContent[] | undefined): Promise<DocBlock[]> => {
    const out: DocBlock[] = [];
    for (const n of nodes ?? []) out.push(...(await block(n)));
    return out;
  };

  const block = async (n: JSONContent): Promise<DocBlock[]> => {
    const a = n.attrs ?? {};
    switch (n.type) {
      case 'paragraph':
        return [{ kind: 'paragraph', inlines: inlines(n.content) }];
      case 'heading':
        return [{ kind: 'heading', level: Math.min(4, Math.max(1, Number(a.level) || 1)) as 1 | 2 | 3 | 4, inlines: inlines(n.content) }];
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return [
          {
            kind: 'list',
            style: n.type === 'bulletList' ? 'bullet' : n.type === 'orderedList' ? 'number' : 'todo',
            items: await Promise.all(
              (n.content ?? []).map(async (li) => ({ checked: li.type === 'taskItem' ? !!li.attrs?.checked : undefined, blocks: await blocks(li.content) })),
            ),
          },
        ];
      case 'blockquote':
        return [{ kind: 'quote', blocks: await blocks(n.content) }];
      case 'callout':
        return [{ kind: 'callout', icon: String(a.icon ?? ''), background: WIKI_LIGHT[`--wiki-${a.color ?? 'grey'}-bg`] ?? '#ececec', blocks: await blocks(n.content) }];
      case 'codeBlock':
        return [{ kind: 'code', text: textOf(n), language: String(a.language ?? '') }];
      case 'blockMath':
        return [{ kind: 'code', text: String(a.latex ?? ''), language: 'latex' }];
      case 'mermaid':
        return [{ kind: 'code', text: String(a.code ?? ''), language: 'mermaid' }];
      case 'horizontalRule':
        return [{ kind: 'divider' }];
      case 'columns':
      case 'column':
      case 'syncedBlock':
      case 'detailsContent':
        return blocks(n.content);
      case 'details': {
        // toggles are open on paper: the summary in bold (or as its heading), then the content
        const [summary, body] = n.content ?? [];
        const level = Number(summary?.attrs?.level) || 0;
        const head: DocBlock = level
          ? { kind: 'heading', level: Math.min(4, level) as 1 | 2 | 3 | 4, inlines: inlines(summary?.content) }
          : { kind: 'paragraph', inlines: inlines(summary?.content).map((i) => ('br' in i ? i : { ...i, bold: true })) };
        return [head, ...(await blocks(body?.content))];
      }
      case 'table': {
        const rows: TableRow[] = [];
        for (const r of n.content ?? []) {
          const cells = r.content ?? [];
          rows.push({ header: cells.length > 0 && cells.every((c) => c.type === 'tableHeader'), cells: await Promise.all(cells.map((c) => blocks(c.content))) });
        }
        const columns = Math.max(1, ...rows.map((r) => r.cells.length));
        rows.forEach((r) => {
          while (r.cells.length < columns) r.cells.push([]);
        });
        return rows.length ? [{ kind: 'table', columns, rows }] : [];
      }
      case 'pageLink':
        return [linkLine(pageTitle(String(a.title ?? '')), `/knowledge/wiki/${a.pageId}`)];
      case 'mediaBlock': {
        const name = String(a.name || a.src || 'File');
        const url = mediaUrl({ kind: a.kind, fileId: String(a.fileId ?? ''), src: String(a.src ?? '') });
        if (a.kind === 'image' && a.fileId && ctx.loadImage) {
          const image = await ctx.loadImage(url).catch(() => null);
          if (image) return [{ kind: 'image', image, caption: String(a.caption ?? ''), width: Math.min(100, Math.max(20, Number(a.width) || 100)) }];
        }
        if (!url) return [];
        const what = a.kind === 'image' ? 'Image' : a.kind === 'video' ? 'Video' : a.kind === 'audio' ? 'Audio' : 'File';
        return [linkLine(`${what}: ${name}`, url, String(a.caption ?? ''))];
      }
      case 'bookmark':
        return a.url ? [linkLine(String(a.title || a.url), String(a.url), String(a.description ?? ''))] : [];
      case 'embed':
        return a.url ? [linkLine(`${a.provider || 'Embed'}: ${a.url}`, String(a.url))] : [];
      case 'dataView':
        return [linkLine(dataViewTitle({ source: a.source, layout: a.layout, projectName: String(a.projectName ?? '') }), dataViewHref({ source: a.source, projectId: String(a.projectId ?? '') }), 'live in Company Brain')];
      case 'taskView':
        return [linkLine(`Tasks in ${a.projectName || 'a project'}`, `/work/projects/${encodeURIComponent(String(a.projectId ?? ''))}`, 'live in Company Brain')];
      case 'chart': {
        const table = tables.get(String(a.tableId ?? ''));
        if (!table) return [];
        const { columns, points } = chartData(table, Number(a.labelCol) || 0, Number(a.valueCol) || 1);
        if (!points.length) return [];
        const cell = (text: string): DocBlock[] => [para(text)];
        return [
          ...(a.title ? [para(String(a.title), { bold: true })] : []),
          {
            kind: 'table',
            columns: 2,
            rows: [
              { header: true, cells: [cell(columns[Number(a.labelCol) || 0] ?? 'Label'), cell(columns[Number(a.valueCol) || 1] ?? 'Value')] },
              ...points.map((p) => ({ header: false, cells: [cell(p.label), cell(p.value.toLocaleString(locale))] })),
            ],
          },
        ];
      }
      case 'tableOfContents':
        return headings.length
          ? [{ kind: 'list', style: 'bullet', items: headings.map((h) => ({ blocks: [para(`${'  '.repeat(h.level - 1)}${h.text}`)] })) }]
          : [];
      case 'syncedRef': {
        const original = ctx.fetchBlock ? await ctx.fetchBlock(String(a.pageId), String(a.sourceBlockId)).catch(() => null) : null;
        if (original) return blocks(original.type === 'doc' ? original.content : [original]);
        return [linkLine(`Synced from “${pageTitle(String(a.pageTitle ?? ''))}”`, `/knowledge/wiki/${a.pageId}`)];
      }
      // buttons, AI prompts and breadcrumbs only make sense in the app
      case 'buttonBlock':
      case 'aiBlock':
      case 'breadcrumb':
        return [];
      default:
        return n.content ? blocks(n.content) : [];
    }
  };

  const edited = ctx.editedAt ? new Date(ctx.editedAt) : null;
  return {
    title: pageTitle(ctx.title),
    author: ctx.author ?? '',
    edited: edited && !Number.isNaN(edited.getTime()) ? `Last edited ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(edited)}` : '',
    blocks: await blocks(all),
  };
}

/** A4, or US Letter where Letter is the norm. */
export function paperSize(locale = typeof navigator === 'undefined' ? 'en-GB' : navigator.language): 'A4' | 'LETTER' {
  return /-(US|CA|MX|PH)\b/i.test(locale) ? 'LETTER' : 'A4';
}

/** The footer both files print on every page. */
export function footerText(title: string, page: number, pages: number) {
  return `${title} · page ${page} of ${pages}`;
}

/** Reads a picture with the reader's session and redraws it as PNG, the one format both writers take. */
export async function loadImageAsPng(url: string): Promise<LoadedImage | null> {
  const res = await fetch(apiUrl(url), { credentials: 'same-origin' });
  if (!res.ok) return null;
  const bitmap = await createImageBitmap(await res.blob());
  // keep files small: nothing wider than a page needs
  const scale = Math.min(1, 1600 / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/png');
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return { png: bytes, dataUrl, width: canvas.width, height: canvas.height };
}
