import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MailAdminPage } from '@/components/admin/mail-admin-page';
import { MailPage } from '@/components/mail/mail-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as string[], search: '' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' } }), can: () => true }));
vi.mock('@/lib/realtime', () => ({ useRealtimeEvent: () => undefined, usePresence: () => null }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(state.search) }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push(`${method} ${url}`);
    if (url.includes('/mail/attachments/a9') || url.includes('/mail/messages/x9/image')) return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    if (url.includes('/mail/mailboxes') && url.includes('/threads')) return json([{ id: 't1', mailboxId: 'b1', subject: 'Order question', participants: ['pat@customer.test'], lastMessageAt: '2031-03-03T10:00:00Z', messageCount: 1, status: 'open', assigneeId: null, unread: true, snippet: 'Where is my order?' }]);
    if (url.endsWith('/mailboxes/b1/members') && method === 'GET') return json([{ membershipId: 'm1', name: 'Amara Okafor' }]);
    if (url.endsWith('/mailboxes/b1/outbox')) return json([{ id: 'o1', to: ['pat@customer.test'], subject: 'Re: Order question', status: 'queued', route: 'smtp', attempts: 0, lastError: null, createdAt: '2031-03-03T10:00:00Z' }]);
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm1', name: 'Amara Okafor', kind: 'member', status: 'active' }, { membershipId: 'm2', name: 'Tomas Herrera', kind: 'member', status: 'active' }]);
    if (url.includes('/mail/mailboxes')) return json([{ id: 'b1', address: 'support@demo.example.com', kind: 'shared', ownerId: null, displayName: 'Support', imapHost: 'imap.test', health: 'ok', healthDetail: '', lastSync: null, memberCount: 2, canManage: true }]);
    if (url.includes('/mail/threads/t1/presence')) return json([{ membershipId: 'm2', name: 'Tomas Herrera', mode: 'replying' }]);
    if (url.includes('/mail/threads/t1/notes') || url.includes('/mail/threads/t1/links')) return json([]);
    if (url.includes('/mail/threads/t1')) return json({ thread: { id: 't1', mailboxId: 'b1', subject: 'Order question', participants: ['pat@customer.test'], lastMessageAt: '2031-03-03T10:00:00Z', messageCount: 1, status: 'open', assigneeId: null, unread: true, snippet: '' }, messages: [{ id: 'x1', fromAddr: 'pat@customer.test', fromName: 'Pat Doe', to: ['support@demo.example.com'], cc: [], subject: 'Order question', sentAt: '2031-03-03T10:00:00Z', body: 'Where is my order?', hasHtml: false, html: null, flags: [], direction: 'in', attachments: [{ id: 'a1', fileName: 'notes.txt', contentType: 'text/plain', sizeBytes: 5, scanStatus: 'clean', contentId: null }, { id: 'a2', fileName: 'bad.exe', contentType: 'application/octet-stream', sizeBytes: 5, scanStatus: 'infected', contentId: null }] }] });
    if (url.includes('/mail/domains')) return json([{ id: 'd1', domain: 'demo.example.com', status: 'pending', lastChecked: null, records: [{ type: 'TXT', host: '_brain.demo.example.com', value: 'brain-verify=abc', required: true, purpose: 'Proves you own the domain', status: 'missing', found: null }] }]);
    if (url.includes('/mail/health')) return json({ mailboxes: [{ id: 'b1', address: 'support@demo.example.com', kind: 'shared', health: 'ok', healthDetail: '', lastSync: null, lagSeconds: 30, behind: false, live: true, queued: 1, failedLastDay: 0, sentLastDay: 4, attachmentsWaiting: 2, attachmentsBlocked: 1 }], suppressedAddresses: 3, bouncesLastWeek: 1, oldestQueuedSeconds: 120, domainsBroken: 0, scannerConfigured: false, fileStoreEnabled: true, liveUpdatesEnabled: true, brainDomainIsPlaceholder: true });
    if (url.includes('/mail/webhook-urls')) return json({ postmark: 'https://x.test/postmark', ses: 'https://x.test/ses' });
    if (url.includes('/work/projects')) return json([]);
    return json({});
  }) as typeof fetch;
});

