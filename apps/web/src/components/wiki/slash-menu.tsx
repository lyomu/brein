'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Extension, type Editor, type JSONContent, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { exitSuggestion, Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { Icon, cn, toast } from '@company-brain/design-system';

import type { PickedProject } from './project-picker';
import { SlashPreview } from './slash-previews';
import { errorMessage } from '@/lib/api';
import { newBlockId } from '@/lib/wiki/block-id';
import {
  ALL_BLOCKS,
  TOGGLE_HEADINGS,
  applyBlock,
  insertBlocks,
  insertColumns,
  insertInline,
  insertPageLink,
  insertTaskView,
  typeTrigger,
} from '@/lib/wiki/blocks';
import { EMBED_PROVIDERS } from '@/lib/wiki/embeds';
import type { MathEditor } from '@/lib/wiki/extensions';
import { IMPORT_ACCEPT, ZIP_ACCEPT, importZip, readCsv, readImport } from '@/lib/wiki/import';
import type { ChartKind, DataViewAttrs, MediaKind } from '@/lib/wiki/nodes';
import { scopedKey } from '@/lib/company';

/** What the editor needs from the page around it, for blocks that reach beyond the text. */
export type EditorActions = {
  /** Makes a page inside this one and returns it. */
  createSubpage: () => Promise<{ id: string; title: string } | null>;
  /** Asks the person to choose a page; null when they cancel. */
  pickPage: () => Promise<{ id: string; title: string } | null>;
  /** Asks the person to choose a project; null when they cancel. */
  pickProject: () => Promise<PickedProject | null>;
  /** Opens the equation editor. */
  editMath: MathEditor;
  /** Opens comments on the current selection. */
  comment: () => void;
  /** The page being edited (for uploads and imports). */
  pageId?: string;
  /** Opens the file chooser; null when cancelled. */
  pickFile?: (accept: string) => Promise<File | null>;
  /** True when the AI block is switched on. */
  aiBlock?: boolean;
  /** Called after an import made pages, so the page tree can refresh. */
  onPagesChanged?: () => void;
};

export type SlashSection = 'Basic blocks' | 'Media' | 'Database' | 'Advanced blocks' | 'Inline' | 'Embeds' | 'Import';

export type SlashItem = {
  id: string;
  label: string;
  icon: string;
  keywords: string;
  section: SlashSection;
  /** What it does, for the preview card. */
  description: string;
  /** The Markdown shortcut that makes the same block, shown on the right. */
  shortcut?: string;
  badge?: 'New' | 'Beta';
  /** Hidden when this says no (for example the AI block while it is switched off). */
  when?: (actions: EditorActions | null) => boolean;
  run: (editor: Editor, range: Range, actions: EditorActions) => void | Promise<void>;
};

const SHORTCUTS: Record<string, string> = {
  h1: '#',
  h2: '##',
  h3: '###',
  h4: '####',
  bullet: '-',
  numbered: '1.',
  todo: '[]',
  code: '```',
  quote: '>',
};

const DESCRIPTIONS: Record<string, string> = {
  text: 'Just start writing with plain text.',
  h1: 'Big section heading.',
  h2: 'Medium section heading.',
  h3: 'Small section heading.',
  h4: 'The smallest heading.',
  bullet: 'Create a simple bulleted list.',
  numbered: 'Create a list with numbering.',
  todo: 'Track tasks with a to-do list.',
  toggle: 'Toggles can hide and show content inside.',
  code: 'Capture a code snippet.',
  quote: 'Capture a quote.',
  callout: 'Make writing stand out.',
};

/** The block types that come straight from the block list (text, headings, lists, toggles…). */
const fromBlocks = (kinds: string[], section: SlashSection): SlashItem[] =>
  ALL_BLOCKS.filter((b) => kinds.includes(b.kind)).map((b) => ({
    id: b.kind,
    label: b.label,
    icon: b.icon,
    keywords: b.keywords,
    section,
    description: DESCRIPTIONS[b.kind] ?? (b.kind.startsWith('toggle-h') ? 'A heading that hides and shows the content under it.' : b.label),
    shortcut: SHORTCUTS[b.kind],
    run: (editor, range) => applyBlock(editor, b.kind, range),
  }));

const media = (kind: MediaKind, label: string, icon: string, keywords: string, description: string): SlashItem => ({
  id: `media-${kind}`,
  label,
  icon,
  keywords,
  section: 'Media',
  description,
  when: (a) => !!a?.pageId,
  run: (editor, range) => insertBlocks(editor, [{ type: 'mediaBlock', attrs: { kind } }], range),
});

