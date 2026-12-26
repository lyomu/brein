import type { Editor, JSONContent, Range } from '@tiptap/core';

import type { BlockKind } from './extensions';

export type BlockDef = { kind: BlockKind; label: string; icon: string; keywords: string };

/** The block types a line can be, in the order menus list them. */
export const BLOCKS: BlockDef[] = [
  { kind: 'text', label: 'Text', icon: 'text_fields', keywords: 'paragraph plain normal' },
  { kind: 'h1', label: 'Heading 1', icon: 'format_h1', keywords: 'title h1 big' },
  { kind: 'h2', label: 'Heading 2', icon: 'format_h2', keywords: 'h2 section' },
  { kind: 'h3', label: 'Heading 3', icon: 'format_h3', keywords: 'h3 subsection' },
  { kind: 'h4', label: 'Heading 4', icon: 'format_h4', keywords: 'h4' },
  { kind: 'bullet', label: 'Bulleted list', icon: 'format_list_bulleted', keywords: 'ul unordered dots' },
  { kind: 'numbered', label: 'Numbered list', icon: 'format_list_numbered', keywords: 'ol ordered' },
  { kind: 'todo', label: 'To-do list', icon: 'checklist', keywords: 'task checkbox check' },
  { kind: 'toggle', label: 'Toggle list', icon: 'arrow_right', keywords: 'collapse expand details' },
  { kind: 'code', label: 'Code', icon: 'code', keywords: 'snippet block pre' },
  { kind: 'quote', label: 'Quote', icon: 'format_quote', keywords: 'blockquote cite' },
  { kind: 'callout', label: 'Callout', icon: 'lightbulb', keywords: 'note info warning box' },
];

/** Toggle headings: a heading that opens and closes its content. */
export const TOGGLE_HEADINGS: BlockDef[] = [1, 2, 3, 4].map((n) => ({
  kind: `toggle-h${n}` as BlockKind,
  label: `Toggle heading ${n}`,
  icon: `format_h${n}`,
  keywords: `toggle collapse h${n}`,
}));

export const ALL_BLOCKS: BlockDef[] = [...BLOCKS, ...TOGGLE_HEADINGS];

/** What the line the cursor is on currently is, for the "Turn into" switcher. */
export function blockKindOf(editor: Editor): BlockKind {
  for (const n of [1, 2, 3, 4]) if (editor.isActive('heading', { level: n })) return `h${n}` as BlockKind;
  if (editor.isActive('taskList')) return 'todo';
  if (editor.isActive('bulletList')) return 'bullet';
  if (editor.isActive('orderedList')) return 'numbered';
  if (editor.isActive('codeBlock')) return 'code';
  if (editor.isActive('blockquote')) return 'quote';
  if (editor.isActive('callout')) return 'callout';
  if (editor.isActive('detailsSummary')) {
    const level = editor.getAttributes('detailsSummary').level as number | null;
    return level ? (`toggle-h${level}` as BlockKind) : 'toggle';
  }
  return 'text';
}

function toggleJson(level: number | null, text: string): JSONContent {
  return {
    type: 'details',
    content: [
      { type: 'detailsSummary', attrs: { level }, content: text ? [{ type: 'text', text }] : [] },
      { type: 'detailsContent', content: [{ type: 'paragraph' }] },
    ],
  };
}

/**
 * Turns the line the cursor is on into another block type, keeping its text. With a range (the
 * "/command" the person typed), that text is removed first.
 */
