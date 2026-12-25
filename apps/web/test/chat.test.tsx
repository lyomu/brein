import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TooltipProvider } from '@company-brain/design-system';

import { ChatPage, type ChatMode } from '@/components/chat/chat-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const PRIYA = '22222222-2222-4222-8222-222222222222';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    const isJson = typeof init?.body === 'string';
    state.calls.push({ method, url, body: isJson ? JSON.parse(String(init!.body)) : null });
    const kofi = '11111111-1111-4111-8111-111111111111';
    const priya = '22222222-2222-4222-8222-222222222222';
    const msg = {
      id: 'm1', channelId: 'c1', authorId: kofi, authorName: 'Kofi Mensah', parentId: null, body: 'Standup moved to *ten*', deleted: false, editedAt: null,
      createdAt: '2026-03-01T10:00:00Z', replyCount: 1, lastReplyAt: '2026-03-01T10:05:00Z',
      reactions: [{ emoji: '👍', count: 1, mine: false, names: ['Amara Okafor'] }], files: [{ id: 'f1', name: 'agenda.pdf', contentType: 'application/pdf', size: 2048 }],
      canEdit: false, canDelete: true, pinned: false, saved: false, mentions: [], replyPeople: [{ id: kofi, name: 'Kofi Mensah' }],
      previews: [{ id: 'p1', url: 'https://plan.example/q3', title: 'Q3 plan', description: 'The plan for the quarter', siteName: 'Plan', hasImage: false }],
    };
    if (url.endsWith('/chat/channels') && method === 'GET') {
      return json([
        { id: 'c1', kind: 'channel', name: 'general', topic: 'Everything', isPrivate: false, announcement: false, archived: false, joined: true, admin: true, muted: false, unread: 2, lastMessageAt: '2026-03-01T10:00:00Z', canPost: true, members: [], lastReadAt: '2026-03-01T09:00:00Z' },
        { id: 'c3', kind: 'channel', name: 'random', topic: 'Anything', isPrivate: false, announcement: false, archived: false, joined: false, admin: false, muted: false, unread: 0, lastMessageAt: null, canPost: true, members: [] },
        { id: 'c2', kind: 'dm', name: 'Kofi Mensah', topic: '', isPrivate: true, announcement: false, archived: false, joined: true, admin: false, muted: false, unread: 1, lastMessageAt: null, canPost: true, members: [{ id: 'm-1', name: 'Amara Okafor' }, { id: kofi, name: 'Kofi Mensah' }] },
      ]);
    }
    if (url.includes('/channels/c1/messages') && method === 'GET') return json([msg]);
    if (url.endsWith('/chat/channels/c1')) return json({ id: 'c1', kind: 'channel', name: 'general', members: [{ id: 'm-1', name: 'Amara Okafor' }, { id: kofi, name: 'Kofi Mensah' }, { id: priya, name: 'Priya Raman' }] });
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm-1', name: 'Amara Okafor', kind: 'member', status: 'active' }, { membershipId: priya, name: 'Priya Raman', kind: 'member', status: 'active' }, { membershipId: 'm-9', name: 'Tomas Berg', kind: 'member', status: 'active' }]);
    if (url.endsWith('/messages/m1/thread')) return json([msg, { ...msg, id: 'r1', parentId: 'm1', body: 'Works for me', replyCount: 0, reactions: [], files: [], previews: [], authorName: 'Priya Raman', authorId: priya }]);
    if (url.endsWith('/messages/m1/saved')) return json({ ...msg, saved: true });
    if (url.endsWith('/messages/m1/pin')) return json({ ...msg, pinned: true });
    if (url.includes('/chat/search')) return json([{ messageId: 'm1', channelId: 'c1', channelName: 'general', kind: 'channel', authorName: 'Kofi Mensah', snippet: 'Standup <b>moved</b>', createdAt: '2026-03-01T10:00:00Z', parentId: null }]);
    if (url.endsWith('/chat/saved')) return json([{ message: { ...msg, saved: true, body: 'Remember the *budget*' }, channelName: 'general', kind: 'channel', savedAt: '2026-03-02T10:00:00Z' }]);
    if (url.endsWith('/channels/c1/messages') && method === 'POST') return json({ ...msg, id: 'm2', authorId: 'm-1', authorName: 'Amara Okafor', body: 'sent', replyCount: 0, reactions: [], files: [], previews: [], createdAt: '2026-03-01T10:10:00Z' }, 201);
    if (url.includes('/reaction')) return json({ ...msg, reactions: [{ emoji: '👍', count: 2, mine: true, names: ['Amara Okafor', 'Kofi Mensah'] }] });
    if (url.includes('/read')) return new Response(null, { status: 204 });
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => '/communication/channels', useRouter: () => ({ push: () => undefined }) }));

const mount = (mode: ChatMode) => render(<TooltipProvider><ChatPage mode={mode} /></TooltipProvider>);
const sent = (pred: (c: { method: string; url: string; body: unknown }) => boolean) => state.calls.some(pred);

