'use client';

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import type { SuggestionProps } from '@tiptap/suggestion';
import { Avatar, AvatarFallback, Button, cn, Icon, Input, Popover, PopoverContent, PopoverTrigger, toast, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { taskExtensions, type MentionBridge, type MentionPerson } from '@/lib/work-editor';

export interface TaskEditorHandle {
  markdown: () => string;
  setMarkdown: (markdown: string) => void;
  clear: () => void;
  focus: () => void;
}

type Props = {
  /** Markdown to start from. */
  initial?: string;
  label: string;
  placeholder?: string;
  people: MentionPerson[];
  /** Turns a pasted or chosen picture into the address to show (an uploaded task file, or a blob: until there is a task). */
  onPicture?: (file: File) => Promise<string>;
  /** Files that are not pictures, chosen with the attach button. */
  onAttach?: (files: File[]) => void;
  onChange?: (markdown: string) => void;
  /** ⌘Enter or Ctrl+Enter. */
  onSubmit?: () => void;
  onEscape?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  /** Taller box for descriptions; a compact one for comments. */
  size?: 'compact' | 'roomy';
  className?: string;
  /** Shown at the right of the toolbar, such as the send button. */
  actions?: React.ReactNode;
};

const PROSE =
  'task-prose outline-none text-sm text-foreground [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground ' +
  '[&_code]:rounded [&_code]:bg-secondary [&_code]:px-1 [&_code]:font-mono [&_code]:text-xs [&_pre]:my-2 [&_pre]:rounded-md [&_pre]:bg-secondary [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 ' +
  '[&_h1]:mt-3 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_hr]:my-3 [&_hr]:border-border ' +
  '[&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-6 [&_.task-mention]:rounded [&_.task-mention]:bg-primary-subtle [&_.task-mention]:px-1 [&_.task-mention]:font-medium [&_.task-mention]:text-primary ' +
  '[&_.task-picture]:my-2 [&_.task-picture]:inline-block [&_.task-picture]:max-h-96 [&_.task-picture]:max-w-full [&_.task-picture]:rounded-md [&_.task-picture]:border [&_.task-picture]:border-border ' +
  '[&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]';

/** Formatted as you type, kept as Markdown: descriptions and comments on tasks, with @mentions and pictures. */
export const TaskEditor = forwardRef<TaskEditorHandle, Props>(function TaskEditor(
  { initial = '', label, placeholder = '', people, onPicture, onAttach, onChange, onSubmit, onEscape, onBlur, autoFocus, size = 'roomy', className, actions },
  ref,
) {
  const [mention, setMention] = useState<SuggestionProps<MentionPerson, MentionPerson> | null>(null);
  const mentionKeys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const handlers = useRef({ onPicture, onChange, onSubmit, onEscape, onBlur });
  handlers.current = { onPicture, onChange, onSubmit, onEscape, onBlur };
  const menuOpen = useRef(false);

  const extensions = useMemo(() => {
    const bridge: MentionBridge = {
      start: (p) => {
        menuOpen.current = true;
        setMention(p);
      },
      update: (p) => setMention(p),
      exit: () => {
        menuOpen.current = false;
        setMention(null);
      },
      key: (e) => mentionKeys.current(e),
    };
    return taskExtensions({ placeholder, bridge, people: () => peopleRef.current });
    // The editor is made once; people and handlers are read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addPictures(editor: Editor, files: File[], at?: number) {
    const make = handlers.current.onPicture;
    if (!make) return;
    for (const file of files) {
      try {
        const src = await make(file);
        const node = { type: 'taskPicture', attrs: { src, alt: file.name } };
        if (at === undefined) editor.chain().focus().insertContent(node).run();
        else editor.chain().focus().insertContentAt(at, node).run();
      } catch (e) {
        toast(errorMessage(e));
      }
    }
  }

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: initial,
    contentType: 'markdown',
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        'aria-label': label,
        'aria-multiline': 'true',
        role: 'textbox',
        class: cn(PROSE, 'px-3 py-2', size === 'roomy' ? 'min-h-32' : 'min-h-16'),
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && handlers.current.onSubmit) {
          handlers.current.onSubmit();
          return true;
        }
        if (event.key === 'Escape' && !menuOpen.current && handlers.current.onEscape) {
          handlers.current.onEscape();
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
        if (files.length === 0 || !handlers.current.onPicture) return false;
        event.preventDefault();
        if (editorRef.current) void addPictures(editorRef.current, files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
        if (files.length === 0 || !handlers.current.onPicture) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        if (editorRef.current) void addPictures(editorRef.current, files, at);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => handlers.current.onChange?.(e.getMarkdown()),
    onBlur: () => handlers.current.onBlur?.(),
  });
  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

  useImperativeHandle(ref, () => ({
    markdown: () => editorRef.current?.getMarkdown() ?? '',
    setMarkdown: (md) => editorRef.current?.commands.setContent(md, { contentType: 'markdown' }),
    clear: () => editorRef.current?.commands.clearContent(true),
    focus: () => editorRef.current?.commands.focus('end'),
  }));

  return (
    <div className={cn('rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring', className)}>
      <EditorContent editor={editor} />
      <div className="flex flex-wrap items-center gap-1 border-t border-border px-1.5 py-1">
        <TaskToolbar editor={editor} onPictures={onPicture && editor ? (files) => void addPictures(editor, files) : undefined} onAttach={onAttach} />
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      <MentionMenu props={mention} keyHandler={mentionKeys} />
    </div>
  );
});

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
          className={cn('flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground', active && 'bg-secondary text-foreground')}
        >
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{shortcut ? `${label} (${shortcut})` : label}</TooltipContent>
    </Tooltip>
  );
}

