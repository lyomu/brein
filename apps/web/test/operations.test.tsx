import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AssetPage } from '@/components/operations/asset-page';
import { AssetsPage } from '@/components/operations/assets-page';
import { FinancePage } from '@/components/operations/finance-page';
import { PeopleOpsPage } from '@/components/operations/people-ops-page';
import { fieldKey } from '@/components/operations/request-forms';
import { RequestPage } from '@/components/operations/request-page';
import { RequestsPage } from '@/components/operations/requests-page';
import { WorkflowsPage } from '@/components/operations/workflows-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ permissions: [] as string[], calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const data: Record<string, unknown> = {
    '/forms': [{ id: 'f1', name: 'Laptop request', category: 'it', description: '', slaHours: 24, handlerTeamId: null, published: true, fields: [{ key: 'what', label: 'What do you need?', type: 'text', required: true, options: [] }] }],
    '/requests/mine': [],
    '/requests/queue': [{ id: 'q1', formId: 'f1', formName: 'Laptop request', title: 'Laptop request: VPN', requesterId: 'm2', requesterName: 'Kofi Mensah', data: { what: 'VPN' }, status: 'open', priority: 'urgent', assigneeId: null, assigneeName: null, dueAt: '2026-01-01T10:00:00Z', overdue: true, escalated: false, createdAt: '2025-12-31T10:00:00Z', resolvedAt: null, canHandle: true }],
    '/requests/q1/comments': [{ id: 'k1', authorName: 'Kofi Mensah', body: 'Any news?', createdAt: '2026-01-01T10:00:00Z' }],
    '/requests/report?days=30': { days: 30, opened: 4, finished: 3, openNow: 1, overdueNow: 1, averageHours: 5, withinDeadlinePercent: 75, byForm: [{ name: 'Laptop request', count: 4 }], byPriority: [{ name: 'urgent', count: 4 }], byAssignee: [{ name: 'Nobody', count: 4 }] },
    '/lifecycle': [
      { id: 'p2', personId: 'm3', personName: 'Priya Raman', kind: 'offboarding', startDate: '2026-04-02', status: 'done', items: [{ id: 'i2', title: 'Return the laptop', assigneeId: 'm3', assigneeName: 'Priya Raman', dueDate: null, done: true }] },
      { id: 'p1', personId: 'm2', personName: 'Kofi Mensah', kind: 'onboarding', startDate: '2026-03-02', status: 'open', items: [{ id: 'i1', title: 'Sign the handbook', assigneeId: 'm2', assigneeName: 'Kofi Mensah', dueDate: null, done: false }] },
    ],
    '/leave/types': [{ id: 'lt', name: 'Annual', daysPerYear: 20 }],
    '/leave/balances': [{ typeId: 'lt', type: 'Annual', allowed: 20, used: 3, remaining: 17 }],
    '/leave': [{ id: 'l1', personId: 'm3', personName: 'Priya Raman', typeId: 'lt', type: 'Annual', from: '2026-03-02', to: '2026-03-02', days: 1, reason: '', status: 'pending', canDecide: true, decisionNote: '', approverName: null }],
    '/reviews/cycles': [{ id: 'y1', name: 'H1 review', startsOn: '2026-01-01', endsOn: '2026-06-30', status: 'open' }],
    '/reviews': [{ id: 'v1', cycleId: 'y1', cycleName: 'H1 review', revieweeId: 'm2', revieweeName: 'Kofi Mensah', reviewerId: 'm1', reviewerName: 'Amara Okafor', rating: 4, notes: 'Strong half', status: 'submitted' }],
    '/one-on-ones': [{ id: 'o1', managerId: 'm1', managerName: 'Amara Okafor', reportId: 'm2', reportName: 'Kofi Mensah', scheduledFor: '2026-01-05', agenda: 'Career plans', notes: '' }],
    '/assets': [{ id: 's1', name: 'Laptop', tag: 'A-1', category: 'device', status: 'in_use', assignedTo: 'm2', assignedName: 'Tomas Herrera', purchasedOn: null, costCents: null, warrantyUntil: null, notes: '', nextMaintenance: '2026-01-01' }],
    '/licences': [{ id: 'c1', name: 'Design tool', vendor: '', seats: 5, seatsUsed: 1, renewsOn: null, costCents: null, mine: false, notes: '' }],
    '/licences/c1/seats': [{ personId: 'm2', name: 'Kofi Mensah' }],
    '/budgets': [{ id: 'b1', name: 'Team lunch', year: 2026, amountCents: 10000, ownerId: 'm2', ownerName: 'Kofi Mensah', departmentId: null, spentCents: 4000, pendingCents: 0, remainingCents: 6000 }],
    '/expenses': [{ id: 'e1', requesterId: 'm4', requesterName: 'Zainab Yusuf', budgetId: 'b1', budgetName: 'Team lunch', amountCents: 9000, category: 'Food', description: '', status: 'pending', overBudget: true, canDecide: true, decisionNote: '', decidedByName: null, requestedOn: '2026-03-01' }],
  };
  data['/requests/q1'] = (data['/requests/queue'] as unknown[])[0];
  data['/assets/s1'] = { asset: (data['/assets'] as unknown[])[0], maintenance: [{ id: 'x1', title: 'Clean the fan', dueOn: '2026-01-01', everyMonths: 6, doneOn: null, costCents: null, note: '' }], history: [{ id: 'h1', kind: 'assigned', detail: '', personName: 'Tomas Herrera', actorName: 'Amara Okafor', createdAt: '2026-01-01T10:00:00Z' }] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/automation/rules') && method === 'GET') return json([{ id: 'r1', name: 'Tell the owner', enabled: true, trigger: 'request.created', conditions: [], actions: [], webhookToken: null, publishedVersion: 2, draftVersion: 3, schedule: null, nextRunAt: null, stepCount: 3, lastRunAt: '2026-03-01T10:00:00Z', lastRunStatus: 'succeeded' }]);
    if (url.endsWith('/automation/runs')) return json([{ id: 'u1', ruleId: 'r1', ruleName: 'Tell the owner', trigger: 'request.created', status: 'waiting', log: ['notify: Notified Kofi Mensah'], startedAt: '2026-03-01T10:00:00Z', finishedAt: null, version: 2, wakeAt: null }]);
    if (url.endsWith('/automation/approvals')) return json([{ id: 'a1', runId: 'u1', title: 'Approve APR-1?', ruleName: 'Big work', status: 'pending', comment: '', createdAt: '2026-03-01T10:00:00Z' }]);
    const path = url.split('/api/v1/operations')[1];
    if (method === 'GET' && path !== undefined && path in data) return json(data[path]);
    if (method === 'GET') return json([]);
    return json({});
  }) as typeof fetch;
});

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: state.permissions }), can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p) }));

