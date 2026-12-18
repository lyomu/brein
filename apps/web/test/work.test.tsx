import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { MyTasks } from '@/components/work/my-tasks';
import { ProjectPage } from '@/components/work/project-page';
import { positionBetween, type Project, type WorkTask } from '@/lib/work';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({
  calls: [] as { method: string; url: string; body: Record<string, unknown> | null }[],
  tasks: [] as unknown[],
  project: {} as unknown,
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/members')) return json([]);
    if (/\/work\/projects\/[^/]+\/tasks/.test(url) && method === 'GET') return json(state.tasks);
    if (/\/work\/projects\/[^/]+$/.test(url)) return json(state.project);
    if (url.includes('/work/my-tasks')) return json(state.tasks);
    if (url.endsWith('/move')) return json(state.tasks[0]);
    if (url.includes('/comments') || url.includes('/events')) return json([]);
    return json({});
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/work/projects/p-1',
}));

const project = (access: Project['access']): Project => ({
  id: 'p-1', key: 'ENG', name: 'Foundation', description: '', status: 'active', ownerId: 'm-1', ownerName: 'Amara Okafor',
  workspaceAccess: 'editor', taskCount: 2, tasksDone: 0, archived: false, access, targetDate: null,
});
const task = (n: number, status: WorkTask['status'], access: WorkTask['access'] = 'editor'): WorkTask => ({
  id: `t-${n}`, projectId: 'p-1', projectKey: 'ENG', projectName: 'Foundation', number: n, key: `ENG-${n}`, parentId: null,
  title: `Task ${n}`, description: '', status, priority: 2, assigneeType: null, assigneeId: null, assigneeName: null, dueDate: null,
  position: n, labels: [], createdByName: 'Amara Okafor', subtaskCount: 0, subtasksDone: 0, access,
});

const mount = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>);

describe('work', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.tasks = [task(1, 'todo'), task(2, 'in_progress')];
    state.project = project('editor');
  });

  it('shows a project\'s tasks grouped by status in the list', async () => {
    const { container } = mount(<ProjectPage projectId="p-1" />);
    expect(await screen.findByText('Task 1')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'To do, 1 tasks' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'In progress, 1 tasks' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('moves a task from the status menu without dragging', async () => {
    mount(<ProjectPage projectId="p-1" />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: /Change status of ENG-1/ }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Done' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/tasks/t-1/move'))).toBe(true));
    const move = state.calls.find((c) => c.url.endsWith('/tasks/t-1/move'))!;
    expect(move.method).toBe('POST');
    expect(move.body).toMatchObject({ status: 'done' });
  });

  it('adds a task from the quick add', async () => {
    mount(<ProjectPage projectId="p-1" />);
    await screen.findByText('Task 1');
    await userEvent.type(screen.getByLabelText('Add task to To do'), 'Write tests{Enter}');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/tasks'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/tasks'))!.body).toMatchObject({ title: 'Write tests', status: 'todo' });
  });

  it('shows the board with a column per status', async () => {
    mount(<ProjectPage projectId="p-1" />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: 'Board' }));
    for (const label of ['Backlog', 'To do', 'In progress', 'In review', 'Done', 'Cancelled']) {
      expect(screen.getByRole('region', { name: new RegExp(`^${label},`) })).toBeInTheDocument();
    }
    const todo = screen.getByRole('region', { name: /^To do,/ });
    expect(within(todo).getByText('Task 1')).toBeInTheDocument();
  });

  it('hides adding and status changes from someone who can only view', async () => {
    state.project = project('viewer');
    state.tasks = [task(1, 'todo', 'viewer')];
    mount(<ProjectPage projectId="p-1" />);
    await screen.findByText('Task 1');
    expect(screen.queryByLabelText('Add task to To do')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Change status of ENG-1/ })).toBeDisabled();
  });

  it('lists what is assigned to me', async () => {
    mount(<MyTasks />);
    expect(await screen.findByRole('link', { name: /Task 1/ })).toHaveAttribute('href', '/work/projects/p-1?task=t-1');
  });

  it('puts a dropped card between its neighbours', () => {
    expect(positionBetween(null, null)).toBe(1);
    expect(positionBetween(null, 4)).toBe(3);
    expect(positionBetween(4, null)).toBe(5);
    expect(positionBetween(2, 4)).toBe(3);
  });
});
