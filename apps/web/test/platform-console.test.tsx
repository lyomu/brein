import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { AccountPage } from '@/components/platform/account-page';
import { BillingPage, FlagsPage, PlansPage } from '@/components/platform/commercial-pages';
import { ApprovalsPage, blockedBecause } from '@/components/platform/approvals-page';
import { StaffAuditPage, changes } from '@/components/platform/audit-page';
import { ConsoleShell, consoleNav, StaffProvider } from '@/components/platform/console-shell';
import { StaffJoin } from '@/components/platform/public-pages';
import { StaffPage } from '@/components/platform/staff-page';
import { AbusePage, OperationsPage, SettingsPage } from '@/components/platform/operations-pages';
import { OverviewPage } from '@/components/platform/overview-page';
import { UsersPage } from '@/components/platform/users-page';
import { WorkspacePage } from '@/components/platform/workspace-page';
import { WorkspacesPage } from '@/components/platform/workspaces-page';
import type { Approval, StaffMe } from '@/lib/platform';

import { axeViolations } from '../../../packages/design-system/test/axe';

import { choose } from './choose';

vi.mock('next/navigation', () => ({ usePathname: () => '/staff', useSearchParams: () => new URLSearchParams('token=tok-1') }));
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,AA==' } }));

type Reply = { status: number; body?: unknown };
const state = vi.hoisted(() => ({ calls: [] as { method: string; path: string; body: Record<string, unknown> | null }[], replies: new Map<string, unknown>() }));
const problem = (status: number, code: string, detail: string): Reply => ({ status, body: { code, detail } });
/** Answers once with each reply in turn, then keeps giving the last. */
const reply = (call: string, ...answers: Reply[]) => state.replies.set(call, answers);

const owner: StaffMe = {
  id: 's1', name: 'Olu Owner', email: 'olu@cb.test', role: 'owner', twoStep: true, recoveryCodesLeft: 8,
  permissions: ['VIEW', 'WORKSPACE_MANAGE', 'BILLING_MANAGE', 'FLAGS_MANAGE', 'WORKSPACE_DELETE', 'CONTACT', 'STAFF_MANAGE'], selfHosted: false,
};
const reader: StaffMe = { ...owner, id: 's2', name: 'Rae Reader', role: 'read_only', permissions: ['VIEW'] };
const summary = {
  id: 'w1', slug: 'demo', name: 'Demo Co', plan: 'team', status: 'active', createdAt: '2026-01-01T00:00:00Z', seatLimit: 5, people: 3, activePeople: 2,
  aiCostMicros30Days: 1500000, deleteAfter: null, licenceExpiresAt: null, onHold: false,
};
const detail = {
  id: 'w1', slug: 'demo', name: 'Demo Co', plan: 'team', status: 'active', createdAt: '2026-01-01T00:00:00Z', seatLimit: 5, licenceExpiresAt: null, flags: {},
  deletionRequestedAt: null, deleteAfter: null, holdId: null, holdReason: null, members: 3, tasks: 12, aiCostMicrosThisMonth: 1500000, aiCallsThisMonth: 4,
  lastActive: null, outboxPending: 0, outboxDead: 0, integrationsFailing: 0, ownerJoined: true, owners: [{ name: 'Amara Okafor', email: 'amara@demo.test' }], oldAddresses: [],
};
const entitlements = {
  plan: 'team',
  features: [
    { key: 'studio', description: 'AI studio', enabled: true, source: 'plan' },
    { key: 'agents', description: 'Running AI agents', enabled: false, source: 'kill' },
  ],
  limits: [
    { kind: 'seats', limit: 5, used: 4, source: 'bought' },
    { kind: 'storage', limit: null, used: 1048576, source: 'none' },
    { kind: 'ai', limit: 10000000, used: 1500000, source: 'plan' },
  ],
  overrides: [
    { id: 'o1', kind: 'seats', feature: null, enabled: null, amount: 8, reason: 'Pilot', endsAt: '2099-01-01T00:00:00Z', createdBy: 'Olu Owner',
      createdAt: '2026-07-01T10:00:00Z', endedAt: null, active: true },
  ],
};
const plans = [
  { key: 'trial', name: 'Trial', summary: '', seatPriceCents: 0, seatLimit: null, storageGb: null, aiAllowanceMicros: 5000000, features: {}, selfServe: false,
    position: 1, archived: false, workspaces: 2, updatedAt: '2026-07-01T10:00:00Z' },
  { key: 'team', name: 'Team', summary: 'Per seat', seatPriceCents: 800, seatLimit: null, storageGb: 50, aiAllowanceMicros: 10000000, features: { studio: false },
    selfServe: true, position: 2, archived: false, workspaces: 1, updatedAt: '2026-07-01T10:00:00Z' },
];
const workspaceBilling = {
  seatPriceCents: 800, subscription: { status: 'past_due', plan: 'team', seatsBilled: 5, currentPeriodEnd: '2026-08-01T00:00:00Z', withProvider: true },
  invoices: [{ id: 'inv1', description: 'Team, June', amountCents: 4000, status: 'paid', createdAt: '2026-06-01T00:00:00Z' }],
  credits: [], creditCents: 0,
  payment: { stage: 'read_only', day: 9, failedAt: '2026-06-20T00:00:00Z', graceDays: 0, accessMode: 'read_only' },
};
const approval: Approval = {
  id: 'a1', action: 'delete_workspace', summary: 'Delete the workspace Demo Co (demo) for good', reason: 'Contract ended', requestedBy: 'Sam', mine: false,
  createdAt: '2026-07-01T10:00:00Z', needsSecond: true, readyAt: '2026-07-01T10:00:00Z', expiresAt: '2099-07-08T10:00:00Z', status: 'pending', decidedBy: null, decidedAt: null,
};

