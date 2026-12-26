import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DashboardsPage } from '@/components/insights/dashboards-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({
  calls: [] as string[],
  access: { work: true, requests: true, goals: true, people: true, money: true, manager: true },
  params: new URLSearchParams(),
}));



vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    state.calls.push(url);
    const d = (n: number) => Array.from({ length: n }, (_, i) => `2026-03-${String(i + 1).padStart(2, '0')}`);
    if (url.includes('/insights/access')) return json(state.access);
    if (url.includes('/insights/work')) {
      return json({
        headline: { open: 12, overdue: 3, created: 9, resolved: 7, createdBefore: 5, resolvedBefore: 7, medianCycleDays: 2.5 },
        createdResolved: d(5).map((day, i) => ({ day, created: i + 1, resolved: i })),
        flow: d(5).map((day, i) => ({ day, todo: 5, inProgress: 2 + i, done: i })),
        cycleTime: [{ key: 'd1', label: 'Under a day', count: 2 }, { key: 'd3', label: '1–3 days', count: 4 }],
        overdueByProject: [{ projectId: 'p1', name: 'Website refresh', count: 3 }],
        velocity: [], completedByPerson: [{ personId: 'm-1', name: 'Amara Okafor', count: 4 }], weekly: false,
      });
    }
    if (url.includes('/insights/sprints/s1/burndown')) {
      return json({
        sprint: { id: 's1', name: 'Sprint 7', projectId: 'p1', projectName: 'Website refresh', status: 'active', startsOn: '2026-03-01', endsOn: '2026-03-05' },
        scope: 6, completed: 2, remaining: 4, remainingHours: 10, hasEstimates: true,
        days: d(5).map((day, i) => ({ day, scope: i < 2 ? 5 : 6, remaining: i < 3 ? 5 - i : null, remainingHours: i < 3 ? 12 - i : null, completed: i < 3 ? i : null, added: i === 2 ? 1 : 0, removed: 0, ideal: 5 - i * 1.25 })),
      });
    }
    if (url.includes('/insights/sprints')) return json([{ id: 's1', name: 'Sprint 7', projectId: 'p1', projectName: 'Website refresh', status: 'active', startsOn: '2026-03-01', endsOn: '2026-03-05' }]);
    if (url.includes('/insights/people')) return json({ headline: { members: 8, joined: 1, joinedBefore: 0, onboarding: 1, offboarding: 0, leavePending: 2 }, joinedByMonth: [{ month: '2026-03', a: 1, b: 0 }], leaveDaysByMonth: [{ month: '2026-03', a: 4, b: 1 }], lifecycle: [] });
    if (url.includes('/insights/money')) return json({ headline: { currency: 'USD', budget: 1200000, spent: 125000, spentBefore: 100000, pending: 5000, pendingCount: 1 }, spendByMonth: [{ month: '2026-03', a: 125000, b: 5000 }], monthlyPace: 100000, byCategory: [{ key: 'travel', name: 'travel', count: 1250 }], pendingByAge: [{ key: 'd2', label: 'Under 2 days', count: 1 }] });
    if (url.includes('/work/projects')) return json([{ id: 'p1', name: 'Website refresh' }]);
    if (url.includes('/api/v1/teams')) return json([]);
    if (url.includes('/api/v1/members')) return json([]);
    return json({});
  }) as typeof fetch;
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => state.params,
  usePathname: () => '/insights/dashboards',
}));

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' } }),
  can: () => true,
}));

beforeEach(() => {
  state.calls.length = 0;
  state.params = new URLSearchParams();
  state.access = { work: true, requests: true, goals: true, people: true, money: true, manager: true };
  localStorage.clear();
});

describe('Insights dashboards', () => {
  it('opens on Work with headline numbers against the period before, and charts with a table view', async () => {
    const { container } = render(<DashboardsPage />);
    expect(await screen.findByRole('img', { name: /9 created and 7 resolved/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Work', selected: true })).toBeInTheDocument();
    expect(screen.getByText('4 more than the period before')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Tasks to do, in progress and done/ })).toBeInTheDocument();
    expect(screen.getByText('Choose a project to see its sprints.')).toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'Overdue by project' });
    await userEvent.click(within(card).getByRole('button', { name: 'Show as a table' }));
    expect(within(card).getByRole('cell', { name: 'Website refresh' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('sends the filters with the request and keeps them in the address', async () => {
    state.params = new URLSearchParams('tab=work&range=90&type=bug');
    render(<DashboardsPage />);
    await screen.findByRole('img', { name: /created and/ });
    await waitFor(() => expect(state.calls.some((u) => u.includes('/insights/work?') && u.includes('type=bug'))).toBe(true));
    const work = state.calls.find((u) => u.includes('/insights/work?'))!;
    const q = new URL(work, 'http://x').searchParams;
    const from = new Date(q.get('from')!);
    const to = new Date(q.get('to')!);
    expect(Math.round((to.getTime() - from.getTime()) / 86400000)).toBe(89);
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
  });

  it('shows the sprint burndown with its ideal line, and counts in hours when tasks are estimated', async () => {
    state.params = new URLSearchParams('tab=sprints');
    render(<DashboardsPage />);
    expect(await screen.findByRole('img', { name: /Sprint 7: 4 tasks left of 6/ })).toBeInTheDocument();
    expect(screen.getByText('Ideal pace')).toBeInTheDocument();
    expect(screen.getByText(/1 added/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hours' }));
    expect(await screen.findByRole('img', { name: /Sprint 7: 10 hours left of 6/ })).toBeInTheDocument();
  });

  it('hides People & money from people who manage neither', async () => {
    state.access = { work: true, requests: true, goals: true, people: false, money: false, manager: false };
    render(<DashboardsPage />);
    await screen.findByRole('img', { name: /created and/ });
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'People & money' })).toBeNull());
    expect(screen.queryByRole('region', { name: 'Completed by person' })).toBeNull();
  });

  it('shows people and money charts in the home currency', async () => {
    state.params = new URLSearchParams('tab=money');
    render(<DashboardsPage />);
    expect(await screen.findByText('$1,250')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Expenses by month' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 people joined' })).toBeInTheDocument();
  });
});


