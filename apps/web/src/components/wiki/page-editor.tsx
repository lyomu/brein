'use client';

import 'katex/dist/katex.min.css';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from '@/lib/nav';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Placeholder } from '@tiptap/extensions';
import type { SuggestionProps } from '@tiptap/suggestion';
import { toast } from '@company-brain/design-system';

import { addFile, MAX_FILE_BYTES } from '@/lib/files';
import { wikiExtensions, type MathEditor } from '@/lib/wiki/extensions';
import type { LivePage } from '@/lib/wiki/live-page';
import { insertBlocks } from '@/lib/wiki/blocks';

import type { WikiAiTask } from '@/lib/wiki/ai';

import { BlockGutter } from './block-gutter';
import { editorBlocks } from './blocks';
import { BubbleToolbar } from './bubble-toolbar';
import { InlineSuggestList, type InlineBridge, type InlineOption } from './inline-suggest';
import { MathDialog } from './math-dialog';
import { SlashCommand, SlashMenu, type EditorActions, type SlashItem } from './slash-menu';
import { TableBar } from './table-bar';
import { apiUrl } from '@/lib/company';

type Math = { kind: 'inline' | 'block'; latex: string; pos: number };
type InlineState = SuggestionProps<InlineOption, InlineOption> | null;

/** Keeps a suggestion list's state and keyboard handler, and the bridge the editor drives it through. */
function useInline() {
  const [props, setProps] = useState<InlineState>(null);
  const keys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const bridge = useMemo<InlineBridge>(() => ({ start: setProps, update: setProps, exit: () => setProps(null), key: (e) => keys.current(e) }), []);
  return { props, keys, bridge };
}

/** The people mentioned in the page, by id. */
function mentionedIds(editor: Editor): Set<string> {
  const ids = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'mention' && node.attrs.id) ids.add(String(node.attrs.id));
    return true;
  });
  return ids;
}

/**
 * The page body, bound to the live document: everyone's edits merge as they type, and other
 * people's cursors show in their avatar colour. Type "/" or press "+" for blocks, select text for
 * formatting, drag ⋮⋮ to move a block. Read-only for people who can't edit (commenters still get the
 * Comment button).
 */
