import { mergeAttributes, Node, type AnyExtension } from '@tiptap/core';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Emoji, gitHubEmojis } from '@tiptap/extension-emoji';
import { Mathematics } from '@tiptap/extension-mathematics';
import Mention from '@tiptap/extension-mention';
import { TableKit } from '@tiptap/extension-table';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { common, createLowlight } from 'lowlight';

import { filterQuery, taskHref, type SavedView } from '@/lib/work';

import { BlockId } from './block-id';
import { BLOCK_NODES, INLINE_NODES } from './nodes';
import { apiUrl } from '@/lib/company';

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

/** Two to five side-by-side columns, each holding any blocks. */
export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2,5}',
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

/** What a task block shows: a saved view, or a few filters; and at most how many rows. */
export type TaskViewAttrs = {
  projectId: string;
  projectName: string;
  view: 'list' | 'board';
  viewId: string;
  viewName: string;
  /** "me" (whoever is reading), "none", or empty for anyone. */
  assignee: string;
  label: string;
  limit: number;
};

const ASSIGNEES = ['', 'me', 'none'];
export const clampLimit = (n: unknown) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, 100) : 25;
};

/** The project-page address that shows the same tasks, so the block's heading opens them there. */
export function taskViewHref(a: Pick<TaskViewAttrs, 'projectId' | 'viewId' | 'assignee' | 'label'>) {
  const q = new URLSearchParams();
  if (a.viewId) q.set('saved', a.viewId);
  else {
    if (a.assignee) q.set('assignee', a.assignee);
    if (a.label) q.set('label', a.label);
  }
  const qs = q.toString();
  return `/work/projects/${encodeURIComponent(a.projectId)}${qs ? `?${qs}` : ''}`;
}

export function taskViewTitle(a: Pick<TaskViewAttrs, 'projectName' | 'viewName' | 'viewId' | 'assignee' | 'label'>) {
  const base = `Tasks in ${a.projectName || 'a project'}`;
  if (a.viewId) return `${base} · ${a.viewName || 'saved view'}`;
  const bits = [a.assignee === 'me' ? 'assigned to you' : a.assignee === 'none' ? 'unassigned' : '', a.label ? `labelled ${a.label}` : ''].filter(Boolean);
  return bits.length ? `${base} · ${bits.join(', ')}` : base;
}

/**
 * A live view of a project's tasks inside a page: a list, or a board with a column per stage. It
 * stores only which project, which saved view or filters, and how many rows; the tasks are fetched
 * when the page is shown, as whoever is looking, so someone without access to the project sees a note
 * instead of its tasks, and "assigned to me" means the reader.
 */
export const TaskView = Node.create({
  name: 'taskView',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      projectId: { default: '', parseHTML: (el) => el.getAttribute('data-project-id') ?? '' },
      projectName: { default: '', parseHTML: (el) => el.getAttribute('data-project-name') ?? '' },
      view: { default: 'list', parseHTML: (el) => (el.getAttribute('data-view') === 'board' ? 'board' : 'list') },
      viewId: { default: '', parseHTML: (el) => el.getAttribute('data-view-id') ?? '' },
      viewName: { default: '', parseHTML: (el) => el.getAttribute('data-view-name') ?? '' },
      assignee: { default: '', parseHTML: (el) => (ASSIGNEES.includes(el.getAttribute('data-assignee') ?? '') ? el.getAttribute('data-assignee') : '') },
      label: { default: '', parseHTML: (el) => (el.getAttribute('data-label') ?? '').slice(0, 64) },
      limit: { default: 25, parseHTML: (el) => clampLimit(el.getAttribute('data-limit')) },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="task-view"]' }];
  },
  renderHTML({ node }) {
    const a = node.attrs as TaskViewAttrs;
    return [
      'div',
      {
        'data-type': 'task-view',
        'data-project-id': a.projectId,
        'data-project-name': a.projectName,
        'data-view': a.view,
        'data-view-id': a.viewId,
        'data-view-name': a.viewName,
        'data-assignee': a.assignee,
        'data-label': a.label,
        'data-limit': String(clampLimit(a.limit)),
      },
      ['a', { href: taskViewHref(a) }, taskViewTitle(a)],
    ];
  },
  renderMarkdown(node) {
    const a = node.attrs as TaskViewAttrs;
    return `[${taskViewTitle(a)}](${taskViewHref(a)})`;
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div');
      dom.setAttribute('data-type', 'task-view');
      dom.contentEditable = 'false';
      let current = node;
      let shown = 0;
      const render = () => {
        const a = current.attrs as TaskViewAttrs;
        const limit = clampLimit(a.limit);
        const ticket = ++shown;
        dom.setAttribute('data-project-id', a.projectId);
        dom.setAttribute('data-view', a.view);
        dom.replaceChildren();
        const head = document.createElement('div');
        head.className = 'task-view-head';
        const link = document.createElement('a');
        link.href = taskViewHref(a);
        link.textContent = taskViewTitle(a);
        head.append(link);
        const body = document.createElement('div');
        body.className = 'task-view-body';
        body.textContent = 'Loading tasks…';
        dom.append(head, body);
        void taskViewData(a).then((r) => {
          if (ticket !== shown) return;
          if (r === 'no-view') body.replaceChildren(note('This saved view was deleted, or you can’t see it.'));
          else if (!r) body.replaceChildren(note('You don’t have access to this project, or it no longer exists.'));
          else body.replaceChildren(a.view === 'board' ? taskBoard(r, Math.min(limit, 10)) : taskList(r, limit));
        });
      };
      render();
      return {
        dom,
        ignoreMutation: () => true,
        update: (updated) => {
          if (updated.type !== current.type) return false;
          const keys = ['projectId', 'view', 'viewId', 'assignee', 'label', 'limit'] as const;
          const changed = keys.some((k) => updated.attrs[k] !== current.attrs[k]);
          current = updated;
          if (changed) render();
          return true;
        },
      };
    };
  },
});

