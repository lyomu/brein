import { Editor, type JSONContent } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';

import { client, unwrap } from '../api';
import { atLeast, livePageApi } from './api';
import { wikiExtensions } from './extensions';
import { LivePage } from './live-page';

/**
 * Adds blocks to the end of another page through its live document, the way typing there would (so
 * people editing it see them arrive and the server checks the edit right). Throws when the page can't
 * be edited.
 */
export async function appendToPage(pageId: string, blocks: JSONContent[]): Promise<void> {
  const page = await unwrap(client.GET('/api/v1/wiki/pages/{id}', { params: { path: { id: pageId } } }));
  if (!atLeast(page.access, 'editor') || page.archived || page.locked) throw new Error('You can’t edit that page.');
  const live = new LivePage({ state: page.state, stateSeq: page.stateSeq, updates: page.updates }, livePageApi(pageId), true, { snapshotIdleMs: 0 });
  const editor = new Editor({ element: document.createElement('div'), extensions: [...wikiExtensions(), Collaboration.configure({ document: live.doc })] });
  try {
    editor.commands.insertContentAt(editor.state.doc.content.size, blocks);
    live.getContent = () => ({ json: editor.getJSON(), text: editor.getText({ blockSeparator: '\n' }) });
    await live.flush();
    await live.saveSnapshot();
  } finally {
    live.getContent = undefined;
    editor.destroy();
    live.destroy();
  }
}