describe('Mail', () => {
  it('lists conversations, opens one, warns about a colleague replying, with no accessibility problems', async () => {
    const { container } = render(<MailPage />);
    await userEvent.click(await screen.findByText('Order question'));
    expect(await screen.findByText('Where is my order?', { selector: 'pre' })).toBeInTheDocument();
    expect(await screen.findByText(/Tomas Herrera is replying/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'notes.txt' })).toHaveAttribute('href', '/api/v1/mail/attachments/a1');
    expect(screen.queryByRole('link', { name: /bad.exe/ })).toBeNull();
    expect(screen.getByText(/bad.exe · blocked, a virus was found/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens the mailbox and folder named in a link from Work → Drafts', async () => {
    state.search = 'mailbox=b1&folder=drafts';
    render(<MailPage />);
    expect(await screen.findByText('Order question')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Drafts' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(state.calls.some((c) => c.includes('/mailboxes/b1/threads') && c.includes('folder=drafts'))).toBe(true));
    state.search = '';
  });

  it('shows what is waiting to go out and can stop it', async () => {
    render(<MailPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Outgoing' }));
    expect(await screen.findByText('Waiting to send')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: "Don't send Re: Order question" }));
    await waitFor(() => expect(state.calls.some((c) => c.startsWith('DELETE') && c.endsWith('/mail/outbound/o1'))).toBe(true));
  });

  it('sends a reply', async () => {
    render(<MailPage />);
    await userEvent.click(await screen.findByText('Order question'));
    await userEvent.type(await screen.findByLabelText('Reply'), 'On its way');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(state.calls.some((c) => c.startsWith('POST') && c.includes('/mailboxes/b1/send'))).toBe(true));
  });
});

describe('Mail setup', () => {
  it('shows DNS records and mailboxes with no accessibility problems', async () => {
    const { container } = render(<MailAdminPage />);
    expect(await screen.findByText('Proves you own the domain')).toBeInTheDocument();
    expect(await screen.findAllByText('support@demo.example.com')).not.toHaveLength(0);
    expect(await screen.findByText(/own mail domain is not set yet/)).toBeInTheDocument();
    expect(screen.getByText(/Virus scanning is not set up/)).toBeInTheDocument();
    expect(screen.getByText('2 waiting for scan, 1 blocked')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Shared inbox members', () => {
  it('adds a person', async () => {
    render(<MailAdminPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Members of support@demo.example.com' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Tomas Herrera' }));
    expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.startsWith('PUT') && c.endsWith('/mailboxes/b1/members'))).toBe(true));
  });
});

