import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AbuseReportForm } from '@/components/auth/abuse-report-form';
import { SignupForm } from '@/components/auth/signup-form';
import { PlatformBanner } from '@/components/shell/platform-banner';
import { previewMe, SessionProvider } from '@/lib/session';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

type Reply = { status: number; body?: unknown };
const state = vi.hoisted(() => {
  const s = {
    calls: [] as { method: string; path: string; body: unknown }[],
    replies: new Map<string, { status: number; body?: unknown }[]>(),
    handler: (async () => new Response(null, { status: 204 })) as typeof fetch,
  };
  // The generated client keeps the fetch it finds when this module loads, so hand it one that defers to each test's.
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => s.handler(input, init)) as typeof fetch;
  return s;
});
const reply = (call: string, ...answers: Reply[]) => state.replies.set(call, answers);
const sent = (method: string, path: string) => state.calls.filter((c) => c.method === method && c.path === path);

const terms = { version: '2027-01', summary: 'Clearer rules on AI use.', body: 'The full text.', publishedAt: '2027-01-01T00:00:00Z' };
const readOnly = { id: 'read-only', message: 'Your trial has ended, so this workspace is read-only.', tone: 'warning', dismissible: false, link: '/admin/billing', linkLabel: 'Choose a plan' };
const notice = { id: 'b1', message: 'Search is slow for some people.', tone: 'info', dismissible: true, link: null, linkLabel: null };

beforeEach(() => {
  state.calls.length = 0;
  state.replies.clear();
  sessionStorage.clear();
  state.handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null;
    const url = request ? request.url : String(input);
    if (url.includes('/auth/csrf')) return new Response('{}', { status: 200 });
    const path = url.replace(/^.*\/api\/v1/, '').split('?')[0]!;
    const method = request?.method ?? init?.method ?? 'GET';
    const raw = request ? await request.clone().text() : typeof init?.body === 'string' ? init.body : '';
    state.calls.push({ method, path, body: raw ? JSON.parse(raw) : null });
    const queue = state.replies.get(`${method} ${path}`);
    const r = queue ? (queue.length > 1 ? queue.shift()! : queue[0]!) : { status: 204 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
});

describe('platform banners', () => {
  it('shows notices above the page; the read-only one stays and others hide for the session', async () => {
    reply('GET /banners', { status: 200, body: [readOnly, notice] });
    const first = render(<PlatformBanner />);
    const region = await screen.findByRole('status', { name: 'Notices' });
    expect(within(region).getByText(notice.message)).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'Choose a plan' })).toHaveAttribute('href', '/admin/billing');
    expect(await axeViolations(first.container)).toEqual([]);
    expect(within(region).getAllByRole('button', { name: 'Hide this notice' })).toHaveLength(1);
    await userEvent.click(within(region).getByRole('button', { name: 'Hide this notice' }));
    expect(screen.queryByText(notice.message)).toBeNull();
    first.unmount();

    render(<PlatformBanner />);
    expect(await screen.findByText(readOnly.message)).toBeInTheDocument();
    expect(screen.queryByText(notice.message)).toBeNull();
  });

  it('shows nothing when there are no notices', async () => {
    reply('GET /banners', { status: 200, body: [] });
    render(<PlatformBanner />);
    await waitFor(() => expect(sent('GET', '/banners')).toHaveLength(1));
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('terms', () => {
  it('asks an owner to accept new terms, and stays until they do', async () => {
    reply('GET /auth/me', { status: 200, body: { ...previewMe, termsToAccept: terms } }, { status: 200, body: previewMe });
    reply('GET /banners', { status: 200, body: [] });
    render(
      <SessionProvider>
        <PlatformBanner />
      </SessionProvider>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Our terms have changed' });
    expect(within(dialog).getByText(/Clearer rules on AI use\./)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Read the full terms' }));
    expect(within(dialog).getByText('The full text.')).toBeInTheDocument();
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Our terms have changed' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Accept the terms' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent('POST', '/auth/terms/accept')[0]?.body).toEqual({ version: '2027-01' });
  });
});

describe('public pages', () => {
  it('says sign-up is closed instead of showing the form', async () => {
    reply('GET /public/signup', { status: 200, body: { open: false, trialDays: 14 } });
    const { container } = render(<SignupForm />);
    expect(await screen.findByRole('heading', { name: 'Sign-up is closed for now' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Company name')).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows the trial and a link to the terms when sign-up is open', async () => {
    reply('GET /public/signup', { status: 200, body: { open: true, trialDays: 14 } });
    render(<SignupForm />);
    expect(await screen.findByText(/Your first 14 days are free\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'terms of service' })).toHaveAttribute('href', '/terms');
  });

  it('files an abuse report and thanks the reporter', async () => {
    reply('POST /public/abuse-reports', { status: 202 });
    const { container } = render(<AbuseReportForm />);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByLabelText('Your email'), 'someone@else.test');
    await userEvent.type(screen.getByLabelText('Workspace address or link'), 'demo.companybrain.app');
    await userEvent.type(screen.getByLabelText('What happened?'), 'A fake sign-in page.');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByRole('heading', { name: 'Thanks, we have your report' })).toBeInTheDocument();
    expect(sent('POST', '/public/abuse-reports')[0]?.body).toEqual({
      email: 'someone@else.test',
      address: 'demo.companybrain.app',
      category: 'spam',
      details: 'A fake sign-in page.',
    });
  });

  it('says when too many reports came from here', async () => {
    reply('POST /public/abuse-reports', { status: 429, body: { code: 'rate_limited', detail: 'Too many reports from here. Try again in an hour, or email us.' } });
    render(<AbuseReportForm />);
    await userEvent.type(screen.getByLabelText('Your email'), 'someone@else.test');
    await userEvent.type(screen.getByLabelText('Workspace address or link'), 'demo');
    await userEvent.type(screen.getByLabelText('What happened?'), 'Spam.');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many reports from here.');
  });
});
