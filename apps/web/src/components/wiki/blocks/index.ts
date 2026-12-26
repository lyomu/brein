import type { AnyExtension } from '@tiptap/core';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import type { ReactNode } from 'react';

import { PersonMention, WikiEmoji } from '@/lib/wiki/extensions';
import { AiBlock, Bookmark, Breadcrumb, ButtonBlock, Chart, DataView, DateChip, Embed, MediaBlock, Mermaid, SyncedBlock, SyncedRef, TableOfContents } from '@/lib/wiki/nodes';

import { emojiSuggestion, PageMentionSuggest, personSuggestion, type InlineBridge } from '../inline-suggest';
import { WikiPageContext } from './context';
import { ChartView, DataViewView } from './data-views';
import { BookmarkView, EmbedView, MediaView } from './media-views';
import {
  AiBlockView,
  BreadcrumbView,
  ButtonView,
  DateChipView,
  MermaidView,
  SyncedBlockView,
  SyncedRefView,
  TableOfContentsView,
} from './structure-views';

/**
 * The live editor's versions of the page nodes: the same schema as lib/wiki/nodes.ts, with interactive
 * views, and the "@", "[[" and ":" lists. Passed to wikiExtensions as overrides.
 */
export function editorBlocks(bridges: { person: InlineBridge; page: InlineBridge; emoji: InlineBridge }): AnyExtension[] {
  // the views take ReactNodeViewProps without a generic; the renderer's parameter is typed with `unknown` options
  const view = <T extends { extend: (c: object) => AnyExtension }>(node: T, component: (props: ReactNodeViewProps) => ReactNode) =>
    node.extend({ addNodeView: () => ReactNodeViewRenderer(component as Parameters<typeof ReactNodeViewRenderer>[0]) });
  return [
    WikiPageContext,
    view(MediaBlock, MediaView),
    view(Bookmark, BookmarkView),
    view(Embed, EmbedView),
    view(TableOfContents, TableOfContentsView),
    view(Breadcrumb, BreadcrumbView),
    view(SyncedBlock, SyncedBlockView),
    view(SyncedRef, SyncedRefView),
    view(ButtonBlock, ButtonView),
    view(Mermaid, MermaidView),
    view(DataView, DataViewView),
    view(Chart, ChartView),
    view(AiBlock, AiBlockView),
    view(DateChip, DateChipView),
    PersonMention.configure({ suggestions: [personSuggestion(bridges.person) as NonNullable<Parameters<typeof PersonMention.configure>[0]>['suggestions'] extends (infer S)[] | undefined ? S : never] }),
    WikiEmoji.extend({
      addOptions() {
        const parent = this.parent?.();
        return { ...parent!, suggestion: { ...parent!.suggestion, ...emojiSuggestion(bridges.emoji, () => parent!.emojis) } };
      },
    }),
    PageMentionSuggest.configure({ bridge: bridges.page }),
  ];
}
