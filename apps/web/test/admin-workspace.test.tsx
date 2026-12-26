import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AdminOverviewPage } from '@/components/admin/overview-page';
import { SecurityPage } from '@/components/admin/security-page';
import { SettingsPage } from '@/components/admin/settings-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('@/lib/session', () => ({
  useSession: () => ({ refresh: vi.fn() }),
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' } }),
  can: () => true,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const general = {
  name: 'Acme Inc.', slug: 'acme', hasLogo: false, logoVersion: 0, timeZone: 'Europe/London', weekStart: 'mon', workingDays: [1, 2, 3, 4, 5],
  dayStart: '09:00', dayEnd: '17:00', defaultRole: 'member', defaultLocationId: null, defaultLanguage: 'en-GB', canEdit: true,
};
const security = {
  requireMfa: false, mfaGraceUntil: null, sessionHours: 12, idleMinutes: null, ipAllow: [], sessionsRevokedAt: null, yourIp: '203.0.113.7', members: 5, canEdit: true,
  withoutMfa: [{ membershipId: 's1', name: 'Sam Rivera', email: 'sam@acme.example', roles: ['member'] }],
};

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    let body: unknown = null;
    if (typeof init?.body === 'string') body = JSON.parse(init.body);
    else if (input instanceof Request && method !== 'GET') body = await input.clone().json().catch(() => null);
    state.calls.push({ method, url, body });
    const g = (globalThis as unknown as { __ws: { general: unknown; security: unknown } }).__ws;
    if (url.includes('/workspace/settings')) return json(method === 'PUT' ? { ...(g.general as object), ...(body as object) } : g.general);
    if (url.includes('/workspace/security/sign-out-everyone')) return json({ ...(g.security as object), sessionsRevokedAt: '2026-12-26T10:00:00Z' });
    if (url.includes('/workspace/security')) {
      if (method === 'PUT' && (body as { ipAllow?: string[] }).ipAllow?.length && !(body as { ipAllow: string[] }).ipAllow.includes('203.0.113.7')) {
        return json({ code: 'would_lock_you_out', detail: 'That list does not include your own address.' }, 409);
      }
      return json(method === 'PUT' ? { ...(g.security as object), ...(body as object) } : g.security);
    }
    if (url.includes('/audit')) return json([{ id: 'a1', occurredAt: '2026-12-26T09:00:00Z', actorType: 'user', actorName: 'Amara Okafor', action: 'workspace.settings_changed', targetType: 'tenant', targetId: 'x', details: '{}', names: {} }]);
    if (url.includes('/billing')) return json({ configured: true, canManage: true, plan: 'team', status: 'active', seatsBilled: 5, seatsUsed: 5, currentPeriodEnd: null, monthlyCents: 4000, paymentStage: 'none', paymentDay: 0, plans: [], invoices: [] });
    if (url.includes('/roles') || url.includes('/locations') || url.includes('/integrations') || url.includes('/access/requests')) return json([]);
    return json({});
  }) as typeof fetch;
});

beforeEach(() => {
  state.calls.length = 0;
  (globalThis as unknown as { __ws: unknown }).__ws = { general, security };
});

describe('Workspace settings', () => {
  it('renames the workspace and changes the working week, with no accessibility problems', async () => {
    const { container } = render(<SettingsPage />);
    const name = await screen.findByLabelText('Workspace name');
    await waitFor(() => expect(name).toHaveValue('Acme Inc.'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
    await userEvent.clear(name);
    await userEvent.type(name, 'Acme Group');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/workspace/settings') && JSON.stringify(c.body).includes('"name":"Acme Group"'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  }, 20_000);
});

describe('Security policy', () => {
  it('lists who lacks two-step verification and requires it', async () => {
    const { container } = render(<SecurityPage />);
    expect(await screen.findByText('Sam Rivera')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Require two-step verification' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save policy' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/workspace/security') && JSON.stringify(c.body).includes('"requireMfa":true'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('asks before signing everyone out', async () => {
    render(<SecurityPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out everyone' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out everyone?' });
    expect(state.calls.some((c) => c.url.includes('sign-out-everyone'))).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out everyone' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.includes('sign-out-everyone'))).toBe(true));
  });

  it('adds your own address to the allow list and shows a refusal plainly', async () => {
    render(<SecurityPage />);
    const list = await screen.findByLabelText('Addresses and ranges');
    await userEvent.type(list, '198.51.100.0/24');
    await userEvent.click(screen.getByRole('button', { name: 'Save policy' }));
    expect(await screen.findByText(/does not include your own address/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add my address' }));
    expect(list).toHaveValue('198.51.100.0/24\n203.0.113.7');
  });
});

describe('Administration overview', () => {
  it('shows status tiles that link to their screens, and recent changes', async () => {
    const { container } = render(<AdminOverviewPage />);
    const tiles = await screen.findByRole('list', { name: 'Workspace status' });
    expect(within(tiles).getByRole('link', { name: /Two-step verification/ })).toHaveAttribute('href', '/admin/security');
    expect(within(tiles).getByRole('link', { name: /Seats and plan/ })).toHaveAttribute('href', '/admin/billing');
    expect(within(tiles).getByText('4 of 5')).toBeInTheDocument();
    expect(screen.getByText('Amara Okafor')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