const view = (id: string, label: string, icon: string, keywords: string, description: string, attrs: Partial<DataViewAttrs>): SlashItem => ({
  id,
  label,
  icon,
  keywords,
  section: 'Database',
  description,
  badge: 'New',
  run: async (editor, range, actions) => {
    if (attrs.source === 'calendar') {
      editor.chain().focus().deleteRange(range).run();
      const project = await actions.pickProject();
      if (project) insertBlocks(editor, [{ type: 'dataView', attrs: { ...attrs, projectId: project.id, projectName: project.name } }]);
      return;
    }
    insertBlocks(editor, [{ type: 'dataView', attrs }], range);
  },
});

const chart = (kind: ChartKind, label: string, icon: string): SlashItem => ({
  id: `chart-${kind}`,
  label,
  icon,
  keywords: `chart graph ${kind} data table visual`,
  section: 'Database',
  description: 'Draw a chart from a table on this page.',
  run: (editor, range) => insertBlocks(editor, [{ type: 'chart', attrs: { kind } }], range),
});

/** Runs an import from the insert menu: the file goes into the page where the menu was opened. */
const importItem = (id: string, label: string, icon: string, accept: string, description: string, keywords: string): SlashItem => ({
  id,
  label,
  icon,
  keywords: `import ${keywords}`,
  section: 'Import',
  description,
  when: (a) => !!a?.pickFile,
  run: async (editor, range, actions) => {
    editor.chain().focus().deleteRange(range).run();
    const file = await actions.pickFile?.(accept);
    if (!file) return;
    try {
      if (id === 'import-csv') insertBlocks(editor, [await readCsv(file)]);
      else if (accept === ZIP_ACCEPT) {
        const done = await importZip(file, actions.pageId ?? null);
        for (const page of done.pages) insertPageLink(editor, page);
        actions.onPagesChanged?.();
        const made = done.pages.length;
        toast.success(`Imported ${made} page${made === 1 ? '' : 's'}${done.skipped.length ? `; ${done.skipped.length} file${done.skipped.length === 1 ? '' : 's'} skipped` : ''}.`);
      } else {
        const page = await readImport(file);
        insertBlocks(editor, (page.content.content ?? []) as JSONContent[]);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : errorMessage(e));
    }
  },
});

