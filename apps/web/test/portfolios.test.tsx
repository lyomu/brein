import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PortfoliosPage } from '@/components/work/portfolios-page';
import { describeRiskEvent, ProjectHealth } from '@/components/work/project-health';
import { removeTask, TemplatesPage } from '@/components/work/templates-page';
import type { Project } from '@/lib/work';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ none: false, posted: null as unknown, patched: null as unknown, template: null as unknown }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    if (url.endsWith('/portfolios') && init?.method === 'POST') { state.posted = JSON.parse(String(init.body)); return json({ portfolio: { id: 'pf2' } }, 201); }
    if (url.endsWith('/portfolios') && state.none) return json([]);
    if (url.includes('/portfolios/pf1') && init?.method === 'PATCH') { state.patched = JSON.parse(String(init.body)); return json({ portfolio: { id: 'pf1' } }); }
    if (url.endsWith('/work/goals')) return json([{ id: 'g1', parentId: null, level: 'company', title: 'Grow revenue', ownerId: 'm1', ownerName: 'Amara Okafor', progress: 40, overridden: false, archived: false, periodStart: null, periodEnd: null }]);
    if (url.includes('/portfolios/pf1')) {
      return json({ portfolio: { id: 'pf1', name: 'Launch', description: '', ownerId: 'm1', ownerName: 'Amara Okafor', visibleProjects: 1, hiddenProjects: 2, openTasks: 3, doneTasks: 1 },
        projects: [{ id: 'p1', key: 'ENG', name: 'Billing rebuild', status: 'active', taskCount: 4, doneCount: 1, openRisks: 2, health: 'at_risk', targetDate: null }], canEdit: true,
        children: [{ id: 'pf3', name: 'Mobile', description: '', ownerId: 'm1', ownerName: 'Amara Okafor', visibleProjects: 2, hiddenProjects: 0, openTasks: 5, doneTasks: 2, openRisks: 1, needAttention: 1, parentId: 'pf1', childCount: 0 }],
        parentName: null, goals: [{ id: 'g1', title: 'Grow revenue', progress: 40, archived: false }] });
    }
    if (url.includes('/portfolios')) return json([
      { id: 'pf3', name: 'Mobile', description: '', ownerId: 'm1', ownerName: 'Amara Okafor', visibleProjects: 2, hiddenProjects: 0, openTasks: 5, doneTasks: 2, parentId: 'pf1', childCount: 0 },
      { id: 'pf1', name: 'Launch', description: '', ownerId: 'm1', ownerName: 'Amara Okafor', visibleProjects: 1, hiddenProjects: 2, openTasks: 3, doneTasks: 1, parentId: null, childCount: 1 }]);
    if (url.includes('/work/projects') && !url.includes('/risks') && !url.includes('/status-reports')) {
      return json([{ id: 'p1', key: 'ENG', name: 'Billing rebuild', description: '', status: 'active', labels: [], archived: false, access: 'owner', taskCount: 4, doneCount: 1 }]);
    }
    if (url.includes('/project-templates/t1') && init?.method === 'PATCH') { state.template = JSON.parse(String(init.body)); return json({ id: 't1', name: 'Launch', description: '', spec: { milestones: [], tasks: [] }, authorName: 'Amara Okafor', canEdit: true }); }
    if (url.includes('/project-templates/t1')) {
      return json({ id: 't1', name: 'Launch', description: 'Our usual launch', authorName: 'Amara Okafor', canEdit: true, spec: {
        milestones: [{ name: 'Beta', description: '', offsetDays: 14 }],
        tasks: [{ title: 'Design', description: '', priority: 2, labels: [], parent: null, offsetDays: 3 }, { title: 'Review design', description: '', priority: 0, labels: [], parent: 0, offsetDays: null }] } });
    }
    if (url.includes('/project-templates')) return json([{ id: 't1', name: 'Launch', description: 'Our usual launch', milestoneCount: 1, taskCount: 2 }]);
    if (url.includes('/risks/r1/history')) return json([
      { id: 'e2', action: 'risk.updated', actorName: 'Amara Okafor', at: '2026-03-02T00:00:00Z', details: { riskId: 'r1', title: 'Vendor delay', changes: [{ field: 'status', from: 'open', to: 'mitigating' }, { field: 'likelihood', from: 1, to: 3 }] } },
      { id: 'e1', action: 'risk.created', actorName: 'Amara Okafor', at: '2026-03-01T00:00:00Z', details: { riskId: 'r1', title: 'Vendor delay' } }]);
    if (url.includes('/risks')) return json([{ id: 'r1', projectId: 'p1', title: 'Vendor delay', description: '', likelihood: 3, impact: 2, score: 6, status: 'open', mitigation: '', ownerId: null, ownerName: null, updatedAt: '2026-03-01T00:00:00Z' }]);
    if (url.includes('/status-reports')) return json([{ id: 's1', projectId: 'p1', health: 'at_risk', summary: 'Vendor is late', authorId: 'm1', authorName: 'Amara Okafor', createdAt: '2026-03-01T00:00:00Z' }]);
    return json({});
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: [] }), can: () => true }));

const project = { id: 'p1', key: 'ENG', name: 'Billing rebuild', access: 'owner', archived: false } as unknown as Project;