export function applyBlock(editor: Editor, kind: BlockKind, range?: Range) {
  if (range) editor.chain().focus().deleteRange(range).run();
  const chain = () => editor.chain().focus();
  if (kind.startsWith('toggle')) {
    const level = kind === 'toggle' ? null : Number(kind.slice(-1));
    const { $from } = editor.state.selection;
    const text = $from.parent.isTextblock ? $from.parent.textContent : '';
    // Replace the whole line with a toggle that carries its text as the summary, and put the cursor
    // at the end of that summary so typing carries on there.
    const from = $from.before();
    chain().insertContentAt({ from, to: $from.after() }, toggleJson(level, text)).setTextSelection(from + 2 + text.length).run();
    return;
  }
  // Leave any list, quote or callout first, so the new type starts from a plain line.
  const plain = chain().clearNodes();
  switch (kind) {
    case 'text':
      plain.run();
      break;
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
      plain.setHeading({ level: Number(kind.slice(1)) as 1 | 2 | 3 | 4 }).run();
      break;
    case 'bullet':
      plain.toggleBulletList().run();
      break;
    case 'numbered':
      plain.toggleOrderedList().run();
      break;
    case 'todo':
      plain.toggleTaskList().run();
      break;
    case 'code':
      plain.setCodeBlock().run();
      break;
    case 'quote':
      plain.setBlockquote().run();
      break;
    case 'callout':
      plain.wrapIn('callout', { icon: '💡', color: 'grey' }).run();
      break;
  }
}

/** Inserts 2 to 5 empty columns where the cursor is. */
export function insertColumns(editor: Editor, count: 2 | 3 | 4 | 5, range?: Range) {
  const column: JSONContent = { type: 'column', content: [{ type: 'paragraph' }] };
  const chain = editor.chain().focus();
  if (range) chain.deleteRange(range);
  chain.insertContent({ type: 'columns', content: Array.from({ length: count }, () => column) }).run();
}

/** Inserts a live view of a project's tasks, optionally narrowed to a saved view or a few filters. */
export function insertTaskView(
  editor: Editor,
  project: { id: string; name: string; viewId?: string; viewName?: string; assignee?: string; label?: string; limit?: number },
  view: 'list' | 'board',
  range?: Range,
) {
  const chain = editor.chain().focus();
  if (range) chain.deleteRange(range);
  const attrs = {
    projectId: project.id,
    projectName: project.name,
    view,
    viewId: project.viewId ?? '',
    viewName: project.viewName ?? '',
    assignee: project.assignee ?? '',
    label: project.label ?? '',
    limit: project.limit ?? 25,
  };
  chain.insertContent([{ type: 'taskView', attrs }, { type: 'paragraph' }]).run();
}

/** Inserts a link to another page on its own line. */
export function insertPageLink(editor: Editor, page: { id: string; title: string }, range?: Range) {
  const chain = editor.chain().focus();
  if (range) chain.deleteRange(range);
  chain.insertContent([{ type: 'pageLink', attrs: { pageId: page.id, title: page.title } }, { type: 'paragraph' }]).run();
}

/**
 * Puts blocks where the cursor is: in place of the current line when it is empty (after removing the
 * typed "/command"), otherwise on the lines below it. The cursor ends after them, on a fresh line when
 * the last block is not text.
 */
export function insertBlocks(editor: Editor, blocks: JSONContent[], range?: Range) {
  if (range) editor.chain().focus().deleteRange(range).run();
  const { $from } = editor.state.selection;
  const depth = Math.max(1, $from.depth);
  const empty = $from.parent.isTextblock && $from.parent.content.size === 0;
  const from = empty ? $from.before(depth) : $from.after(depth);
  const to = empty ? $from.after(depth) : from;
  const last = blocks[blocks.length - 1];
  const needsLine = !last || !['paragraph', 'heading'].includes(last.type ?? '');
  editor
    .chain()
    .focus()
    .insertContentAt({ from, to }, needsLine ? [...blocks, { type: 'paragraph' }] : blocks)
    .run();
}

/** Inserts an inline node (a mention, a date) at the cursor, after removing the typed "/command". */
export function insertInline(editor: Editor, node: JSONContent, range?: Range) {
  const chain = editor.chain().focus();
  if (range) chain.deleteRange(range);
  chain.insertContent([node, { type: 'text', text: ' ' }]).run();
}

/** Starts a suggestion (people "@", pages "[[", emoji ":") by typing its trigger. */
export function typeTrigger(editor: Editor, trigger: string, range?: Range) {
  const chain = editor.chain().focus();
  if (range) chain.deleteRange(range);
  const { $from } = editor.state.selection;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 1), $from.parentOffset);
  chain.insertContent(before && before !== ' ' ? ` ${trigger}` : trigger).run();
}