function TaskToolbar({ editor, onPictures, onAttach }: { editor: Editor | null; onPictures?: (files: File[]) => void; onAttach?: (files: File[]) => void }) {
  const pictureInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), code: e.isActive('code'),
            heading: e.isActive('heading'), bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'),
            quote: e.isActive('blockquote'), codeBlock: e.isActive('codeBlock'), link: e.isActive('link'),
          }
        : null,
  });
  if (!editor || !state) return <div className="h-7" />;
  const mod = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      <Tool label="Bold" icon="format_bold" shortcut={`${mod}B`} active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()} />
      <Tool label="Italic" icon="format_italic" shortcut={`${mod}I`} active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()} />
      <Tool label="Strikethrough" icon="strikethrough_s" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()} />
      <Tool label="Inline code" icon="code" shortcut={`${mod}E`} active={state.code} onClick={() => editor.chain().focus().toggleCode().run()} />
      <span aria-hidden className="mx-1 h-4 w-px bg-border" />
      <Tool label="Heading" icon="title" active={state.heading} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} />
      <Tool label="Bulleted list" icon="format_list_bulleted" active={state.bullet} onClick={() => editor.chain().focus().toggleBulletList().run()} />
      <Tool label="Numbered list" icon="format_list_numbered" active={state.ordered} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
      <Tool label="Quote" icon="format_quote" active={state.quote} onClick={() => editor.chain().focus().toggleBlockquote().run()} />
      <Tool label="Code block" icon="data_object" active={state.codeBlock} onClick={() => editor.chain().focus().toggleCodeBlock().run()} />
      {state.link
        ? <Tool label="Remove link" icon="link_off" active onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()} />
        : <LinkTool editor={editor} />}
      <Tool label="Mention someone" icon="alternate_email" onClick={() => editor.chain().focus().insertContent(' @').run()} />
      {onPictures && (
        <>
          <Tool label="Add a picture" icon="image" onClick={() => pictureInput.current?.click()} />
          <input ref={pictureInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) onPictures(files);
          }} />
        </>
      )}
      {onAttach && (
        <>
          <Tool label="Attach files" icon="attach_file" onClick={() => fileInput.current?.click()} />
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) onAttach(files);
          }} />
        </>
      )}
    </div>
  );
}

function LinkTool({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  function apply(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    const v = url.trim();
    if (!v) return;
    const href = /^(https?:|mailto:|\/)/i.test(v) ? v : `https://${v}`;
    if (editor.state.selection.empty) editor.chain().focus().insertContent({ type: 'text', text: v, marks: [{ type: 'link', attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setUrl('');
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Link" onMouseDown={(e) => e.preventDefault()} className="flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground">
          <Icon name="link" size={18} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3" align="start">
        <form onSubmit={apply} className="flex items-center gap-2">
          <Input aria-label="Link address" autoFocus placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button size="sm" type="submit" disabled={!url.trim()}>Add</Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** People to mention, next to the cursor. Focus stays in the text so typing keeps filtering. */
function MentionMenu({ props, keyHandler }: { props: SuggestionProps<MentionPerson, MentionPerson> | null; keyHandler: React.MutableRefObject<(e: KeyboardEvent) => boolean> }) {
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
  const below = rect.bottom + 280 < window.innerHeight;
  const style: React.CSSProperties = {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - 248)),
    ...(below ? { top: rect.bottom + 6 } : { bottom: window.innerHeight - rect.top + 6 }),
  };
  return createPortal(
    <div style={style} className="fixed z-50 w-60 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay">
      <ul ref={listRef} role="listbox" aria-label="People to mention" className="max-h-64 overflow-y-auto p-1">
        {items.map((p, i) => (
          <li key={p.id} role="presentation">
            <button
              type="button"
              role="option"
              aria-selected={i === index}
              onMouseEnter={() => setIndex(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => props.command(p)}
              className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground', i === index && 'bg-secondary')}
            >
              <Avatar size="sm"><AvatarFallback name={p.name} /></Avatar>
              <span className="truncate">{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>,
    document.body,
  );
}