describe('chat', () => {
  // newer browsers return a Promise from scrollIntoView; an effect that returns it breaks opening a channel
  const scroll = Element.prototype.scrollIntoView;
  beforeAll(() => {
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as typeof scroll;
  });
  afterAll(() => {
    Element.prototype.scrollIntoView = scroll;
  });
  beforeEach(() => {
    state.calls.length = 0;
    localStorage.clear();
  });

  it('shows channels and people in one sidebar, opens a conversation with its formatting, files, preview and reactions, and sends', async () => {
    const { container } = mount('channels');
    const nav = await screen.findByRole('navigation', { name: 'Conversations' });
    await within(nav).findByRole('button', { name: /general/ });
    expect(within(nav).queryByRole('button', { name: /random/ })).toBeNull(); // not joined: found by browsing
    expect(within(nav).getByRole('button', { name: /Kofi Mensah/ })).toHaveTextContent('1');

    await userEvent.click(within(nav).getByRole('button', { name: /general/ }));
    expect(await screen.findByText('ten', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('agenda.pdf')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Q3 plan' })).toHaveAttribute('href', 'https://plan.example/q3');
    expect(within(screen.getByRole('list', { name: 'Messages' })).getByText('messages', { exact: false, selector: '.sr-only' })).toBeInTheDocument(); // Kofi wrote after Amara last read

    await userEvent.click(screen.getByRole('button', { name: /^👍 1/ }));
    await waitFor(() => expect(sent((c) => c.url.endsWith('/messages/m1/reaction') && JSON.stringify(c.body).includes('"on":true'))).toBe(true));
    expect(await screen.findByRole('button', { name: /^👍 2/ })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Message'), 'On my way{Enter}');
    await waitFor(() => expect(sent((c) => c.method === 'POST' && c.url.endsWith('/channels/c1/messages') && JSON.stringify(c.body).includes('On my way'))).toBe(true));
    expect(await screen.findByText('sent')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('mentions someone from the suggestions, stored as their id', async () => {
    mount('channels');
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    await screen.findByText('agenda.pdf');
    const box = screen.getByLabelText('Message');
    await userEvent.type(box, 'Thanks @pri');
    const option = await screen.findByRole('option', { name: /Priya Raman/ });
    expect(option).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');
    expect(box).toHaveValue('Thanks @Priya Raman ');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      const post = state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/channels/c1/messages'));
      expect(post?.body).toMatchObject({ body: `Thanks <@${PRIYA}>`, mentionIds: [PRIYA] });
    });
  });

  it('saves and pins from the message actions, and formats from the toolbar', async () => {
    mount('channels');
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    await screen.findByText('agenda.pdf');
    await userEvent.click(screen.getByRole('button', { name: 'Save for later' }));
    await waitFor(() => expect(sent((c) => c.method === 'PUT' && c.url.endsWith('/messages/m1/saved'))).toBe(true));
    expect(await screen.findByText('Saved for later')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Pin to conversation/ }));
    await waitFor(() => expect(sent((c) => c.method === 'PUT' && c.url.endsWith('/messages/m1/pin') && JSON.stringify(c.body) === '{"on":true}')).toBe(true));

    const box = screen.getByLabelText('Message');
    await userEvent.type(box, 'plan');
    (box as HTMLTextAreaElement).setSelectionRange(0, 4);
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(box).toHaveValue('*plan*');
  });

  it('opens a thread with its replies, and finds messages by search', async () => {
    mount('channels');
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    await screen.findByText('agenda.pdf');
    await userEvent.click(screen.getByRole('button', { name: /1 reply/ }));
    const pane = await screen.findByRole('complementary', { name: 'Thread' });
    expect(await within(pane).findByText('Works for me')).toBeInTheDocument();
    expect(within(pane).getByRole('textbox', { name: 'Reply' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search messages'), 'standup{Enter}');
    const results = await screen.findByRole('region', { name: 'Search results' });
    expect(within(results).getByText(/Standup moved/)).toBeInTheDocument();
  });

  it('browses channels to find ones not joined yet', async () => {
    mount('channels');
    const nav = await screen.findByRole('navigation', { name: 'Conversations' });
    await userEvent.click(await within(nav).findByRole('button', { name: 'Browse channels' }));
    const dialog = await screen.findByRole('dialog', { name: 'Browse channels' });
    expect(within(dialog).getByText('random')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Join' }));
    await waitFor(() => expect(sent((c) => c.method === 'POST' && c.url.endsWith('/channels/c3/join'))).toBe(true));
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('lists saved messages', async () => {
    const { container } = mount('saved');
    expect(await screen.findByRole('heading', { name: 'Saved for later' })).toBeInTheDocument();
    expect(await screen.findByText('budget', { selector: 'strong' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: "Remove Kofi Mensah's message from saved" }));
    await waitFor(() => expect(sent((c) => c.method === 'PUT' && c.url.endsWith('/messages/m1/saved') && JSON.stringify(c.body) === '{"on":false}')).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds people to a channel', async () => {
    mount('channels');
    await userEvent.click(await screen.findByRole('button', { name: /general/ }));
    await userEvent.click(await screen.findByRole('button', { name: /3 people in general/ }));
    expect(await screen.findByRole('checkbox', { name: 'Tomas Berg' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Priya Raman' })).toBeNull(); // already here
    expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tomas Berg' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/channels/c1/members'))?.body).toEqual({ memberIds: ['m-9'] }));
  });
});