describe('Portfolios', () => {
  it('shows a centred empty state whose call to action opens a dialog (no inline form)', async () => {
    state.none = true;
    const { container } = render(<PortfoliosPage />);
    const cta = await screen.findByRole('button', { name: /Create your first portfolio/ });
    expect(screen.queryByPlaceholderText('New portfolio')).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(cta);
    await userEvent.type(await screen.findByLabelText('Portfolio name'), 'Launch');
    await userEvent.click(await screen.findByRole('checkbox', { name: /Billing rebuild/ }));
    expect(await axeViolations(screen.getByRole('dialog'))).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Create portfolio' }));
    await waitFor(() => expect(state.posted).toEqual({ name: 'Launch', description: '', ownerId: 'm1', goalIds: [], projectIds: ['p1'] }));
    state.none = false;
  });

  it('lists portfolios and shows the roll-up with a note about hidden projects, with no accessibility problems', async () => {
    const { container } = render(<PortfoliosPage />);
    await userEvent.click(await screen.findByRole('button', { name: /launch/i }));
    expect(await screen.findByText('Billing rebuild')).toBeInTheDocument();
    expect(screen.getByText(/2 more you can't open are not counted/i)).toBeInTheDocument();
    expect(screen.getByText('At risk')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows a programme: its portfolios nested in the list and on the page, and the goals it serves', async () => {
    const { container } = render(<PortfoliosPage />);
    const list = await screen.findAllByRole('button', { name: /Launch|Mobile/ });
    expect(list.map((b) => b.textContent?.slice(0, 6))).toEqual(['Launch', 'Mobile']); // the programme first, its portfolio under it
    expect(list[0]).toHaveTextContent('Programme of 1');
    expect(await screen.findByRole('heading', { name: 'Portfolios in this programme' })).toBeInTheDocument();
    expect(screen.getByText('Across the programme')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Grow revenue/ })).toHaveAttribute('href', '/work/goals?goal=g1');
    expect(screen.getByText('1 need attention')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Portfolio actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Edit portfolio/ }));
    expect(await screen.findByText('It holds other portfolios, so it stays a programme of its own.')).toBeInTheDocument();
    const goal = await screen.findByRole('checkbox', { name: /Grow revenue/ });
    expect(goal).toBeChecked();
    await userEvent.click(goal);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.patched).toMatchObject({ name: 'Launch', goalIds: [] }));
    expect(state.patched).not.toHaveProperty('parentId');
  });

  it('shows a project\'s risks and status reports, with no accessibility problems', async () => {
    const { container } = render(<ProjectHealth project={project} />);
    expect(await screen.findByText('Vendor delay')).toBeInTheDocument();
    expect(await screen.findByText('Vendor is late')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows a risk\'s history to anyone who can open the project', async () => {
    render(<ProjectHealth project={{ ...project, access: 'viewer' } as unknown as Project} />);
    await userEvent.click(await screen.findByRole('button', { name: 'History of Vendor delay' }));
    const dialog = await screen.findByRole('dialog');
    expect(await screen.findByText(/changed status from Open to Mitigating, changed likelihood from Low to High/)).toBeInTheDocument();
    expect(screen.getByText(/logged the risk/)).toBeInTheDocument();
    expect(await axeViolations(dialog)).toEqual([]);
    expect(describeRiskEvent({ id: 'x', action: 'risk.updated', actorName: '', at: '', details: { changes: [{ field: 'mitigation' }, { field: 'owner', from: 'Kofi', to: null }] } }))
      .toBe('updated the plan, cleared the owner');
  });

  it('edits a template: renames it, adds a milestone and a task, and saves the whole shape', async () => {
    const { container } = render(<TemplatesPage />);
    const name = await screen.findByLabelText('Name');
    expect(screen.getByLabelText('Task 2 title')).toHaveValue('Review design');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.clear(name);
    await userEvent.type(name, 'Launch v2');
    await userEvent.click(screen.getByRole('button', { name: /Add milestone/ }));
    await userEvent.type(screen.getByLabelText('Milestone 2 name'), 'GA');
    await userEvent.type(screen.getByLabelText('Milestone 2 day'), '30');
    await userEvent.click(screen.getByRole('button', { name: /Add task/ }));
    await userEvent.type(screen.getByLabelText('Task 3 title'), 'Write notes');
    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));
    await waitFor(() => expect(state.template).toMatchObject({ name: 'Launch v2', spec: {
      milestones: [{ name: 'Beta', offsetDays: 14 }, { name: 'GA', offsetDays: 30 }],
      tasks: [{ title: 'Design' }, { title: 'Review design', parent: 0 }, { title: 'Write notes', parent: null }] } }));
  });

  it('keeps subtask links right when a task is removed from a template', () => {
    const t = (title: string, parent: number | null) => ({ title, description: '', priority: 0, labels: [], parent, offsetDays: null });
    const spec = { milestones: [], tasks: [t('A', null), t('B', null), t('B1', 1), t('C', null), t('C1', 3)] };
    expect(removeTask(spec, 1).tasks.map((x) => [x.title, x.parent])).toEqual([['A', null], ['B1', null], ['C', null], ['C1', 2]]);
  });
});
