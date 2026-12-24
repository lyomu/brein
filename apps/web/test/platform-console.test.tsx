import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { AccountPage } from '@/components/platform/account-page';
import { ApprovalsPage, blockedBecause } from '@/components/platform/approvals-page';
import { StaffAuditPage, changes } from '@/components/platform/audit-page';
import { ConsoleShell, consoleNav, StaffProvider } from '@/components/platform/console-shell';
import { StaffJoin } from '@/components/platform/public-pages';
import { StaffPage } from '@/components/platform/staff-page';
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
  permissions: ['VIEW', 'WORKSPACE_MANAGE', 'BILLING_MANAGE', 'FLAGS_MANAGE', 'WORKSPACE_DELETE', 'STAFF_MANAGE'],
};
const reader: StaffMe = { ...owner, id: 's2', name: 'Rae Reader', role: 'read_only', permissions: ['VIEW'] };
const workspace = {
  id: 'w1', slug: 'demo', name: 'Demo Co', plan: 'team', status: 'active', seatLimit: 5, licenceExpiresAt: null, flags: {}, deletionRequestedAt: null, deleteAfter: null,
  members: 3, tasks: 12, aiCostMicros: 1500000, aiCalls: 4, lastActive: null, outboxPending: 0, outboxDead: 0, integrationsFailing: 0, holdId: null, holdReason: null,
};
const approval: Approval = {
  id: 'a1', action: 'delete_workspace', summary: 'Delete the workspace Demo Co (demo) for good', reason: 'Contract ended', requestedBy: 'Sam', mine: false,
  createdAt: '2026-07-01T10:00:00Z', needsSecond: true, readyAt: '2026-07-01T10:00:00Z', expiresAt: '2099-07-08T10:00:00Z', status: 'pending', decidedBy: null, decidedAt: null,
};

beforeEach(() => {
  state.calls.length = 0;
  state.replies.clear();
  reply('GET /operations', { status: 200, body: [workspace] });
  reply('GET /health', { status: 200, body: { schemaVersion: '49', database: true, workspaces: 1, suspended: 0, outboxPending: 0, outboxDead: 0, integrationsFailing: 0, filesToRemove: 0, notes: [] } });
  reply('GET /features', { status: 200, body: [{ key: 'studio', description: 'AI studio' }] });
  reply('GET /deletions', { status: 200, body: [] });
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
  it('suspends with a reason, asking for a fresh code when the API wants one', async () => {
    reply('POST /tenants/w1/suspend', problem(428, 'fresh_code_required', 'Enter a code.'), { status: 200, body: {} });
    as(owner, <WorkspacesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Manage Demo Co' }));
    await userEvent.click(screen.getByRole('button', { name: 'Suspend' }));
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
    reply('GET /operations', { status: 200, body: [{ ...workspace, status: 'suspended', deletionRequestedAt: '2026-01-01T00:00:00Z', deleteAfter: '2026-01-31T00:00:00Z' }] });
    reply('POST /tenants/w1/delete', { status: 202, body: approval });
    as(owner, <WorkspacesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Manage Demo Co' }));
    const seats = screen.getByLabelText('Seat limit');
    await userEvent.clear(seats);
    await userEvent.type(seats, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    let dialog = await screen.findByRole('dialog', { name: 'Change Demo Co’s plan' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Bought more seats');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    await waitFor(() => expect(sent('PUT', '/tenants/w1/plan')[0]?.body).toMatchObject({ plan: 'team', seatLimit: 8, reason: 'Bought more seats' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Delete for good' }));
    dialog = await screen.findByRole('dialog', { name: 'Delete Demo Co for good' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Contract ended');
    const go = within(dialog).getByRole('button', { name: 'Ask for approval' });
    expect(go).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Type demo to confirm'), 'demo');
    await userEvent.click(go);
    await waitFor(() => expect(sent('POST', '/tenants/w1/delete')[0]?.body).toEqual({ confirm: 'demo', reason: 'Contract ended' }));
  });

  it('a read-only member sees the list and no way to change it', async () => {
    const { container } = as(reader, <WorkspacesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Manage Demo Co' }));
    for (const name of ['New workspace', 'Suspend', 'Save plan', 'Save features', 'Schedule deletion', 'Send link']) {
      expect(screen.queryByRole('button', { name, hidden: true })).toBeNull();
    }
    expect(await axeViolations(container)).toEqual([]);
  });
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
