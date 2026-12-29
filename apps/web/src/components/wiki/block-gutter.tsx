'use client';

import { useEffect, useRef, useState } from 'react';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import DragHandle from '@tiptap/extension-drag-handle-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Icon,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { ALL_BLOCKS, applyBlock } from '@/lib/wiki/blocks';
import { WIKI_COLOURS } from '@/lib/wiki/extensions';
import { appendToPage } from '@/lib/wiki/move-block';

import { SYNCED_CLIP_KEY } from './blocks/structure-views';
import { openInsertMenu, type EditorActions } from './slash-menu';
import { scopedKey } from '@/lib/company';

const label = (c: string) => c[0]!.toUpperCase() + c.slice(1);
const TEXT_LIKE = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'callout', 'details']);

/**
 * The "+" and ⋮⋮ beside each block, as in Notion. "+" opens the insert menu on a new line below
 * (Alt-click: above); dragging ⋮⋮ moves the block; clicking it opens the block menu. Ctrl+/ opens the
 * same menu for the block the cursor is in. Editors only.
 */
export function BlockGutter({ editor, actions, pageId }: { editor: Editor; actions: EditorActions; pageId: string }) {
  const [target, setTarget] = useState<{ node: PMNode; pos: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuFor = useRef<{ node: PMNode; pos: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  // Ctrl+/ (Cmd+/) opens the block menu for the top-level block the cursor is in.
  useEffect(() => {
    const dom = editor.view.dom;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== '/') return;
      const { $from } = editor.state.selection;
      if ($from.depth < 1) return;
      const pos = $from.before(1);
      const node = editor.state.doc.nodeAt(pos);
      if (!node) return;
      e.preventDefault();
      setTarget({ node, pos });
      menuFor.current = { node, pos };
      setMenuOpen(true);
    };
    dom.addEventListener('keydown', onKey);
    return () => dom.removeEventListener('keydown', onKey);
  }, [editor]);

  useEffect(() => {
    // the React handle registers only the plugin, not its lock commands: the plugin reads this flag
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta('lockDragHandle', menuOpen).setMeta('addToHistory', false));
  }, [menuOpen, editor]);

  const current = () => {
    const t = menuFor.current;
    if (!t) return null;
    // The block may have moved since the menu opened: find it again by its id.
    const id = t.node.attrs.blockId as string | undefined;
    if (id) {
      let found: { node: PMNode; pos: number } | null = null;
      editor.state.doc.descendants((node, pos) => {
        if (found) return false;
        if (node.attrs.blockId === id) {
          found = { node, pos };
          return false;
        }
        return true;
      });
      if (found) return found;
    }
    return editor.state.doc.nodeAt(t.pos) === t.node ? t : null;
  };

  /** Puts the cursor inside the block (text blocks) or selects it whole (everything else). */
  const selectBlock = (t: { node: PMNode; pos: number }, wholeText = false) => {
    const tr = editor.state.tr;
    if (t.node.isTextblock || TEXT_LIKE.has(t.node.type.name)) {
      const end = t.pos + t.node.nodeSize - 1;
      tr.setSelection(wholeText ? TextSelection.create(tr.doc, t.pos + 1, end) : TextSelection.near(tr.doc.resolve(t.pos + 1)));
    } else tr.setSelection(NodeSelection.create(tr.doc, t.pos));
    editor.view.dispatch(tr);
    editor.view.focus();
  };

  const act = (fn: (t: { node: PMNode; pos: number }) => unknown) => () => {
    const t = current();
    setMenuOpen(false);
    if (t) void fn(t);
  };

  const blockLink = (id: string) => `${window.location.origin}/knowledge/wiki/${pageId}#block-${id}`;
  const t = menuFor.current;
  const textual = !!t && (t.node.isTextblock || TEXT_LIKE.has(t.node.type.name));

  return (
    <DragHandle
      editor={editor}
      onNodeChange={({ node, pos }) => setTarget(node ? { node, pos } : null)}
      className="wiki-gutter"
    >
      <div className="flex items-center gap-0.5 pr-1 text-muted-foreground">
        <button
          type="button"
          aria-label="Add a block below (Alt: above)"
          title="Click to add below · Alt-click to add above"
          className="flex size-6 items-center justify-center rounded hover:bg-secondary hover:text-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => target && openInsertMenu(editor, target.pos, e.altKey)}
        >
          <Icon name="add" size={18} />
        </button>
        <DropdownMenu
          open={menuOpen}
          onOpenChange={(open) => {
            if (open) menuFor.current = target;
            setMenuOpen(open);
          }}
        >
          <DropdownMenuTrigger asChild>
            <button
              ref={trigger}
              type="button"
              aria-label="Drag to move · click for block options"
              title="Drag to move · Click for options"
              data-drag-handle
              className="flex h-6 w-5 cursor-grab items-center justify-center rounded hover:bg-secondary hover:text-foreground active:cursor-grabbing"
            >
              <Icon name="drag_indicator" size={18} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="left" className="w-56">
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t ? blockName(t.node) : 'Block'}</DropdownMenuLabel>
            {textual && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Icon name="sync_alt" size={18} /> Turn into
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-80 w-52 overflow-y-auto">
                  {ALL_BLOCKS.map((b) => (
                    <DropdownMenuItem
                      key={b.kind}
                      onSelect={act((x) => {
                        selectBlock(x);
                        applyBlock(editor, b.kind);
                      })}
                    >
                      <Icon name={b.icon} size={18} /> {b.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {textual && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Icon name="palette" size={18} /> Colour
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-96 w-48 overflow-y-auto">
                  <DropdownMenuLabel className="text-xs text-muted-foreground">Text</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={act((x) => (selectBlock(x, true), void editor.chain().focus().unsetColor().run()))}>Default</DropdownMenuItem>
                  {WIKI_COLOURS.map((c) => (
                    <DropdownMenuItem key={c} onSelect={act((x) => (selectBlock(x, true), void editor.chain().focus().setColor(`var(--wiki-${c})`).run()))}>
                      <span className="w-4 text-center font-bold" style={{ color: `var(--wiki-${c})` }}>A</span> {label(c)}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-muted-foreground">Background</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={act((x) => (selectBlock(x, true), void editor.chain().focus().unsetBackgroundColor().run()))}>No background</DropdownMenuItem>
                  {WIKI_COLOURS.map((c) => (
                    <DropdownMenuItem key={c} onSelect={act((x) => (selectBlock(x, true), void editor.chain().focus().setBackgroundColor(`var(--wiki-${c}-bg)`).run()))}>
                      <span className="size-4 rounded-sm border border-border" style={{ background: `var(--wiki-${c}-bg)` }} /> {label(c)} background
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={act((x) => void editor.chain().focus().insertContentAt(x.pos + x.node.nodeSize, x.node.toJSON() as JSONContent).run())}>
              <Icon name="content_copy" size={18} /> Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={act(async (x) => {
                const id = x.node.attrs.blockId as string | undefined;
                if (!id) return toast.error('Type something in the block first.');
                await navigator.clipboard.writeText(blockLink(id));
                toast.success('Link to block copied.');
              })}
            >
              <Icon name="link" size={18} /> Copy link to block
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={act((x) => {
                // a synced block can be shown on other pages: wrap this block in one if it isn't already
                let id = x.node.type.name === 'syncedBlock' ? (x.node.attrs.blockId as string | undefined) : undefined;
                if (x.node.type.name !== 'syncedBlock') {
                  editor.chain().focus().insertContentAt({ from: x.pos, to: x.pos + x.node.nodeSize }, { type: 'syncedBlock', content: [x.node.toJSON() as JSONContent] }).run();
                  id = editor.state.doc.nodeAt(x.pos)?.attrs.blockId as string | undefined;
                }
                if (!id) return toast.error('Try again in a moment.');
                localStorage.setItem(scopedKey(SYNCED_CLIP_KEY), JSON.stringify({ pageId, sourceBlockId: id, pageTitle: editor.storage.wikiPage?.pageTitle ?? '' }));
                toast.success('Copied and synced. On another page, choose “Paste synced copy” from the insert menu.');
              })}
            >
              <Icon name="sync" size={18} /> Copy and sync
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={act(async (x) => {
                const page = await actions.pickPage();
                if (!page) return;
                if (page.id === pageId) return toast.message('That is this page.');
                try {
                  await appendToPage(page.id, [x.node.toJSON() as JSONContent]);
                  const again = current() ?? x;
                  editor.chain().focus().deleteRange({ from: again.pos, to: again.pos + again.node.nodeSize }).run();
                  toast.success(`Moved to “${page.title || 'Untitled'}”.`);
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : errorMessage(e));
                }
              })}
            >
              <Icon name="drive_file_move" size={18} /> Move to page…
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={act((x) => {
                selectBlock(x, true);
                actions.comment();
              })}
            >
              <Icon name="add_comment" size={18} /> Comment
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="danger" onSelect={act((x) => void editor.chain().focus().deleteRange({ from: x.pos, to: x.pos + x.node.nodeSize }).run())}>
              <Icon name="delete" size={18} /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </DragHandle>
  );
}

const NAMES: Record<string, string> = {
  paragraph: 'Text',
  bulletList: 'Bulleted list',
  orderedList: 'Numbered list',
  taskList: 'To-do list',
  blockquote: 'Quote',
  codeBlock: 'Code',
  callout: 'Callout',
  details: 'Toggle',
  table: 'Table',
  mediaBlock: 'Media',
  bookmark: 'Bookmark',
  embed: 'Embed',
  tableOfContents: 'Table of contents',
  breadcrumb: 'Breadcrumb',
  syncedBlock: 'Synced block',
  syncedRef: 'Synced copy',
  buttonBlock: 'Button',
  mermaid: 'Diagram',
  dataView: 'Live view',
  chart: 'Chart',
  aiBlock: 'AI block',
  columns: 'Columns',
  pageLink: 'Page',
  taskView: 'Tasks',
  blockMath: 'Equation',
  horizontalRule: 'Divider',
};

function blockName(node: PMNode) {
  if (node.type.name === 'heading') return `Heading ${node.attrs.level}`;
  return NAMES[node.type.name] ?? 'Block';
}
