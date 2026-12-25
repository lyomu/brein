import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ChatPage } from '@/components/chat/chat-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    const isJson = typeof init?.body === 'string';
    state.calls.push({ method, url, body: isJson ? JSON.parse(String(init!.body)) : null });
    if (url.endsWith('/chat/channels') && method === 'GET') {
      return json([
        { id: 'c1', kind: 'channel', name: 'general', topic: 'Everything', isPrivate: false, announcement: false, archived: false, joined: true, admin: true, muted: false, unread: 2, lastMessageAt: '2026-03-01T10:00:00Z', canPost: true, members: [] },
        { id: 'c2', kind: 'dm', name: 'Kofi Mensah', topic: '', isPrivate: true, announcement: false, archived: false, joined: true, admin: false, muted: false, unread: 0, lastMessageAt: null, canPost: true, members: [] },
      ]);
    }
    if (url.endsWith('/channels/c1/messages') && method === 'GET') {
      return json([{ id: 'm1', channelId: 'c1', authorId: 'm-9', authorName: 'Kofi Mensah', parentId: null, body: 'Standup moved to ten', deleted: false, editedAt: null, createdAt: '2026-03-01T10:00:00Z', replyCount: 1, lastReplyAt: null, reactions: [{ emoji: '👍', count: 1, mine: false, names: ['Amara Okafor'] }], files: [{ id: 'f1', name: 'agenda.pdf', contentType: 'application/pdf', size: 2048 }], canEdit: false, canDelete: true }]);
    }
    if (url.endsWith('/chat/channels/c1')) return json({ id: 'c1', kind: 'channel', name: 'general', members: [{ id: 'm-1', name: 'Amara Okafor' }] });
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm-1', name: 'Amara Okafor', kind: 'member', status: 'active' }, { membershipId: 'm-2', name: 'Priya Raman', kind: 'member', status: 'active' }]);
    if (url.endsWith('/messages/m1/thread')) return json([]);
    if (url.includes('/chat/search')) return json([{ messageId: 'm1', channelId: 'c1', channelName: 'general', kind: 'channel', authorName: 'Kofi Mensah', snippet: 'Standup <b>moved</b>', createdAt: '2026-03-01T10:00:00Z', parentId: null }]);
    if (url.endsWith('/channels/c1/messages') && method === 'POST') return json({ id: 'm2' }, 201);
    if (url.includes('/reaction')) return json({});
    if (url.includes('/read')) return new Response(null, { status: 204 });
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/communication/channels', useRouter: () => ({ push: () => undefined }) }));

describe('chat', () => {
  // newer browsers return a Promise from scrollIntoView; an effect that returns it breaks opening a channel
  const scroll = Element.prototype.scrollIntoView;
  beforeAll(() => {
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as typeof scroll;
  });
  afterAll(() => {
    Element.prototype.scrollIntoView = scroll;
  });

  it('lists channels with unread counts, shows a conversation, reacts and sends', async () => {
    const { container } = render(<ChatPage mode="channels" />);
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    expect(await screen.findByText('Standup moved to ten')).toBeInTheDocument();
    expect(screen.getByText('agenda.pdf')).toBeInTheDocument();
    expect(screen.queryByText('Kofi Mensah', { selector: 'button *' })).toBeNull(); // direct messages are not under Channels

    await userEvent.click(screen.getByRole('button', { name: /^👍 1/ }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/messages/m1/reaction') && JSON.stringify(c.body).includes('"on":true'))).toBe(true));

    await userEvent.type(screen.getByLabelText('Message'), 'On my way');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/channels/c1/messages') && JSON.stringify(c.body).includes('On my way'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('searches messages and opens a thread', async () => {
    render(<ChatPage mode="channels" />);
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    await screen.findByText('Standup moved to ten');
    await userEvent.click(screen.getByRole('button', { name: '1 reply' }));
    expect(await screen.findByRole('complementary', { name: 'Thread' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search messages'), 'standup{enter}');
    expect(await screen.findByText(/Kofi Mensah: Standup moved/)).toBeInTheDocument();
  });

  it('lists direct messages separately', async () => {
    const { container } = render(<ChatPage mode="dms" />);
    expect(await screen.findByRole('button', { name: /Kofi Mensah/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /general/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds people to a channel', async () => {
    render(<ChatPage mode="channels" />);
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    await userEvent.click(await screen.findByRole('button', { name: /People$/ }));
    expect(await screen.findByRole('checkbox', { name: 'Priya Raman' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Amara Okafor' })).toBeNull(); // already here
    expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Priya Raman' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/channels/c1/members'))?.body).toEqual({ memberIds: ['m-2'] }));
  });
});
