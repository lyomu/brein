import { mergeAttributes, Node } from '@tiptap/core';
import { apiUrl } from '../company';

/**
 * The block and inline nodes added with the Notion-style insert menu (ADR 0046). These are the
 * headless definitions: what each node stores, how it reads and writes HTML and Markdown, and its
 * plain text for search. The page editor swaps in interactive views (components/wiki/blocks).
 */

const str = (el: HTMLElement, name: string) => el.getAttribute(name) ?? '';
const num = (el: HTMLElement, name: string, fallback: number) => {
  const n = Number(el.getAttribute(name));
  return Number.isFinite(n) && el.hasAttribute(name) ? n : fallback;
};

export type MediaKind = 'image' | 'video' | 'audio' | 'file';
export type MediaAttrs = {
  kind: MediaKind;
  fileId: string;
  src: string;
  name: string;
  size: number;
  mime: string;
  width: number;
  caption: string;
};

/** Where a media block's bytes come from: a file on the page (pictures through the picture route) or a link. */
export function mediaUrl(a: Pick<MediaAttrs, 'kind' | 'fileId' | 'src'>): string {
  if (a.fileId) return apiUrl(a.kind === 'image' ? `/api/v1/files/${a.fileId}/picture` : `/api/v1/files/${a.fileId}`);
  return safeHttp(a.src);
}

/** Only web addresses are kept, so a block can't carry a javascript: link. */
export function safeHttp(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

/** An image, video, audio clip or file: uploaded to the page, or linked. */
export const MediaBlock = Node.create({
  name: 'mediaBlock',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      kind: { default: 'image', parseHTML: (el) => (['image', 'video', 'audio', 'file'].includes(str(el, 'data-kind')) ? str(el, 'data-kind') : 'image') },
      fileId: { default: '', parseHTML: (el) => str(el, 'data-file-id') },
      src: { default: '', parseHTML: (el) => safeHttp(str(el, 'data-src')) },
      name: { default: '', parseHTML: (el) => str(el, 'data-name') },
      size: { default: 0, parseHTML: (el) => num(el, 'data-size', 0) },
      mime: { default: '', parseHTML: (el) => str(el, 'data-mime') },
      width: { default: 100, parseHTML: (el) => Math.min(100, Math.max(20, num(el, 'data-width', 100))) },
      caption: { default: '', parseHTML: (el) => el.querySelector('figcaption')?.textContent ?? '' },
    };
  },
  parseHTML() {
    return [
      { tag: 'figure[data-type="media"]' },
      // pictures in imported HTML or Markdown
      {
        tag: 'img[src]',
        getAttrs: (el) => {
          const src = safeHttp((el as HTMLElement).getAttribute('src') ?? '');
          return src ? { kind: 'image', src, caption: (el as HTMLElement).getAttribute('alt') ?? '' } : false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    const a = node.attrs as MediaAttrs;
    const url = mediaUrl(a);
    const attrs = {
      'data-type': 'media',
      'data-kind': a.kind,
      'data-file-id': a.fileId,
      'data-src': a.src,
      'data-name': a.name,
      'data-size': String(a.size),
      'data-mime': a.mime,
      'data-width': String(a.width),
    };
    const body: unknown[] =
      a.kind === 'image'
        ? ['img', { src: url, alt: a.caption || a.name, style: `width:${a.width}%` }]
        : a.kind === 'file'
          ? ['a', { href: url, download: a.name }, `📎 ${a.name || 'File'}`]
          : [a.kind, { src: url, controls: 'true' }];
    return ['figure', attrs, body, ['figcaption', {}, a.caption]];
  },
  renderText({ node }) {
    const a = node.attrs as MediaAttrs;
    return a.caption || a.name || '';
  },
  renderMarkdown(node) {
    const a = node.attrs as MediaAttrs;
    const url = mediaUrl(a);
    return a.kind === 'image' ? `![${a.caption || a.name}](${url})` : `[${a.name || a.caption || 'File'}](${url})`;
  },
});

export type BookmarkAttrs = { url: string; title: string; description: string; siteName: string };

/** A link shown as a card with the page's title and description. */
export const Bookmark = Node.create({
  name: 'bookmark',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      url: { default: '', parseHTML: (el) => safeHttp(str(el, 'data-url')) },
      title: { default: '', parseHTML: (el) => str(el, 'data-title') },
      description: { default: '', parseHTML: (el) => str(el, 'data-description') },
      siteName: { default: '', parseHTML: (el) => str(el, 'data-site') },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="bookmark"]' }];
  },
  renderHTML({ node }) {
    const a = node.attrs as BookmarkAttrs;
    return [
      'div',
      { 'data-type': 'bookmark', 'data-url': a.url, 'data-title': a.title, 'data-description': a.description, 'data-site': a.siteName },
      ['a', { href: safeHttp(a.url), rel: 'noopener noreferrer', target: '_blank' }, a.title || a.url],
      ['p', {}, a.description],
    ];
  },
  renderText: ({ node }) => `${node.attrs.title || node.attrs.url}`,
  renderMarkdown: (node) => `[${node.attrs?.title || node.attrs?.url}](${safeHttp(String(node.attrs?.url ?? ''))})`,
});

