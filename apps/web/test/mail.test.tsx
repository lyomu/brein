import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MailAdminPage } from '@/components/admin/mail-admin-page';
import { MailPage } from '@/components/mail/mail-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ membershipId: 'm1', name: 'Amara Okafor' }), can: () => true }));
vi.mock('@/lib/realtime', () => ({ useRealtimeEvent: () => undefined }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push(`${method} ${url}`);
    if (url.includes('/mail/mailboxes') && url.includes('/threads')) return json([{ id: 't1', mailboxId: 'b1', subject: 'Order question', participants: ['pat@customer.test'], lastMessageAt: '2031-03-03T10:00:00Z', messageCount: 1, status: 'open', assigneeId: null, unread: true, snippet: 'Where is my order?' }]);
    if (url.includes('/mail/mailboxes')) return json([{ id: 'b1', address: 'support@demo.example.com', kind: 'shared', ownerId: null, displayName: 'Support', imapHost: 'imap.test', health: 'ok', healthDetail: '', lastSync: null, memberCount: 2, canManage: true }]);
    if (url.includes('/mail/threads/t1/presence')) return json([{ membershipId: 'm2', name: 'Tomas Herrera', mode: 'replying' }]);
    if (url.includes('/mail/threads/t1/notes') || url.includes('/mail/threads/t1/links')) return json([]);
    if (url.includes('/mail/threads/t1')) return json({ thread: { id: 't1', mailboxId: 'b1', subject: 'Order question', participants: ['pat@customer.test'], lastMessageAt: '2031-03-03T10:00:00Z', messageCount: 1, status: 'open', assigneeId: null, unread: true, snippet: '' }, messages: [{ id: 'x1', fromAddr: 'pat@customer.test', fromName: 'Pat Doe', to: ['support@demo.example.com'], cc: [], subject: 'Order question', sentAt: '2031-03-03T10:00:00Z', body: 'Where is my order?', hasHtml: false, flags: [], direction: 'in', attachments: [] }] });
    if (url.includes('/mail/domains')) return json([{ id: 'd1', domain: 'demo.example.com', status: 'pending', lastChecked: null, records: [{ type: 'TXT', host: '_brain.demo.example.com', value: 'brain-verify=abc', required: true, purpose: 'Proves you own the domain', status: 'missing', found: null }] }]);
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
    expect(await axeViolations(container)).toEqual([]);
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
    expect(await screen.findByText('support@demo.example.com')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
