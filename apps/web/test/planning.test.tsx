import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DecisionsPage } from '@/components/planning/decisions-page';
import { GoalsPage } from '@/components/planning/goals-page';
import { MeetingPage } from '@/components/planning/meeting-panel';
import { MeetingsPage } from '@/components/planning/meetings-page';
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
    if (url.endsWith('/work/goals?includeArchived=true')) return json([
      { id: 'g1', parentId: null, level: 'company', title: 'Grow revenue', ownerId: 'm1', ownerName: 'Amara Okafor', progress: 40, overridden: false, archived: false, health: 'at_risk' },
      { id: 'g9', parentId: null, level: 'team', title: 'Old roadmap', ownerId: 'm2', ownerName: 'Kofi Mensah', progress: 100, overridden: false, archived: true, health: null }]);
    if (url.endsWith('/work/goals/g1/activity')) return json([
      { id: 'u1', kind: 'update', action: 'goal.checked_in', actorId: 'm2', actorName: 'Kofi Mensah', at: '2026-12-20T09:00:00Z', body: 'Payments slipped.', details: {}, health: 'at_risk', progress: 30, mine: false },
      { id: 'e2', kind: 'event', action: 'goal.linked', actorId: 'm1', actorName: 'Amara Okafor', at: '2026-12-19T09:00:00Z', body: '', details: { type: 'project', label: 'Private work', keyResult: 'Ship launch' }, health: null, progress: null, mine: true },
      { id: 'e1', kind: 'event', action: 'goal.created', actorId: 'm1', actorName: 'Amara Okafor', at: '2026-12-18T09:00:00Z', body: '', details: {}, health: null, progress: null, mine: true }]);
    if (url.endsWith('/work/goals/g1/updates')) return json({ id: 'u2', kind: 'update', action: 'goal.checked_in', actorName: 'Amara Okafor', at: '2026-12-21T09:00:00Z', body: '', details: {}, health: 'on_track', progress: 40, mine: true }, 201);
    if (url.includes('/api/v1/search?') && url.includes('q=Laun')) return json({ query: 'Laun', results: [{ id: 'p1', type: 'project', title: 'Launch', subtitle: 'Project · LNCH', link: '/work/projects/p1' }], semantic: false });
    if (url.includes('/api/v1/search?')) return json({ query: '', results: [], semantic: false });
    if (url.endsWith('/work/projects/p1/milestones')) return json([{ id: 'ms1', projectId: 'p1', name: 'Beta', description: '', dueDate: null, status: 'open', reachedAt: null }]);
    if (url.endsWith('/key-results/k1/links')) return json({ goal: { id: 'g1' }, keyResults: [] });
    if (/\/api\/v1\/(teams|departments)$/.test(url)) return json([{ id: 'x1', name: 'Platform' }]);
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm1', name: 'Amara Okafor', kind: 'member', status: 'active' }, { membershipId: 'm2', name: 'Kofi Mensah', kind: 'member', status: 'active' }]);
    if (url.endsWith('/work/projects?archived=false')) return json([{ id: 'p1', key: 'LNCH', name: 'Launch', access: 'owner', archived: false }]);
    if (url.endsWith('/work/goals/g2/key-results')) return json({ goal: { id: 'g2' }, keyResults: [{ id: 'k9', title: 'Ten customers', links: [] }] }, 201);
    if (url.endsWith('/key-results/k9/links')) return json({ goal: { id: 'g2' }, keyResults: [] });
    if (url.endsWith('/work/goals') && method === 'GET' && state.noGoals) return json([]);
    if (url.endsWith('/work/goals') && method === 'POST') return json({ goal: { id: 'g2' }, keyResults: [] }, 201);
    if (url.endsWith('/work/goals') && method === 'GET') return json([{ id: 'g1', parentId: null, level: 'company', title: 'Grow revenue', ownerId: 'm1', ownerName: 'Amara Okafor', progress: 40, overridden: false, archived: false, health: 'at_risk' }]);
    if (url.endsWith('/work/goals/g1')) return json({ goal: { id: 'g1', parentId: null, level: 'company', title: 'Grow revenue', ownerId: 'm1', ownerName: 'Amara Okafor', progress: 40, overridden: false, archived: false }, description: '', canEdit: true, keyResults: [{ id: 'k1', title: 'Ship launch', progress: 40, overridden: false, links: [{ type: 'project', id: 'p1', visible: false, label: null, progress: 40 }] }, { id: 'k2', title: 'Paying customers', progress: 24, overridden: false, links: [], kind: 'metric', startValue: 0, targetValue: 50, currentValue: 12, unit: 'customers' }], projects: [{ id: 'p1', visible: true, key: 'LNCH', name: 'Launch' }, { id: 'p2', visible: false, key: null, name: null }], portfolios: [{ id: 'pf1', name: 'Growth bets' }] });
    if (url.includes('/work/workload')) return json([{ weekStart: '2026-03-02', people: [{ membershipId: 'm1', name: 'Tomas Herrera', estimatedMinutes: 3000, unestimatedTasks: 1, loggedMinutes: 60, busyMinutes: 300, capacityMinutes: 2400, availableMinutes: 2100, overloaded: true }] }]);
    if (url.includes('/timeline')) return json({ criticalDays: 4, edges: [{ blockerId: 't1', blockedId: 't2' }], tasks: [
      { id: 't1', key: 'P-1', title: 'Design', parentId: null, startDate: '2026-03-02', dueDate: '2026-03-04', statusKind: 'started', estimateMinutes: null, assigneeName: null, critical: true },
      { id: 't2', key: 'P-2', title: 'Build', parentId: null, startDate: null, dueDate: '2026-03-06', statusKind: 'unstarted', estimateMinutes: null, assigneeName: null, critical: true }] });
    if (url.includes('/meetings/decisions')) return json([{ id: 'd1', title: 'Move billing', rationale: 'Cheaper', status: 'decided', decidedByName: 'Priya Raman', decidedOn: '2026-03-01', meetingId: null, meetingTitle: null, followedBy: [{ taskId: 't1', key: 'P-1', title: 'Design', status: 'To do' }], hiddenTaskCount: 1, canEdit: true }]);
    if (url.includes('/meetings/by-event/e404')) return json({ code: 'not_found', detail: 'Not found.' }, 404);
    if (url.includes('/meetings?from=')) return json([{ id: 'mt1', eventId: 'e1', title: 'Sync', startsAt: '2099-03-02T09:00:00Z' }]);
    if (url.includes('/meetings/by-event/')) return json({ id: 'mt1', eventId: 'e1', title: 'Sync', startsAt: '2026-03-02T09:00:00Z', endsAt: '2026-03-02T09:30:00Z', notesPageId: null, canEdit: true, agenda: [{ id: 'a1', title: 'Roadmap', minutes: 15, ownerName: null, done: false }], actions: [{ id: 'ac1', title: 'Send the plan', assigneeName: 'Kofi Mensah', dueDate: '2026-03-09', taskId: null, taskKey: null }], decisions: [] });
    if (url.endsWith('/meetings/mt1/notes')) return json({ id: 'mt1', notesPageId: 'pg1', agenda: [], actions: [], decisions: [], canEdit: true });
    return json({});
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: ['org.manage'] }),
  can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p),
}));