describe('Formatted mail', () => {
  it('removes scripts, event handlers and outside pictures, and counts what it held back', async () => {
    const { cleanMailHtml, mailFrameDocument } = await import('@/lib/mail-html');
    const dirty = '<p onclick="x()">Hi <b>there</b></p><script>alert(1)</script><img src="https://tracker.test/p.gif"><img src="data:image/png;base64,AAAA"><a href="javascript:alert(1)">bad</a><a href="https://ok.test">ok</a><form action="/x"><input name="a"></form>';
    const held = cleanMailHtml(dirty, false);
    expect(held.html).not.toMatch(/script|onclick|tracker\.test|javascript:|<form|<input/);
    expect(held.html).toContain('<b>there</b>');
    expect(held.html).toContain('data:image/png');
    expect(held.html).toContain('rel="noopener noreferrer nofollow"');
    expect(held.blockedImages).toBe(1);
    // even when pictures are allowed, a linked picture only appears once the page has fetched it through the proxy
    const waiting = cleanMailHtml(dirty, true);
    expect(waiting.html).not.toContain('tracker.test');
    expect(waiting.loadingImages).toBe(1);
    const shown = cleanMailHtml(dirty, true, { cid: {}, remote: { 'https://tracker.test/p.gif': 'data:image/gif;base64,R0lG' } });
    expect(shown.html).toContain('data:image/gif;base64,R0lG');
    expect(shown.html).not.toContain('tracker.test');
    expect(shown.loadingImages).toBe(0);
    // the frame never allows an outside picture request, whatever the reader chose
    expect(mailFrameDocument(held.html)).toContain('img-src data:"');
    expect(mailFrameDocument(shown.html)).toContain("img-src data:\"");
  });

  it('swaps inline cid pictures for data and drops unknown ones', async () => {
    const { cleanMailHtml, pictureRefs, cidKey } = await import('@/lib/mail-html');
    const html = '<img src="cid:logo%40acme.test"><img src="cid:other@acme.test"><img src="https://x.test/a.png">';
    expect(cidKey('cid:<logo@acme.test>')).toBe('logo@acme.test');
    expect(pictureRefs(html)).toEqual({ cids: ['logo@acme.test', 'other@acme.test'], urls: ['https://x.test/a.png'] });
    const out = cleanMailHtml(html, false, { cid: { 'logo@acme.test': 'data:image/png;base64,AAAA' }, remote: {} });
    expect(out.html).toContain('data:image/png;base64,AAAA');
    expect(out.html).not.toContain('cid:');
    expect(out.blockedImages).toBe(1);
  });

  it('fetches inline pictures on its own and linked ones only after Show pictures', async () => {
    const { MessageBody } = await import('@/components/mail/message-body');
    state.calls.length = 0;
    render(
      <MessageBody
        messageId="x9"
        text="Hi"
        html={'<p>Hi</p><img src="cid:logo@acme.test"><img src="https://pics.test/a.png?x=1&y=2">'}
        from="Shop"
        attachments={[{ id: 'a9', fileName: 'logo.png', contentType: 'image/png', sizeBytes: 4, scanStatus: 'clean', contentId: 'logo@acme.test' }]}
      />,
    );
    await waitFor(() => expect(screen.getByTitle('Message from Shop').getAttribute('srcdoc')).toContain('data:image/png;base64'));
    expect(state.calls.some((c) => c.includes('/mail/attachments/a9'))).toBe(true);
    expect(state.calls.some((c) => c.includes('/image?url='))).toBe(false);
    expect(screen.getByTitle('Message from Shop').getAttribute('srcdoc')).not.toContain('pics.test');
    await userEvent.click(screen.getByRole('button', { name: 'Show pictures' }));
    await waitFor(() => expect(state.calls.some((c) => c.includes('/mail/messages/x9/image?url=' + encodeURIComponent('https://pics.test/a.png?x=1&y=2')))).toBe(true));
    expect(screen.getByTitle('Message from Shop').getAttribute('srcdoc')).not.toContain('pics.test');
  });

  it('shows the formatted message in a sandboxed frame, and plain text on request', async () => {
    const { MessageBody } = await import('@/components/mail/message-body');
    const { container } = render(<MessageBody text="Total: 40" html={'<p>Total: <b>40</b></p><img src="https://t.test/a.gif">'} from="Shop" />);
    const frame = screen.getByTitle('Message from Shop');
    expect(frame.getAttribute('sandbox')).toBe('allow-popups allow-popups-to-escape-sandbox');
    expect(frame.getAttribute('srcdoc')).toContain('<b>40</b>');
    expect(frame.getAttribute('srcdoc')).not.toContain('t.test');
    expect(screen.getByText(/1 picture not loaded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show plain text' }));
    expect(screen.getByText('Total: 40')).toBeInTheDocument();
    // axe cannot inspect a frame inside jsdom, so the check runs on the plain-text view; the frame is covered by its title and sandbox above
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Overview mail card', () => {
  it('counts unread and assigned mail, lists the latest unread, and passes accessibility checks', async () => {
    const { MailCard } = await import('@/components/mail/mail-card');
    const { container } = render(<MailCard />);
    expect(await screen.findByText('Unread')).toBeInTheDocument();
    expect(screen.getByText('Assigned to you')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Order question/ })).toHaveAttribute('href', expect.stringMatching(/^\/mail\?mailbox=.+&thread=.+/));
    expect(await axeViolations(container)).toEqual([]);
  });
});
