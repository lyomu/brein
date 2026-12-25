'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Extension, type Editor, type Range } from '@tiptap/core';
import { Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { Icon, cn } from '@company-brain/design-system';

import type { PickedProject } from './project-picker';
import { ALL_BLOCKS, BLOCKS, TOGGLE_HEADINGS, applyBlock, insertColumns, insertPageLink, insertTaskView } from '@/lib/wiki/blocks';
import type { MathEditor } from '@/lib/wiki/extensions';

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
};

export type SlashItem = {
  id: string;
  label: string;
  icon: string;
  keywords: string;
  group: 'Basic' | 'Lists' | 'Toggles' | 'Layout' | 'Pages' | 'Work';
  run: (editor: Editor, range: Range, actions: EditorActions) => void | Promise<void>;
};

const group = (kinds: string[], g: SlashItem['group']): SlashItem[] =>
  ALL_BLOCKS.filter((b) => kinds.includes(b.kind)).map((b) => ({
    id: b.kind,
    label: b.label,
    icon: b.icon,
    keywords: b.keywords,
    group: g,
    run: (editor, range) => applyBlock(editor, b.kind, range),
  }));

export const SLASH_ITEMS: SlashItem[] = [
  ...group(['text', 'h1', 'h2', 'h3', 'h4', 'code', 'quote', 'callout'], 'Basic'),
  {
    id: 'divider',
    label: 'Divider',
    icon: 'horizontal_rule',
    keywords: 'line separator rule hr',
    group: 'Basic',
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHorizontalRule().run();
    },
  },
  {
    id: 'equation',
    label: 'Block equation',
    icon: 'function',
    keywords: 'math latex formula katex',
    group: 'Basic',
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
  ...group(['bullet', 'numbered', 'todo'], 'Lists'),
  ...group(['toggle', ...TOGGLE_HEADINGS.map((t) => t.kind)], 'Toggles'),
  ...([2, 3, 4] as const).map(
    (n): SlashItem => ({
      id: `columns-${n}`,
      label: `${n} columns`,
      icon: n === 2 ? 'view_column_2' : n === 3 ? 'view_column' : 'view_week',
      keywords: `column layout side by side ${n}`,
      group: 'Layout',
      run: (editor, range) => insertColumns(editor, n, range),
    }),
  ),
  {
    id: 'page',
    label: 'Page',
    icon: 'description',
    keywords: 'new subpage child create',
    group: 'Pages',
    run: async (editor, range, actions) => {
      const page = await actions.createSubpage();
      if (page) insertPageLink(editor, page, range);
    },
  },
  {
    id: 'page-in',
    label: 'Link to page…',
    icon: 'subdirectory_arrow_right',
    keywords: 'page in link existing mention',
    group: 'Pages',
    run: async (editor, range, actions) => {
      editor.chain().focus().deleteRange(range).run();
      const page = await actions.pickPage();
      if (page) insertPageLink(editor, page);
    },
  },
  ...(['list', 'board'] as const).map(
    (view): SlashItem => ({
      id: `tasks-${view}`,
      label: view === 'list' ? 'Task list…' : 'Task board…',
      icon: view === 'list' ? 'checklist' : 'view_kanban',
      keywords: `tasks project ${view} work embed live`,
      group: 'Work',
      run: async (editor, range, actions) => {
        editor.chain().focus().deleteRange(range).run();
        const project = await actions.pickProject();
        if (project) insertTaskView(editor, project, view);
      },
    }),
  ),
];

// Keep the plain block list importable for tests and menus that want the same labels.
export const SLASH_LABELS = [...BLOCKS.map((b) => b.label), ...TOGGLE_HEADINGS.map((b) => b.label)];

export function filterSlashItems(query: string): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_ITEMS;
  return SLASH_ITEMS.filter((i) => `${i.label} ${i.keywords}`.toLowerCase().includes(q));
}

export type SlashBridge = {
  start: (props: SuggestionProps<SlashItem, SlashItem>) => void;
  update: (props: SuggestionProps<SlashItem, SlashItem>) => void;
  exit: () => void;
  key: (event: KeyboardEvent) => boolean;
};

/** Typing "/" on a line opens the insert menu; the React menu below is driven through the bridge. */
export const SlashCommand = Extension.create<{ bridge: SlashBridge; actions: () => EditorActions }>({
  name: 'slashCommand',
  addProseMirrorPlugins() {
    const { bridge, actions } = this.options;
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        char: '/',
        allowSpaces: false,
        // Not inside code, where "/" is just a character.
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.name.startsWith('codeBlock'),
        items: ({ query }) => filterSlashItems(query),
        command: ({ editor, range, props }) => {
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

/** The menu itself: a listbox next to the cursor. Focus stays in the page so typing keeps filtering. */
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
  const itemsKey = items.map((i) => i.id).join();
  useEffect(() => setIndex(0), [itemsKey]);

  keyHandler.current = (event) => {
    if (!props || items.length === 0) return false;
    if (event.key === 'ArrowDown') {
      setIndex((i) => (i + 1) % items.length);
      return true;
    }
    if (event.key === 'ArrowUp') {
      setIndex((i) => (i - 1 + items.length) % items.length);
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      props.command(items[index]!);
      return true;
    }
    return false;
  };

  useLayoutEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, itemsKey]);

  if (!props || items.length === 0 || typeof document === 'undefined') return null;
  const rect = props.clientRect?.();
  if (!rect) return null;
  const below = rect.bottom + 330 < window.innerHeight;
  const style: React.CSSProperties = {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - 272)),
    ...(below ? { top: rect.bottom + 6 } : { bottom: window.innerHeight - rect.top + 6 }),
  };

  let lastGroup = '';
  return createPortal(
    <div
      style={style}
      className="fixed z-50 w-64 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay"
      data-testid="slash-menu"
    >
      <ul ref={listRef} role="listbox" aria-label="Insert a block" className="max-h-80 overflow-y-auto p-1">
        {items.map((item, i) => {
          const heading = item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          return (
            <li key={item.id} role="presentation">
              {heading && <p className="px-2 pt-2 pb-1 text-2xs font-semibold text-muted-foreground uppercase">{heading}</p>}
              <button
                type="button"
                role="option"
                aria-selected={i === index}
                onMouseEnter={() => setIndex(i)}
                // Keep focus in the page, so the "/" text stays and the selection is intact.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => props.command(item)}
                className={cn(
                  'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground',
                  i === index && 'bg-secondary',
                )}
              >
                <Icon name={item.icon} size={18} className="text-muted-foreground" />
                {item.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>,
    document.body,
  );
}
