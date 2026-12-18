'use client';

import { useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { Icon, Input, Tooltip, TooltipContent, TooltipTrigger, cn } from '@company-brain/design-system';

import { ALL_BLOCKS, applyBlock, blockKindOf } from '@/lib/wiki/blocks';
import { WIKI_COLOURS } from '@/lib/wiki/extensions';

import { SKILLS, type WikiAiSkill, type WikiAiTask } from '@/lib/wiki/ai';

import type { EditorActions } from './slash-menu';

type Panel = null | 'block' | 'colour' | 'link' | 'ai';

/** Makes what someone typed into a safe link target. */
export function normaliseLink(input: string): string | null {
  const url = input.trim();
  if (!url) return null;
  if (/^(https?:|mailto:|tel:)/i.test(url) || url.startsWith('/') || url.startsWith('#')) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return null; // javascript: and other schemes
  return `https://${url}`;
}

const label = (c: string) => c[0]!.toUpperCase() + c.slice(1);

/**
 * The toolbar that floats over selected text: what kind of block this is, text colour and
 * highlight, bold, italic, underline, strikethrough, code, link, equation and comment. People
 * who can only comment get just the Comment button. Panels open inside the toolbar, so the page
 * never loses focus or the selection.
 */
export function BubbleToolbar({
  editor,
  actions,
  canEdit,
  canComment,
  onAi,
  onSuggest,
  updateDelay = 100,
}: {
  editor: Editor;
  actions: EditorActions;
  canEdit: boolean;
  canComment: boolean;
  /** Runs an AI skill on the selection; when absent the toolbar has no AI button. */
  onAi?: (task: WikiAiTask) => void;
  /** Opens the suggest-an-edit card for the selected text; people who can comment may use it. */
  onSuggest?: (original: string) => void;
  /** How long a selection must settle before the toolbar shows (tests use 0). */
  updateDelay?: number;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [url, setUrl] = useState('');
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      kind: blockKindOf(e),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
      color: (e.getAttributes('textStyle').color as string | undefined) ?? '',
      bg: (e.getAttributes('textStyle').backgroundColor as string | undefined) ?? '',
    }),
  });
  const current = ALL_BLOCKS.find((b) => b.kind === s.kind);

  const toggle = (p: Exclude<Panel, null>) => setPanel((open) => (open === p ? null : p));
  const run = (fn: (c: ReturnType<Editor['chain']>) => { run: () => boolean }) => fn(editor.chain().focus()).run();

  function applyLink() {
    const href = normaliseLink(url);
    if (!href) return;
    run((c) => c.extendMarkRange('link').setLink({ href }));
    setPanel(null);
  }

  function startAi(skill: WikiAiSkill) {
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, '\n').trim();
    if (!text) return;
    setPanel(null);
    onAi?.({ skill, scope: 'selection', text, range: { from, to } });
  }

  function startSuggest() {
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, '\n').trim();
    if (text) onSuggest?.(text);
  }

  const suggestButton = onSuggest && (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={startSuggest}
      className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-body hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Icon name="edit_note" size={18} /> Suggest edit
    </button>
  );

  function inlineEquation() {
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, ' ').trim() || 'x';
    run((c) => c.deleteSelection().insertInlineMath({ latex: text }));
    // The node lands where the selection started; open it for editing.
    actions.editMath('inline', text, from);
  }

  const button = (
    name: string,
    icon: string,
    on: () => void,
    opts: { pressed?: boolean; shortcut?: string } = {},
  ) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={name}
          aria-pressed={opts.pressed}
          // Keep the selection: clicking a button must not move focus out of the page.
          onMouseDown={(e) => e.preventDefault()}
          onClick={on}
          className={cn(
            'flex size-7 items-center justify-center rounded-md text-body transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            opts.pressed && 'bg-secondary text-foreground',
          )}
        >
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {name}
        {opts.shortcut && <span className="ml-1.5 text-muted-foreground">{opts.shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  );

  const commentButton = (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={actions.comment}
      className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-body hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Icon name="add_comment" size={18} /> Comment
    </button>
  );

  return (
    <BubbleMenu
      editor={editor}
      updateDelay={updateDelay}
      options={{ placement: 'top', offset: 8, flip: true, shift: true }}
      shouldShow={({ editor: e, from, to, element }) => {
        if (from === to) return false;
        if (e.isActive('codeBlock') || e.isActive('blockMath')) return false;
        if (!canEdit && !canComment) return false;
        // Stay open while focus is inside the toolbar (link field, colour panel).
        return e.view.hasFocus() || element.contains(document.activeElement);
      }}
    >
      <div
        role="toolbar"
        aria-label="Formatting"
        className="relative flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay"
      >
        {panel === 'link' ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              applyLink();
            }}
          >
            <Input
              autoFocus
              aria-label="Link address"
              placeholder="Paste a link"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setPanel(null)}
              className="h-7 w-56"
            />
            <button type="submit" className="h-7 rounded-md px-2 text-sm font-semibold text-primary hover:bg-secondary">
              Apply
            </button>
            {s.link && (
              <button
                type="button"
                className="h-7 rounded-md px-2 text-sm text-destructive hover:bg-secondary"
                onClick={() => {
                  run((c) => c.extendMarkRange('link').unsetLink());
                  setPanel(null);
                }}
              >
                Remove
              </button>
            )}
          </form>
        ) : !canEdit ? (
          <>
            {commentButton}
            {suggestButton}
            {onAi && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => startAi('explain')}
                className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-body hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Icon name="auto_awesome" size={18} /> Explain
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={panel === 'block'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggle('block')}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-sm text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Icon name={current?.icon ?? 'text_fields'} size={18} />
              {current?.label ?? 'Text'}
              <Icon name="expand_more" size={16} className="text-muted-foreground" />
            </button>
            <Divider />
            <button
              type="button"
              aria-label="Text colour and highlight"
              aria-haspopup="dialog"
              aria-expanded={panel === 'colour'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggle('colour')}
              className="flex h-7 items-center gap-0.5 rounded-md px-1.5 text-sm font-bold hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              style={{ color: s.color || undefined, background: s.bg || undefined }}
            >
              A<Icon name="expand_more" size={14} className="text-muted-foreground" />
            </button>
            {button('Bold', 'format_bold', () => run((c) => c.toggleBold()), { pressed: s.bold, shortcut: 'Ctrl+B' })}
            {button('Italic', 'format_italic', () => run((c) => c.toggleItalic()), { pressed: s.italic, shortcut: 'Ctrl+I' })}
            {button('Underline', 'format_underlined', () => run((c) => c.toggleUnderline()), { pressed: s.underline, shortcut: 'Ctrl+U' })}
            {button('Strikethrough', 'format_strikethrough', () => run((c) => c.toggleStrike()), { pressed: s.strike })}
            {button('Inline code', 'code', () => run((c) => c.toggleCode()), { pressed: s.code })}
            {button('Clear formatting', 'format_clear', () => run((c) => c.unsetAllMarks()))}
            <Divider />
            {button('Link', 'link', () => {
              setUrl(s.href);
              setPanel('link');
            }, { pressed: s.link })}
            {button('Inline equation', 'function', inlineEquation)}
            {onAi && (
              <>
                <Divider />
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={panel === 'ai'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle('ai')}
                  className="flex h-7 items-center gap-1 rounded-md px-2 text-sm text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Icon name="auto_awesome" size={18} /> AI
                </button>
              </>
            )}
            {canComment && (
              <>
                <Divider />
                {commentButton}
                {suggestButton}
              </>
            )}
          </>
        )}

        {panel === 'block' && (
          <PanelBox>
            <ul role="listbox" aria-label="Turn into" className="max-h-72 w-52 overflow-y-auto">
              {ALL_BLOCKS.map((b) => (
                <li key={b.kind} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={b.kind === s.kind}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      applyBlock(editor, b.kind);
                      setPanel(null);
                    }}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground hover:bg-secondary"
                  >
                    <Icon name={b.icon} size={18} className="text-muted-foreground" />
                    {b.label}
                    {b.kind === s.kind && <Icon name="check" size={16} className="ml-auto" />}
                  </button>
                </li>
              ))}
            </ul>
          </PanelBox>
        )}

        {panel === 'ai' && (
          <PanelBox>
            <ul role="menu" aria-label="AI skills" className="w-48">
              {(['improve', 'proofread', 'reformat', 'edit', 'explain'] as const).map((k) => (
                <li key={k} role="presentation">
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => startAi(k)}
                    className="flex h-8 w-full items-center rounded-md px-2 text-left text-sm text-foreground hover:bg-secondary"
                  >
                    {SKILLS[k].label}
                  </button>
                </li>
              ))}
            </ul>
          </PanelBox>
        )}

        {panel === 'colour' && (
          <PanelBox>
            <div role="group" aria-label="Text colour" className="w-52 p-1">
              <p className="px-1 pb-1 text-xs font-semibold text-muted-foreground">Text colour</p>
              <div className="grid grid-cols-5 gap-1">
                <Swatch name="Default text" selected={!s.color} onClick={() => run((c) => c.unsetColor())}>
                  <span className="font-bold text-foreground">A</span>
                </Swatch>
                {WIKI_COLOURS.map((c) => (
                  <Swatch key={c} name={`${label(c)} text`} selected={s.color === `var(--wiki-${c})`} onClick={() => run((ch) => ch.setColor(`var(--wiki-${c})`))}>
                    <span className="font-bold" style={{ color: `var(--wiki-${c})` }}>A</span>
                  </Swatch>
                ))}
              </div>
            </div>
            <div role="group" aria-label="Highlight" className="w-52 p-1">
              <p className="px-1 pb-1 text-xs font-semibold text-muted-foreground">Highlight</p>
              <div className="grid grid-cols-5 gap-1">
                <Swatch name="No highlight" selected={!s.bg} onClick={() => run((c) => c.unsetBackgroundColor())}>
                  <Icon name="format_color_reset" size={16} />
                </Swatch>
                {WIKI_COLOURS.map((c) => (
                  <Swatch key={c} name={`${label(c)} highlight`} selected={s.bg === `var(--wiki-${c}-bg)`} onClick={() => run((ch) => ch.setBackgroundColor(`var(--wiki-${c}-bg)`))}>
                    <span className="size-4 rounded-sm border border-border" style={{ background: `var(--wiki-${c}-bg)` }} />
                  </Swatch>
                ))}
              </div>
            </div>
          </PanelBox>
        )}
      </div>
    </BubbleMenu>
  );
}

function Divider() {
  return <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />;
}

function PanelBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute top-full left-0 mt-1 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay">
      {children}
    </div>
  );
}

function Swatch({
  name,
  selected,
  onClick,
  children,
}: {
  name: string;
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      title={name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        'flex size-8 items-center justify-center rounded-md border border-transparent hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        selected && 'border-foreground',
      )}
    >
      {children}
    </button>
  );
}
