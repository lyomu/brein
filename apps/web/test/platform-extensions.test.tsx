import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { consoleNav, navFor, StaffProvider } from '@/components/platform/console-shell';
import { InstallPage, InstallsPage, RevenuePage } from '@/components/platform/extensions-pages';
import { WorkspacePage } from '@/components/platform/workspace-page';
import type { StaffMe } from '@/lib/platform';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({ usePathname: () => '/installs', useSearchParams: () => new URLSearchParams() }));

type Reply = { status: number; body?: unknown };
const state = vi.hoisted(() => ({ calls: [] as { method: string; path: string; body: Record<string, unknown> | null }[], replies: new Map<string, unknown>() }));
const reply = (call: string, ...answers: Reply[]) => state.replies.set(call, answers);

const owner: StaffMe = {
  id: 's1', name: 'Olu Owner', email: 'olu@cb.test', role: 'owner', twoStep: true, recoveryCodesLeft: 8, selfHosted: false,
  permissions: ['VIEW', 'WORKSPACE_MANAGE', 'BILLING_MANAGE', 'FLAGS_MANAGE', 'WORKSPACE_DELETE', 'CONTACT', 'STAFF_MANAGE'],
};
const reader: StaffMe = { ...owner, id: 's2', name: 'Rae Reader', role: 'read_only', permissions: ['VIEW'] };
const detail = {
  id: 'w1', slug: 'demo', name: 'Demo Co', plan: 'team', status: 'active', createdAt: '2026-01-01T00:00:00Z', seatLimit: 5, licenceExpiresAt: null, flags: {},
  deletionRequestedAt: null, deleteAfter: null, holdId: null, holdReason: null, members: 3, tasks: 12, aiCostMicrosThisMonth: 0, aiCallsThisMonth: 0,
  lastActive: null, outboxPending: 0, outboxDead: 0, integrationsFailing: 0, ownerJoined: true, owners: [], oldAddresses: [],
};
const licence = {
  id: 'l1', customer: 'Northwind', seats: 25, expiresAt: '2030-01-01T00:00:00Z', notes: 'Signed in December', recordedBy: 'Olu Owner',
  recordedAt: '2026-12-01T00:00:00Z', retiredAt: null, installs: 1, lastSeen: '2026-12-20T09:00:00Z',
};
const domain = {
  id: 'd1', domain: 'intranet.demo.com', status: 'pending', recordName: '_companybrain.intranet.demo.com', recordValue: 'cb-verify=abc123',
  createdBy: 'Olu Owner', createdAt: '2026-12-20T09:00:00Z', verifiedAt: null, lastCheckedAt: null, lastError: null,
};

beforeEach(() => {
  state.calls.length = 0;
  state.replies.clear();
  reply('GET /workspaces/w1', { status: 200, body: detail });
  reply('GET /licences', { status: 200, body: [licence] });
  reply('GET /installs', { status: 200, body: [{ id: 'i1', licenceId: 'l1', customer: 'Northwind', installId: '0f3c2a9e-1111-2222-3333-444455556666', version: '1.3.0',
    workspaces: 2, people: 40, firstSeen: '2026-12-01T00:00:00Z', lastSeen: '2026-12-20T09:00:00Z', checkIns: 12 }] });
  reply('GET /releases', { status: 200, body: [] });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('/auth/csrf')) return new Response('{}', { status: 200 });
    const path = url.replace(/^.*\/api\/v1\/platform/, '');
    const method = init?.method ?? 'GET';
    state.calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const queue = state.replies.get(`${method} ${path.split('?')[0]}`) as Reply[] | undefined;
    const r = queue ? (queue.length > 1 ? queue.shift()! : queue[0]!) : { status: 204 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  });
});

const as = (me: StaffMe, page: React.ReactNode) => render(<StaffProvider value={{ me, reload: async () => undefined }}>{page}</StaffProvider>);
const sent = (method: string, path: string) => state.calls.filter((c) => c.method === method && c.path === path);

