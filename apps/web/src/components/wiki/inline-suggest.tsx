'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionKeyDownProps, type SuggestionOptions, type SuggestionProps } from '@tiptap/suggestion';
import { cn } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { pageTitle } from '@/lib/wiki/api';
import { apiUrl } from '@/lib/company';

/** One thing a suggestion list can offer: a person, a page or an emoji. */
export type InlineOption = { id: string; label: string; detail?: string; emoji?: string; photoFileId?: string | null; kind: 'person' | 'page' | 'emoji' };

export type InlineBridge = {
  start: (props: SuggestionProps<InlineOption, InlineOption>) => void;
  update: (props: SuggestionProps<InlineOption, InlineOption>) => void;
  exit: () => void;
  key: (event: KeyboardEvent) => boolean;
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(apiUrl(url), { credentials: 'same-origin' });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** People whose name, title or skills match, from the directory. */
export async function findPeople(query: string): Promise<InlineOption[]> {
  type Card = { membershipId: string; name: string; jobTitle?: string | null; photoFileId?: string | null };
  const rows = await getJson<Card[]>(`/api/v1/people?q=${encodeURIComponent(query)}`);
  return (rows ?? []).slice(0, 8).map((p) => ({ id: p.membershipId, label: p.name, detail: p.jobTitle ?? undefined, photoFileId: p.photoFileId, kind: 'person' }));
}

let pagesCache: { at: number; rows: { id: string; title: string }[] } | null = null;

/** Pages whose title matches (the list is fetched once a minute at most). */
export async function findPages(query: string): Promise<InlineOption[]> {
  if (!pagesCache || Date.now() - pagesCache.at > 60_000) {
    const rows = await getJson<{ id: string; title: string }[]>('/api/v1/wiki/pages');
    pagesCache = { at: Date.now(), rows: rows ?? [] };
  }
  const q = query.trim().toLowerCase();
  return pagesCache.rows
    .filter((p) => !q || pageTitle(p.title).toLowerCase().includes(q))
    .slice(0, 8)
    .map((p) => ({ id: p.id, label: pageTitle(p.title), kind: 'page' }));
}

const render = (bridge: InlineBridge): SuggestionOptions<InlineOption, InlineOption>['render'] => () => ({
  onStart: bridge.start,
  onUpdate: bridge.update,
  onExit: bridge.exit,
  onKeyDown: ({ event }: SuggestionKeyDownProps) => bridge.key(event),
});

/** The "@" list for the people mention node: the editor passes this as the mention's suggestion. */
export function personSuggestion(bridge: InlineBridge): Omit<SuggestionOptions<InlineOption, InlineOption>, 'editor'> {
  return {
    char: '@',
    pluginKey: new PluginKey('mentionPerson'),
    items: ({ query }) => findPeople(query),
    command: ({ editor, range, props }) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [{ type: 'mention', attrs: { id: props.id, label: props.label } }, { type: 'text', text: ' ' }])
        .run();
    },
    render: render(bridge),
  };
}

/** The ":" list for emoji. */
export function emojiSuggestion(bridge: InlineBridge, all: () => { name: string; emoji?: string; shortcodes: string[]; tags: string[] }[]) {
  return {
    char: ':',
    pluginKey: new PluginKey('emojiPick'),
    allowSpaces: false,
    items: ({ query }: { query: string }): InlineOption[] => {
      const q = query.toLowerCase();
      if (q.length < 1) return [];
      return all()
        .filter((e) => e.emoji && (e.shortcodes.some((s) => s.startsWith(q)) || e.tags.some((t) => t.startsWith(q))))
        .slice(0, 8)
        .map((e) => ({ id: e.shortcodes[0] ?? e.name, label: `:${e.shortcodes[0] ?? e.name}:`, emoji: e.emoji, kind: 'emoji' as const }));
    },
    command: ({ editor, range, props }: { editor: Editor; range: Range; props: InlineOption }) => {
      editor.chain().focus().deleteRange(range).setEmoji(props.id).run();
    },
    render: render(bridge),
  };
}

/** "[[" opens a list of pages; picking one puts a link to it in the line. */
export const PageMentionSuggest = Extension.create<{ bridge: InlineBridge }>({
  name: 'pageMentionSuggest',
  addProseMirrorPlugins() {
    const { bridge } = this.options;
    return [
      Suggestion<InlineOption, InlineOption>({
        editor: this.editor,
        pluginKey: new PluginKey('pageMentionSuggest'),
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null,
        items: ({ query }) => findPages(query),
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [{ type: 'pageMention', attrs: { pageId: props.id, title: props.label } }, { type: 'text', text: ' ' }])
            .run();
        },
        render: render(bridge),
      }),
    ];
  },
});

/** The list beside the cursor, shared by the three triggers. Focus stays in the page. */
export function InlineSuggestList({
  props,
  keyHandler,
  label,
}: {
  props: SuggestionProps<InlineOption, InlineOption> | null;
  keyHandler: React.MutableRefObject<(event: KeyboardEvent) => boolean>;
  label: string;
}) {
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const items = props?.items ?? [];
  const key = items.map((i) => i.id).join();
  useEffect(() => setIndex(0), [key]);
  useLayoutEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, key]);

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
      props.command(items[Math.min(index, items.length - 1)]!);
      return true;
    }
    return false;
  };

  if (!props || typeof document === 'undefined') return null;
  const rect = props.clientRect?.();
  if (!rect) return null;
  const empty = items.length === 0;
  if (empty && props.query.length === 0) return null;
  return createPortal(
    <div
      style={{ left: Math.max(8, Math.min(rect.left, window.innerWidth - 280)), top: rect.bottom + 6 }}
      className="fixed z-50 w-64 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay"
    >
      {empty ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">No matches</p>
      ) : (
        <ul ref={listRef} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto p-1">
          {items.map((item, i) => (
            <li key={item.id} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={i === index}
                onMouseEnter={() => setIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => props.command(item)}
                className={cn('flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground', i === index && 'bg-secondary')}
              >
                {item.kind === 'person' && <PersonAvatar membershipId={item.id} name={item.label} photoFileId={item.photoFileId ?? null} size="sm" presence={false} />}
                {item.kind === 'page' && <span aria-hidden>📄</span>}
                {item.kind === 'emoji' && <span aria-hidden className="text-base">{item.emoji}</span>}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.detail && <span className="truncate text-xs text-muted-foreground">{item.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>,
    document.body,
  );
}
