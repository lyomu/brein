import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AssetsPage } from '@/components/operations/assets-page';
import { PeopleOpsPage } from '@/components/operations/people-ops-page';
import { RequestsPage } from '@/components/operations/requests-page';
import { WorkflowsPage } from '@/components/operations/workflows-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/automation/rules') && method === 'GET') return json([{ id: 'r1', name: 'Tell the owner', enabled: true, trigger: 'request.created', conditions: [], actions: [], webhookToken: null }]);
    if (url.endsWith('/automation/runs')) return json([{ id: 'u1', ruleId: 'r1', ruleName: 'Tell the owner', trigger: 'request.created', status: 'succeeded', log: ['Notified'], startedAt: '2026-03-01T10:00:00Z' }]);
    if (url.endsWith('/automation/approvals')) return json([{ id: 'a1', runId: 'u1', title: 'Approve APR-1?', ruleName: 'Big work', status: 'pending', comment: '' }]);
    if (url.endsWith('/operations/forms')) return json([{ id: 'f1', name: 'Laptop request', category: 'it', description: '', slaHours: 24, published: true, fields: [{ key: 'what', label: 'What do you need?', type: 'text', required: true, options: [] }] }]);
    if (url.endsWith('/forms/f1/submit')) return json({ id: 'q1' }, 201);
    if (url.endsWith('/requests/mine')) return json([{ id: 'q0', title: 'VPN', status: 'resolved', assigneeName: 'Amara Okafor' }]);
    if (url.endsWith('/requests/queue')) return json([]);
    if (url.endsWith('/lifecycle')) return json([{ id: 'p1', personName: 'Kofi Mensah', kind: 'onboarding', startDate: '2026-03-02', status: 'open', items: [{ id: 'i1', title: 'Sign the handbook', assigneeName: 'Kofi Mensah', dueDate: null, done: false }] }]);
    if (url.includes('/lifecycle/items/')) return json({});
    if (url.endsWith('/leave/types')) return json([{ id: 'lt', name: 'Annual', daysPerYear: 20 }]);
    if (url.endsWith('/leave/balances')) return json([{ typeId: 'lt', type: 'Annual', allowed: 20, used: 3, remaining: 17 }]);
    if (url.endsWith('/operations/leave')) return json([{ id: 'l1', personName: 'Priya Raman', type: 'Annual', from: '2026-03-02', to: '2026-03-04', days: 3, status: 'pending', canDecide: true }]);
    if (url.endsWith('/operations/reviews')) return json([]);
    if (url.endsWith('/operations/assets')) return json([{ id: 's1', name: 'Laptop', tag: 'A-1', status: 'in_use', assignedName: 'Tomas Herrera' }]);
    if (url.endsWith('/operations/licences')) return json([{ id: 'c1', name: 'Design tool', seats: 5, seatsUsed: 2, renewsOn: null }]);
    if (url.endsWith('/operations/budgets')) return json([{ id: 'b1', name: 'Team lunch', year: 2026, amountCents: 10000, ownerName: 'Kofi Mensah', spentCents: 4000, pendingCents: 0, remainingCents: 6000 }]);
    if (url.endsWith('/operations/expenses')) return json([{ id: 'e1', requesterName: 'Zainab Yusuf', budgetName: 'Team lunch', amountCents: 9000, category: 'Food', status: 'pending', overBudget: true, canDecide: true }]);
    return json({});
  }) as typeof fetch;
});

describe('operations screens', () => {
  it('shows workflows, run history and an approval waiting for you', async () => {
    const { container } = render(<WorkflowsPage />);
    expect(await screen.findByText('Approve APR-1?')).toBeInTheDocument();
    expect(screen.getByText(/Tell the owner: succeeded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/approvals/a1') && JSON.stringify(c.body).includes('true'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('fills in a form and sends the request', async () => {
    const { container } = render(<RequestsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Fill in' }));
    await userEvent.type(screen.getByLabelText(/What do you need/), 'A laptop');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/forms/f1/submit') && JSON.stringify(c.body).includes('A laptop'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows onboarding steps, balances and leave waiting for your decision', async () => {
    const { container } = render(<PeopleOpsPage />);
    expect(await screen.findByLabelText('Sign the handbook for Kofi Mensah')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Leave' }));
    expect(await screen.findByText(/17 of 20 days left/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows assets, budgets and an over-budget expense to decide', async () => {
    const { container } = render(<AssetsPage initialTab="finance" />);
    expect(await screen.findByText(/Team lunch 2026/)).toBeInTheDocument();
    expect(await screen.findByText(/over budget/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
