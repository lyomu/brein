import { mergeAttributes, Node, type AnyExtension } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Mathematics } from '@tiptap/extension-mathematics';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';

/** The colours people can give text and highlights: names map to the `--wiki-*` design tokens. */
export const WIKI_COLOURS = ['grey', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'] as const;
export type WikiColour = (typeof WIKI_COLOURS)[number];

const lowlight = createLowlight(common);

/** A coloured box with an icon, for notes and warnings. */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      icon: { default: '💡', parseHTML: (el) => el.getAttribute('data-icon') ?? '💡' },
      color: { default: 'grey', parseHTML: (el) => el.getAttribute('data-color') ?? 'grey' },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="callout"]', contentElement: '.callout-body' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'callout', 'data-icon': node.attrs.icon, 'data-color': node.attrs.color }),
      ['span', { class: 'callout-icon', contenteditable: 'false' }, node.attrs.icon],
      ['div', { class: 'callout-body' }, 0],
    ];
  },
  renderMarkdown(node, h) {
    const inner = h.renderChildren(node.content ?? [], '\n\n');
    return inner
      .split('\n')
      .map((line, i) => `> ${i === 0 ? `${node.attrs?.icon ?? ''} ` : ''}${line}`.trimEnd())
      .join('\n');
  },
});

/** Two to four side-by-side columns, each holding any blocks. */
export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2,4}',
  defining: true,
  isolating: true,
  parseHTML() {
    return [{ tag: 'div[data-type="columns"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'columns' }), 0];
  },
  renderMarkdown(node, h) {
    return h.renderChildren(node.content ?? [], '\n\n');
  },
});

export const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML() {
    return [{ tag: 'div[data-type="column"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'column' }), 0];
  },
  renderMarkdown(node, h) {
    return h.renderChildren(node.content ?? [], '\n\n');
  },
});

/** A link to another wiki page, shown on its own line. */
export const PageLink = Node.create({
  name: 'pageLink',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      pageId: { default: '', parseHTML: (el) => el.getAttribute('data-page-id') ?? '' },
      title: { default: '', parseHTML: (el) => el.getAttribute('data-title') ?? '' },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="page-link"]' }];
  },
  renderHTML({ node }) {
    const { pageId, title } = node.attrs as { pageId: string; title: string };
    return [
      'div',
      { 'data-type': 'page-link', 'data-page-id': pageId, 'data-title': title },
      ['a', { href: `/knowledge/wiki/${pageId}`, 'data-page-id': pageId }, ['span', { class: 'page-link-icon' }, '📄'], title || 'Untitled'],
    ];
  },
  renderMarkdown(node) {
    const { pageId, title } = node.attrs as { pageId: string; title: string };
    return `[${title || 'Untitled'}](/knowledge/wiki/${pageId})`;
  },
});

/** A toggle's summary, which can also be a heading (toggle heading 1 to 4). */
const ToggleSummary = DetailsSummary.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      level: {
        default: null,
        parseHTML: (el) => Number(el.getAttribute('data-level')) || null,
        renderHTML: (attrs) => (attrs.level ? { 'data-level': String(attrs.level) } : {}),
      },
    };
  },
});

/** A toggle. Markdown has no toggle, so it is written as a <details> block that Markdown viewers show. */
const Toggle = Details.extend({
  renderMarkdown(node, h) {
    const [summary, content] = node.content ?? [];
    const title = h.renderChildren(summary?.content ?? [], '');
    const body = h.renderChildren(content?.content ?? [], '\n\n');
    return `<details>\n<summary>${title}</summary>\n\n${body}\n\n</details>`;
  },
});

export type MathEditor = (kind: 'inline' | 'block', latex: string, pos: number) => void;

/**
 * Everything a wiki page can contain. One list, shared by the live editor and by import and
 * export, so a page reads the same everywhere. Live-only parts (collaboration, cursors,
 * placeholder) are added by the editor itself.
 */
export function wikiExtensions({
  editable = true,
  onEditMath,
}: { editable?: boolean; onEditMath?: MathEditor } = {}): AnyExtension[] {
  return [
    // Undo and redo come from the collaboration extension, so they only undo your own changes.
    StarterKit.configure({
      undoRedo: false,
      codeBlock: false,
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: !editable, autolink: true },
    }),
    CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
    TextStyle,
    Color,
    BackgroundColor,
    TaskList,
    TaskItem.configure({ nested: true }),
    Toggle.configure({ persist: false }),
    ToggleSummary,
    DetailsContent,
    Callout,
    Columns,
    Column,
    PageLink,
    Mathematics.configure({
      katexOptions: { throwOnError: false },
      inlineOptions: editable && onEditMath ? { onClick: (node, pos) => onEditMath('inline', String(node.attrs.latex ?? ''), pos) } : undefined,
      blockOptions: editable && onEditMath ? { onClick: (node, pos) => onEditMath('block', String(node.attrs.latex ?? ''), pos) } : undefined,
    }),
    Markdown,
  ];
}

/** The block types the "/" menu and the "turn into" switcher offer, with how to apply each. */
export type BlockKind =
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'toggle-h1'
  | 'toggle-h2'
  | 'toggle-h3'
  | 'toggle-h4'
  | 'code'
  | 'quote'
  | 'callout';