beforeEach(() => {
  state.calls.length = 0;
  state.replies.clear();
  reply('GET /workspaces', { status: 200, body: { items: [summary], total: 1, page: 1, pageSize: 50 } });
  reply('GET /workspaces/w1', { status: 200, body: detail });
  reply('GET /health', { status: 200, body: { schemaVersion: '49', database: true, workspaces: 1, suspended: 0, outboxPending: 0, outboxDead: 0, integrationsFailing: 0, filesToRemove: 0, notes: [] } });
  reply('GET /features', { status: 200, body: [{ key: 'studio', description: 'AI studio' }] });
  reply('GET /deletions', { status: 200, body: [] });
  reply('GET /workspaces/w1/entitlements', { status: 200, body: entitlements });
  reply('GET /plans', { status: 200, body: plans });
  reply('GET /workspaces/w1/billing', { status: 200, body: workspaceBilling });
  reply('GET /flags', { status: 200, body: [{ key: 'studio', description: 'AI studio', everyone: false, plans: ['team'], workspaces: [], percent: 20, updatedBy: 'Olu', updatedAt: '2026-07-01T10:00:00Z' }] });
  reply('GET /kill-switches', { status: 200, body: [] });
  reply('GET /approvals', { status: 200, body: [approval] });
  reply('GET /staff', { status: 200, body: {
    members: [
      { id: 's1', name: 'Olu Owner', email: 'olu@cb.test', role: 'owner', twoStep: true, disabled: false, createdAt: '2026-01-01T00:00:00Z', lastLoginAt: '2026-07-01T10:00:00Z' },
      { id: 's3', name: 'Sam Support', email: 'sam@cb.test', role: 'support', twoStep: false, disabled: false, createdAt: '2026-01-01T00:00:00Z', lastLoginAt: null },
    ],
    invitations: [{ id: 'i1', email: 'new@cb.test', role: 'billing', invitedBy: 'Olu Owner', expiresAt: '2099-01-01T00:00:00Z' }],
  } });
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

describe('console frame', () => {
  it('signs in with a password and code, then shows the menu and who you are', async () => {
    reply('GET /auth/me', problem(401, 'unauthorized', 'Not signed in.'), { status: 200, body: owner });
    reply('POST /auth/login', { status: 200, body: { next: 'mfa', recoveryCodes: null } });
    reply('POST /auth/mfa/verify', { status: 200, body: { next: 'done', recoveryCodes: null } });
    const { container } = render(<ConsoleShell>content</ConsoleShell>);
    await userEvent.type(await screen.findByLabelText('Email'), 'olu@cb.test');
    await userEvent.type(screen.getByLabelText('Password'), 'long password here');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.type(await screen.findByLabelText('Authenticator code'), 'abcde-fghij'); // a recovery code fits too
    await userEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('content')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Staff' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Olu Owner')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('every menu item has a page', () => {
    const dir = resolve(__dirname, '../src/app/platform/(console)');
    for (const n of consoleNav) expect(existsSync(resolve(dir, `.${n.href}`, 'page.tsx')), n.href).toBe(true);
  });

  it('an invitation leads through two-step setup to the recovery codes', async () => {
    reply('POST /auth/invitations/accept', { status: 200, body: { next: 'enrol', recoveryCodes: null } });
    reply('POST /auth/mfa/setup', { status: 200, body: { secret: 'KEY', otpauthUri: 'otpauth://x' } });
    reply('POST /auth/mfa/enable', { status: 200, body: { next: 'done', recoveryCodes: ['aaaaa-bbbbb', 'ccccc-ddddd'] } });
    const { container } = render(<StaffJoin />);
    await userEvent.type(screen.getByLabelText('Your name'), 'Sam');
    await userEvent.type(screen.getByLabelText('Password'), 'a long enough one');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.type(await screen.findByLabelText('Authenticator code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('aaaaa-bbbbb')).toBeInTheDocument();
    expect(sent('POST', '/auth/invitations/accept')[0]!.body).toEqual({ token: 'tok-1', name: 'Sam', password: 'a long enough one' });
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('workspaces', () => {
  it('lists workspaces from the server, searches there, and says when nothing matches', async () => {
    const { container } = as(owner, <WorkspacesPage />);
    expect(await screen.findByRole('link', { name: 'Demo Co' })).toHaveAttribute('href', '/workspaces/w1');
    expect(screen.getByText('3 of 5')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    reply('GET /workspaces', { status: 200, body: { items: [], total: 0, page: 1, pageSize: 50 } });
    await userEvent.type(screen.getByLabelText('Name, address or owner’s email'), 'nobody');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('No workspaces match')).toBeInTheDocument();
    expect(state.calls.some((c) => c.path === '/workspaces?q=nobody&sort=name&page=1')).toBe(true);
  });

  it('shows an error with a way to try again', async () => {
    reply('GET /workspaces', problem(500, 'error', 'The list didn’t load.'), { status: 200, body: { items: [summary], total: 1, page: 1, pageSize: 50 } });
    as(owner, <WorkspacesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The list didn’t load.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Demo Co' })).toBeInTheDocument();
  });

  it('suspends with a reason, asking for a fresh code when the API wants one', async () => {
    reply('POST /tenants/w1/suspend', problem(428, 'fresh_code_required', 'Enter a code.'), { status: 200, body: {} });
    as(owner, <WorkspacePage id="w1" tab="danger" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('dialog', { name: 'Suspend Demo Co' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Unpaid since May');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await userEvent.type(await within(dialog).findByLabelText('Authenticator code'), '123456');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(sent('POST', '/tenants/w1/suspend')).toHaveLength(2));
    expect(sent('POST', '/account/confirm')[0]!.body).toEqual({ code: '123456' });
    expect(sent('POST', '/tenants/w1/suspend')[1]!.body).toEqual({ reason: 'Unpaid since May' });
  });

  it('saves a seat limit, and deleting for good needs the address typed', async () => {
    reply('GET /workspaces/w1', { status: 200, body: { ...detail, status: 'deleting', deletionRequestedAt: '2026-01-01T00:00:00Z', deleteAfter: '2026-01-31T00:00:00Z' } });
    reply('POST /tenants/w1/delete', { status: 202, body: approval });
    const plan = as(owner, <WorkspacePage id="w1" tab="plan" />);
    const seats = await screen.findByLabelText('Seats bought');
    await userEvent.clear(seats);
    await userEvent.type(seats, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    let dialog = await screen.findByRole('dialog', { name: 'Change Demo Co’s plan' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Bought more seats');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    await waitFor(() => expect(sent('PUT', '/tenants/w1/plan')[0]?.body).toMatchObject({ plan: 'team', seatLimit: 8, reason: 'Bought more seats' }));
    plan.unmount();

    as(owner, <WorkspacePage id="w1" tab="danger" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete for good' }));
    dialog = await screen.findByRole('dialog', { name: 'Delete Demo Co for good' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Contract ended');
    const go = within(dialog).getByRole('button', { name: 'Ask for approval' });
    expect(go).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Type demo to confirm'), 'demo');
    await userEvent.click(go);
    await waitFor(() => expect(sent('POST', '/tenants/w1/delete')[0]?.body).toEqual({ confirm: 'demo', reason: 'Contract ended' }));
  }, 15_000);

  it('moves a workspace to a new address and sends the owner invitation again', async () => {
    reply('GET /workspaces/w1', { status: 200, body: { ...detail, ownerJoined: false, owners: [] } });
    const { container } = as(owner, <WorkspacePage id="w1" tab="" />);
    expect(await screen.findByText('No owner has joined')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Summary' })).toHaveAttribute('aria-current', 'page');
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));
    const address = screen.getByLabelText('New address');
    await userEvent.clear(address);
    await userEvent.type(address, 'demo-co');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    let dialog = await screen.findByRole('dialog', { name: 'Move Demo Co to a new address' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Company renamed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(sent('PUT', '/workspaces/w1/address')[0]?.body).toEqual({ address: 'demo-co', reason: 'Company renamed' }));

    await userEvent.click(screen.getByRole('button', { name: 'Send again' }));
    await userEvent.type(screen.getByLabelText('Owner’s email'), 'right@demo.test');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    dialog = await screen.findByRole('dialog', { name: 'Invite Demo Co’s owner again' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Typo in the email');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/owner-invite')[0]?.body).toEqual({ email: 'right@demo.test', reason: 'Typo in the email' }));
  }, 15_000);

  it('keeps private notes, and only their author can delete one', async () => {
    const note = { id: 'n1', at: '2026-07-01T10:00:00Z', kind: 'note', actorName: 'Olu Owner', action: null, reason: null, body: 'Called about seats', mine: true, before: null, after: null };
    reply('GET /workspaces/w1/timeline', { status: 200, body: [note, { ...note, id: 'n2', body: 'Someone else’s', mine: false }] });
    reply('POST /workspaces/w1/notes', { status: 201, body: {} });
    const { container } = as(owner, <WorkspacePage id="w1" tab="notes" />);
    expect(await screen.findByText('Called about seats')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByLabelText('New note'), 'Promised a call back');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/notes')[0]?.body).toEqual({ body: 'Promised a call back' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sent('DELETE', '/workspaces/w1/notes/n1')).toHaveLength(1));
  });

  it('shows daily usage, or says there is none yet', async () => {
    reply('GET /workspaces/w1/usage', { status: 200, body: [{ day: '2026-07-01', people: 3, activePeople: 2, storageBytes: 2048, mailSent: 5, aiCalls: 4, aiCostMicros: 1500000, errors: 1 }] });
    const usage = as(owner, <WorkspacePage id="w1" tab="usage" />);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getAllByText('$1.50').length).toBeGreaterThan(0);
    expect(await axeViolations(usage.container)).toEqual([]);
    usage.unmount();
    reply('GET /workspaces/w1/usage', { status: 200, body: [] });
    as(owner, <WorkspacePage id="w1" tab="usage" />);
    expect(await screen.findByText('No figures yet')).toBeInTheDocument();
  });

  it('a read-only member sees the workspace and no way to change it', async () => {
    const { container } = as(reader, <WorkspacesPage />);
    await screen.findByRole('link', { name: 'Demo Co' });
    for (const name of ['New workspace', 'Message admins']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    for (const tab of ['', 'plan', 'features', 'billing', 'notes', 'danger']) {
      const page = as(reader, <WorkspacePage id="w1" tab={tab} />);
      await screen.findByRole('heading', { name: 'Demo Co' });
      if (tab === 'plan' || tab === 'features' || tab === 'billing') await screen.findByRole('list', { name: tab === 'plan' ? 'Limits' : tab === 'features' ? 'Features' : 'Credits' }).catch(() => screen.findByText('Invoices'));
      for (const name of ['Rename', 'Change address', 'Save plan', 'Add override', 'End', 'Turn off', 'Turn on', 'Extend', 'Give credit', 'Add note', 'Suspend', 'Schedule deletion', 'Send link', 'Message admins']) {
        expect(screen.queryByRole('button', { name }), `${tab} ${name}`).toBeNull();
      }
      page.unmount();
    }
  }, 15_000);
});

describe('plans, features and billing', () => {
  it('shows what decided each feature and turns one off for this workspace until a date', async () => {
    reply('POST /workspaces/w1/overrides/feature', { status: 201, body: entitlements.overrides[0] });
    const { container } = as(owner, <WorkspacePage id="w1" tab="features" />);
    const features = await screen.findByRole('list', { name: 'Features' });
    expect(within(features).getByText('Plan')).toBeInTheDocument();
    expect(within(features).getByText('Switched off everywhere')).toBeInTheDocument();
    expect(within(features).getAllByRole('button')).toHaveLength(1); // a feature switched off everywhere can't be overridden
    await userEvent.type(screen.getByLabelText('Overrides end (optional)'), '2099-03-01');
    await userEvent.click(within(features).getByRole('button', { name: 'Turn off' }));
    const dialog = await screen.findByRole('dialog', { name: 'Turn studio off for Demo Co' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Customer asked');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() =>
      expect(sent('POST', '/workspaces/w1/overrides/feature')[0]?.body).toEqual({ feature: 'studio', enabled: false, endsAt: '2099-03-01T23:59:59Z', reason: 'Customer asked' }),
    );
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('shows limits against use, raises one with an end date, and ends an override', async () => {
    const { container } = as(owner, <WorkspacePage id="w1" tab="plan" />);
    const limits = await screen.findByRole('list', { name: 'Limits' });
    expect(within(limits).getByText('4 of 5')).toBeInTheDocument();
    expect(within(limits).getByText('80%')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Seats'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Add override' }));
    let dialog = await screen.findByRole('dialog', { name: 'Raise a limit for Demo Co' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Pilot for June');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add override' }));
    await waitFor(() =>
      expect(sent('POST', '/workspaces/w1/overrides/limit')[0]?.body).toEqual({ kind: 'seats', amount: 10, endsAt: null, reason: 'Pilot for June' }),
    );
    await userEvent.click(within(screen.getByRole('list', { name: 'Overrides' })).getByRole('button', { name: 'End' }));
    dialog = await screen.findByRole('dialog', { name: 'End this override' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Pilot over');
    await userEvent.click(within(dialog).getByRole('button', { name: 'End override' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/overrides/limit/o1/end')[0]?.body).toEqual({ reason: 'Pilot over' }));
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('gives a late-paying workspace more time and a credit, each with a reason', async () => {
    const { container } = as(owner, <WorkspacePage id="w1" tab="billing" />);
    expect(await screen.findByText('Day 9 since it failed')).toBeInTheDocument();
    expect(screen.getByText('Team, June')).toBeInTheDocument();
    expect(screen.getByText('No credits')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Extend' }));
    let dialog = await screen.findByRole('dialog', { name: 'Give Demo Co more time' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Card replaced');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Extend' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/payment/extend')[0]?.body).toEqual({ days: 7, reason: 'Card replaced' }));
    await userEvent.type(screen.getByLabelText('Amount ($)'), '12.50');
    await userEvent.click(screen.getByRole('button', { name: 'Give credit' }));
    dialog = await screen.findByRole('dialog', { name: 'Give Demo Co a credit' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Outage on 3 May');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Give credit' }));
    await waitFor(() => expect(sent('POST', '/workspaces/w1/credits')[0]?.body).toEqual({ amountCents: 1250, reason: 'Outage on 3 May' }));
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('edits a plan’s price, saying workspaces keep theirs until moved', async () => {
    const { container } = as(owner, <PlansPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Team' }));
    const price = screen.getByLabelText('Seat price ($ a month)');
    await userEvent.clear(price);
    await userEvent.type(price, '9');
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save Team' });
    expect(within(dialog).getByText(/keep the price they pay/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'New prices from July');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    await waitFor(() =>
      expect(sent('PUT', '/plans/team')[0]?.body).toMatchObject({ seatPriceCents: 900, storageGb: 50, features: { studio: false }, reason: 'New prices from July' }),
    );
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('switches a feature off everywhere and saves a flag rolled out to plans and a percentage', async () => {
    reply('POST /kill-switches', { status: 201, body: { target: 'feature:studio', reason: 'x', createdBy: 'Olu', createdAt: '2026-07-01T10:00:00Z' } });
    const { container } = as(owner, <FlagsPage />);
    expect(await screen.findByText('Nothing is switched off')).toBeInTheDocument();
    expect(screen.getByText('On for plans: team · 20% of workspaces')).toBeInTheDocument();
    await choose(screen.getByLabelText('Switch off'), 'studio');
    await userEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    let dialog = await screen.findByRole('dialog', { name: 'Switch off studio everywhere' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Incident 42');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Switch off everywhere' }));
    await waitFor(() => expect(sent('POST', '/kill-switches')[0]?.body).toEqual({ target: 'feature:studio', reason: 'Incident 42' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit the studio flag' }));
    const percent = screen.getByLabelText('And this share of all other workspaces (%)');
    await userEvent.clear(percent);
    await userEvent.type(percent, '50');
    await userEvent.click(screen.getByRole('button', { name: 'Save flag' }));
    dialog = await screen.findByRole('dialog', { name: 'Save the studio flag' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Wider rollout');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save flag' }));
    await waitFor(() =>
      expect(sent('PUT', '/flags/studio')[0]?.body).toEqual({ everyone: false, plans: ['team'], workspaces: [], percent: 50, reason: 'Wider rollout' }),
    );
    expect(await axeViolations(container)).toEqual([]);
  }, 15_000);

  it('lists late payments and AI cost against allowance, with a CSV download', async () => {
    reply('GET /billing', { status: 200, body: {
      subscriptions: 3, pastDue: 1, monthlyCents: 12000, credits: [],
      late: [{ workspaceId: 'w1', slug: 'demo', name: 'Demo Co', plan: 'team', status: 'active', failedAt: '2026-06-20T00:00:00Z', graceDays: 0, day: 9, stage: 'read_only' }],
    } });
    reply('GET /ai-cost', { status: 200, body: {
      from: '2026-07-01', to: '2026-07-20', totalMicros: 12000000,
      workspaces: [{ workspaceId: 'w1', workspaceName: 'Demo Co', plan: 'team', costMicros: 12000000, allowanceMicros: 10000000 }],
      rows: [{ workspaceId: 'w1', workspaceName: 'Demo Co', month: '2026-07-01', model: 'anthropic:model-a', feature: 'assistant', agentId: null, agentName: null, calls: 40, costMicros: 12000000 }],
    } });
    const { container } = as(owner, <BillingPage />);
    const late = await screen.findByRole('list', { name: 'Late payments' });
    expect(within(late).getByRole('link', { name: 'Demo Co' })).toHaveAttribute('href', '/workspaces/w1/billing');
    expect(within(late).getByText('Read-only, day 9')).toBeInTheDocument();
    expect(await screen.findByText('Used up')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download CSV' }).getAttribute('href')).toMatch(/^\/api\/v1\/platform\/ai-cost\.csv\?from=/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('a read-only member sees plans, flags and billing but can’t change them', async () => {
    reply('GET /billing', { status: 200, body: { subscriptions: 0, pastDue: 0, monthlyCents: 0, credits: [], late: [] } });
    reply('GET /ai-cost', { status: 200, body: { from: '2026-07-01', to: '2026-07-20', totalMicros: 0, workspaces: [], rows: [] } });
    const a = as(reader, <PlansPage />);
    await screen.findByText('Trial');
    for (const name of ['New plan', 'Edit Team']) expect(screen.queryByRole('button', { name })).toBeNull();
    a.unmount();
    const b = as(reader, <FlagsPage />);
    await screen.findByText('Nothing is switched off');
    for (const name of ['Switch off', 'Edit the studio flag', 'Remove']) expect(screen.queryByRole('button', { name })).toBeNull();
    b.unmount();
    as(reader, <BillingPage />);
    expect(await screen.findByText('No late payments')).toBeInTheDocument();
    expect(await screen.findByText('No AI use in these dates')).toBeInTheDocument();
  });
});

describe('overview, users and messages', () => {
  it('shows the totals and links each problem to its workspace', async () => {
    reply('GET /overview', { status: 200, body: {
      workspaces: 4, active: 3, suspended: 1, deleting: 0, trials: 2, people: 40, activeYesterday: 12, newLast30Days: 3, newPrevious30Days: 1, aiCostMicrosThisMonth: 2500000,
      growth: [{ day: '2026-06-02', people: 30, activePeople: 10, newWorkspaces: 0 }, { day: '2026-07-01', people: 40, activePeople: 12, newWorkspaces: 1 }],
      attention: [{ workspaceId: 'w1', slug: 'demo', name: 'Demo Co', kind: 'owner_not_joined', detail: 'No owner has joined yet.' }],
    } });
    const { container } = as(owner, <OverviewPage />);
    expect(await screen.findByRole('link', { name: 'Demo Co' })).toHaveAttribute('href', '/workspaces/w1');
    expect(screen.getByText('Owner never joined')).toBeInTheDocument();
    expect(screen.getByText(/\+10 since/)).toBeInTheDocument();
    expect(screen.getByText('$2.50')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('finds a login by email and clears its lock with a reason', async () => {
    reply('GET /logins', problem(404, 'not_found', 'No login.'), { status: 200, body: {
      userId: 'u1', email: 'amara@demo.test', name: 'Amara Okafor', twoStep: false, lastSignIn: null, createdAt: '2026-01-01T00:00:00Z',
      workspaces: [{ workspaceId: 'w1', slug: 'demo', name: 'Demo Co', kind: 'member', status: 'active' }],
    } });
    const { container } = as(owner, <UsersPage />);
    expect(screen.getByText('Look someone up')).toBeInTheDocument();
    const email = screen.getByLabelText('Email address');
    await userEvent.type(email, 'amara@demo.tst');
    await userEvent.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByText('No login with that email')).toBeInTheDocument();
    await userEvent.clear(email);
    await userEvent.type(email, 'amara@demo.test');
    await userEvent.click(screen.getByRole('button', { name: 'Find' }));
    expect(await screen.findByRole('link', { name: 'Demo Co' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Clear lock' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear Amara Okafor’s sign-in lock in Demo Co' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Locked out, ticket 9');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear lock' }));
    await waitFor(() => expect(sent('POST', '/logins/unlock')[0]?.body).toEqual({ email: 'amara@demo.test', workspaceId: 'w1', reason: 'Locked out, ticket 9' }));
  }, 15_000);

  it('a read-only member can look a login up but not act on it', async () => {
    reply('GET /logins', { status: 200, body: {
      userId: 'u1', email: 'amara@demo.test', name: 'Amara Okafor', twoStep: true, lastSignIn: null, createdAt: '2026-01-01T00:00:00Z',
      workspaces: [{ workspaceId: 'w1', slug: 'demo', name: 'Demo Co', kind: 'member', status: 'active' }],
    } });
    as(reader, <UsersPage />);
    await userEvent.type(screen.getByLabelText('Email address'), 'amara@demo.test');
    await userEvent.click(screen.getByRole('button', { name: 'Find' }));
    await screen.findByRole('link', { name: 'Demo Co' });
    for (const name of ['Clear lock', 'Send reset link', 'End all sessions']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('messages admins only after showing how many it reaches', async () => {
    reply('POST /messages/preview', { status: 200, body: { recipients: 2, workspaces: 1, sample: ['Amara Okafor <amara@demo.test>, Demo Co'] } });
    reply('POST /messages', { status: 200, body: { id: 'm1', recipients: 2, delivered: 2 } });
    as(owner, <WorkspacePage id="w1" tab="" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Message admins' }));
    const dialog = await screen.findByRole('dialog', { name: 'Message Demo Co’s admins' });
    await userEvent.type(within(dialog).getByLabelText('Subject'), 'Maintenance');
    await userEvent.type(within(dialog).getByLabelText('Message'), 'Down for ten minutes on Sunday.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));
    expect(await within(dialog).findByText('Reaches 2 people in 1 workspace.')).toBeInTheDocument();
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.type(within(dialog).getByLabelText('Subject'), '!');
    expect(within(dialog).getByRole('button', { name: 'Preview' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Preview' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Send to 2 people' }));
    await waitFor(() => expect(sent('POST', '/messages')[0]?.body).toEqual({ workspaceId: 'w1', plan: null, subject: 'Maintenance!', body: 'Down for ten minutes on Sunday.', confirmRecipients: 2 }));
  }, 15_000);
});

describe('staff, approvals and the audit log', () => {
  it('invites with a role and reason, and says when a change needs approval', async () => {
    reply('POST /staff/invitations', { status: 200, body: { approval, link: null } });
    const { container } = as(owner, <StaffPage />);
    expect(await screen.findByText('No two-step yet')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'two@cb.test');
    await choose(within(dialog).getByLabelText('Role'), /^Owner/);
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Second owner');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(sent('POST', '/staff/invitations')[0]?.body).toEqual({ email: 'two@cb.test', role: 'owner', reason: 'Second owner' }));
  }, 15_000);

  it('approves someone else’s request, but not your own', async () => {
    reply('GET /approvals', { status: 200, body: [approval, { ...approval, id: 'a2', summary: 'Lift the hold', mine: true }] });
    reply('POST /approvals/a1/approve', { status: 200, body: { approval, link: null } });
    const { container } = as(owner, <ApprovalsPage />);
    expect(await screen.findByRole('button', { name: 'Approve: Lift the hold' })).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: `Approve: ${approval.summary}` }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(sent('POST', '/approvals/a1/approve')).toHaveLength(1));
  });

  it('a lone Owner waits a day', () => {
    const alone = { ...approval, mine: true, needsSecond: false, readyAt: '2026-07-02T10:00:00Z' };
    expect(blockedBecause(alone, new Date('2026-07-01T12:00:00Z'))).toMatch(/waits until/);
    expect(blockedBecause(alone, new Date('2026-07-02T12:00:00Z'))).toBeNull();
  });

  it('shows who did what, why, and what changed', async () => {
    reply('GET /audit', { status: 200, body: [{ id: 'e1', occurredAt: '2026-07-01T10:00:00Z', actorName: 'Olu Owner', actorRole: 'owner', action: 'workspace.plan_changed', workspaceId: 'w1',
      workspaceSlug: 'demo', workspaceName: 'Demo Co', target: null, reason: 'Bought more seats', before: '{"plan":"trial"}', after: '{"plan":"growth"}', ip: '10.0.0.1' }] });
    const { container } = as(owner, <StaffAuditPage />);
    expect(await screen.findByText(/Workspace plan changed/)).toBeInTheDocument();
    expect(screen.getByText('plan: trial → growth')).toBeInTheDocument();
    expect(screen.getByText('Bought more seats')).toBeInTheDocument();
    expect(changes('{"off":"studio"}', '{"off":""}')).toBe('off: studio → none');
    expect(changes('{"status":"active"}', '{"status":"suspended","graceDays":30}')).toBe('status: active → suspended, graceDays: 30');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows new recovery codes once', async () => {
    reply('POST /account/recovery-codes', { status: 200, body: { recoveryCodes: ['aaaaa-bbbbb'] } });
    const { container } = as(owner, <AccountPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Get new codes' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Get new codes' }));
    expect(await screen.findByText('aaaaa-bbbbb')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('operations', () => {
  const health = {
    schemaVersion: '56', version: '1.4.0', database: true, workspaces: 1, suspended: 0, outboxPending: 3, outboxDead: 1, integrationsFailing: 0, filesToRemove: 0,
    notes: ['The job MailSyncWorker.sendTick has stopped.'],
    services: [{ name: 'Database', state: 'ok', detail: null }, { name: 'Virus scanner', state: 'down', detail: 'Connection refused' }],
    jobs: [{ job: 'MailSyncWorker.sendTick', lastStartedAt: '2026-07-01T10:00:00Z', lastFinishedAt: '2026-07-01T10:00:01Z', lastOk: true, lastError: null, lastGapSeconds: 10, runs: 40, stopped: true }],
  };
  const dead = [{ id: 'e1', workspaceId: 'w1', workspaceSlug: 'demo', type: 'task.assigned', createdAt: '2026-07-01T10:00:00Z', attempts: 10, lastError: 'Timed out' }];
  const report = {
    id: 'r1', reporterEmail: 'someone@else.test', workspaceAddress: 'demo.companybrain.app', workspaceId: 'w1', workspaceSlug: 'demo', workspaceName: 'Demo Co',
    category: 'phishing', details: 'A fake sign-in page.', status: 'open', action: null, handledBy: null, handledAt: null, createdAt: '2026-07-01T10:00:00Z',
  };
  const settings = { signupOpen: false, defaultPlan: 'trial', trialDays: 14, reservedAddresses: ['press'], updatedBy: 'Install', updatedAt: '2026-07-01T10:00:00Z' };
  const terms = [{ version: '2026-12-draft', summary: 'Placeholder', body: 'Draft text', publishedAt: '2026-07-01T10:00:00Z', publishedBy: 'Install' }];

  beforeEach(() => {
    reply('GET /health', { status: 200, body: health });
    reply('GET /events/dead', { status: 200, body: dead });
    reply('GET /pauses', { status: 200, body: [] });
    reply('GET /integrations/failing', { status: 200, body: [] });
    reply('GET /abuse-reports', { status: 200, body: [report] });
    reply('GET /settings', { status: 200, body: settings });
    reply('GET /terms', { status: 200, body: terms });
  });

  it('shows services, a stopped job and failed events, retries one and pauses AI everywhere with a reason', async () => {
    const { container } = as(owner, <OperationsPage />);
    expect(await screen.findByText('The job MailSyncWorker.sendTick has stopped.')).toBeInTheDocument();
    expect(screen.getByText('Connection refused')).toBeInTheDocument();
    expect(screen.getByText('Every connection is working.')).toBeInTheDocument();
    expect(screen.queryByText(/payload/i)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: /^Retry task\.assigned/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Retry task.assigned' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Provider is back');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(sent('POST', '/events/retry')[0]?.body).toEqual({ workspaceId: null, ids: ['e1'], reason: 'Provider is back' }));

    await userEvent.click(screen.getByRole('button', { name: 'Pause AI everywhere' }));
    dialog = await screen.findByRole('dialog', { name: 'Pause AI for every workspace' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Model provider outage');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Pause everywhere' }));
    await waitFor(() => expect(sent('POST', '/pauses')[0]?.body).toEqual({ kind: 'ai', reason: 'Model provider outage' }));
  });

  it('closes an abuse report with what was done', async () => {
    const { container } = as(owner, <AbusePage />);
    expect(await screen.findByText('A fake sign-in page.')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close this report' });
    await choose(within(dialog).getByLabelText('What you did'), 'Warned the workspace');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Owner removed the page');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close report' }));
    await waitFor(() => expect(sent('POST', '/abuse-reports/r1/close')[0]?.body).toEqual({ action: 'warned', reason: 'Owner removed the page' }));
  });

  it('opens sign-up with a reason, and a read-only member can only look', async () => {
    const page = as(owner, <SettingsPage />);
    const signup = await screen.findByLabelText('Anyone can sign up');
    expect(signup).not.toBeChecked();
    expect(await axeViolations(page.container)).toEqual([]);
    await userEvent.click(signup);
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save platform settings' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Opening to the public');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent('PUT', '/settings')[0]?.body).toEqual({ signupOpen: true, defaultPlan: 'trial', trialDays: 14, reservedAddresses: ['press'], reason: 'Opening to the public' }),
    );
    page.unmount();
    as(reader, <SettingsPage />);
    expect(await screen.findByLabelText('Anyone can sign up')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
  });

  it('a read-only member sees operations without pause or retry buttons', async () => {
    as(reader, <OperationsPage />);
    await screen.findByText('Connection refused');
    for (const name of ['Pause AI everywhere', 'Pause mail everywhere', 'Retry all']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Retry task/ })).toBeNull();
  });
});

describe('support access', () => {
  const grant = {
    id: 'g1', status: 'active', areas: ['work'], hours: 4, reason: 'Our board view is broken', staffId: null, requestedBy: null, offered: true,
    decidedBy: 'Amara Okafor', createdAt: '2026-07-01T10:00:00Z', decidedAt: '2026-07-01T10:00:00Z', expiresAt: '2099-01-01T00:00:00Z', revokedAt: null, usable: true,
  };
  const session = {
    id: 'ss1', grantId: 'g1', staffName: 'Sam Support', areas: ['work'], startedAt: '2026-07-01T10:05:00Z', enteredAt: '2026-07-01T10:05:10Z',
    endsAt: '2099-01-01T00:00:00Z', endedAt: null, endReason: null, views: 2,
  };

  it('starts a session on access the workspace gave, lists what a session opened and checks a permission without showing content', async () => {
    reply('GET /workspaces/w1/support', { status: 200, body: { grants: [grant], sessions: [session] } });
    reply('POST /workspaces/w1/support/sessions', {
      status: 200, body: { sessionId: 'ss2', url: 'http://demo.localhost:3000/support/enter?token=t1', endsAt: '2099-01-01T00:00:00Z', areas: ['work'] },
    });
    reply('GET /workspaces/w1/support/sessions/ss1/views', {
      status: 200,
      body: [
        { path: '/api/v1/work/projects', firstAt: '2026-07-01T10:06:00Z', times: 3 },
        { path: '/api/v1/work/tasks/by-key/ENG-12', firstAt: '2026-07-01T10:07:00Z', times: 1 },
      ],
    });
    reply('POST /workspaces/w1/support/permission-check', {
      status: 200, body: { allowed: false, rule: 'It’s private, and not shared with them or any team they’re in.', resourceType: 'project', level: null },
    });
    const view = as(owner, <WorkspacePage id="w1" tab="support" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Start session' }));
    let dialog = await screen.findByRole('dialog', { name: 'Start a support session in Demo Co' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Customer reported a broken board');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start session' }));
    expect(await screen.findByRole('link', { name: 'Open it on the workspace’s address' })).toHaveAttribute('href', 'http://demo.localhost:3000/support/enter?token=t1');
    expect(sent('POST', '/workspaces/w1/support/sessions')[0]!.body).toEqual({ grantId: 'g1', reason: 'Customer reported a broken board' });

    await userEvent.click(screen.getByRole('button', { name: 'Pages opened' }));
    expect(await screen.findByText('Projects list')).toBeInTheDocument();
    expect(screen.getByText('Task ENG-12')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Projects list' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Check a permission' }));
    dialog = await screen.findByRole('dialog', { name: 'Check a permission' });
    await userEvent.type(within(dialog).getByLabelText('Their email'), 'kofi@demo.test');
    await userEvent.type(within(dialog).getByLabelText('Link'), 'http://demo.localhost:3000/work/projects/p1');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'They say they cannot see the project');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('No, kofi@demo.test can’t open it.')).toBeInTheDocument();
    expect(sent('POST', '/workspaces/w1/support/permission-check')[0]!.body).toEqual({
      email: 'kofi@demo.test', link: 'http://demo.localhost:3000/work/projects/p1', reason: 'They say they cannot see the project',
    });
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('a read-only member sees support access without ask, start or check buttons', async () => {
    reply('GET /workspaces/w1/support', { status: 200, body: { grants: [grant], sessions: [] } });
    as(reader, <WorkspacePage id="w1" tab="support" />);
    await screen.findByText('Offered by the workspace');
    for (const name of ['Start session', 'Ask for access', 'Check a permission']) expect(screen.queryByRole('button', { name })).toBeNull();
  });
});