export type EmbedAttrs = { url: string; provider: string; src: string; height: number };

/** A frame from an allowed site (see embeds.ts). Outside the app it is just a link. */
export const Embed = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      url: { default: '', parseHTML: (el) => safeHttp(str(el, 'data-url')) },
      provider: { default: '', parseHTML: (el) => str(el, 'data-provider') },
      src: { default: '', parseHTML: (el) => safeHttp(str(el, 'data-src')) },
      height: { default: 400, parseHTML: (el) => Math.min(1200, Math.max(120, num(el, 'data-height', 400))) },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="embed"]' }];
  },
  renderHTML({ node }) {
    const a = node.attrs as EmbedAttrs;
    return [
      'div',
      { 'data-type': 'embed', 'data-url': a.url, 'data-provider': a.provider, 'data-src': a.src, 'data-height': String(a.height) },
      ['a', { href: safeHttp(a.url), rel: 'noopener noreferrer', target: '_blank' }, `${a.provider || 'Embed'}: ${a.url}`],
    ];
  },
  renderText: ({ node }) => String(node.attrs.url ?? ''),
  renderMarkdown: (node) => `[${node.attrs?.provider || 'Embed'}](${safeHttp(String(node.attrs?.url ?? ''))})`,
});

/** A live table of contents built from the page's headings. */
export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  draggable: true,
  parseHTML: () => [{ tag: 'div[data-type="toc"]' }],
  renderHTML: () => ['div', { 'data-type': 'toc' }, 'Contents'],
  renderText: () => '',
  renderMarkdown: () => '',
});

/** The page's place in the wiki: its parent pages, as links. */
export const Breadcrumb = Node.create({
  name: 'breadcrumb',
  group: 'block',
  atom: true,
  draggable: true,
  parseHTML: () => [{ tag: 'div[data-type="breadcrumb"]' }],
  renderHTML: () => ['div', { 'data-type': 'breadcrumb' }],
  renderText: () => '',
  renderMarkdown: () => '',
});

/** The original of a synced block: other pages show its content read-only, by its block id. */
export const SyncedBlock = Node.create({
  name: 'syncedBlock',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-type="synced-block"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'synced-block' }), 0],
  renderMarkdown: (node, h) => h.renderChildren(node.content ?? [], '\n\n'),
});

export type SyncedRefAttrs = { pageId: string; sourceBlockId: string; pageTitle: string };

/** A copy of a synced block from another page, shown read-only with a link to edit the original. */
export const SyncedRef = Node.create({
  name: 'syncedRef',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      pageId: { default: '', parseHTML: (el) => str(el, 'data-page-id') },
      sourceBlockId: { default: '', parseHTML: (el) => str(el, 'data-source-block') },
      pageTitle: { default: '', parseHTML: (el) => str(el, 'data-page-title') },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="synced-ref"]' }],
  renderHTML({ node }) {
    const a = node.attrs as SyncedRefAttrs;
    return [
      'div',
      { 'data-type': 'synced-ref', 'data-page-id': a.pageId, 'data-source-block': a.sourceBlockId, 'data-page-title': a.pageTitle },
      ['a', { href: `/knowledge/wiki/${a.pageId}#block-${a.sourceBlockId}` }, `Synced from ${a.pageTitle || 'another page'}`],
    ];
  },
  renderText: ({ node }) => `Synced from ${node.attrs.pageTitle || 'another page'}`,
  renderMarkdown: (node) => `[Synced from ${node.attrs?.pageTitle || 'another page'}](/knowledge/wiki/${node.attrs?.pageId}#block-${node.attrs?.sourceBlockId})`,
});

export type ButtonAttrs = { label: string; template: string };