/** The synced block last copied with "Copy and sync", if any. */
function syncedClip(): { pageId: string; sourceBlockId: string; pageTitle: string } | null {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(scopedKey('wiki-synced-clip'));
    const c = raw ? (JSON.parse(raw) as { pageId?: unknown; sourceBlockId?: unknown; pageTitle?: unknown }) : null;
    return c && typeof c.pageId === 'string' && typeof c.sourceBlockId === 'string'
      ? { pageId: c.pageId, sourceBlockId: c.sourceBlockId, pageTitle: typeof c.pageTitle === 'string' ? c.pageTitle : '' }
      : null;
  } catch {
    return null;
  }
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const SLASH_ITEMS: SlashItem[] = [
  ...fromBlocks(['text', 'h1', 'h2', 'h3', 'h4', 'bullet', 'numbered', 'todo', 'toggle'], 'Basic blocks'),
  {
    id: 'page',
    label: 'Page',
    icon: 'description',
    keywords: 'new subpage child create',
    section: 'Basic blocks',
    description: 'Embed a sub-page inside this page.',
    run: async (editor, range, actions) => {
      const page = await actions.createSubpage();
      if (page) insertPageLink(editor, page, range);
    },
  },
  ...fromBlocks(['callout', 'quote'], 'Basic blocks'),
  {
    id: 'table',
    label: 'Table',
    icon: 'table',
    keywords: 'grid rows columns cells spreadsheet',
    section: 'Basic blocks',
    description: 'Add a simple table to this page.',
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    },
  },
  {
    id: 'divider',
    label: 'Divider',
    icon: 'horizontal_rule',
    keywords: 'line separator rule hr',
    section: 'Basic blocks',
    description: 'Visually divide blocks.',
    shortcut: '---',
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHorizontalRule().run();
    },
  },
  {
    id: 'page-in',
    label: 'Link to page…',
    icon: 'subdirectory_arrow_right',
    keywords: 'page in link existing mention',
    section: 'Basic blocks',
    description: 'Link to an existing page.',
    run: async (editor, range, actions) => {
      editor.chain().focus().deleteRange(range).run();
      const page = await actions.pickPage();
      if (page) insertPageLink(editor, page);
    },
  },
  ...fromBlocks(['code'], 'Basic blocks'),

  media('image', 'Image', 'image', 'picture photo upload screenshot', 'Upload a picture or embed one with a link.'),
  media('video', 'Video', 'smart_display', 'movie clip upload mp4', 'Upload a short video or embed one with a link.'),
  media('audio', 'Audio', 'volume_up', 'sound music recording mp3', 'Upload or embed an audio clip.'),
  media('file', 'File', 'attach_file', 'attachment upload document pdf', 'Upload a file for people to download.'),
  {
    id: 'bookmark',
    label: 'Web bookmark',
    icon: 'bookmark',
    keywords: 'link url preview card website',
    section: 'Media',
    description: 'Save a link as a visual bookmark.',
    run: (editor, range) => insertBlocks(editor, [{ type: 'bookmark' }], range),
  },

  ...(['list', 'board'] as const).map(
    (v): SlashItem => ({
      id: `tasks-${v}`,
      label: v === 'list' ? 'Task list…' : 'Task board…',
      icon: v === 'list' ? 'checklist' : 'view_kanban',
      keywords: `tasks project ${v} work embed live`,
      section: 'Database',
      description: v === 'list' ? "A live list of a project's open tasks." : "A live board of a project's tasks by stage.",
      run: async (editor, range, actions) => {
        editor.chain().focus().deleteRange(range).run();
        const project = await actions.pickProject();
        if (project) insertTaskView(editor, project, v);
      },
    }),
  ),
  view('view-projects', 'Projects table', 'table_view', 'projects database table live work', 'A live table of the projects you can open.', { source: 'projects', layout: 'table' }),
  view('view-timeline', 'Projects timeline', 'view_timeline', 'projects timeline gantt roadmap live', 'Projects laid out on a timeline by their dates.', { source: 'projects', layout: 'timeline' }),
  view('view-goals', 'Goals', 'flag', 'goals okr objectives progress live', 'A live list of goals with their progress and health.', { source: 'goals', layout: 'table' }),
  view('view-calendar', 'Calendar…', 'calendar_month', 'calendar due dates month tasks live', "A project's task due dates on a month calendar.", { source: 'calendar', layout: 'table' }),
  chart('bar', 'Vertical bar chart', 'bar_chart'),
  chart('hbar', 'Horizontal bar chart', 'align_horizontal_left'),
  chart('line', 'Line chart', 'show_chart'),
  chart('donut', 'Donut chart', 'donut_large'),
  chart('number', 'Number chart', 'pin'),

  {
    id: 'toc',
    label: 'Table of contents',
    icon: 'toc',
    keywords: 'contents headings outline index',
    section: 'Advanced blocks',
    description: "Show an outline of this page's headings.",
    run: (editor, range) => insertBlocks(editor, [{ type: 'tableOfContents' }], range),
  },
  {
    id: 'equation',
    label: 'Block equation',
    icon: 'function',
    keywords: 'math latex formula katex',
    section: 'Advanced blocks',
    description: 'Display a standalone maths equation.',
    run: (editor, range, actions) => {
      editor.chain().focus().deleteRange(range).run();
      // Replace an empty line with the equation; otherwise put it on the line below.
      const { $from } = editor.state.selection;
      const empty = $from.parent.content.size === 0;
      const from = empty ? $from.before() : $from.after();
      const to = empty ? $from.after() : from;
      const latex = 'E = mc^2';
      editor.chain().focus().insertContentAt({ from, to }, { type: 'blockMath', attrs: { latex } }).run();
      actions.editMath('block', latex, from);
    },
  },
  {
    id: 'button',
    label: 'Button',
    icon: 'smart_button',
    keywords: 'button template insert repeat',
    section: 'Advanced blocks',
    description: 'A button that adds preset blocks each time it is clicked.',
    run: (editor, range) =>
      insertBlocks(editor, [{ type: 'buttonBlock', attrs: { label: 'Add a to-do', template: JSON.stringify([{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] }] }]) } }], range),
  },
  {
    id: 'breadcrumb',
    label: 'Breadcrumb',
    icon: 'more_horiz',
    keywords: 'path parents location',
    section: 'Advanced blocks',
    description: "Show where this page sits in the wiki.",
    run: (editor, range) => insertBlocks(editor, [{ type: 'breadcrumb' }], range),
  },
  {
    id: 'synced',
    label: 'Synced block',
    icon: 'sync',
    keywords: 'sync reuse shared copy',
    section: 'Advanced blocks',
    description: 'Content you can show on other pages; copies update when this changes.',
    badge: 'Beta',
    run: (editor, range) => insertBlocks(editor, [{ type: 'syncedBlock', content: [{ type: 'paragraph' }] }], range),
  },
  {
    id: 'synced-paste',
    label: 'Paste synced copy',
    icon: 'content_paste',
    keywords: 'sync paste synced copy reuse',
    section: 'Advanced blocks',
    description: 'Show the synced block you copied; it updates when the original changes.',
    when: (a) => {
      const clip = syncedClip();
      return !!clip && clip.pageId !== a?.pageId;
    },
    run: (editor, range) => {
      const clip = syncedClip();
      if (clip) insertBlocks(editor, [{ type: 'syncedRef', attrs: clip }], range);
    },
  },
  ...fromBlocks(TOGGLE_HEADINGS.map((t) => t.kind), 'Advanced blocks'),
  ...([2, 3, 4, 5] as const).map(
    (n): SlashItem => ({
      id: `columns-${n}`,
      label: `${n} columns`,
      icon: n === 2 ? 'view_column_2' : n === 3 ? 'view_column' : 'view_week',
      keywords: `column layout side by side ${n}`,
      section: 'Advanced blocks',
      description: `Create ${n} columns of blocks.`,
      run: (editor, range) => insertColumns(editor, n, range),
    }),
  ),
  {
    id: 'mermaid',
    label: 'Code – Mermaid',
    icon: 'account_tree',
    keywords: 'diagram flowchart sequence graph mermaid',
    section: 'Advanced blocks',
    description: 'Draw a diagram from Mermaid text.',
    run: (editor, range) => insertBlocks(editor, [{ type: 'mermaid' }], range),
  },
  {
    id: 'ai',
    label: 'AI block',
    icon: 'auto_awesome',
    keywords: 'ai write generate draft assistant',
    section: 'Advanced blocks',
    description: 'Ask AI to write something here.',
    badge: 'Beta',
    when: (a) => !!a?.aiBlock,
    run: (editor, range) => insertBlocks(editor, [{ type: 'aiBlock' }], range),
  },

  {
    id: 'mention-person',
    label: 'Mention a person',
    icon: 'account_circle',
    keywords: 'mention person people user @ tag ping',
    section: 'Inline',
    description: 'Ping someone so they get a notification.',
    shortcut: '@',
    run: (editor, range) => typeTrigger(editor, '@', range),
  },
  {
    id: 'mention-page',
    label: 'Mention a page',
    icon: 'article',
    keywords: 'mention page link inline [[',
    section: 'Inline',
    description: 'Link to a page inside a line of text.',
    shortcut: '[[',
    run: (editor, range) => typeTrigger(editor, '[[', range),
  },
  {
    id: 'date',
    label: 'Date or reminder',
    icon: 'schedule',
    keywords: 'date time reminder today tomorrow due',
    section: 'Inline',
    description: 'Insert a date, and optionally a reminder.',
    run: (editor, range) => insertInline(editor, { type: 'dateChip', attrs: { nodeId: newBlockId(), date: today() } }, range),
  },
  {
    id: 'emoji',
    label: 'Emoji',
    icon: 'mood',
    keywords: 'emoji smiley icon :',
    section: 'Inline',
    description: 'Search for an emoji to put in the text.',
    shortcut: ':',
    run: (editor, range) => typeTrigger(editor, ':', range),
  },
  {
    id: 'inline-equation',
    label: 'Inline equation',
    icon: 'square_foot',
    keywords: 'inline math latex formula',
    section: 'Inline',
    description: 'Insert maths inside a line of text.',
    run: (editor, range, actions) => {
      const latex = 'x^2';
      editor.chain().focus().deleteRange(range).insertInlineMath({ latex }).run();
      actions.editMath('inline', latex, Math.max(0, editor.state.selection.from - 1));
    },
  },

  {
    id: 'embed',
    label: 'Embed',
    icon: 'link',
    keywords: 'embed iframe link url frame',
    section: 'Embeds',
    description: 'Show a page from an allowed site, like YouTube, Figma or Google Docs.',
    run: (editor, range) => insertBlocks(editor, [{ type: 'embed' }], range),
  },
  ...EMBED_PROVIDERS.map(
    (p): SlashItem => ({
      id: `embed-${p.id}`,
      label: p.name,
      icon: p.icon,
      keywords: `embed ${p.name} ${p.id}`,
      section: 'Embeds',
      description: `Embed from ${p.name}.`,
      run: (editor, range) => insertBlocks(editor, [{ type: 'embed', attrs: { provider: p.name } }], range),
    }),
  ),

  importItem('import-csv', 'CSV', 'csv', '.csv,text/csv', 'Turn a CSV file into a table here.', 'csv spreadsheet table excel'),
  importItem('import-text', 'Text and Markdown', 'notes', IMPORT_ACCEPT, 'Bring Markdown, text, HTML or Word content into this page.', 'markdown md text html word docx'),
  importItem('import-confluence', 'Confluence', 'cloud_download', ZIP_ACCEPT, 'Bring a Confluence space export (HTML zip) in as pages.', 'confluence atlassian zip export'),
  importItem('import-notion', 'Notion', 'cloud_download', ZIP_ACCEPT, 'Bring a Notion export (Markdown or HTML zip) in as pages.', 'notion zip export'),
];