vi.mock('@/components/work/project-shell', () => ({ useProject: () => ({ project: { id: 'p1', access: 'editor', archived: false }, reload: () => {}, version: 0 }) }));

describe('planning screens', () => {
  // A test that fails half-way must not leave the next one looking at an empty workspace.
  afterEach(() => {
    state.noGoals = false;
  });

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
  }, 15_000); // two accessibility scans and a full form

  it('shows the goal tree and a key result linked to private work without its name', async () => {
    const { container } = render(<GoalsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Grow revenue/ }));
    expect(await screen.findByText('Ship launch')).toBeInTheDocument();
    expect(screen.getByText(/Private work \(40%\)/)).toBeInTheDocument();
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says so when a search in Link work finds nothing', async () => {
    render(<GoalsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Grow revenue/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Ship launch' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Link work/ }));
    await userEvent.type(screen.getByLabelText('Search projects'), 'zebra');
    expect(await screen.findByText('No projects match “zebra”.')).toBeInTheDocument();
    expect(state.calls.some((c) => c.url.includes('/api/v1/search?') && c.url.includes('types=project'))).toBe(true);
  });

  it('links a milestone chosen from its project, and lists the projects serving the goal', async () => {
    render(<GoalsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Grow revenue/ }));
    const serving = await screen.findByRole('heading', { name: 'Projects serving this goal' });
    expect(serving).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Launch' })).toHaveAttribute('href', '/work/projects/p1');
    expect(screen.getByRole('link', { name: 'Growth bets' })).toHaveAttribute('href', '/work/portfolios?portfolio=pf1');
    expect(screen.getByText('Private work')).toBeInTheDocument(); // the project kofi can't open, with no name
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Ship launch' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Link work/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Milestone' }));
    await userEvent.type(screen.getByLabelText('Search projects'), 'Launch');
    await userEvent.click(await screen.findByRole('button', { name: /Launch/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Beta/ }));
    await waitFor(() => expect(state.calls.find((c) => c.url.endsWith('/key-results/k1/links'))?.body).toEqual({ type: 'milestone', id: 'ms1' }));
  });

  it('adds a key result measured by a number, shows where it stands and records a new value', async () => {
    render(<GoalsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Grow revenue/ }));
    expect(await screen.findByText('12 / 50 customers')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('New key result'), 'Monthly revenue');
    await userEvent.click(screen.getByRole('button', { name: 'With a target…' }));
    const dialog = await screen.findByRole('dialog');
    expect(screen.getByLabelText('Key result')).toHaveValue('Monthly revenue');
    await userEvent.click(screen.getByRole('button', { name: 'A number' }));
    await userEvent.clear(screen.getByLabelText('Start'));
    await userEvent.type(screen.getByLabelText('Start'), '10');
    await userEvent.type(screen.getByLabelText('Target'), '10');
    expect(screen.getByText('The target has to differ from the start.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add key result' })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('Target'));
    await userEvent.type(screen.getByLabelText('Target'), '40');
    await userEvent.type(screen.getByLabelText('Unit'), 'k USD');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Add key result' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/work/goals/g1/key-results'))?.body).toEqual({ title: 'Monthly revenue', kind: 'metric', startValue: 10, targetValue: 40, unit: 'k USD' }));

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Paying customers' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Update value/ }));
    await userEvent.clear(screen.getByLabelText('Where it stands now'));
    await userEvent.type(screen.getByLabelText('Where it stands now'), '18');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/key-results/k2'))?.body).toEqual({ currentValue: 18 }));
  }, 15_000);

  it('sets a personal goal', async () => {
    render(<GoalsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New goal' }));
    await userEvent.type(await screen.findByLabelText('Goal'), 'Learn Elixir');
    await choose(screen.getByLabelText('For'), 'Just me (personal)');
    expect(screen.queryByLabelText('Team')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add goal' }));
    await waitFor(() => expect([...state.calls].reverse().find((c) => c.method === 'POST' && c.url.endsWith('/work/goals'))?.body).toMatchObject({ title: 'Learn Elixir', level: 'individual' }));
  });

  it('shows health on the tree, and check-ins with the goal history on the Activity tab', async () => {
    render(<GoalsPage />);
    const row = await screen.findByRole('button', { name: /Grow revenue/ });
    expect(row).toHaveTextContent('At risk');
    await userEvent.click(row);
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }));
    const history = await screen.findByRole('list', { name: 'Goal history' });
    expect(history).toHaveTextContent(/Kofi Mensah\s*checked in/);
    expect(history).toHaveTextContent('at 30%');
    expect(history).toHaveTextContent('Payments slipped.');
    expect(history).toHaveTextContent('Amara Okafor linked the project Private work to “Ship launch”');
    expect(history).toHaveTextContent('Amara Okafor created the goal');
    const form = screen.getByRole('form', { name: 'Check in' });
    expect(await axeViolations(form)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Off track' }));
    await userEvent.type(screen.getByLabelText('Note'), 'Vendor gone quiet.');
    await userEvent.click(screen.getByRole('button', { name: 'Post check-in' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/work/goals/g1/updates'))?.body).toEqual({ health: 'off_track', body: 'Vendor gone quiet.' }));
  });

  it('sums up the goals shown and filters them, with archived ones on request', async () => {
    render(<GoalsPage />);
    await screen.findByRole('button', { name: /Grow revenue/ });
    expect(screen.getByText('Average progress').parentElement).toHaveTextContent('40%');
    expect(screen.getByText('Need attention').parentElement).toHaveTextContent('1');
    expect(screen.getByText('No check-in for 30 days').parentElement).toHaveTextContent('1');
    await choose(screen.getByLabelText('Who it is for'), 'Teams');
    expect(await screen.findByText(/No goals match these filters/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('button', { name: /Grow revenue/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Show archived' }));
    const old = await screen.findByRole('button', { name: /Old roadmap/ });
    expect(old).toHaveTextContent('Archived');
    expect(screen.getByText('Goals shown').parentElement).toHaveTextContent('1'); // archived goals aren't counted
    await choose(screen.getByLabelText('Owner'), 'Kofi Mensah');
    expect(screen.queryByRole('button', { name: /Grow revenue/ })).toBeNull();
  });

  it('flags an overloaded person', async () => {
    const { container } = render(<WorkloadPage />);
    expect(await screen.findByText(/over$/)).toBeInTheDocument(); // the grid says how far over
    expect(await axeViolations(container)).toEqual([]);
    await choose(screen.getByLabelText('View'), 'List');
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

  it('changes a decision', async () => {
    render(<DecisionsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Move billing' }));
    const why = await screen.findByLabelText(/^Why/);
    await userEvent.clear(why);
    await userEvent.type(why, 'Much cheaper');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/decisions/d1'))?.body).toMatchObject({ title: 'Move billing', rationale: 'Much cheaper', status: 'decided' }));
  });

  it('lists meetings, each linked to its own page', async () => {
    const { container } = render(<MeetingsPage />);
    expect(await screen.findByRole('link', { name: 'Sync' })).toHaveAttribute('href', '/calendar/meetings/e1');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('starts meeting notes and turns an action into a task', async () => {
    const { container } = render(<MeetingPage eventId="e1" />);
    expect(await screen.findByText('Roadmap')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Start notes' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/meetings/mt1/notes'))).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Make a task of Send the plan' }));
    await choose(await screen.findByLabelText('Project'), 'Launch');
    await userEvent.click(screen.getByRole('button', { name: 'Make task' }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/actions/ac1/task'))?.body).toEqual({ projectId: 'p1' }));
  });

  it('says so when an event is not a meeting', async () => {
    render(<MeetingPage eventId="e404" />);
    expect(await screen.findByText(/isn't set up as a meeting/)).toBeInTheDocument();
  });
});