export function PageEditor({
  live,
  me,
  canComment,
  actions,
  page,
  onAi,
  onSuggest,
  onReady,
  onShare,
}: {
  live: LivePage;
  me: { name: string; color: string; membershipId?: string };
  canComment: boolean;
  actions: Omit<EditorActions, 'editMath'>;
  /** The page, for blocks that show where it sits or upload to it. */
  page?: { id: string; title: string; path: { id: string; title: string }[] };
  onAi?: (task: WikiAiTask) => void;
  onSuggest?: (original: string) => void;
  onReady?: (editor: Editor) => void;
  /** Opens sharing, offered when someone mentioned can't open the page. */
  onShare?: () => void;
}) {
  const router = useRouter();
  const [slash, setSlash] = useState<SuggestionProps<SlashItem, SlashItem> | null>(null);
  const slashKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const person = useInline();
  const pageList = useInline();
  const emoji = useInline();
  const [math, setMath] = useState<Math | null>(null);
  const editMath = useCallback<MathEditor>((kind, latex, pos) => setMath({ kind, latex, pos }), []);
  const fileInput = useRef<HTMLInputElement>(null);
  const filePick = useRef<((file: File | null) => void) | null>(null);
  const pickFile = useCallback((accept: string) => {
    return new Promise<File | null>((resolve) => {
      const input = fileInput.current;
      if (!input) return resolve(null);
      filePick.current?.(null);
      filePick.current = resolve;
      input.accept = accept;
      input.value = '';
      input.click();
    });
  }, []);
  const allActions = useMemo<Omit<EditorActions, 'editMath'>>(() => ({ ...actions, pickFile, pageId: page?.id ?? actions.pageId }), [actions, pickFile, page?.id]);
  // The editor is created once per live page, so it reads the latest callbacks through refs.
  const latest = useRef({ actions: allActions, editMath });
  latest.current = { actions: allActions, editMath };
  const shareRef = useRef(onShare);
  shareRef.current = onShare;
  const overrides = useMemo(
    () => editorBlocks({ person: person.bridge, page: pageList.bridge, emoji: emoji.bridge }),
    [person.bridge, pageList.bridge, emoji.bridge],
  );

  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: live.canEdit,
      extensions: [
        ...wikiExtensions({
          editable: live.canEdit,
          onEditMath: (k, l, p) => latest.current.editMath(k, l, p),
          overrides,
        }),
        Placeholder.configure({
          placeholder: ({ editor: e, node }) => {
            if (!live.canEdit) return e.isEmpty ? 'This page is empty.' : '';
            if (node.type.name === 'heading') return `Heading ${node.attrs.level}`;
            return e.isEmpty ? 'Write something, or press “/” for blocks…' : 'Press “/” to insert blocks';
          },
          showOnlyCurrent: true,
          includeChildren: true,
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
        // A picture pasted from the clipboard is uploaded to the page and shown as an image block.
        handlePaste: (view, event) => {
          const file = Array.from(event.clipboardData?.files ?? []).find((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type));
          const pageId = latest.current.actions.pageId;
          if (!file || !pageId || !view.editable) return false;
          event.preventDefault();
          if (file.size > MAX_FILE_BYTES) {
            toast.error('That picture is larger than 10 MB.');
            return true;
          }
          void addFile('wiki_page', pageId, file)
            .then((saved) => {
              const ed = editorRef.current;
              if (ed) insertBlocks(ed, [{ type: 'mediaBlock', attrs: { kind: 'image', fileId: saved.id, name: file.name || 'Pasted picture', size: file.size, mime: file.type } }]);
            })
            .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'The picture did not upload.'));
          return true;
        },
      },
    },
    [live],
  );
  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

  useEffect(() => {
    if (!editor) return;
    live.getContent = () => ({ json: editor.getJSON(), text: editor.getText({ blockSeparator: '\n' }) });
    onReady?.(editor);
  }, [editor, live, onReady]);

  // What block views need from the page, kept current.
  useEffect(() => {
    if (!editor) return;
    const s = editor.storage.wikiPage;
    if (!s) return;
    s.pageId = page?.id ?? '';
    s.pageTitle = page?.title ?? '';
    s.path = page?.path ?? [];
    s.me = { membershipId: me.membershipId ?? '', name: me.name };
    s.canEdit = live.canEdit;
    s.actions = { ...allActions, editMath };
  }, [editor, page, me.membershipId, me.name, live.canEdit, allActions, editMath]);

  // A link to a block ("#block-…") scrolls to it once the page has drawn, and flashes it.
  useEffect(() => {
    if (!editor) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id.startsWith('block-')) return;
    const t = setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('wiki-flash');
      setTimeout(() => el.classList.remove('wiki-flash'), 2000);
    }, 400);
    return () => clearTimeout(t);
  }, [editor]);

  // Someone newly mentioned who can't open the page: offer to share it with them.
  useEffect(() => {
    if (!editor || !live.canEdit || !page?.id) return;
    let known = mentionedIds(editor);
    const onUpdate = ({ transaction }: { transaction: { docChanged: boolean; getMeta: (k: string) => unknown } }) => {
      if (!transaction.docChanged) return;
      const now = mentionedIds(editor);
      const added = [...now].filter((id) => !known.has(id));
      known = now;
      if (added.length === 0) return;
      const q = new URLSearchParams();
      added.forEach((id) => q.append('membership', id));
      void fetch(apiUrl(`/api/v1/wiki/pages/${encodeURIComponent(page.id)}/access-check?${q}`), { credentials: 'same-origin' })
        .then((r) => (r.ok ? (r.json() as Promise<{ membershipId: string; canOpen: boolean }[]>) : []))
        .then((rows) => {
          const blocked = rows.filter((r) => !r.canOpen);
          if (blocked.length === 0) return;
          toast.message(blocked.length === 1 ? 'The person you mentioned can’t open this page.' : 'Some people you mentioned can’t open this page.', {
            description: 'They won’t be told until they can.',
            action: shareRef.current ? { label: 'Share', onClick: () => shareRef.current?.() } : undefined,
          });
        })
        .catch(() => undefined);
    };
    editor.on('update', onUpdate);
    return () => {
      editor.off('update', onUpdate);
    };
  }, [editor, live.canEdit, page?.id]);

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
    <div className="relative">
      <EditorContent editor={editor} />
      {editor && live.canEdit && <BlockGutter editor={editor} actions={{ ...allActions, editMath }} pageId={page?.id ?? ''} />}
      {editor && live.canEdit && <TableBar editor={editor} />}
      {editor && (live.canEdit || canComment) && (
        <BubbleToolbar
          editor={editor}
          canEdit={live.canEdit}
          canComment={canComment}
          onAi={onAi}
          onSuggest={canComment ? onSuggest : undefined}
          actions={{ ...allActions, editMath }}
        />
      )}
      {live.canEdit && <SlashMenu props={slash} keyHandler={slashKeys} />}
      {live.canEdit && <InlineSuggestList props={person.props} keyHandler={person.keys} label="People" />}
      {live.canEdit && <InlineSuggestList props={pageList.props} keyHandler={pageList.keys} label="Pages" />}
      {live.canEdit && <InlineSuggestList props={emoji.props} keyHandler={emoji.keys} label="Emoji" />}
      <input
        ref={fileInput}
        type="file"
        hidden
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          filePick.current?.(e.target.files?.[0] ?? null);
          filePick.current = null;
        }}
      />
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