// Keep the plain block list importable for tests and menus that want the same labels.
export const SLASH_LABELS = SLASH_ITEMS.map((i) => i.label);

/** The items whose name or keywords contain the query, in menu order; hidden items are left out. */
export function filterSlashItems(query: string, actions: EditorActions | null = null): SlashItem[] {
  const q = query.trim().toLowerCase();
  const usable = SLASH_ITEMS.filter((i) => !i.when || i.when(actions));
  if (!q) return usable;
  const words = q.split(/\s+/);
  return usable.filter((i) => {
    const hay = `${i.label} ${i.keywords}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const RECENT_KEY = 'wiki-slash-recent';
const DEFAULT_SUGGESTED = ['todo', 'h1', 'page', 'table'];

function recentIds(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(saved) && saved.length ? saved.filter((x): x is string => typeof x === 'string').slice(0, 4) : DEFAULT_SUGGESTED;
  } catch {
    return DEFAULT_SUGGESTED;
  }
}

function remember(id: string) {
  try {
    const list = [id, ...recentIds().filter((x) => x !== id)].slice(0, 4);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // private browsing: nothing to remember
  }
}

export type SlashBridge = {
  start: (props: SuggestionProps<SlashItem, SlashItem>) => void;
  update: (props: SuggestionProps<SlashItem, SlashItem>) => void;
  exit: () => void;
  key: (event: KeyboardEvent) => boolean;
};

export const slashMenuKey = new PluginKey('slashMenu');

/** Typing "/" (or pressing "+") on a line opens the insert menu; the React menu below is driven through the bridge. */
export const SlashCommand = Extension.create<{ bridge: SlashBridge; actions: () => EditorActions }>({
  name: 'slashCommand',
  addProseMirrorPlugins() {
    const { bridge, actions } = this.options;
    return [
      Suggestion<SlashItem, SlashItem>({
        pluginKey: slashMenuKey,
        editor: this.editor,
        char: '/',
        // "heading 1", "bar chart": spaces filter too, as in Notion
        allowSpaces: true,
        decorationClass: 'slash-query',
        decorationContent: 'Type to filter…',
        decorationEmptyClass: 'is-empty',
        // Not inside code, where "/" is just a character.
        // Long text after a "/" is a sentence, not a search: the menu lets go.
        allow: ({ state, range }) =>
          !state.doc.resolve(range.from).parent.type.name.startsWith('codeBlock') && range.to - range.from <= 40,
        items: ({ query }) => filterSlashItems(query, actions()),
        command: ({ editor, range, props }) => {
          remember(props.id);
          void props.run(editor, range, actions());
        },
        render: () => ({
          onStart: bridge.start,
          onUpdate: bridge.update,
          onExit: bridge.exit,
          onKeyDown: ({ event }: SuggestionKeyDownProps) => bridge.key(event),
        }),
      }),
    ];
  },
});

/** Opens the insert menu on the line after the given block, as the "+" beside a block does (Alt: before it). */
export function openInsertMenu(editor: Editor, pos: number, before = false) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  const emptyText = node.isTextblock && node.content.size === 0;
  if (emptyText) {
    editor.chain().focus().setTextSelection(pos + 1).insertContent('/').run();
    return;
  }
  const at = before ? pos : pos + node.nodeSize;
  editor
    .chain()
    .focus()
    .insertContentAt(at, { type: 'paragraph' })
    .setTextSelection(at + 1)
    .insertContent('/')
    .run();
}

type Row = { item: SlashItem; heading: string | null; key: string };

/** The menu: a listbox next to the cursor, a preview card beside it. Focus stays in the page so typing keeps filtering. */
export function SlashMenu({
  props,
  keyHandler,
}: {
  props: SuggestionProps<SlashItem, SlashItem> | null;
  keyHandler: React.MutableRefObject<(event: KeyboardEvent) => boolean>;
}) {
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const items = props?.items ?? [];
  const query = props?.query ?? '';
  const itemsKey = items.map((i) => i.id).join();

  // With nothing typed, the person's recent blocks come first, as in Notion.
  const rows: Row[] = [];
  if (!query && items.length > 8) {
    const byId = new Map(items.map((i) => [i.id, i]));
    recentIds()
      .map((id) => byId.get(id))
      .filter((i): i is SlashItem => !!i)
      .forEach((item, n) => rows.push({ item, heading: n === 0 ? 'Suggested' : null, key: `s-${item.id}` }));
  }
  let last = '';
  for (const item of items) {
    rows.push({ item, heading: item.section !== last ? item.section : null, key: item.id });
    last = item.section;
  }
  useEffect(() => setIndex(0), [itemsKey]);

  keyHandler.current = (event) => {
    if (!props || rows.length === 0) return false;
    if (event.key === 'ArrowDown') {
      setIndex((i) => (i + 1) % rows.length);
      return true;
    }
    if (event.key === 'ArrowUp') {
      setIndex((i) => (i - 1 + rows.length) % rows.length);
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      props.command(rows[Math.min(index, rows.length - 1)]!.item);
      return true;
    }
    return false;
  };

  useLayoutEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, itemsKey]);

  if (!props || rows.length === 0 || typeof document === 'undefined') return null;
  const rect = props.clientRect?.();
  if (!rect) return null;
  const width = 320;
  const below = rect.bottom + 380 < window.innerHeight;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const style: React.CSSProperties = { left, ...(below ? { top: rect.bottom + 6 } : { bottom: window.innerHeight - rect.top + 6 }) };
  const active = rows[Math.min(index, rows.length - 1)]!;
  const previewOnRight = left + width + 248 < window.innerWidth;
  const close = () => props.editor && exitSuggestion(props.editor.view, slashMenuKey);

  return createPortal(
    <div style={style} className="fixed z-50 flex items-start gap-2" data-testid="slash-menu">
      <div
        className={cn(
          'flex w-80 flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay',
          !previewOnRight && 'order-2',
        )}
      >
        <ul
          ref={listRef}
          role="listbox"
          aria-label="Insert a block"
          aria-activedescendant={`slash-${active.key}`}
          className="max-h-80 overflow-y-auto p-1"
        >
          {rows.map((row, i) => (
            <li key={row.key} role="presentation">
              {row.heading && (
                <p className={cn('px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground', i > 0 && 'mt-1 border-t border-border pt-2.5')}>{row.heading}</p>
              )}
              <button
                type="button"
                role="option"
                id={`slash-${row.key}`}
                aria-selected={i === index}
                onMouseEnter={() => setIndex(i)}
                // Keep focus in the page, so the "/" text stays and the selection is intact.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => props.command(row.item)}
                className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground', i === index && 'bg-secondary')}
              >
                <Icon name={row.item.icon} size={18} className="text-muted-foreground" />
                <span className="truncate">{row.item.label}</span>
                {row.item.badge && (
                  <span
                    className={cn(
                      'rounded px-1 text-2xs font-medium',
                      row.item.badge === 'New' ? 'bg-primary-subtle text-primary' : 'bg-secondary text-muted-foreground',
                    )}
                  >
                    {row.item.badge}
                  </span>
                )}
                {row.item.shortcut && <span className="ml-auto font-mono text-2xs text-muted-foreground">{row.item.shortcut}</span>}
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={close}
          className="flex h-9 items-center justify-between border-t border-border px-3 text-left text-sm text-foreground hover:bg-secondary"
        >
          Close menu <span className="text-xs text-muted-foreground">esc</span>
        </button>
      </div>
      <div className={cn('hidden w-60 overflow-hidden rounded-lg border border-border bg-popover shadow-overlay sm:block', !previewOnRight && 'order-1')} aria-hidden="true">
        <SlashPreview item={active.item} />
        <p className="border-t border-border px-3 py-2 text-xs text-body">{active.item.description}</p>
      </div>
    </div>,
    document.body,
  );
}
