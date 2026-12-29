import { Extension, type Editor } from '@tiptap/core';

import type { EditorActions } from '../slash-menu';
import { apiUrl } from '@/lib/company';

/** What block views need from the page around them. The page editor keeps it current. */
export type WikiPageStorage = {
  pageId: string;
  pageTitle: string;
  path: { id: string; title: string }[];
  me: { membershipId: string; name: string };
  canEdit: boolean;
  actions: EditorActions | null;
};

declare module '@tiptap/core' {
  interface Storage {
    wikiPage: WikiPageStorage;
  }
}

export const WikiPageContext = Extension.create<Record<string, never>, WikiPageStorage>({
  name: 'wikiPage',
  addStorage: () => ({ pageId: '', pageTitle: '', path: [], me: { membershipId: '', name: '' }, canEdit: false, actions: null }),
});

export const pageOf = (editor: Editor): WikiPageStorage =>
  (editor.storage as { wikiPage?: WikiPageStorage }).wikiPage ?? { pageId: '', pageTitle: '', path: [], me: { membershipId: '', name: '' }, canEdit: false, actions: null };

/** Reads JSON from the API as the signed-in person; null when refused or offline. */
export async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(apiUrl(url), { credentials: 'same-origin' });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
