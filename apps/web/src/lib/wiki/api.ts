import { client, unwrap } from '../api';
import type { LivePageApi, PageState } from './live-page';

/** The live page's API calls for one page, through the generated client. */
export function livePageApi(pageId: string): LivePageApi {
  const path = { params: { path: { id: pageId } } };
  return {
    async load(): Promise<PageState> {
      const page = await unwrap(client.GET('/api/v1/wiki/pages/{id}', path));
      return { state: page.state, stateSeq: page.stateSeq, updates: page.updates };
    },
    async append(update) {
      return (await unwrap(client.POST('/api/v1/wiki/pages/{id}/updates', { ...path, body: { update } }))).seq;
    },
    async since(after) {
      return unwrap(client.GET('/api/v1/wiki/pages/{id}/updates', { params: { path: { id: pageId }, query: { after } } }));
    },
    async snapshot(state, upToSeq, content, text) {
      await unwrap(client.POST('/api/v1/wiki/pages/{id}/snapshot', { ...path, body: { state, upToSeq, content, text } }));
    },
    async token() {
      return unwrap(client.POST('/api/v1/wiki/pages/{id}/realtime', path));
    },
  };
}

/** Levels of access, lowest first, as people see them. */
export const ACCESS_LEVELS = [
  { value: 'viewer', label: 'Can view' },
  { value: 'commenter', label: 'Can comment' },
  { value: 'editor', label: 'Can edit' },
  { value: 'owner', label: 'Full access' },
] as const;

const RANK = { viewer: 0, commenter: 1, editor: 2, owner: 3 } as const;

export function atLeast(level: keyof typeof RANK | undefined, needed: keyof typeof RANK) {
  return level !== undefined && RANK[level] >= RANK[needed];
}

export function pageTitle(title: string | undefined | null) {
  return title?.trim() ? title : 'Untitled';
}