const sent = (method: string, path: string) => state.calls.find((c) => c.method === method && c.url.endsWith(path))?.body;
beforeEach(() => { state.calls = []; state.permissions = ['members.view', 'org.manage']; });

describe('operations screens', () => {
  it('lists workflows, decides an approval and stops a waiting run', async () => {
    const { container } = render(<WorkflowsPage />);
    const row = (await screen.findByRole('link', { name: 'Tell the owner' })).closest('tr')!;
    expect(within(row).getByText('Unpublished changes')).toBeInTheDocument();
    expect(within(row).getByText('A service request is sent')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole('tab', { name: /Waiting for you/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Approve Approve APR-1?' }));
    await waitFor(() => expect(sent('POST', '/approvals/a1')).toMatchObject({ approve: true }));

    await userEvent.click(screen.getByRole('tab', { name: 'Run history' }));
    expect(await screen.findByText('notify: Notified Kofi Mensah')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stop the run of Tell the owner' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/runs/u1/cancel'))).toBe(true));
  });

  it('fills in a form with a priority and sends the request', async () => {
    const { container } = render(<RequestsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in Laptop request' }));
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(await screen.findByLabelText(/What do you need/), 'A laptop');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(sent('POST', '/forms/f1/submit')).toEqual({ data: { what: 'A laptop' }, priority: 'normal' }));
  });

  it('works the queue and shows the report', async () => {
    const { container } = render(<RequestsPage tab="queue" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start Laptop request: VPN' }));
    await waitFor(() => expect(sent('PATCH', '/requests/q1')).toEqual({ status: 'in_progress', assigneeId: 'm1' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Report' }));
    expect(await screen.findByText('75%')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('builds a form', async () => {
    render(<RequestsPage tab="forms" />);
    await userEvent.click(await screen.findByRole('button', { name: /New form/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Desk move');
    await userEvent.type(within(dialog).getByLabelText('Question 1'), 'Which floor?');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add form' }));
    await waitFor(() => expect(sent('POST', '/forms')).toMatchObject({ name: 'Desk move', published: true, fields: [{ key: 'which_floor', label: 'Which floor?', type: 'text', required: true, options: [] }] }));
  });

  it('names form questions the way the API accepts, without repeats', () => {
    expect(fieldKey('What do you need?', [])).toBe('what_do_you_need');
    expect(fieldKey('2nd choice', [])).toBe('nd_choice');
    expect(fieldKey('???', ['question'])).toBe('question_2');
    expect(fieldKey('A very long question that goes on and on and on', ['x'])).toMatch(/^[a-z][a-z0-9_]{0,30}$/);
  });

  it('lets people tick only their own steps', async () => {
    state.permissions = ['members.view'];
    render(<PeopleOpsPage />);
    expect(await screen.findByLabelText('Sign the handbook for Kofi Mensah')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Add step/ })).toBeNull();
  });

  it('opens one request, and comments on it', async () => {
    const { container } = render(<RequestPage id="q1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Laptop request: VPN' })).toBeInTheDocument();
    expect(await screen.findByText('Any news?')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByLabelText('Add a comment'), 'On its way');
    await userEvent.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(sent('POST', '/requests/q1/comments')).toEqual({ body: 'On its way' }));
  });

  it('puts unfinished checklists first and ticks a step', async () => {
    const { container } = render(<PeopleOpsPage />);
    const step = await screen.findByLabelText('Sign the handbook for Kofi Mensah');
    expect(screen.getAllByRole('region', { name: /Joining|Leaving/ }).map((r) => r.getAttribute('aria-label'))).toEqual(['Joining: Kofi Mensah', 'Leaving: Priya Raman']);
    expect(screen.queryByText('Return the laptop')).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(step);
    await waitFor(() => expect(sent('PUT', '/lifecycle/items/i1')).toEqual({ done: true }));
  });

  it('shows balances and decides leave', async () => {
    const { container } = render(<PeopleOpsPage tab="leave" />);
    expect(await screen.findByText('17 left')).toBeInTheDocument();
    expect(await screen.findByText(/\(1 day\)/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Approve leave for Priya Raman' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(sent('POST', '/leave/l1/decision')).toMatchObject({ approve: true }));
  });

  it('groups reviews by cycle with notes to open, and lists one-to-ones', async () => {
    const { container } = render(<PeopleOpsPage tab="reviews" />);
    expect(await screen.findByRole('heading', { name: /H1 review/ })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Notes about Kofi Mensah' }));
    expect(screen.getByText('Strong half')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('tab', { name: 'One-to-ones' }));
    expect(await screen.findByText('Career plans')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows assets and gives back a licence seat', async () => {
    const { container } = render(<AssetsPage />);
    expect(await screen.findByRole('link', { name: 'Laptop' })).toHaveAttribute('href', '/operations/assets/s1');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('tab', { name: 'Licences' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Seats of Design tool' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Take back the seat of Kofi Mensah' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/licences/c1/seats/m2'))).toBe(true));
  });

  it('opens one asset with its history, and marks maintenance done', async () => {
    const { container } = render(<AssetPage id="s1" />);
    expect(await screen.findByText('Given to Tomas Herrera')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Mark Clean the fan done' }));
    await userEvent.type(await screen.findByLabelText(/Cost/), '12.50');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark done' }));
    await waitFor(() => expect(sent('POST', '/assets/s1/maintenance/x1/done')).toMatchObject({ costCents: 1250 }));
  });

  it('declines an over-budget expense with a reason, and shows budgets', async () => {
    const { container } = render(<FinancePage />);
    expect(await screen.findByText('Over budget')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Decline Food from Zainab Yusuf' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Why not?'), 'Next month');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(sent('POST', '/expenses/e1/decision')).toEqual({ approve: false, note: 'Next month' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Budgets' }));
    expect(await screen.findByText('Team lunch')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