describe('self-hosted console', () => {
  it('shows billing, revenue and installs only on our cloud, and this install only when self-hosted', () => {
    const cloud = navFor(false).map((n) => n.href);
    const own = navFor(true).map((n) => n.href);
    expect(cloud).toEqual(expect.arrayContaining(['/billing', '/revenue', '/installs']));
    expect(cloud).not.toContain('/install');
    expect(own).toContain('/install');
    expect(own).not.toEqual(expect.arrayContaining(['/billing']));
    expect(own.filter((h) => ['/billing', '/revenue', '/installs'].includes(h))).toEqual([]);
    expect(own.length + 3).toBe(consoleNav.length);
  });

  it('hides a workspace’s Billing tab on a self-hosted install', async () => {
    reply('GET /workspaces/w1/domains', { status: 200, body: [] });
    as({ ...owner, selfHosted: true }, <WorkspacePage id="w1" tab="domains" />);
    const tabs = await screen.findByRole('navigation', { name: 'Workspace' });
    expect(within(tabs).queryByRole('link', { name: 'Billing' })).toBeNull();
    expect(within(tabs).getByRole('link', { name: 'Domains' })).toBeInTheDocument();
  });

  it('shows the licence and checks in now, saying when it fails', async () => {
    const status = {
      licence: { required: true, state: 'valid', customer: 'Northwind', seats: 25, expiresAt: '2030-01-01T00:00:00Z', seatsUsed: 12 },
      version: '1.3.0', installId: '0f3c2a9e-1111', checkInOn: true, checkInTo: 'licences.vendor.test', lastAttemptAt: null, lastOkAt: null, lastError: null,
      latestVersion: '1.4.0', latestNotes: 'Faster search.', upToDate: false,
    };
    reply('GET /install', { status: 200, body: status });
    reply('POST /install/check-in', { status: 200, body: { ...status, lastError: 'The vendor couldn’t be reached.' } });
    const { container } = as(owner, <InstallPage />);
    expect(await screen.findByText('Valid')).toBeInTheDocument();
    expect(screen.getByText('12 of 25')).toBeInTheDocument();
    expect(screen.getByText('1.4.0 is available')).toBeInTheDocument();
    expect(screen.getByText('Sends to licences.vendor.test')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check in now' }));
    expect(await screen.findByText('The vendor couldn’t be reached.')).toBeInTheDocument();
    expect(sent('POST', '/install/check-in')).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says check-in is off and offers no button when it isn’t set up', async () => {
    reply('GET /install', { status: 200, body: {
      licence: { required: true, state: 'grace', customer: 'Northwind', seats: null, expiresAt: '2026-12-01T00:00:00Z', seatsUsed: 12 },
      version: '1.3.0', installId: 'x', checkInOn: false, checkInTo: null, lastAttemptAt: null, lastOkAt: null, lastError: null,
      latestVersion: null, latestNotes: null, upToDate: true,
    } });
    as(owner, <InstallPage />);
    expect(await screen.findByText('Check-in is off')).toBeInTheDocument();
    expect(screen.getByText('Ended, in grace period')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check in now' })).toBeNull();
  });
});

describe('revenue', () => {
  it('shows a month’s revenue by plan and by month, with a dash before history began', async () => {
    reply('GET /revenue', { status: 200, body: {
      mrrCents: 240000, subscriptions: 30, trials: 4, historySince: '2026-12-01',
      plans: [{ plan: 'team', subscriptions: 30, seats: 300, mrrCents: 240000, trials: 0 }],
      months: [
        { month: '2026-12', mrrCents: 240000, newSubscriptions: 5, cancellations: 1, churnRate: 0.04, newWorkspaces: 10, converted: 3, conversionRate: 0.3 },
        { month: '2026-11', mrrCents: null, newSubscriptions: 2, cancellations: 0, churnRate: null, newWorkspaces: 4, converted: 2, conversionRate: 0.5 },
      ],
    } });
    reply('GET /plans', { status: 200, body: [{ key: 'team', name: 'Team', summary: '', seatPriceCents: 800, seatLimit: null, storageGb: null, aiAllowanceMicros: 0,
      features: {}, selfServe: true, position: 1, archived: false, workspaces: 30, updatedAt: '2026-12-01T00:00:00Z' }] });
    const { container } = as(owner, <RevenuePage />);
    const byMonth = await screen.findByRole('table', { name: 'Revenue by month' });
    expect(within(byMonth).getByText('4.0%')).toBeInTheDocument();
    expect(within(byMonth).getByText('30.0%')).toBeInTheDocument();
    expect(within(byMonth).getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByRole('table', { name: 'Revenue by plan' })).getByText('$2400.00')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Revenue by plan' })).getByText('Team')).toBeInTheDocument();
    expect(sent('GET', '/revenue?months=12')).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('licences, installs and releases', () => {
  it('records a licence with a reason and shows its check-in token once', async () => {
    reply('POST /licences', { status: 201, body: { licence: { ...licence, id: 'l2', customer: 'Contoso' }, checkInToken: 'cbi_0123456789abcdef' } });
    const { container } = as(owner, <InstallsPage />);
    expect(within(await screen.findByRole('list', { name: 'Licences' })).getByText('Northwind')).toBeInTheDocument();
    expect(screen.getByText('0f3c2a9e')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Licence'), 'eyJjdXN0b21lciI6IkNvbnRvc28ifQ.c2ln');
    await userEvent.click(screen.getByRole('button', { name: 'Record licence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record a licence' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Contoso signed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record licence' }));
    await waitFor(() => expect(sent('POST', '/licences')[0]?.body).toEqual({ licence: 'eyJjdXN0b21lciI6IkNvbnRvc28ifQ.c2ln', notes: '', reason: 'Contoso signed' }));
    expect(await screen.findByText('cbi_0123456789abcdef')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('cbi_0123456789abcdef')).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('retires a licence and publishes a release, each with a reason', async () => {
    as(owner, <InstallsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Retire the licence for Northwind' }));
    let dialog = await screen.findByRole('dialog', { name: 'Retire the licence for Northwind' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Contract ended');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retire' }));
    await waitFor(() => expect(sent('POST', '/licences/l1/retire')[0]?.body).toEqual({ reason: 'Contract ended' }));
    await userEvent.type(screen.getByLabelText('Version'), '1.4.0');
    await userEvent.type(screen.getByLabelText('Upgrade notes'), 'Faster search.');
    await userEvent.click(screen.getByRole('button', { name: 'Publish release' }));
    dialog = await screen.findByRole('dialog', { name: 'Publish 1.4.0' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Monthly release');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(sent('POST', '/releases')[0]?.body).toEqual({ version: '1.4.0', notes: 'Faster search.', reason: 'Monthly release' }));
  }, 15_000);

  it('a read-only member sees licences and installs but can’t change them', async () => {
    as(reader, <InstallsPage />);
    expect(await screen.findByRole('list', { name: 'Licences' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Licence')).toBeNull();
    expect(screen.queryByRole('button', { name: /Retire/ })).toBeNull();
    expect(screen.queryByLabelText('Version')).toBeNull();
  });
});

describe('custom domains', () => {
  it('adds a domain with a reason, shows its TXT record, and checks it now', async () => {
    reply('GET /workspaces/w1/domains', { status: 200, body: [] }, { status: 200, body: [domain] });
    reply('POST /workspaces/w1/domains', { status: 201, body: domain });
    reply('POST /workspaces/w1/domains/d1/check', { status: 200, body: { ...domain, status: 'verified', verifiedAt: '2026-12-20T10:00:00Z' } });
    const { container } = as(owner, <WorkspacePage id="w1" tab="domains" />);
    expect(await screen.findByText('No custom domains')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Domain'), 'intranet.demo.com');
    await userEvent.click(screen.getByRole('button', { name: 'Add domain' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add intranet.demo.com to Demo Co' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Customer asked');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add domain' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/domains')[0]?.body).toEqual({ domain: 'intranet.demo.com', reason: 'Customer asked' }));
    expect(await screen.findByText('cb-verify=abc123')).toBeInTheDocument();
    expect(screen.getByText('Waiting for DNS')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check intranet.demo.com now' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/domains/d1/check')).toHaveLength(1));
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('a read-only member sees domains but can’t add, check or remove one', async () => {
    reply('GET /workspaces/w1/domains', { status: 200, body: [domain] });
    as(reader, <WorkspacePage id="w1" tab="domains" />);
    expect(await screen.findByText('intranet.demo.com')).toBeInTheDocument();
    expect(screen.queryByLabelText('Domain')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });
});
