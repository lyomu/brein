import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import * as Y from 'yjs';

import { ReactionBar } from '@/components/wiki/reactions';
import { SuggestionList } from '@/components/wiki/suggestions';
import { wikiExtensions } from '@/lib/wiki/extensions';
import { LivePage, type LivePageApi, type PendingStore } from '@/lib/wiki/live-page';
import { applySuggestion, type Suggestion } from '@/lib/wiki/social';

import { axeViolations } from '../../../packages/design-system/test/axe';

const calls = vi.hoisted(() => {
  const state = { sent: [] as { method: string; url: string; body: unknown }[] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.includes('/auth/csrf')) state.sent.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return state;
});

describe('offline editing', () => {
  function memoryStore(): PendingStore & { value: string | null } {
    const s = {
      value: null as string | null,
      load: async () => s.value,
      save: async (u: string | null) => {
        s.value = u;
      },
    };
    return s;
  }
  const text = (p: LivePage) => p.doc.getText('t').toString();
  const down: LivePageApi = {
    load: async () => ({ state: null, stateSeq: 0, updates: [] }),
    append: async () => {
      throw new Error('offline');
    },
    since: async () => [],
    snapshot: async () => {},
    token: async () => ({ token: 't', topic: 'p' }),
  };

  it('keeps unsent edits on the device and sends them after a reload', async () => {
    const store = memoryStore();
    const first = new LivePage({ state: null, stateSeq: 0, updates: [] }, down, true, { flushMs: 0, store });
    first.doc.getText('t').insert(0, 'written offline');
    await new Promise((r) => setTimeout(r, 20));
    expect(store.value).not.toBeNull();
    first.destroy();

    const sent: string[] = [];
    const up: LivePageApi = { ...down, append: async (data) => (sent.push(data), sent.length) };
    const second = new LivePage({ state: null, stateSeq: 0, updates: [] }, up, true, { flushMs: 0, store });
    expect(await second.restorePending()).toBe(true);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(text(second)).toBe('written offline');
    await waitFor(() => expect(store.value).toBeNull());
  });

  it('does not resend stored edits to a page the person can no longer edit', async () => {
    const store = memoryStore();
    const a = new LivePage({ state: null, stateSeq: 0, updates: [] }, down, true, { flushMs: 0, store });
    a.doc.getText('t').insert(0, 'draft');
    await new Promise((r) => setTimeout(r, 20));
    a.destroy();
    const sent: string[] = [];
    const locked = new LivePage({ state: null, stateSeq: 0, updates: [] }, { ...down, append: async (d) => (sent.push(d), 1) }, false, { flushMs: 0, store });
    expect(await locked.restorePending()).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(0);
    expect(text(locked)).toBe('');
    expect(store.value).not.toBeNull(); // kept, not thrown away
    expect(Y.encodeStateAsUpdate(locked.doc).length).toBeGreaterThan(0);
  });
});

describe('reactions', () => {
  beforeEach(() => {
    calls.sent.length = 0;
  });

  it('shows counts, toggles the person\'s own reaction and is accessible', async () => {
    const onChanged = vi.fn();
    const { container } = render(
      <ReactionBar pageId="p-1" canReact onChanged={onChanged} reactions={[{ commentId: null, emoji: '👍', count: 2, mine: true }, { commentId: 'c-1', emoji: '🎉', count: 1, mine: false }]} />,
    );
    const chip = screen.getByRole('button', { name: 'Thumbs up, 2 reactions, you reacted' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /Celebrate/ })).not.toBeInTheDocument(); // that one is on a comment
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(chip);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls.sent.find((c) => c.method === 'DELETE')?.body).toEqual({ emoji: '👍', commentId: null });
  });

  it('shows counts but no controls to a person who cannot react', () => {
    render(<ReactionBar pageId="p-1" canReact={false} onChanged={() => {}} reactions={[{ commentId: null, emoji: '❤️', count: 3, mine: false }]} />);
    expect(screen.getByRole('button', { name: 'Heart, 3 reactions' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add a reaction' })).not.toBeInTheDocument();
  });
});

describe('suggested edits', () => {
  const editorWith = (content: string) =>
    new Editor({ extensions: wikiExtensions(), content, contentType: 'markdown' });

  it('applies a suggestion through the editor and refuses when the text has moved', () => {
    const editor = editorWith('Please recieve the parcel.\n\nSecond paragraph.');
    expect(applySuggestion(editor, 'recieve', 'receive')).toBe(true);
    expect(editor.getText()).toContain('Please receive the parcel.');
    expect(applySuggestion(editor, 'recieve', 'receive')).toBe(false); // already changed
    expect(applySuggestion(editor, 'Second ', '')).toBe(true); // empty proposal deletes
    expect(editor.getText()).toContain('paragraph.');
    editor.destroy();
  });

  const suggestion: Suggestion = {
    id: 's-1', authorId: 'm-2', authorName: 'Kofi Mensah', original: 'recieve', proposed: 'receive', note: 'typo', status: 'open', decidedBy: null, createdAt: new Date().toISOString(),
  };

  it('lets an editor accept, but only marks it accepted when the change was applied', async () => {
    const onAccept = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const onChanged = vi.fn();
    const { container } = render(<SuggestionList suggestions={[suggestion]} canDecide meId="m-1" onAccept={onAccept} onChanged={onChanged} />);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(calls.sent.filter((c) => c.url.includes('/decide'))).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls.sent.find((c) => c.url.includes('/decide'))?.body).toEqual({ accept: true });
  });

  it('shows no decide buttons to someone who cannot edit', () => {
    render(<SuggestionList suggestions={[suggestion]} canDecide={false} meId="m-9" onAccept={() => true} onChanged={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    expect(screen.getByText('receive')).toBeInTheDocument();
  });
});
