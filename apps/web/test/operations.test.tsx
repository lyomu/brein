import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { OrderForm } from '@/components/business/procurement-forms';
import { ProcurementSettings } from '@/components/business/procurement-settings';
import { ApprovalsPage } from '@/components/operations/approvals-inbox';
import { AssetPage } from '@/components/operations/asset-page';
import { AssetsPage } from '@/components/operations/assets-page';
import { EquipmentSection } from '@/components/operations/equipment-section';
import { LicencePage } from '@/components/operations/licence-page';
import { BudgetPage, ExpensePage } from '@/components/operations/finance-detail';
import { FinancePage } from '@/components/operations/finance-page';
import { OperationsHomePage } from '@/components/operations/operations-home';
import { LeavePage } from '@/components/operations/people-leave';
import { OnboardingPage } from '@/components/operations/people-onboarding';
import { OneOnOnePage } from '@/components/operations/people-one-on-ones';
import { ReviewPage, ReviewsPage } from '@/components/operations/people-reviews';
import { fieldKey } from '@/components/operations/request-forms';
import { RequestPage } from '@/components/operations/request-page';
import { RequestsPage } from '@/components/operations/requests-page';
import { WorkflowsPage } from '@/components/operations/workflows-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ permissions: [] as string[], calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const today = new Date().toLocaleDateString('en-CA');
  const at = '2026-03-01T10:00:00Z';
  const request = { id: 'q1', formId: 'f1', formName: 'Laptop request', formCategory: 'it', title: 'Laptop request: VPN', requesterId: 'm2', requesterName: 'Kofi Mensah', data: { what: 'VPN' }, status: 'open', priority: 'urgent', assigneeId: null, assigneeName: null, dueAt: '2026-01-01T10:00:00Z', firstResponseDueAt: '2025-12-31T16:00:00Z', firstRespondedAt: null, waitingSince: null, warned: false, overdue: true, escalated: false, createdAt: '2025-12-31T10:00:00Z', resolvedAt: null, canHandle: true };
  const steps = [
    { id: 's1', approver: 'owner', position: 1, status: 'approved', decidedBy: 'm2', decidedByName: 'Kofi Mensah', decidedAt: at, note: '' },
    { id: 's2', approver: 'manager', position: 2, status: 'pending', decidedBy: null, decidedByName: null, decidedAt: null, note: '' },
  ];
  const expense = { id: 'e1', requesterId: 'm4', requesterName: 'Zainab Yusuf', budgetId: 'b1', budgetName: 'Team lunch', amountCents: 9000, currency: 'USD', fxRate: 1, taxCents: 0, homeAmountCents: 9000, category: 'Food', description: '', status: 'pending', overBudget: true, canDecide: true, decisionNote: '', decidedByName: null, requestedOn: '2026-03-01', requestedAt: at, waitingOn: 'manager', paidAt: null, spentOn: '2026-02-28', merchant: '', paymentReference: '', canEdit: false, canResubmit: false, lines: [{ id: 'el1', category: 'Food', description: '', amountCents: 9000, taxCents: 0 }] };
  const budget = { id: 'b1', name: 'Team lunch', year: 2026, amountCents: 10000, ownerId: 'm2', ownerName: 'Kofi Mensah', departmentId: null, spentCents: 4000, pendingCents: 9000, remainingCents: 6000 };
  const leaveItem = { kind: 'leave', id: 'l1', title: 'Priya Raman asks for annual leave', detail: '2 Mar · 1 day', requesterName: 'Priya Raman', amountCents: null, currency: null, homeAmountCents: null, at, link: '/operations/people/leave', waitingOn: null, steps: [] };
  const expenseItem = { kind: 'expense', id: 'e1', title: 'Food from Zainab Yusuf', detail: 'Team lunch', requesterName: 'Zainab Yusuf', amountCents: 9000, currency: 'EUR', homeAmountCents: 9700, at, link: '/operations/finance/expenses/e1', waitingOn: 'manager', steps };
  const out = { id: 'l9', personId: 'm3', personName: 'Priya Raman', from: today, to: today, days: 1, status: 'approved', type: 'Annual', reason: null, mine: false };
  const pendingReview = { id: 'v2', cycleId: 'y1', cycleName: 'H1 review', kind: 'manager', revieweeId: 'm3', revieweeName: 'Priya Raman', reviewerId: 'm1', reviewerName: 'Amara Okafor', rating: null, notes: '', status: 'pending', mine: true, cycleStatus: 'open', answers: {}, questions: [{ key: 'q1', label: 'Overall, how did they do?', type: 'rating', required: true }, { key: 'q2', label: 'What went well?', type: 'text', required: true }] };
  const oneOnOne = { id: 'o1', managerId: 'm1', managerName: 'Amara Okafor', reportId: 'm2', reportName: 'Kofi Mensah', scheduledFor: '2026-01-05', agenda: 'Career plans', notes: '', privateNote: '', points: [{ id: 'pt1', authorId: 'm2', authorName: 'Kofi Mensah', body: 'Conference budget', done: false }] };
  const data: Record<string, unknown> = {
    '/forms': [{ id: 'f1', name: 'Laptop request', category: 'it', description: '', slaHours: 24, handlerTeamId: null, published: true, fields: [{ key: 'what', label: 'What do you need?', type: 'text', required: true, options: [] }] }],
    '/requests/mine': [],
    '/requests/queue?view=mine': [],
    '/requests/queue?view=unassigned': [request],
    '/requests/queue/counts': { mine: 0, unassigned: 1, open: 1, overdue: 1, done: 0 },
    '/requests/q1': request,
    '/requests/q1/timeline': [
      { id: 't0', type: 'event', kind: 'created', authorId: 'm2', authorName: 'Kofi Mensah', body: '', at: '2025-12-31T10:00:00Z' },
      { id: 'k1', type: 'reply', kind: null, authorId: 'm2', authorName: 'Kofi Mensah', body: 'Any news?', at: '2026-01-01T10:00:00Z' },
      { id: 'k2', type: 'note', kind: null, authorId: 'm1', authorName: 'Amara Okafor', body: 'Check the licence count', at: '2026-01-01T11:00:00Z' },
    ],
    '/features': { ai: true },
    '/requests/report?days=30': { days: 30, opened: 4, finished: 3, openNow: 1, overdueNow: 1, averageHours: 5, withinDeadlinePercent: 75, byForm: [{ name: 'Laptop request', count: 4 }], byPriority: [{ name: 'urgent', count: 4 }], byAssignee: [{ name: 'Nobody', count: 4 }] },
    '/lifecycle': [
      { id: 'p2', personId: 'm3', personName: 'Priya Raman', kind: 'offboarding', startDate: '2026-04-02', status: 'done', items: [{ id: 'i2', title: 'Return the laptop', assigneeId: 'm3', assigneeName: 'Priya Raman', dueDate: null, done: true }] },
      { id: 'p1', personId: 'm2', personName: 'Kofi Mensah', kind: 'onboarding', startDate: '2026-03-02', status: 'open', items: [{ id: 'i1', title: 'Sign the handbook', assigneeId: 'm2', assigneeName: 'Kofi Mensah', dueDate: null, done: false }] },
    ],
    '/leave/types': [{ id: 'lt', name: 'Annual', daysPerYear: 20 }],
    '/leave/balances': [{ typeId: 'lt', type: 'Annual', allowed: 20, used: 3, remaining: 17 }],
    '/leave': [{ id: 'l1', personId: 'm3', personName: 'Priya Raman', typeId: 'lt', type: 'Annual', from: '2026-03-02', to: '2026-03-02', days: 1, reason: '', status: 'pending', canDecide: true, decisionNote: '', approverName: null }],
    '/leave/calendar': [out],
    '/leave/balances/team': [{ personId: 'm3', personName: 'Priya Raman', balances: [{ typeId: 'lt', type: 'Annual', allowed: 20, used: 1, remaining: 19 }] }],
    '/reviews/cycles': [{ id: 'y1', name: 'H1 review', startsOn: '2026-01-01', endsOn: '2026-06-30', status: 'open', questions: pendingReview.questions, selfReviews: false }],
    '/reviews': [{ id: 'v1', cycleId: 'y1', cycleName: 'H1 review', kind: 'manager', revieweeId: 'm2', revieweeName: 'Kofi Mensah', reviewerId: 'm1', reviewerName: 'Amara Okafor', rating: 4, notes: '', status: 'submitted', mine: true, cycleStatus: 'open', answers: { q1: '4', q2: 'Strong half' }, questions: pendingReview.questions }, pendingReview],
    '/one-on-ones': [oneOnOne],
    '/one-on-ones/o1': oneOnOne,
    '/assets': [{ id: 's1', name: 'Laptop', tag: 'A-1', category: 'device', status: 'in_use', assignedTo: 'm2', assignedName: 'Tomas Herrera', purchasedOn: '2025-01-15', costCents: 120000, warrantyUntil: null, notes: '', nextMaintenance: '2026-01-01',
      make: 'Dell', model: 'Latitude 7440', serial: 'SN-1', location: 'London office', condition: 'fair', supplier: 'Dell UK', teamId: null, teamName: null, orderId: 'po1', orderNumber: 7 }],
    '/assets/next-tag': { tag: 'AST-0042' },
    '/licences': [{ id: 'c1', name: 'Design tool', vendor: 'Figma', seats: 5, seatsUsed: 1, renewsOn: '2031-01-01', costCents: 1500, mine: false, notes: '', billing: 'monthly', costPerSeat: true, renewal: 'expires', yearlyCostCents: 90000 }],
    '/licences/c1/seats': [{ personId: 'm2', name: 'Kofi Mensah' }],
    '/budgets': [budget],
    '/budgets/b1': { budget, byMonth: [{ month: 3, spentCents: 4000, pendingCents: 9000 }], byCategory: [{ category: 'Food', count: 2, spentCents: 4000 }], expenses: [expense] },
    '/expenses': [expense],
    '/expenses/e1': { expense, steps, budgetOwnerId: 'm2' },
    '/finance/settings': { homeCurrency: 'USD', currencies: ['USD', 'EUR', 'GBP'], canEdit: true },
    '/finance/rates': [{ currency: 'EUR', rateToHome: 1.08, onDate: '2026-12-24', source: 'ecb' }],
    '/finance/rate-overrides': [],
    '/finance/approval-tiers/order': [{ minCents: 0, approver: 'owner' }],
    '/finance/approval-tiers/expense': [{ minCents: 0, approver: 'owner' }],
    '/approvals': [leaveItem, expenseItem],
    '/home': { approvals: [leaveItem], queueCounts: { mine: 1, unassigned: 0, open: 1, overdue: 1, done: 0 }, assignedRequests: [{ ...request, assigneeId: 'm1', assigneeName: 'Amara Okafor' }], overdueRequests: [], myRequests: [], reviewsToWrite: [pendingReview], upcomingOneOnOnes: [oneOnOne], myLeave: [], myExpenses: [], outThisWeek: [out], homeCurrency: 'USD' },
  };
  data['/licences/c1'] = { licence: (data['/licences'] as unknown[])[0], holders: [{ personId: 'm2', name: 'Kofi Mensah' }], canEdit: true,
    history: [{ id: 'g2', kind: 'seat_given', detail: '', personName: 'Kofi Mensah', actorName: 'Amara Okafor', createdAt: at }, { id: 'g1', kind: 'added', detail: '5 seats', personName: null, actorName: 'Amara Okafor', createdAt: at }] };
  data['/people/m2/equipment'] = { personId: 'm2', personName: 'Kofi Mensah', assets: data['/assets'], licences: data['/licences'], canReturn: true };
  data['/assets/s1'] = { asset: (data['/assets'] as unknown[])[0], maintenance: [{ id: 'x1', title: 'Clean the fan', dueOn: '2026-01-01', everyMonths: 6, doneOn: null, costCents: null, note: '' }], history: [{ id: 'h2', kind: 'condition', detail: 'fair\nScratched lid', personName: null, teamName: null, actorName: 'Amara Okafor', createdAt: '2026-01-02T10:00:00Z' }, { id: 'h1', kind: 'assigned', detail: '', personName: 'Tomas Herrera', teamName: null, actorName: 'Amara Okafor', createdAt: '2026-01-01T10:00:00Z' }] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/automation/rules') && method === 'GET') return json([{ id: 'r1', name: 'Tell the owner', enabled: true, trigger: 'request.created', conditions: [], actions: [], webhookToken: null, publishedVersion: 2, draftVersion: 3, schedule: null, nextRunAt: null, stepCount: 3, lastRunAt: '2026-03-01T10:00:00Z', lastRunStatus: 'succeeded' }]);
    if (url.endsWith('/automation/runs')) return json([{ id: 'u1', ruleId: 'r1', ruleName: 'Tell the owner', trigger: 'request.created', status: 'waiting', log: ['notify: Notified Kofi Mensah'], startedAt: '2026-03-01T10:00:00Z', finishedAt: null, version: 2, wakeAt: null }]);
    if (url.endsWith('/automation/approvals')) return json([{ id: 'a1', runId: 'u1', title: 'Approve APR-1?', ruleName: 'Big work', status: 'pending', comment: '', createdAt: '2026-03-01T10:00:00Z' }]);
    if (method === 'POST' && url.includes('/api/v1/files/on/asset/')) return json({ code: 'scan_unavailable', message: 'The file could not be checked for viruses.' }, 503);
    const path = url.split('/api/v1/operations')[1];
    if (method === 'POST' && path?.endsWith('/draft-reply')) return json({ text: 'Hi Kofi, which office are you in?' });
    if (method === 'POST' && path === '/assets') return json([...(data['/assets'] as object[]), { ...(data['/assets'] as object[])[0], id: 's9', name: 'Camera', tag: 'AST-0042' }], 201);
    if (method === 'POST' && path === '/assets/import') {
      const check = (JSON.parse(String(init?.body)) as { check: boolean }).check;
      return json({ created: check ? 0 : 1, saved: !check, rows: [{ line: 2, ok: true, message: 'Ready: Desk (gets the next tag)' }] });
    }
    if (method === 'GET' && path?.startsWith('/leave/calendar')) return json(data['/leave/calendar']);
    if (method === 'GET' && path !== undefined && path in data) return json(data[path]);
    if (method === 'GET') return json([]);
    return json({});
  }) as typeof fetch;
});

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: state.permissions }), can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p) }));