/** A button that inserts preset blocks below itself (the template is the blocks' JSON). */
export const ButtonBlock = Node.create({
  name: 'buttonBlock',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      label: { default: 'New item', parseHTML: (el) => str(el, 'data-label') || 'New item' },
      template: { default: '[{"type":"paragraph"}]', parseHTML: (el) => str(el, 'data-template') || '[{"type":"paragraph"}]' },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="button"]' }],
  renderHTML: ({ node }) => ['div', { 'data-type': 'button', 'data-label': node.attrs.label, 'data-template': node.attrs.template }, node.attrs.label],
  renderText: () => '',
  renderMarkdown: () => '',
});

/** A Mermaid diagram: its source is kept, the picture is drawn when shown. */
export const Mermaid = Node.create({
  name: 'mermaid',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { code: { default: 'graph TD\n  A[Start] --> B[Finish]', parseHTML: (el) => el.textContent ?? '' } };
  },
  parseHTML: () => [{ tag: 'pre[data-type="mermaid"]', preserveWhitespace: 'full' }],
  renderHTML: ({ node }) => ['pre', { 'data-type': 'mermaid' }, ['code', {}, node.attrs.code]],
  renderText: ({ node }) => String(node.attrs.code ?? ''),
  renderMarkdown: (node) => `\`\`\`mermaid\n${node.attrs?.code ?? ''}\n\`\`\``,
});

export type DataViewSource = 'projects' | 'goals' | 'calendar';
export type DataViewAttrs = { source: DataViewSource; layout: 'table' | 'timeline'; projectId: string; projectName: string; limit: number };

export function dataViewTitle(a: Pick<DataViewAttrs, 'source' | 'layout' | 'projectName'>) {
  if (a.source === 'goals') return 'Goals';
  if (a.source === 'calendar') return `Due dates in ${a.projectName || 'a project'}`;
  return a.layout === 'timeline' ? 'Projects timeline' : 'Projects';
}

export function dataViewHref(a: Pick<DataViewAttrs, 'source' | 'projectId'>) {
  if (a.source === 'goals') return '/work/goals';
  if (a.source === 'calendar') return `/work/projects/${encodeURIComponent(a.projectId)}`;
  return '/work/projects';
}

/** A live view of company data (projects, goals, a project's due dates), fetched as whoever reads the page. */
export const DataView = Node.create({
  name: 'dataView',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      source: { default: 'projects', parseHTML: (el) => (['projects', 'goals', 'calendar'].includes(str(el, 'data-source')) ? str(el, 'data-source') : 'projects') },
      layout: { default: 'table', parseHTML: (el) => (str(el, 'data-layout') === 'timeline' ? 'timeline' : 'table') },
      projectId: { default: '', parseHTML: (el) => str(el, 'data-project-id') },
      projectName: { default: '', parseHTML: (el) => str(el, 'data-project-name') },
      limit: { default: 25, parseHTML: (el) => Math.min(100, Math.max(1, num(el, 'data-limit', 25))) },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="data-view"]' }],
  renderHTML({ node }) {
    const a = node.attrs as DataViewAttrs;
    return [
      'div',
      { 'data-type': 'data-view', 'data-source': a.source, 'data-layout': a.layout, 'data-project-id': a.projectId, 'data-project-name': a.projectName, 'data-limit': String(a.limit) },
      ['a', { href: dataViewHref(a) }, dataViewTitle(a)],
    ];
  },
  renderText: ({ node }) => dataViewTitle(node.attrs as DataViewAttrs),
  renderMarkdown: (node) => `[${dataViewTitle(node.attrs as DataViewAttrs)}](${dataViewHref(node.attrs as DataViewAttrs)})`,
});

export type ChartKind = 'bar' | 'hbar' | 'line' | 'donut' | 'number';
export type ChartAttrs = { kind: ChartKind; tableId: string; labelCol: number; valueCol: number; title: string };

/** A chart drawn from a table block on the same page. */
export const Chart = Node.create({
  name: 'chart',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      kind: { default: 'bar', parseHTML: (el) => (['bar', 'hbar', 'line', 'donut', 'number'].includes(str(el, 'data-kind')) ? str(el, 'data-kind') : 'bar') },
      tableId: { default: '', parseHTML: (el) => str(el, 'data-table') },
      labelCol: { default: 0, parseHTML: (el) => Math.max(0, num(el, 'data-label-col', 0)) },
      valueCol: { default: 1, parseHTML: (el) => Math.max(0, num(el, 'data-value-col', 1)) },
      title: { default: '', parseHTML: (el) => str(el, 'data-title') },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="chart"]' }],
  renderHTML({ node }) {
    const a = node.attrs as ChartAttrs;
    return [
      'div',
      { 'data-type': 'chart', 'data-kind': a.kind, 'data-table': a.tableId, 'data-label-col': String(a.labelCol), 'data-value-col': String(a.valueCol), 'data-title': a.title },
      a.title || 'Chart',
    ];
  },
  renderText: ({ node }) => String(node.attrs.title ?? ''),
  renderMarkdown: (node) => (node.attrs?.title ? `*Chart: ${node.attrs.title}*` : ''),
});

