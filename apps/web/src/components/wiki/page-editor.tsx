'use client';

import { useEffect } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Placeholder } from '@tiptap/extensions';
import { Icon, Tooltip, TooltipContent, TooltipTrigger, cn } from '@company-brain/design-system';

import type { LivePage } from '@/lib/wiki/live-page';

/**
 * The page body, bound to the live document: everyone's edits merge as they type, and other
 * people's cursors show in their avatar colour. Read-only for people who can't edit.
 */
export function PageEditor({
  live,
  me,
  onReady,
}: {
  live: LivePage;
  me: { name: string; color: string };
  onReady?: (editor: Editor) => void;
}) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: live.canEdit,
      extensions: [
        // Undo and redo come from the collaboration extension, so they only undo your own changes.
        StarterKit.configure({ undoRedo: false, link: { openOnClick: !live.canEdit } }),
        Placeholder.configure({ placeholder: live.canEdit ? 'Start writing…' : 'This page is empty.' }),
        Collaboration.configure({ document: live.doc }),
        CollaborationCaret.configure({
          provider: live,
          user: me,
          selectionRender: (user: { color: string }) => ({
            nodeName: 'span',
            class: 'collaboration-carets__selection',
            style: `background-color: color-mix(in srgb, ${user.color} 25%, transparent)`,
          }),
        }),
      ],
      editorProps: {
        attributes: { class: 'wiki-content min-h-64', 'aria-label': 'Page content' },
      },
    },
    [live],
  );

  useEffect(() => {
    if (!editor) return;
    live.getContent = () => ({ json: editor.getJSON(), text: editor.getText({ blockSeparator: '\n' }) });
    onReady?.(editor);
  }, [editor, live, onReady]);

  return (
    <div className="space-y-3">
      {live.canEdit && editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

type Tool = { label: string; icon: string; run: (e: Editor) => void; active?: (e: Editor) => boolean; shortcut?: string };

const TOOLS: Tool[][] = [
  [
    { label: 'Heading 1', icon: 'format_h1', run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(), active: (e) => e.isActive('heading', { level: 1 }) },
    { label: 'Heading 2', icon: 'format_h2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive('heading', { level: 2 }) },
    { label: 'Heading 3', icon: 'format_h3', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(), active: (e) => e.isActive('heading', { level: 3 }) },
  ],
  [
    { label: 'Bold', icon: 'format_bold', shortcut: 'Ctrl+B', run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold') },
    { label: 'Italic', icon: 'format_italic', shortcut: 'Ctrl+I', run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic') },
    { label: 'Strikethrough', icon: 'format_strikethrough', run: (e) => e.chain().focus().toggleStrike().run(), active: (e) => e.isActive('strike') },
    { label: 'Inline code', icon: 'code', run: (e) => e.chain().focus().toggleCode().run(), active: (e) => e.isActive('code') },
  ],
  [
    { label: 'Bulleted list', icon: 'format_list_bulleted', run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
    { label: 'Numbered list', icon: 'format_list_numbered', run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
    { label: 'Quote', icon: 'format_quote', run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
    { label: 'Code block', icon: 'data_object', run: (e) => e.chain().focus().toggleCodeBlock().run(), active: (e) => e.isActive('codeBlock') },
    { label: 'Divider', icon: 'horizontal_rule', run: (e) => e.chain().focus().setHorizontalRule().run() },
  ],
  [
    { label: 'Undo', icon: 'undo', shortcut: 'Ctrl+Z', run: (e) => e.chain().focus().undo().run() },
    { label: 'Redo', icon: 'redo', shortcut: 'Ctrl+Shift+Z', run: (e) => e.chain().focus().redo().run() },
  ],
];

function Toolbar({ editor }: { editor: Editor }) {
  // Re-render when the selection's formatting changes, so pressed states stay right.
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => TOOLS.flat().map((t) => Boolean(t.active?.(e))),
  });
  let i = 0;
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card p-1"
    >
      {TOOLS.map((group, g) => (
        <div key={g} className={cn('flex items-center gap-0.5', g > 0 && 'border-l border-border pl-1')}>
          {group.map((tool) => {
            const pressed = active[i++];
            return (
              <Tooltip key={tool.label}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={tool.label}
                    aria-pressed={tool.active ? pressed : undefined}
                    onClick={() => tool.run(editor)}
                    className={cn(
                      'flex size-7 items-center justify-center rounded-md text-body transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      pressed && 'bg-secondary text-foreground',
                    )}
                  >
                    <Icon name={tool.icon} size={18} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {tool.label}
                  {tool.shortcut && <span className="ml-1.5 text-muted-foreground">{tool.shortcut}</span>}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      ))}
    </div>
  );
}
