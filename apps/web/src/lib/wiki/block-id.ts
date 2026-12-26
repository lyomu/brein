import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';

/**
 * The blocks that carry an id: links to a block ("#block-…"), the table of contents, synced blocks,
 * charts that read a table, and mentions all point at blocks by this id (ADR 0046).
 */
export const BLOCK_TYPES = [
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'details',
  'callout',
  'columns',
  'pageLink',
  'taskView',
  'blockMath',
  'horizontalRule',
  'table',
  'mediaBlock',
  'bookmark',
  'embed',
  'tableOfContents',
  'breadcrumb',
  'syncedBlock',
  'syncedRef',
  'buttonBlock',
  'dataView',
  'chart',
  'mermaid',
  'aiBlock',
];

const TYPES = new Set(BLOCK_TYPES);

export function newBlockId(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-_'[b & 63]).join('');
}

const key = new PluginKey('blockId');

/** True when every change came from someone else (they assign ids on their side). */
const remoteOnly = (trs: readonly Transaction[]) => trs.every((tr) => !tr.docChanged || tr.getMeta(ySyncPluginKey));

/**
 * Gives every block an id, and a new one to a copy (paste, duplicate, split). Only local changes
 * assign ids, so two people editing don't fight over the same block.
 */
export const BlockId = Extension.create({
  name: 'blockId',
  addGlobalAttributes() {
    return [
      {
        types: BLOCK_TYPES,
        attributes: {
          blockId: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el) => el.getAttribute('data-block-id'),
            renderHTML: (attrs) => (attrs.blockId ? { 'data-block-id': attrs.blockId, id: `block-${attrs.blockId}` } : {}),
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        appendTransaction: (trs, _old, state) => {
          if (!trs.some((tr) => tr.docChanged) || remoteOnly(trs)) return null;
          const seen = new Set<string>();
          const tr = state.tr;
          let changed = false;
          state.doc.descendants((node, pos) => {
            if (!TYPES.has(node.type.name)) return true;
            const id = node.attrs.blockId as string | null;
            if (!id || seen.has(id)) {
              const fresh = newBlockId();
              tr.setNodeAttribute(pos, 'blockId', fresh);
              seen.add(fresh);
              changed = true;
            } else seen.add(id);
            return true;
          });
          if (!changed) return null;
          return tr.setMeta('addToHistory', false);
        },
      }),
    ];
  },
});

/** The block under the given position (the innermost block with an id), or null. */
export function blockIdAt(doc: import('@tiptap/pm/model').Node, pos: number): string | null {
  const $pos = doc.resolve(Math.min(Math.max(pos, 0), doc.content.size));
  for (let d = $pos.depth; d > 0; d--) {
    const id = $pos.node(d).attrs.blockId as string | undefined;
    if (id) return id;
  }
  return null;
}