/** A prompt for the page AI. It writes below itself; nothing of it is exported. */
export const AiBlock = Node.create({
  name: 'aiBlock',
  group: 'block',
  atom: true,
  addAttributes() {
    return { prompt: { default: '', parseHTML: (el) => str(el, 'data-prompt') } };
  },
  parseHTML: () => [{ tag: 'div[data-type="ai-block"]' }],
  renderHTML: ({ node }) => ['div', { 'data-type': 'ai-block', 'data-prompt': node.attrs.prompt }],
  renderText: () => '',
  renderMarkdown: () => '',
});

/** A link to another page inside a line of text. */
export const PageMention = Node.create({
  name: 'pageMention',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      pageId: { default: '', parseHTML: (el) => str(el, 'data-page-id') },
      title: { default: '', parseHTML: (el) => str(el, 'data-title') },
    };
  },
  parseHTML: () => [{ tag: 'a[data-type="page-mention"]' }],
  renderHTML: ({ node }) => [
    'a',
    { 'data-type': 'page-mention', 'data-page-id': node.attrs.pageId, 'data-title': node.attrs.title, href: `/knowledge/wiki/${node.attrs.pageId}` },
    `📄 ${node.attrs.title || 'Untitled'}`,
  ],
  renderText: ({ node }) => String(node.attrs.title || 'Untitled'),
  renderMarkdown: (node) => `[${node.attrs?.title || 'Untitled'}](/knowledge/wiki/${node.attrs?.pageId})`,
});

export type DateChipAttrs = { nodeId: string; date: string; time: string; reminder: boolean; remindAt: string; remindWho: string };

/** How a date reads in the page: "Today", "Tomorrow", or "26 Dec 2026", with the time if set. */
export function dateLabel(a: Pick<DateChipAttrs, 'date' | 'time'>, now = new Date()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) return 'No date';
  const [y, m, d] = a.date.split('-').map(Number) as [number, number, number];
  const day = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const base =
    diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  if (!/^\d{2}:\d{2}$/.test(a.time)) return base;
  const [hh, mm] = a.time.split(':').map(Number) as [number, number];
  return `${base} ${new Date(y, m - 1, d, hh, mm).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** The moment a reminder fires, in the browser's time zone: the time given, or 9:00 that day. */
export function remindAtFor(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = /^\d{2}:\d{2}$/.test(time) ? (time.split(':').map(Number) as [number, number]) : [9, 0];
  return new Date(y, m - 1, d, hh, mm).toISOString();
}

/** A date in a line of text, optionally with a reminder for the person who set it. */
export const DateChip = Node.create({
  name: 'dateChip',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      nodeId: { default: '', parseHTML: (el) => str(el, 'data-node-id') },
      date: { default: '', parseHTML: (el) => str(el, 'data-date') },
      time: { default: '', parseHTML: (el) => str(el, 'data-time') },
      reminder: { default: false, parseHTML: (el) => el.getAttribute('data-reminder') === 'true' },
      remindAt: { default: '', parseHTML: (el) => str(el, 'data-remind-at') },
      remindWho: { default: '', parseHTML: (el) => str(el, 'data-remind-who') },
    };
  },
  parseHTML: () => [{ tag: 'time[data-type="date"]' }],
  renderHTML({ node }) {
    const a = node.attrs as DateChipAttrs;
    return [
      'time',
      {
        'data-type': 'date',
        'data-node-id': a.nodeId,
        'data-date': a.date,
        'data-time': a.time,
        'data-reminder': String(a.reminder),
        'data-remind-at': a.remindAt,
        'data-remind-who': a.remindWho,
        datetime: a.date,
      },
      `${a.reminder ? '⏰ ' : ''}${dateLabel(a)}`,
    ];
  },
  renderText: ({ node }) => dateLabel(node.attrs as DateChipAttrs),
  renderMarkdown: (node) => dateLabel(node.attrs as DateChipAttrs),
});

export const BLOCK_NODES = [MediaBlock, Bookmark, Embed, TableOfContents, Breadcrumb, SyncedBlock, SyncedRef, ButtonBlock, Mermaid, DataView, Chart, AiBlock];
export const INLINE_NODES = [PageMention, DateChip];
