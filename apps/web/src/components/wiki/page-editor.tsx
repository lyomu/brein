'use client';

import 'katex/dist/katex.min.css';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Placeholder } from '@tiptap/extensions';
import type { SuggestionProps } from '@tiptap/suggestion';

import { wikiExtensions, type MathEditor } from '@/lib/wiki/extensions';
import type { LivePage } from '@/lib/wiki/live-page';

import type { WikiAiTask } from '@/lib/wiki/ai';

import { BubbleToolbar } from './bubble-toolbar';
import { MathDialog } from './math-dialog';
import { SlashCommand, SlashMenu, type EditorActions, type SlashItem } from './slash-menu';

type Math = { kind: 'inline' | 'block'; latex: string; pos: number };

/**
 * The page body, bound to the live document: everyone's edits merge as they type, and other
 * people's cursors show in their avatar colour. Type "/" for blocks, select text for formatting.
 * Read-only for people who can't edit (commenters still get the Comment button).
 */
export function PageEditor({
  live,
  me,
  canComment,
  actions,
  onAi,
  onSuggest,
  onReady,
}: {
  live: LivePage;
  me: { name: string; color: string };
  canComment: boolean;
  actions: Omit<EditorActions, 'editMath'>;
  onAi?: (task: WikiAiTask) => void;
  onSuggest?: (original: string) => void;
  onReady?: (editor: Editor) => void;
}) {
  const router = useRouter();
  const [slash, setSlash] = useState<SuggestionProps<SlashItem, SlashItem> | null>(null);
  const slashKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const [math, setMath] = useState<Math | null>(null);
  const editMath = useCallback<MathEditor>((kind, latex, pos) => setMath({ kind, latex, pos }), []);
  // The editor is created once per live page, so it reads the latest callbacks through refs.
  const latest = useRef({ actions, editMath });
  latest.current = { actions, editMath };

  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: live.canEdit,
      extensions: [
        ...wikiExtensions({ editable: live.canEdit, onEditMath: (k, l, p) => latest.current.editMath(k, l, p) }),
        Placeholder.configure({
          placeholder: live.canEdit ? 'Write something, or type “/” for blocks…' : 'This page is empty.',
        }),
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
        ...(live.canEdit
          ? [
              SlashCommand.configure({
                actions: () => ({ ...latest.current.actions, editMath: latest.current.editMath, comment: latest.current.actions.comment }),
                bridge: {
                  start: setSlash,
                  update: setSlash,
                  exit: () => setSlash(null),
                  key: (event) => slashKeys.current(event),
                },
              }),
            ]
          : []),
      ],
      editorProps: {
        attributes: { class: 'wiki-content min-h-64', 'aria-label': 'Page content' },
        handleDOMEvents: {
          // Links to other pages are blocks, so a click opens the page rather than placing a cursor.
          click: (_view, event) => {
            const link = (event.target as HTMLElement).closest?.('a[data-page-id]');
            if (!link) return false;
            event.preventDefault();
            router.push(`/knowledge/wiki/${link.getAttribute('data-page-id')}`);
            return true;
          },
        },
      },
    },
    [live],
  );

  useEffect(() => {
    if (!editor) return;
    live.getContent = () => ({ json: editor.getJSON(), text: editor.getText({ blockSeparator: '\n' }) });
    onReady?.(editor);
  }, [editor, live, onReady]);

  function saveMath(latex: string) {
    if (!editor || !math) return;
    const chain = editor.chain().focus();
    (math.kind === 'inline' ? chain.updateInlineMath({ latex, pos: math.pos }) : chain.updateBlockMath({ latex, pos: math.pos })).run();
    setMath(null);
  }

  function removeMath() {
    if (!editor || !math) return;
    const chain = editor.chain().focus();
    (math.kind === 'inline' ? chain.deleteInlineMath({ pos: math.pos }) : chain.deleteBlockMath({ pos: math.pos })).run();
    setMath(null);
  }

  return (
    <div>
      <EditorContent editor={editor} />
      {editor && (live.canEdit || canComment) && (
        <BubbleToolbar
          editor={editor}
          canEdit={live.canEdit}
          canComment={canComment}
          onAi={onAi}
          onSuggest={canComment ? onSuggest : undefined}
          actions={{ ...actions, editMath }}
        />
      )}
      {live.canEdit && <SlashMenu props={slash} keyHandler={slashKeys} />}
      <MathDialog
        open={math !== null}
        kind={math?.kind ?? 'inline'}
        latex={math?.latex ?? ''}
        onOpenChange={(open) => !open && setMath(null)}
        onSave={saveMath}
        onRemove={removeMath}
      />
    </div>
  );
}