const sent = (method: string, path: string) => state.calls.filter((c) => c.method === method && c.url.endsWith(path)).at(-1)?.body;
beforeEach(() => { state.calls = []; state.permissions = ['members.view', 'org.manage', 'finance.manage']; });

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

  it('shows what needs me on the Operations landing and decides from it', async () => {
    const { container } = render(<OperationsHomePage />);
    expect(await screen.findByRole('heading', { name: 'Needs your decision' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Priya Raman' })).toHaveAttribute('href', '/operations/people/reviews/v2');
    expect(screen.getByRole('link', { name: 'Laptop request: VPN' })).toHaveAttribute('href', '/operations/requests/q1');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Approve Priya Raman asks for annual leave' }));
    await waitFor(() => expect(sent('POST', '/leave/l1/decision')).toMatchObject({ approve: true }));
  });

  it('lists every approval in one inbox and declines with a note', async () => {
    const { container } = render(<ApprovalsPage />);
    expect(await screen.findByText('Food from Zainab Yusuf')).toBeInTheDocument();
    expect(screen.getAllByRole('list', { name: 'Approvals' }).length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Decline Food from Zainab Yusuf' }));
    await userEvent.type(screen.getByLabelText(/Why\?/), 'Not this month');
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(sent('POST', '/expenses/e1/decision')).toEqual({ approve: false, note: 'Not this month' }));
  });

  it('fills in a form with a priority and sends the request', async () => {
    const { container } = render(<RequestsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in Laptop request' }));
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(await screen.findByLabelText(/What do you need/), 'A laptop');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(sent('POST', '/forms/f1/submit')).toEqual({ data: { what: 'A laptop' }, priority: 'normal' }));
  });

  it('works the queue by view, searches it, and shows the report', async () => {
    const { container } = render(<RequestsPage query={{ tab: 'queue', view: 'unassigned' }} />);
    const views = await screen.findByRole('navigation', { name: 'Queue views' });
    expect(within(views).getByRole('button', { name: /Not picked up/ })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(await screen.findByRole('button', { name: 'Take Laptop request: VPN' }));
    await waitFor(() => expect(sent('PATCH', '/requests/q1')).toEqual({ status: 'in_progress', assigneeId: 'm1' }));
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search requests' }), 'VPN');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'GET' && c.url.includes('/requests/queue?view=unassigned&q=VPN'))).toBe(true));
    await userEvent.click(within(views).getByRole('button', { name: /Past deadline/ }));
    await waitFor(() => expect(state.calls.some((c) => c.url.includes('view=overdue'))).toBe(true));
    await userEvent.click(screen.getByRole('tab', { name: 'Report' }));
    expect(await screen.findByText('75%')).toBeInTheDocument();
  });

  it('builds a form', async () => {
    render(<RequestsPage query={{ tab: 'forms' }} />);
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

  it('opens one request with its timeline, replies, leaves an internal note and drafts with AI', async () => {
    const { container } = render(<RequestPage id="q1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Laptop request: VPN' })).toBeInTheDocument();
    expect(await screen.findByText('Any news?')).toBeInTheDocument();
    const note = screen.getByText('Check the licence count').closest('li')!;
    expect(within(note).getByText('Internal note')).toBeInTheDocument();
    expect(screen.getByText('Kofi Mensah sent the request')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.type(screen.getByLabelText('Reply to Kofi Mensah'), 'On its way');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(sent('POST', '/requests/q1/comments')).toEqual({ body: 'On its way', internal: false }));

    await userEvent.click(screen.getByRole('button', { name: 'Internal note' }));
    await userEvent.type(screen.getByLabelText('Internal note'), 'Ask IT for stock');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(sent('POST', '/requests/q1/comments')).toEqual({ body: 'Ask IT for stock', internal: true }));

    await userEvent.click(await screen.findByRole('button', { name: /Draft a reply/ }));
    await waitFor(() => expect(screen.getByLabelText('Reply to Kofi Mensah')).toHaveValue('Hi Kofi, which office are you in?'));
  });

  it('lets people tick only their own steps', async () => {
    state.permissions = ['members.view'];
    render(<OnboardingPage />);
    expect(await screen.findByLabelText('Sign the handbook for Kofi Mensah')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Add step/ })).toBeNull();
  });

  it('puts unfinished checklists first and ticks a step', async () => {
    const { container } = render(<OnboardingPage />);
    const step = await screen.findByLabelText('Sign the handbook for Kofi Mensah');
    expect(screen.getAllByRole('region', { name: /Joining|Leaving/ }).map((r) => r.getAttribute('aria-label'))).toEqual(['Joining: Kofi Mensah', 'Leaving: Priya Raman']);
    expect(screen.queryByText('Return the laptop')).toBeNull();
    expect(screen.getByRole('link', { name: 'Onboarding and offboarding' })).toHaveAttribute('aria-current', 'page');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(step);
    await waitFor(() => expect(sent('PUT', '/lifecycle/items/i1')).toEqual({ done: true }));
  });

  it("shows who's out, balances, decides leave in the row and asks for leave in a side panel", async () => {
    const { container } = render(<LeavePage />);
    expect(await screen.findByText('17 left')).toBeInTheDocument();
    const calendar = await screen.findByRole('table', { name: /Who's out/ });
    expect(within(calendar).getByRole('rowheader', { name: /Priya Raman/ })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Team balances' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getAllByRole('button', { name: 'Approve leave for Priya Raman' })[0]!);
    await waitFor(() => expect(sent('POST', '/leave/l1/decision')).toMatchObject({ approve: true }));

    await userEvent.click(screen.getByRole('button', { name: 'Ask for leave' }));
    const sheet = await screen.findByRole('dialog');
    fireEvent.change(within(sheet).getByLabelText('First day'), { target: { value: '2031-03-03' } });
    fireEvent.change(within(sheet).getByLabelText('Last day'), { target: { value: '2031-03-04' } });
    expect(within(sheet).getByText('2 working days')).toBeInTheDocument();
    expect(await axeViolations(sheet)).toEqual([]);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Ask for leave' }));
    await waitFor(() => expect(sent('POST', '/leave')).toEqual({ typeId: 'lt', from: '2031-03-03', to: '2031-03-04', reason: null }));
  });

  it('lists reviews to write and starts a cycle with its questions', async () => {
    const { container } = render(<ReviewsPage />);
    expect(await screen.findByRole('link', { name: 'Write review of priya raman' })).toHaveAttribute('href', '/operations/people/reviews/v2');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /Start a cycle/ }));
    const sheet = await screen.findByRole('dialog');
    await userEvent.type(within(sheet).getByLabelText('Name'), 'H2 review');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remove question 2' }));
    expect(await axeViolations(sheet)).toEqual([]);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Start cycle' }));
    await waitFor(() => expect(sent('POST', '/reviews/cycles')).toMatchObject({ name: 'H2 review', selfReviews: true, questions: [{ key: 'q1', type: 'rating' }, { key: 'q3', type: 'text' }] }));
  });

  it('writes a review one question at a time, saving a draft between steps', async () => {
    const { container } = render(<ReviewPage id="v2" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Review of Priya Raman' })).toBeInTheDocument();
    expect(screen.getByText('Question 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next/ })).toBeDisabled(); // required
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('radio', { name: /Better than expected/ }));
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(sent('PATCH', '/reviews/v2')).toEqual({ answers: { q1: '4' } }));
    await userEvent.type(screen.getByRole('textbox', { name: 'What went well?' }), 'Ran the launch');
    await userEvent.click(screen.getByRole('button', { name: /Check answers/ }));
    expect(await screen.findByText('Ran the launch')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(sent('POST', '/reviews/v2')).toEqual({ answers: { q1: '4', q2: 'Ran the launch' } }));
  });

  it('keeps one-to-one talking points, shared notes and a private note', async () => {
    const { container } = render(<OneOnOnePage id="o1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'One-to-one with Kofi Mensah' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Conference budget' })).not.toBeChecked();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByRole('textbox', { name: 'New talking point' }), 'Hiring plan');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(sent('POST', '/one-on-ones/o1/points')).toEqual({ body: 'Hiring plan' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Conference budget' }));
    await waitFor(() => expect(sent('PATCH', '/one-on-ones/o1/points/pt1')).toEqual({ done: true }));
    await userEvent.type(screen.getByLabelText(/Only you/), 'Raise the promotion');
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' }).find((b) => !b.hasAttribute('disabled'))!);
    await waitFor(() => expect(sent('PUT', '/one-on-ones/o1/private-note')).toEqual({ body: 'Raise the promotion' }));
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

  it('adds an asset with its whole record, in sections, with the next tag suggested', async () => {
    render(<AssetsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New asset' }));
    const dialog = await screen.findByRole('dialog');
    for (const g of ['What it is', 'Where it is', 'Purchase', 'Notes and photo']) expect(within(dialog).getByRole('group', { name: g })).toBeInTheDocument();
    expect(await within(dialog).findByDisplayValue('AST-0042')).toBeInTheDocument();
    const add = within(dialog).getByRole('button', { name: 'Add asset' });
    expect(add).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'MacBook Pro');
    await userEvent.type(within(dialog).getByLabelText('Category'), 'laptop');
    await userEvent.type(within(dialog).getByLabelText(/Make/), 'Apple');
    await userEvent.type(within(dialog).getByLabelText(/Serial number/), 'C02XYZ');
    await userEvent.type(within(dialog).getByLabelText(/Location/), 'London office');
    await userEvent.type(within(dialog).getByLabelText(/Cost/), '2199');
    await userEvent.click(add);
    await waitFor(() => expect(sent('POST', '/assets')).toMatchObject({ name: 'MacBook Pro', category: 'laptop', tag: 'AST-0042', make: 'Apple', serial: 'C02XYZ', location: 'London office', condition: 'new', costCents: 219900 }));
  });

  it('closes the asset form once the asset is saved, even when its photo is refused, so it is never added twice', async () => {
    render(<AssetsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New asset' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Camera');
    await userEvent.type(within(dialog).getByLabelText('Category'), 'device');
    await userEvent.upload(within(dialog).getByLabelText(/^Photo/), new File(['x'], 'camera.png', { type: 'image/png' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add asset' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(state.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/operations/assets'))).toHaveLength(1);
    expect(state.calls.some((c) => c.method === 'POST' && c.url.includes('/files/on/asset/s9'))).toBe(true);
  });

  it('opens one asset with what it is, its condition, the order it came from and what it costs to own', async () => {
    render(<AssetPage id="s1" />);
    expect(await screen.findByText('Condition now fair: Scratched lid')).toBeInTheDocument();
    expect(screen.getByText('A-1 · Dell Latitude 7440')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'PO-7' })).toHaveAttribute('href', '/operations/procurement/orders/po1');
    expect(screen.getByText('SN-1')).toBeInTheDocument();
    expect(screen.getAllByText('Fair').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Change condition' }));
    await userEvent.type(await screen.findByLabelText(/What happened/), 'Cracked screen');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent('PUT', '/assets/s1/condition')).toMatchObject({ condition: 'fair', note: 'Cracked screen' }));
  });

  it('shows a licence on its own page, with what it costs a year and its history, and deletes it', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { container } = render(<LicencePage id="c1" />);
    expect(await screen.findByText('Seat given to Kofi Mensah')).toBeInTheDocument();
    expect(screen.getByText('Added with 5 seats')).toBeInTheDocument();
    expect(screen.getByText('$900.00')).toBeInTheDocument();
    expect(screen.getByText('Expires')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/licences/c1'))).toBe(true));
    confirm.mockRestore();
  });

  it('imports assets from a file: checks it, then adds them', async () => {
    render(<AssetsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.upload(within(dialog).getByLabelText('File'), new File(['name,category\r\nDesk,furniture\r\n'], 'assets.csv', { type: 'text/csv' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByText('Ready: Desk (gets the next tag)')).toBeInTheDocument();
    expect(sent('POST', '/assets/import')).toMatchObject({ csv: 'name,category\r\nDesk,furniture\r\n', check: true });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    expect(await within(dialog).findByText('Added 1 asset.')).toBeInTheDocument();
  });

  it("lists what a person holds and takes it all back", async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<EquipmentSection personId="m2" returnable />);
    expect(await screen.findByRole('link', { name: 'Laptop' })).toHaveAttribute('href', '/operations/assets/s1');
    expect(screen.getByRole('link', { name: 'Design tool' })).toHaveAttribute('href', '/operations/licences/c1');
    await userEvent.click(screen.getByRole('button', { name: 'Take everything back' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/people/m2/equipment/return'))).toBe(true));
    confirm.mockRestore();
  });

  it('declines an over-budget expense with a reason, and shows budgets as cards', async () => {
    const { container } = render(<FinancePage />);
    expect(await screen.findByText('Over budget')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Decline Food from Zainab Yusuf' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Why not?'), 'Next month');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(sent('POST', '/expenses/e1/decision')).toEqual({ approve: false, note: 'Next month' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Budgets' }));
    expect(await screen.findByRole('link', { name: 'Team lunch' })).toHaveAttribute('href', '/operations/finance/budgets/b1');
    expect(screen.getByRole('img', { name: /\$40\.00 spent and \$90\.00 waiting/ })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('claims an itemised expense in a dialog, line by line with tax', async () => {
    render(<FinancePage />);
    await userEvent.click(await screen.findByRole('button', { name: /New expense/ }));
    const dialog = await screen.findByRole('dialog', { name: 'New expense' });
    await userEvent.type(within(dialog).getByLabelText(/Where/), 'City Cabs');
    await userEvent.type(within(dialog).getByLabelText('Category'), 'Taxi');
    await userEvent.type(within(dialog).getByLabelText('Amount, tax included'), '50');
    await userEvent.type(within(dialog).getByLabelText(/Tax in it/), '8');
    await userEvent.click(within(dialog).getByRole('button', { name: /Add line/ }));
    const categories = within(dialog).getAllByLabelText('Category');
    await userEvent.type(categories[1]!, 'Meals');
    await userEvent.type(within(dialog).getAllByLabelText('Amount, tax included')[1]!, '12.5');
    expect(within(dialog).getByLabelText('Claim total')).toHaveTextContent('$62.50');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send claim' }));
    await waitFor(() =>
      expect(sent('POST', '/expenses')).toEqual({
        budgetId: null,
        currency: 'USD',
        spentOn: new Date().toLocaleDateString('en-CA'),
        merchant: 'City Cabs',
        description: '',
        lines: [{ category: 'Taxi', description: '', amountCents: 5000, taxCents: 800 }, { category: 'Meals', description: '', amountCents: 1250, taxCents: 0 }],
      }),
    );
  });

  it('opens an expense with its approval steps, and a budget with its months', async () => {
    const { container, unmount } = render(<ExpensePage id="e1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Food, $90.00' })).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Approvals' });
    expect(within(steps).getByText('Waiting')).toBeInTheDocument();
    expect(within(steps).getByText(/Approved by Kofi Mensah/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    unmount();
    const budget = render(<BudgetPage id="b1" />);
    expect(await screen.findByRole('button', { name: 'Mar: $40.00 spent, $90.00 waiting' })).toBeInTheDocument();
    expect(screen.getByText('Show as a table')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Spent by category' })).toHaveTextContent('Food');
    expect(await axeViolations(budget.container)).toEqual([]);
  });

  it('works out order totals with tax as they are typed', async () => {
    render(<OrderForm onClose={() => {}} onSaved={() => {}} />);
    const dialog = await screen.findByRole('dialog');
    const quantity = within(dialog).getByLabelText('Quantity');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '2');
    await userEvent.type(within(dialog).getByLabelText('Unit price'), '50');
    await userEvent.type(within(dialog).getByLabelText('Tax (%)'), '20');
    expect(within(dialog).getByLabelText('Amount for line 1')).toHaveTextContent('$100.00');
    expect(within(dialog).getByLabelText('Totals')).toHaveTextContent('Tax$20.00');
    expect(within(dialog).getByLabelText('Totals')).toHaveTextContent('Total$120.00');
  });

  it('keeps rates and approval limits in procurement settings', async () => {
    const { container } = render(<ProcurementSettings />);
    expect(await screen.findByRole('cell', { name: 'EUR' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    const orders = screen.getByRole('heading', { name: 'Purchase orders' }).parentElement!;
    await userEvent.click(within(orders).getByRole('button', { name: /Add a step/ }));
    await userEvent.type(within(orders).getByLabelText(/Amount from which Finance approves too/), '1000');
    await userEvent.click(within(orders).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent('PUT', '/finance/approval-tiers/order')).toEqual({ tiers: [{ minCents: 0, approver: 'owner' }, { minCents: 100000, approver: 'finance' }] }));
  });
});
