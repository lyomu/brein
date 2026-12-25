'use client';

import { useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Button, Icon, Input, Popover, PopoverContent, PopoverTrigger, Tooltip, TooltipContent, TooltipTrigger, cn } from '@company-brain/design-system';

/** The composer's text: formatted (bold, italic, underline, lists, quotes, links), kept as HTML for the message. */
export function useMailEditor({ initialHtml, placeholder, onChange, label }: { initialHtml: string; placeholder: string; onChange: () => void; label: string }) {
  return useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
      }),
      Placeholder.configure({ placeholder }),
    ],
    content: initialHtml,
    editorProps: {
      attributes: {
        'aria-label': label,
        'aria-multiline': 'true',
        role: 'textbox',
        class: 'mail-editor prose-sm min-h-32 px-4 py-3 text-sm text-foreground outline-none [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-6',
      },
    },
    onUpdate: onChange,
  });
}

function Tool({ label, icon, active, onClick, shortcut }: { label: string; icon: string; active?: boolean; onClick: () => void; shortcut?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
          className={cn('flex size-8 items-center justify-center rounded-md text-body hover:bg-muted', active && 'bg-muted text-foreground')}
        >
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{shortcut ? `${label} (${shortcut})` : label}</TooltipContent>
    </Tooltip>
  );
}

/** Formatting buttons for the composer. */
export function MailToolbar({ editor }: { editor: Editor | null }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
            bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), quote: e.isActive('blockquote'), link: e.isActive('link'),
          }
        : null,
  });
  if (!editor || !state) return null;
  const mod = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      <Tool label="Bold" icon="format_bold" shortcut={`${mod}B`} active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()} />
      <Tool label="Italic" icon="format_italic" shortcut={`${mod}I`} active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()} />
      <Tool label="Underline" icon="format_underlined" shortcut={`${mod}U`} active={state.underline} onClick={() => editor.chain().focus().toggleUnderline().run()} />
      <Tool label="Strikethrough" icon="strikethrough_s" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()} />
      <span aria-hidden className="mx-1 h-5 w-px bg-border" />
      <Tool label="Bulleted list" icon="format_list_bulleted" active={state.bullet} onClick={() => editor.chain().focus().toggleBulletList().run()} />
      <Tool label="Numbered list" icon="format_list_numbered" active={state.ordered} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
      <Tool label="Quote" icon="format_quote" active={state.quote} onClick={() => editor.chain().focus().toggleBlockquote().run()} />
      {state.link
        ? <Tool label="Remove link" icon="link_off" active onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()} />
        : <LinkTool editor={editor} />}
      <Tool label="Clear formatting" icon="format_clear" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()} />
    </div>
  );
}

function LinkTool({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  function apply(e: React.FormEvent) {
    e.preventDefault();
    const v = url.trim();
    if (!v) return;
    const href = /^(https?:|mailto:)/i.test(v) ? v : `https://${v}`;
    const { empty } = editor.state.selection;
    if (empty) editor.chain().focus().insertContent({ type: 'text', text: v, marks: [{ type: 'link', attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setUrl('');
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Link" onMouseDown={(e) => e.preventDefault()} className="flex size-8 items-center justify-center rounded-md text-body hover:bg-muted">
          <Icon name="link" size={18} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3" align="start">
        <form onSubmit={apply} className="flex items-center gap-2">
          <label htmlFor="mail-link-url" className="sr-only">Link address</label>
          <Input id="mail-link-url" autoFocus placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button size="sm" type="submit" disabled={!url.trim()}>Add</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function MailEditorContent({ editor, className }: { editor: Editor | null; className?: string }) {
  return (
    <div className={cn('min-h-0 cursor-text overflow-y-auto', className)} onClick={() => editor?.commands.focus()}>
      <EditorContent editor={editor} />
    </div>
  );
}
