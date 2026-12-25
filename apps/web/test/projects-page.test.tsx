import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { CreateProvider } from '@/components/shell/create';
import { NewProjectDialog } from '@/components/work/new-project-dialog';
import { ProjectsPage } from '@/components/work/projects-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({
  calls: [] as { method: string; url: string; body: Record<string, unknown> | null }[],
  agent: false,
  agentReply: null as unknown,
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/work/features')) return json({ projectAgent: state.agent });
    if (url.endsWith('/work/projects/agent')) return json(state.agentReply);
    if (url.endsWith('/work/projects') && method === 'POST') return json({ id: 'p-new', key: 'NEW', name: 'x' }, 201);
    if (url.includes('/work/projects?archived')) {
      return json([
        { id: 'p1', key: 'ENG', name: 'Billing rebuild', description: '', status: 'active', ownerId: 'm1', ownerName: 'Tomas Herrera', workspaceAccess: 'viewer',
          taskCount: 10, doneCount: 4, labels: ['finance'], archived: false, access: 'owner', targetDate: '2027-03-01', priority: 4, icon: 'payments', color: 'green',
          currentMilestone: { id: 'ms1', name: 'Beta', dueDate: null }, health: { health: 'at_risk', reportedAt: '2026-11-01T00:00:00Z' },
          progressSeries: [{ week: '2026-11-01', scope: 8, completed: 2 }, { week: '2026-11-08', scope: 10, completed: 4 }] },
        { id: 'p2', key: 'OPS', name: 'Office move', description: '', status: 'planned', ownerId: 'm2', ownerName: 'Ama Owusu', workspaceAccess: 'editor',
          taskCount: 0, doneCount: 0, labels: [], archived: false, access: 'editor', targetDate: null, priority: 0, health: null, progressSeries: [] },
      ]);
    }
    if (url.endsWith('/members')) return json([]);
    return json([]);
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/work/projects', useParams: () => ({}) }));

const mount = (ui: React.ReactElement) => render(<TooltipProvider><CreateProvider>{ui}</CreateProvider></TooltipProvider>);

describe('Projects page', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.agent = false;
    state.agentReply = null;
    window.history.replaceState(null, '', '/work/projects');
  });

  it('lists projects as a table with health, milestone and progress, with no accessibility problems', async () => {
    const { container } = mount(<ProjectsPage />);
    const table = await screen.findByRole('table', { name: 'Projects' });
    const row = within(table).getByText('Billing rebuild').closest('tr')!;
    expect(row).toHaveTextContent('Beta');
    expect(row).toHaveTextContent('At risk');
    expect(row).toHaveTextContent('40%');
    expect(within(row).getByRole('img', { name: /Billing rebuild progress: 4 of 10/ })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('filters by status and keeps the choice in the address', async () => {
    mount(<ProjectsPage />);
    await screen.findByText('Office move');
    await userEvent.click(screen.getByRole('button', { name: 'Filter by status' }));
    await userEvent.click(await screen.findByRole('option', { name: /Planned/ }));
    await waitFor(() => expect(screen.queryByText('Billing rebuild')).not.toBeInTheDocument());
    expect(screen.getByText('Office move')).toBeInTheDocument();
    expect(window.location.search).toBe('?status=planned');
  });

  it('opens the new-project form from the page, with no accessibility problems', async () => {
    mount(<ProjectsPage />);
    await screen.findByText('Billing rebuild');
    await userEvent.click(screen.getByRole('button', { name: /new project/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Project name' })).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe('New project form', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.agent = false;
  });

  it('creates a project with its chips, summary and milestones', async () => {
    const onClose = vi.fn();
    mount(<NewProjectDialog onClose={onClose} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Website relaunch');
    await userEvent.type(screen.getByRole('textbox', { name: 'Summary' }), 'A faster site');
    await userEvent.click(screen.getByRole('button', { name: 'Priority' }));
    await userEvent.click(await screen.findByRole('option', { name: /High/ }));
    await userEvent.click(screen.getByRole('button', { name: /Add milestone/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Milestone 1 name' }), 'Design');
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const made = state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/work/projects'))!;
    expect(made.body).toMatchObject({ name: 'Website relaunch', key: 'WR', summary: 'A faster site', priority: 3, draft: false });
    expect(state.calls.find((c) => c.url.endsWith('/projects/p-new/milestones'))!.body).toMatchObject({ name: 'Design' });
  });

  it('saves to drafts, and asks before throwing away what was typed', async () => {
    const onClose = vi.fn();
    mount(<NewProjectDialog onClose={onClose} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Half an idea');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const ask = await screen.findByRole('dialog', { name: 'Save to drafts?' });
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/work/projects'))!.body).toMatchObject({ name: 'Half an idea', draft: true });
  });

  it('closes at once when nothing was typed', async () => {
    const onClose = vi.fn();
    mount(<NewProjectDialog onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Save to drafts?' })).not.toBeInTheDocument();
  });

  it('hides Create with Agent while it is switched off, and fills the form from its proposal when on', async () => {
    const off = mount(<NewProjectDialog onClose={() => undefined} />);
    await screen.findByRole('textbox', { name: 'Project name' });
    expect(screen.queryByRole('button', { name: /Create with Agent/ })).not.toBeInTheDocument();
    off.unmount();

    state.agent = true;
    state.agentReply = { question: null, proposal: { name: 'Website relaunch', summary: 'A faster site', description: 'Speed.', priority: 2, startDate: null, targetDate: null, milestones: [{ name: 'Design', description: '', dueDate: null }] } };
    mount(<NewProjectDialog onClose={() => undefined} />);
    await userEvent.click(await screen.findByRole('button', { name: /Create with Agent/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer' }), 'Relaunch the website');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByDisplayValue('Website relaunch')).toBeInTheDocument();
    expect(screen.getByDisplayValue('A faster site')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Design')).toBeInTheDocument();
    expect(state.calls.find((c) => c.url.endsWith('/projects/agent'))!.body).toEqual({ turns: [{ role: 'agent', text: expect.any(String) }, { role: 'person', text: 'Relaunch the website' }] });
    expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/work/projects'))).toBe(false);
  });
});