type TaskRow = { id: string; key: string; title: string; statusKind: string; statusName: string; assigneeName: string | null; dueDate: string | null };

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(apiUrl(url), { credentials: 'same-origin' });
  return r.ok ? r.json() : null;
}

/** The tasks a block shows, as the reader; null when the project can't be opened. */
export async function taskViewData(a: Pick<TaskViewAttrs, 'projectId' | 'viewId' | 'assignee' | 'label'>): Promise<TaskRow[] | null | 'no-view'> {
  const base = `/api/v1/work/projects/${encodeURIComponent(a.projectId)}`;
  try {
    let query: URLSearchParams;
    if (a.viewId) {
      const views = await getJson(`${base}/views`);
      if (!Array.isArray(views)) return null;
      const v = (views as SavedView[]).find((x) => x.id === a.viewId);
      if (!v) return 'no-view';
      query = filterQuery(v.query?.filter ?? {});
    } else {
      query = filterQuery({ assignees: a.assignee ? [a.assignee] : [], labels: a.label ? [a.label] : [] });
    }
    const qs = query.toString();
    const rows = await getJson(`${base}/tasks${qs ? `?${qs}` : ''}`);
    return Array.isArray(rows) ? (rows as TaskRow[]) : null;
  } catch {
    return null;
  }
}

function note(text: string) {
  const p = document.createElement('p');
  p.className = 'task-view-note';
  p.textContent = text;
  return p;
}

function taskLine(t: TaskRow) {
  const row = document.createElement('div');
  row.className = 'task-view-row';
  const key = document.createElement('span');
  key.className = 'task-view-key';
  key.textContent = t.key;
  const title = document.createElement('a');
  title.className = 'task-view-title';
  title.href = taskHref(t.key);
  title.textContent = t.title;
  row.append(key, title);
  const meta = [t.assigneeName, t.dueDate].filter(Boolean).join(' · ');
  if (meta) {
    const m = document.createElement('span');
    m.className = 'task-view-meta';
    m.textContent = meta;
    row.append(m);
  }
  return row;
}


function taskList(tasks: TaskRow[], limit = 25) {
  const open = tasks.filter((t) => t.statusKind !== 'completed' && t.statusKind !== 'canceled');
  if (open.length === 0) return note(tasks.length === 0 ? 'No tasks here.' : 'Everything here is done.');
  const box = document.createElement('div');
  for (const t of open.slice(0, limit)) box.append(taskLine(t));
  if (open.length > limit) box.append(note(`and ${open.length - limit} more`));
  return box;
}

const STAGES: [string, string[]][] = [['To do', ['backlog', 'unstarted']], ['In progress', ['started']], ['Done', ['completed']]];

function taskBoard(tasks: TaskRow[], perColumn = 10) {
  const board = document.createElement('div');
  board.className = 'task-view-board';
  for (const [name, kinds] of STAGES) {
    const mine = tasks.filter((t) => kinds.includes(t.statusKind));
    const col = document.createElement('div');
    col.className = 'task-view-col';
    const h = document.createElement('div');
    h.className = 'task-view-col-head';
    h.textContent = `${name} (${mine.length})`;
    col.append(h);
    for (const t of mine.slice(0, perColumn)) col.append(taskLine(t));
    if (mine.length > perColumn) col.append(note(`and ${mine.length - perColumn} more`));
    board.append(col);
  }
  return board;
}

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
  overrides = [],
}: {
  editable?: boolean;
  onEditMath?: MathEditor;
  /** Interactive versions of the same nodes (the page editor's views), replacing those with the same name. */
  overrides?: AnyExtension[];
} = {}): AnyExtension[] {
  const replaced = new Set(overrides.map((o) => o.name));
  return [...baseExtensions({ editable, onEditMath }).filter((e) => !replaced.has(e.name)), ...overrides];
}

/** People mentioned in a page: "@Name". The editor adds the suggestion list; here it only reads and writes. */
export const PersonMention = Mention.extend({
  // Markdown export keeps the name; the person link only lives in the page
  renderMarkdown: (node) => `@${node.attrs?.label ?? ''}`,
}).configure({
  HTMLAttributes: { class: 'mention' },
  renderText: ({ node }) => `@${node.attrs.label ?? ''}`,
  renderHTML: ({ node, options }) => ['span', { ...options.HTMLAttributes, 'data-type': 'mention', 'data-id': node.attrs.id, 'data-label': node.attrs.label }, `@${node.attrs.label ?? ''}`],
  deleteTriggerWithBackspace: true,
});

export const WikiEmoji = Emoji.configure({ emojis: gitHubEmojis, enableEmoticons: true });

function baseExtensions({ editable, onEditMath }: { editable: boolean; onEditMath?: MathEditor }): AnyExtension[] {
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
    TaskView,
    Mathematics.configure({
      katexOptions: { throwOnError: false },
      inlineOptions: editable && onEditMath ? { onClick: (node, pos) => onEditMath('inline', String(node.attrs.latex ?? ''), pos) } : undefined,
      blockOptions: editable && onEditMath ? { onClick: (node, pos) => onEditMath('block', String(node.attrs.latex ?? ''), pos) } : undefined,
    }),
    TableKit.configure({ table: { resizable: editable } }),
    PersonMention,
    WikiEmoji,
    ...BLOCK_NODES,
    ...INLINE_NODES,
    BlockId,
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
