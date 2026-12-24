import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DecisionsPage } from '@/components/planning/decisions-page';
import { GoalsPage } from '@/components/planning/goals-page';
import { MeetingPanel } from '@/components/planning/meeting-panel';
import { TimelineView } from '@/components/planning/timeline-view';
import { WorkloadPage } from '@/components/planning/workload-page';

import { choose } from './choose';
import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[], noGoals: false }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (/\/api\/v1\/(teams|departments)$/.test(url)) return json([{ id: 'x1', name: 'Platform' }]);
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm1', name: 'Amara Okafor', kind: 'member', status: 'active' }, { membershipId: 'm2', name: 'Kofi Mensah', kind: 'member', status: 'active' }]);
    if (url.endsWith('/work/projects?archived=false')) return json([{ id: 'p1', key: 'LNCH', name: 'Launch', access: 'owner', archived: false }]);
    if (url.endsWith('/work/goals/g2/key-results')) return json({ goal: { id: 'g2' }, keyResults: [{ id: 'k9', title: 'Ten customers', links: [] }] }, 201);
    if (url.endsWith('/key-results/k9/links')) return json({ goal: { id: 'g2' }, keyResults: [] });
    if (url.endsWith('/work/goals') && method === 'GET' && state.noGoals) return json([]);
    if (url.endsWith('/work/goals') && method === 'POST') return json({ goal: { id: 'g2' }, keyResults: [] }, 201);
    if (url.endsWith('/work/goals') && method === 'GET') return json([{ id: 'g1', parentId: null, level: 'company', title: 'Grow revenue', ownerId: 'm1', ownerName: 'Amara Okafor', progress: 40, overridden: false, archived: false }]);
    if (url.endsWith('/work/goals/g1')) return json({ goal: { id: 'g1', parentId: null, level: 'company', title: 'Grow revenue', ownerId: 'm1', ownerName: 'Amara Okafor', progress: 40, overridden: false, archived: false }, description: '', canEdit: true, keyResults: [{ id: 'k1', title: 'Ship launch', progress: 40, overridden: false, links: [{ type: 'project', id: 'p1', visible: false, label: null, progress: 40 }] }] });
    if (url.includes('/work/workload')) return json([{ weekStart: '2026-03-02', people: [{ membershipId: 'm1', name: 'Tomas Herrera', estimatedMinutes: 3000, unestimatedTasks: 1, loggedMinutes: 60, busyMinutes: 300, capacityMinutes: 2400, availableMinutes: 2100, overloaded: true }] }]);
    if (url.includes('/timeline')) return json({ criticalDays: 4, edges: [{ blockerId: 't1', blockedId: 't2' }], tasks: [
      { id: 't1', key: 'P-1', title: 'Design', parentId: null, startDate: '2026-03-02', dueDate: '2026-03-04', statusKind: 'started', estimateMinutes: null, assigneeName: null, critical: true },
      { id: 't2', key: 'P-2', title: 'Build', parentId: null, startDate: null, dueDate: '2026-03-06', statusKind: 'unstarted', estimateMinutes: null, assigneeName: null, critical: true }] });
    if (url.includes('/meetings/decisions')) return json([{ id: 'd1', title: 'Move billing', rationale: 'Cheaper', status: 'decided', decidedByName: 'Priya Raman', decidedOn: '2026-03-01', meetingId: null, meetingTitle: null, followedBy: [{ taskId: 't1', key: 'P-1', title: 'Design', status: 'To do' }], hiddenTaskCount: 1, canEdit: true }]);
    if (url.includes('/meetings/by-event/')) return json({ id: 'mt1', eventId: 'e1', title: 'Sync', notesPageId: null, canEdit: true, agenda: [{ id: 'a1', title: 'Roadmap', minutes: 15, ownerName: null, done: false }], actions: [], decisions: [] });
    if (url.endsWith('/meetings/mt1/notes')) return json({ id: 'mt1', notesPageId: 'pg1', agenda: [], actions: [], decisions: [], canEdit: true });
    return json({});
  }) as typeof fetch;
});
vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: ['org.manage'] }),
  can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p),
}));

vi.mock('@/components/work/project-shell', () => ({ useProject: () => ({ project: { id: 'p1', access: 'editor', archived: false }, reload: () => {}, version: 0 }) }));

describe('planning screens', () => {
  it('centres an empty Goals state with a call to action that opens a dialog (no inline form)', async () => {
    state.noGoals = true;
    const { container } = render(<GoalsPage />);
    const cta = await screen.findByRole('button', { name: /Add your first goal/ });
    expect(screen.queryByLabelText('New goal')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add goal' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(cta);
    await userEvent.type(await screen.findByLabelText('Goal'), 'Grow revenue');
    expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
    await choose(screen.getByLabelText('For'), 'A team');
    expect(screen.getByRole('button', { name: 'Add goal' })).toBeDisabled(); // a team goal needs its team
    await choose(screen.getByLabelText('Team'), 'Platform');
    await choose(screen.getByLabelText('Owner'), 'Kofi Mensah');
    await userEvent.click(screen.getByRole('button', { name: 'Add key result' }));
    await userEvent.type(screen.getByLabelText('Key result 1'), 'Ten customers');
    await choose(screen.getByLabelText('Project for key result 1'), 'Launch');
    await userEvent.click(screen.getByRole('button', { name: 'Add goal' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/key-results/k9/links'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/work/goals'))!.body).toMatchObject({ title: 'Grow revenue', level: 'team', teamId: 'x1', ownerId: 'm2' });
    expect(state.calls.find((c) => c.url.endsWith('/key-results/k9/links'))!.body).toEqual({ type: 'project', id: 'p1' });
    state.noGoals = false;
  });

  it('shows the goal tree and a key result linked to private work without its name', async () => {
    const { container } = render(<GoalsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Grow revenue/ }));
    expect(await screen.findByText('Ship launch')).toBeInTheDocument();
    expect(screen.getByText(/Private work/)).toBeInTheDocument();
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('flags an overloaded person', async () => {
    const { container } = render(<WorkloadPage />);
    expect(await screen.findByText('Overloaded')).toBeInTheDocument();
    expect(screen.getByText('Tomas Herrera')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('draws the critical path and switches to the due-date view', async () => {
    const { container } = render(<TimelineView />);
    expect(await screen.findByText(/Critical path: 4 days/)).toBeInTheDocument();
    expect(container.querySelectorAll('[data-critical="true"]')).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'By due date' }));
    expect(screen.getByText(/P-2 Build \(critical\)/)).toBeInTheDocument();
  });

  it('lists decisions with the work that followed and the tasks you cannot open', async () => {
    const { container } = render(<DecisionsPage />);
    expect(await screen.findByText('Move billing')).toBeInTheDocument();
    expect(screen.getByText(/1 you can't open/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('starts meeting notes from the event', async () => {
    const { container } = render(<MeetingPanel eventId="e1" canEdit />);
    expect(await screen.findByText('Roadmap')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start notes' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/meetings/mt1/notes'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
