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

/**
 * A live view of a project's tasks inside a page: a list, or a board with a column per stage. It
 * stores only which project and which view; the tasks are fetched when the page is shown, as whoever is
 * looking, so someone without access to the project sees a note instead of its tasks.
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
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="task-view"]' }];
  },
  renderHTML({ node }) {
    const { projectId, projectName, view } = node.attrs as { projectId: string; projectName: string; view: string };
    return [
      'div',
      { 'data-type': 'task-view', 'data-project-id': projectId, 'data-project-name': projectName, 'data-view': view },
      ['a', { href: `/work/projects/${projectId}` }, `Tasks in ${projectName || 'a project'}`],
    ];
  },
  renderMarkdown(node) {
    const { projectId, projectName } = node.attrs as { projectId: string; projectName: string };
    return `[Tasks in ${projectName || 'a project'}](/work/projects/${projectId})`;
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div');
      dom.setAttribute('data-type', 'task-view');
      dom.contentEditable = 'false';
      let current = node;
      const render = () => {
        const { projectId, projectName, view } = current.attrs as { projectId: string; projectName: string; view: string };
        dom.setAttribute('data-project-id', projectId);
        dom.setAttribute('data-view', view);
        dom.replaceChildren();
        const head = document.createElement('div');
        head.className = 'task-view-head';
        const link = document.createElement('a');
        link.href = `/work/projects/${projectId}`;
        link.textContent = `Tasks in ${projectName || 'a project'}`;
        head.append(link);
        const body = document.createElement('div');
        body.className = 'task-view-body';
        body.textContent = 'Loading tasks…';
        dom.append(head, body);
        void taskViewData(projectId).then((tasks) => {
          if (!dom.isConnected && !dom.parentNode) return;
          body.replaceChildren(tasks ? (view === 'board' ? taskBoard(tasks) : taskList(tasks)) : note('You don’t have access to this project, or it no longer exists.'));
        });
      };
      render();
      return {
        dom,
        ignoreMutation: () => true,
        update: (updated) => {
          if (updated.type !== current.type) return false;
          const changed = updated.attrs.projectId !== current.attrs.projectId || updated.attrs.view !== current.attrs.view;
          current = updated;
          if (changed) render();
          return true;
        },
      };
    };
  },
});

type TaskRow = { id: string; key: string; title: string; statusKind: string; statusName: string; assigneeName: string | null; dueDate: string | null };

async function taskViewData(projectId: string): Promise<TaskRow[] | null> {
  try {
    const r = await fetch(`/api/v1/work/projects/${encodeURIComponent(projectId)}/tasks`, { credentials: 'same-origin' });
    if (!r.ok) return null;
    const rows = (await r.json()) as unknown;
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
  const title = document.createElement('span');
  title.className = 'task-view-title';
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

const MAX_ROWS = 25;

function taskList(tasks: TaskRow[]) {
  const open = tasks.filter((t) => t.statusKind !== 'completed' && t.statusKind !== 'canceled');
  if (open.length === 0) return note(tasks.length === 0 ? 'No tasks yet.' : 'Everything here is done.');
  const box = document.createElement('div');
  for (const t of open.slice(0, MAX_ROWS)) box.append(taskLine(t));
  if (open.length > MAX_ROWS) box.append(note(`and ${open.length - MAX_ROWS} more`));
  return box;
}

const STAGES: [string, string[]][] = [['To do', ['backlog', 'unstarted']], ['In progress', ['started']], ['Done', ['completed']]];

function taskBoard(tasks: TaskRow[]) {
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
    for (const t of mine.slice(0, 10)) col.append(taskLine(t));
    if (mine.length > 10) col.append(note(`and ${mine.length - 10} more`));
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
    TaskView,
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
