import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SupportAccessPage } from '@/components/admin/support-access-page';
import { SupportEnter } from '@/components/support/support-enter';
import { SupportShell } from '@/components/support/support-shell';

import { axeViolations } from '../../../packages/design-system/test/axe';

import { choose } from './choose';

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/work/projects',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => nav.params,
}));

type Reply = { status: number; body?: unknown };
const state = vi.hoisted(() => {
  const s = {
    calls: [] as { method: string; path: string; body: unknown }[],
    replies: new Map<string, { status: number; body?: unknown }[]>(),
    handler: (async () => new Response(null, { status: 204 })) as typeof fetch,
  };
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => s.handler(input, init)) as typeof fetch;
  return s;
});
const reply = (call: string, ...answers: Reply[]) => state.replies.set(call, answers);
const sent = (method: string, path: string) => state.calls.filter((c) => c.method === method && c.path === path);
const assign = vi.fn();

const requested = {
  id: 'g1', status: 'requested', areas: [], hours: null, reason: 'Your board view fails to load', requestedBy: 'Sam Support', offered: false,
  decidedBy: null, createdAt: '2026-07-01T10:00:00Z', decidedAt: null, expiresAt: null, revokedAt: null,
};
const active = {
  ...requested, id: 'g2', status: 'active', areas: ['work'], hours: 24, decidedBy: 'Amara Okafor', decidedAt: '2026-07-01T10:00:00Z', expiresAt: '2099-01-01T00:00:00Z',
};
const session = {
  id: 's1', grantId: 'g2', staffName: 'Sam Support', areas: ['work'], startedAt: '2026-07-01T10:05:00Z', enteredAt: '2026-07-01T10:05:10Z',
  endsAt: '2099-01-01T00:00:00Z', endedAt: null, endReason: null, views: 1,
};

beforeEach(() => {
  state.calls.length = 0;
  state.replies.clear();
  assign.mockReset();
  nav.params = new URLSearchParams();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign } });
  state.handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('/auth/csrf')) return new Response('{}', { status: 200 });
    const path = url.replace(/^.*\/api\/v1/, '').split('?')[0]!;
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const raw = typeof init?.body === 'string' ? init.body : '';
    state.calls.push({ method, path, body: raw ? JSON.parse(raw) : null });
    const queue = state.replies.get(`${method} ${path}`);
    const r = queue ? (queue.length > 1 ? queue.shift()! : queue[0]!) : { status: 204 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
});

describe('Administration → Support access', () => {
  it('approves a request for chosen areas and hours, and lists the pages a session opened', async () => {
    reply('GET /support-access', { status: 200, body: { grants: [requested, active], sessions: [session], maxHours: 72 } });
    reply('GET /support-access/sessions/s1/views', {
      status: 200,
      body: [
        { path: '/api/v1/work/projects', firstAt: '2026-07-01T10:06:00Z', times: 2 },
        { path: '/api/v1/wiki/pages/11111111-2222-3333-4444-555555555555', firstAt: '2026-07-01T10:07:00Z', times: 1 },
        { path: '/api/v1/access/sso', firstAt: '2026-07-01T10:08:00Z', times: 1 },
        { path: '/api/v1/something/new', firstAt: '2026-07-01T10:09:00Z', times: 1 },
      ],
    });
    const page = render(<SupportAccessPage />);
    expect(await screen.findByText('Your board view fails to load')).toBeInTheDocument();
    expect(await axeViolations(page.container)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Approve…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve support access' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Settings, roles and integrations' }));
    await choose(within(dialog).getByRole('combobox', { name: 'For how long' }), '4 hours');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(sent('POST', '/support-access/g1/approve')).toHaveLength(1));
    expect(sent('POST', '/support-access/g1/approve')[0]!.body).toEqual({ areas: ['work', 'settings'], hours: 4, repairs: [] });

    await userEvent.click(screen.getByRole('button', { name: 'Pages opened' }));
    expect(await screen.findByRole('link', { name: 'Projects list' })).toHaveAttribute('href', '/work/projects');
    expect(screen.getByRole('link', { name: 'A wiki page' })).toHaveAttribute('href', '/knowledge/wiki/11111111-2222-3333-4444-555555555555');
    expect(screen.getByRole('link', { name: 'Single sign-on settings' })).toHaveAttribute('href', '/admin/sso');
    expect(screen.getByText('/api/v1/something/new')).toBeInTheDocument();
    expect(screen.queryByText('/api/v1/work/projects')).not.toBeInTheDocument();
    expect(await axeViolations(page.container)).toEqual([]);
  });

  it('revokes active access after asking, and declines a request', async () => {
    reply('GET /support-access', { status: 200, body: { grants: [requested, active], sessions: [], maxHours: 72 } });
    render(<SupportAccessPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    const dialog = await screen.findByRole('dialog', { name: 'Revoke support access?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(sent('POST', '/support-access/g2/revoke')).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(sent('POST', '/support-access/g1/decline')).toHaveLength(1));
  });

  it('offers access with what to look at', async () => {
    reply('GET /support-access', { status: 200, body: { grants: [], sessions: [], maxHours: 72 } });
    reply('POST /support-access/offers', { status: 201, body: active });
    render(<SupportAccessPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Offer access' }));
    const dialog = await screen.findByRole('dialog', { name: 'Offer support access' });
    await userEvent.type(within(dialog).getByLabelText('What should support look at?'), 'Imports keep failing');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Offer access' }));
    await waitFor(() => expect(sent('POST', '/support-access/offers')).toHaveLength(1));
    expect(sent('POST', '/support-access/offers')[0]!.body).toEqual({ areas: ['work'], hours: 24, reason: 'Imports keep failing', repairs: [] });
  });

  it('says why when the person can’t manage support access', async () => {
    reply('GET /support-access', { status: 403, body: { code: 'forbidden', detail: 'Only the workspace’s owners and admins manage support access.' } });
    render(<SupportAccessPage />);
    expect(await screen.findByText('Only the workspace’s owners and admins manage support access.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Offer access' })).toBeNull();
  });
});

describe('the support session', () => {
  it('keeps a read-only banner on screen, links only the areas opened, and leaves', async () => {
    const view = render(
      <SupportShell support={{ staffName: 'Sam Support', areas: ['work'], endsAt: '2099-01-01T00:00:00Z', kind: 'grant', repairs: [] }} workspace="Demo Co">
        <p>Projects page</p>
      </SupportShell>,
    );
    const banner = screen.getByRole('region', { name: 'Support session' });
    expect(banner).toHaveTextContent('read-only session in Demo Co as Sam Support');
    const areas = screen.getByRole('navigation', { name: 'Support areas' });
    expect(within(areas).getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
    expect(within(areas).queryByRole('link', { name: 'Roles' })).toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
    await userEvent.click(within(banner).getByRole('button', { name: 'Leave session' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/support/enter?ended=1'));
    expect(sent('POST', '/support/leave')).toHaveLength(1);
  });

  it('opens from the console’s link and lands on the first area, or says why not', async () => {
    nav.params = new URLSearchParams('token=t1');
    reply('POST /support/enter', { status: 200, body: { id: 's1', staffName: 'Sam Support', areas: ['settings'], endsAt: '2099-01-01T00:00:00Z' } });
    const first = render(<SupportEnter />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/admin/roles'));
    expect(sent('POST', '/support/enter')[0]!.body).toEqual({ token: 't1' });
    first.unmount();

    reply('POST /support/enter', { status: 400, body: { code: 'invalid_link', detail: 'This support link has been used or has run out.' } });
    render(<SupportEnter />);
    expect(await screen.findByText('This support link has been used or has run out.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'The support session didn’t open' })).toBeInTheDocument();
  });
});

describe('after a support session ends', () => {
  it('a reload goes to the ended page, not the workspace’s sign-in', async () => {
    const { SessionGate, SessionProvider } = await import('@/lib/session');
    const replace = vi.fn();
    const navigation = await import('next/navigation');
    vi.spyOn(navigation, 'useRouter').mockReturnValue({ replace, push: vi.fn() } as never);
    sessionStorage.setItem('cb.support-session', '1');
    reply('GET /auth/me', { status: 401, body: { code: 'unauthorized', detail: 'Sign in to continue.' } });
    render(
      <SessionProvider>
        <SessionGate>
          <p>App</p>
        </SessionGate>
      </SessionProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/support/enter?ended=1'));
    expect(sessionStorage.getItem('cb.support-session')).toBeNull();
  });
});
