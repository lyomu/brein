import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { TaskTable } from '@/components/work/task-table';
import { MyTasks } from '@/components/work/my-tasks';
import { ProjectActivityTab } from '@/components/work/project-activity';
import { ProjectOverview } from '@/components/work/project-overview';
import { ProjectShell } from '@/components/work/project-shell';
import { ProjectTasks } from '@/components/work/project-tasks';
import { TaskPage } from '@/components/work/task-page';
import { positionBetween, type Project, type WorkTask } from '@/lib/work';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({
  calls: [] as { method: string; url: string; body: Record<string, unknown> | null }[],
  tasks: [] as unknown[],
  project: {} as unknown,
  deps: { blockedBy: [], blocks: [] } as unknown,
  milestones: [] as unknown[],
  replaced: [] as string[],
  events: [] as unknown[],
  comments: [] as unknown[],
  subtasks: [] as unknown[],
  checklist: [] as unknown[],
  description: '',
  documents: [] as unknown[],
  agents: [] as unknown[],
  views: [] as unknown[],
  activity: [] as unknown[],
  progress: null as unknown,
  statuses: [
    { key: 'backlog', name: 'Backlog', kind: 'backlog' },
    { key: 'todo', name: 'To do', kind: 'unstarted' },
    { key: 'in_progress', name: 'In progress', kind: 'started' },
    { key: 'in_review', name: 'In review', kind: 'started' },
    { key: 'done', name: 'Done', kind: 'completed' },
    { key: 'cancelled', name: 'Cancelled', kind: 'canceled' },
  ] as unknown[],
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/members')) return json([]);
    if (url.endsWith('/followers') || url.endsWith('/followers/me')) return json({ people: [{ membershipId: 'm-1', name: 'Amara Okafor' }], following: method !== 'DELETE' });
    if (url.includes('/files/on/task/')) return json(method === 'GET' ? [] : { id: 'f-new', name: 'x', contentType: 'image/png', size: 1 }, method === 'GET' ? 200 : 201);
    if (url.endsWith('/agent-runs')) return json([]);
    if (/\/projects\/p-1\/activity\?limit=/.test(url)) return json(state.activity);
    if (url.endsWith('/projects/p-1/progress')) return json(state.progress ?? {});
    if (url.endsWith('/projects/p-1/comments') && method === 'POST') return json({ id: 'c-new', kind: 'comment', action: 'work.project_commented', actorId: 'm-1', actorName: 'Amara Okafor', at: '2026-12-01T00:00:00Z', body: 'x', details: {}, health: null, mine: true }, 201);
    if (url.endsWith('/work/agents')) return json(state.agents);
    if (/\/projects\/[^/]+\/views$/.test(url)) return json(method === 'GET' ? state.views : { id: 'v-new', name: 'Mine', projectId: 'p-1', query: {}, shared: false, ownerId: 'm-1', ownerName: 'Amara Okafor', canEdit: true, updatedAt: '2026-01-01T00:00:00Z' }, method === 'GET' ? 200 : 201);
    if (url.endsWith('/backlog')) return json({ sprints: [], backlog: [] });
    if (/parentId=/.test(url)) return json(state.subtasks);
    if (/\/tasks\/by-key\/NOPE-1$/.test(url)) return json({ code: 'not_found', detail: "That task doesn't exist." }, 404);
    if (/\/tasks\/by-key\//.test(url)) return json({ ...(state.tasks[0] as object), description: state.description });
    if (/\/work\/tasks\/[^/]+$/.test(url) && method === 'GET') return json(state.tasks[0]);
    if (url.endsWith('/effort')) return json({ startDate: null, dueDate: null, estimateMinutes: null, loggedMinutes: 0, entries: [] });
    if (url.endsWith('/checklist')) return json(state.checklist);
    if (url.endsWith('/repeat') && method === 'GET') return json({ freq: 'none', interval: 1 });
    if (url.endsWith('/fields')) return json(url.includes('/projects/') ? [] : [{ fieldId: 'f1', name: 'Cost', type: 'number', value: '12' }]);
    if (url.endsWith('/code')) return json([{ id: 'l1', provider: 'github', kind: 'pull_request', url: 'https://github.com/acme/app/pull/7', title: 'Fix login', state: 'merged' }]);
    if (/\/(risks|status-reports)$/.test(url)) return json([]);
    if (/\/work\/projects\/[^/]+\/tasks/.test(url) && method === 'GET') return json(state.tasks);
    if (/\/work\/projects\/[^/]+$/.test(url)) return json(state.project);
    if (url.includes('/work/my-tasks')) return json(state.tasks);
    if (url.endsWith('/ai/draft')) return json({ text: 'ENG-1 is overdue; the rest is on track.' });
    if (url.endsWith('/ai/plan')) return json({ tasks: [{ title: 'Design the landing page', description: 'Wireframes first', priority: 3, subtasks: ['Wireframe', 'Review'] }, { title: 'Write copy', description: '', priority: 0, subtasks: [] }] });
    if (/\/work\/projects\/[^/]+\/tasks$/.test(url) && method === 'POST') return json({ id: 't-made' }, 201);
    if (url.endsWith('/statuses')) return json(state.statuses);
    if (url.endsWith('/documents') && method === 'GET') return json(state.documents);
    if (url.includes('/work/projects?archived')) return json([state.project]);
    if (url.endsWith('/dependencies') && method === 'GET') return json(state.deps);
    if (url.endsWith('/milestones') && method === 'GET') return json(state.milestones);
    if (url.includes('/api/v1/search')) return json({ query: 'x', results: [{ id: 't-9', type: 'task', title: 'Design the logo', subtitle: 'Task · Brand · todo', link: '/work/tasks/BRD-9' }], semantic: false });
    if (url.endsWith('/sharing')) return json({ workspaceAccess: 'editor', grants: [{ subjectType: 'membership', subjectId: 'm-1', name: 'Amara Okafor', relation: 'owner' }], access: 'owner' });
    if (url.endsWith('/move')) return json(state.tasks[0]);
    if (url.endsWith('/comments') && method === 'GET') return json(state.comments);
    if (url.includes('/events')) return json(state.events);
    return json({});
  }) as typeof fetch;
});
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm-1' } }) }));
const router = vi.hoisted(() => ({ push: () => {}, replace: (_to: string) => {} }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/work/projects/p-1',
}));

const project = (access: Project['access']): Project => ({
  id: 'p-1', key: 'ENG', name: 'Foundation', description: '', status: 'active', ownerId: 'm-1', ownerName: 'Amara Okafor',
  workspaceAccess: 'editor', taskCount: 2, doneCount: 0, labels: ['Customer'], archived: false, access, targetDate: null,
});
const task = (n: number, status: WorkTask['status'], access: WorkTask['access'] = 'editor'): WorkTask => ({
  id: `t-${n}`, projectId: 'p-1', projectKey: 'ENG', projectName: 'Foundation', number: n, key: `ENG-${n}`, parentId: null,
  title: `Task ${n}`, description: '', status, statusName: status, statusKind: (({ backlog: 'backlog', todo: 'unstarted', in_progress: 'started', in_review: 'started', done: 'completed', cancelled: 'canceled' }) as Record<string, WorkTask['statusKind']>)[status]!, priority: 2, assigneeType: null, assigneeId: null, assigneeName: null, dueDate: null,
  position: n, labels: [], createdByName: 'Amara Okafor', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', subtaskCount: 0, subtasksDone: 0, access, milestoneId: null, milestoneName: null, blockedByCount: 0,
});

const mount = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>);
const tab = (content: React.ReactElement) => mount(<ProjectShell projectId="p-1">{content}</ProjectShell>);

describe('work', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.tasks = [task(1, 'todo'), task(2, 'in_progress')];
    state.project = project('editor');
    state.deps = { blockedBy: [], blocks: [] };
    state.milestones = [];
    state.documents = [];
    state.replaced = [];
    router.replace = (to: string) => void state.replaced.push(to);
    state.events = [];
    state.comments = [];
    state.subtasks = [];
    state.checklist = [];
    state.description = '';
    state.agents = [];
    state.views = [];
    state.activity = [];
    state.progress = null;
    window.history.replaceState(null, '', '/');
  });

  it('shows a project\'s tasks grouped by status in the list', async () => {
    const { container } = tab(<ProjectTasks />);
    expect(await screen.findByText('Task 1')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'To do, 1 tasks' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'In progress, 1 tasks' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('moves a task from the status menu without dragging', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: /Change status of ENG-1/ }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Done' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/tasks/t-1/move'))).toBe(true));
    const move = state.calls.find((c) => c.url.endsWith('/tasks/t-1/move'))!;
    expect(move.method).toBe('POST');
    expect(move.body).toMatchObject({ status: 'done' });
  });

  it('adds a task from the quick add', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.type(screen.getByLabelText('Add task to To do'), 'Write tests{Enter}');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/tasks'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/tasks'))!.body).toMatchObject({ title: 'Write tests', status: 'todo' });
  });

  it('shows the board with a column per status', async () => {
    tab(<ProjectTasks />);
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
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    expect(screen.queryByLabelText('Add task to To do')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Change status of ENG-1/ })).toBeDisabled();
  });

  it('lets only an owner share and archive, and saves the sharing choice', async () => {
    state.project = project('owner');
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByText('Amara Okafor')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/projects/p-1/sharing'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ workspaceAccess: 'editor' });
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Archive project/ }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/projects/p-1/archive'))).toBe(true));
  });

  it('shows the description and tags, and lets an owner edit them', async () => {
    state.project = { ...project('owner'), description: 'Everything for launch.' };
    tab(<ProjectOverview />);
    expect(await screen.findByText('Everything for launch.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Tags' })).toHaveTextContent('Customer');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Edit details/ }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Tags' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Tags' }), 'Launch, Q1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/projects/p-1'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ labels: ['Launch', 'Q1'] });
  });

  it('hides Share and Archive from anyone who is not an owner', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: /Save as a template/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Archive/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Edit details/ })).not.toBeInTheDocument();
  });

  it('gives a viewer no project actions at all', async () => {
    state.project = project('viewer');
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    expect(screen.queryByRole('button', { name: 'Project actions' })).not.toBeInTheDocument();
  });

  it('sorts the table and marks blocked and overdue tasks', async () => {
    const late = { ...task(1, 'todo'), title: 'Zeta', dueDate: '2020-01-01', blockedByCount: 1 };
    const { container } = mount(<TaskTable tasks={[late, { ...task(2, 'done'), title: 'Alpha' }]} />);
    const rows = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows()[0]).toContain('Zeta');
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    expect(screen.getByText(/overdue/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Title' }));
    expect(rows()[0]).toContain('Alpha');
    expect(screen.getByRole('columnheader', { name: 'Title' })).toHaveAttribute('aria-sort', 'ascending');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('asks before finishing a task that is still blocked, and goes ahead when confirmed', async () => {
    state.tasks = [{ ...task(1, 'todo'), blockedByCount: 1 }, task(2, 'in_progress')];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    for (let i = 0; i < 2; i++) {
      await userEvent.click(screen.getByRole('button', { name: /Change status of ENG-1/ }));
      await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Done' }));
    }
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[0]![0]).toContain('blocked by 1 unfinished task');
    await waitFor(() => expect(state.calls.filter((c) => c.url.endsWith('/tasks/t-1/move'))).toHaveLength(1));
    confirm.mockRestore();
  });

  it('shows a task you cannot see as such, and adds a blocker from search', async () => {
    state.deps = {
      blockedBy: [
        { taskId: 'x-1', visible: true, key: 'DES-3', title: 'Pick a palette', status: 'todo', finished: false, projectId: 'p-9', projectName: 'Brand' },
        { taskId: 'x-2', visible: false, key: null, title: null, status: null, finished: false, projectId: null, projectName: null },
      ],
      blocks: [],
    };
    const { container } = mount(<TaskPage taskKey="ENG-1" />);
    expect(await screen.findByRole('link', { name: 'DES-3 Pick a palette' })).toHaveAttribute('href', '/work/tasks/DES-3');
    expect(screen.getByText("A task you can't see")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Link task' }));
    await userEvent.type(screen.getByLabelText('Find a task that blocks this one'), 'logo');
    await userEvent.click(await screen.findByRole('button', { name: /Design the logo/ }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/tasks/t-1/dependencies'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/dependencies'))!.body).toEqual({ blockedByTaskId: 't-9' });
  });

  it('shows milestones with progress and lets an editor add one', async () => {
    state.milestones = [{ id: 'ms-1', projectId: 'p-1', name: 'Beta', description: '', dueDate: '2020-01-01', status: 'open', reachedAt: null, taskCount: 4, doneCount: 1, overdue: true }];
    tab(<ProjectOverview />);
    expect((await screen.findAllByText('Beta')).length).toBeGreaterThan(0); // the milestones and the side panel
    expect(screen.getByRole('progressbar', { name: 'Beta progress' })).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByText(/overdue/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add milestone' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Launch');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/milestones'))).toBe(true));
    expect(state.calls.find((c) => c.url.endsWith('/projects/p-1/milestones') && c.method === 'POST')!.body).toMatchObject({ name: 'Launch' });
  });

  it('lists attached wiki pages and lets an editor detach one', async () => {
    state.documents = [{ pageId: 'pg-1', title: 'Launch brief' }];
    tab(<ProjectOverview />);
    const link = await screen.findByRole('link', { name: 'Launch brief' });
    expect(link).toHaveAttribute('href', '/knowledge/wiki/pg-1');
    await userEvent.click(screen.getByRole('button', { name: 'Detach Launch brief' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/projects/p-1/documents/pg-1'))).toBe(true));
  });

  it('hides attaching and detaching from someone who can only view', async () => {
    state.project = project('viewer');
    state.documents = [{ pageId: 'pg-1', title: 'Launch brief' }];
    tab(<ProjectOverview />);
    await screen.findByRole('link', { name: 'Launch brief' });
    expect(screen.queryByRole('button', { name: /Attach a page/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Detach Launch brief' })).toBeNull();
  });

  it('drafts a status update with the AI project manager', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: /^AI$/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Status update' }));
    expect(await within(dialog).findByLabelText('Status update')).toHaveTextContent('ENG-1 is overdue');
    expect(state.calls.find((c) => c.url.endsWith('/ai/draft'))!.body).toEqual({ kind: 'status' });
  });

  it('proposes a plan from a brief and creates only the tasks that stay ticked', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: /^AI$/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('tab', { name: 'Plan from a brief' }));
    await userEvent.type(within(dialog).getByLabelText('What should the project deliver?'), 'Launch the site');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suggest tasks' }));
    expect(await within(dialog).findByText('Design the landing page')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Write copy')); // untick it
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create 1 task' }));
    await waitFor(() => expect(state.calls.filter((c) => c.method === 'POST' && /\/projects\/p-1\/tasks$/.test(c.url))).toHaveLength(3));
    const made = state.calls.filter((c) => c.method === 'POST' && /\/projects\/p-1\/tasks$/.test(c.url));
    expect(made[0]!.body).toMatchObject({ title: 'Design the landing page', priority: 3 });
    expect(made[1]!.body).toMatchObject({ title: 'Wireframe', parentId: 't-made' });
  });

  it('keeps the plan tab from someone who can only view', async () => {
    state.project = project('viewer');
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.click(screen.getByRole('button', { name: /^AI$/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('tab', { name: 'Plan from a brief' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Summary' })).toBeInTheDocument();
  });

  it('lists what is assigned to me', async () => {
    mount(<MyTasks />);
    expect(await screen.findByRole('link', { name: /Task 1/ })).toHaveAttribute('href', '/work/tasks/ENG-1');
  });

  it('opens a task on its own, without its project around it', async () => {
    state.description = 'Draft the **hiring plan**\n- agree the budget\n- [see the brief](https://example.com/brief)\n- [bad](javascript:alert(1))';
    state.comments = [{ id: 'c-1', authorId: 'm-2', authorName: 'Kofi Mensah', body: 'Started on it', createdAt: '2026-01-02T00:00:00Z' }];
    const { container } = mount(<TaskPage taskKey="ENG-1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Task 1' })).toBeInTheDocument();
    const toProject = screen.getAllByRole('link', { name: 'Foundation' }); // the breadcrumb and the properties panel
    expect(toProject.length).toBeGreaterThan(0);
    for (const l of toProject) expect(l).toHaveAttribute('href', '/work/projects/p-1');
    expect(screen.getByText('hiring plan').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'see the brief' })).toHaveAttribute('href', 'https://example.com/brief');
    expect(screen.queryByRole('link', { name: 'bad' })).not.toBeInTheDocument(); // only safe addresses become links
    expect(await screen.findByText('Started on it')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Fix login' })).toBeInTheDocument();
    // reading first: nothing is an open text box except the comment
    expect(screen.getAllByRole('textbox').map((b) => b.getAttribute('aria-label'))).toEqual(['Leave a comment']);
    // the project itself is not loaded
    expect(state.calls.some((c) => /\/work\/projects\/p-1$/.test(c.url))).toBe(false);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('edits a task where it is read: title, dates and a custom field', async () => {
    mount(<TaskPage taskKey="ENG-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Task 1' }));
    await userEvent.clear(screen.getByLabelText('Title'));
    await userEvent.type(screen.getByLabelText('Title'), 'Hire two people{Enter}');
    await waitFor(() => expect(state.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ title: 'Hire two people' }));
    await userEvent.click(await screen.findByRole('button', { name: /^Cost: 12/ }));
    await userEvent.clear(screen.getByLabelText('Cost'));
    await userEvent.type(screen.getByLabelText('Cost'), '20{Escape}');
    expect(state.calls.some((c) => c.method === 'PUT')).toBe(false); // Escape leaves it alone
    await userEvent.click(screen.getByRole('button', { name: /^Cost: 12/ }));
    await userEvent.clear(screen.getByLabelText('Cost'));
    await userEvent.type(screen.getByLabelText('Cost'), '20{Enter}');
    await waitFor(() => expect(state.calls.find((c) => c.method === 'PUT')?.body).toEqual({ value: '20' }));
  });

  it('ticks a checklist item and shows empty parts only as a way to add them', async () => {
    state.checklist = [{ id: 'c1', text: 'Write copy', done: false }];
    mount(<TaskPage taskKey="ENG-1" />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Write copy' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/checklist/c1'))).toBe(true));
    expect(screen.queryByRole('region', { name: 'Subtasks' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add sub-task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sub-task of ENG-1' });
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Book a room');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create task/ }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/tasks'))?.body).toMatchObject({ title: 'Book a room', parentId: 't-1' }));
  });

  it('lets someone who can only view a task read it and nothing else', async () => {
    state.tasks = [task(1, 'todo', 'viewer')];
    mount(<TaskPage taskKey="ENG-1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Task 1' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Leave a comment')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Add to this task' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Status: / })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Edit description (E)' })).not.toBeInTheDocument();
  });

  it('says so when a task does not exist or is not yours to see', async () => {
    mount(<TaskPage taskKey="NOPE-1" />);
    expect(await screen.findByText("This task can't be opened")).toBeInTheDocument();
  });

  it('sends an old ?task= link to the task without showing the project', async () => {
    window.history.replaceState(null, '', '/work/projects/p-1?task=t-1');
    tab(<ProjectTasks />);
    await waitFor(() => expect(state.replaced).toEqual(['/work/tasks/ENG-1']));
    expect(screen.queryByText('Task 2')).not.toBeInTheDocument();
  });

  it('puts a dropped card between its neighbours', () => {
    expect(positionBetween(null, null)).toBe(1);
    expect(positionBetween(null, 4)).toBe(3);
    expect(positionBetween(4, null)).toBe(5);
    expect(positionBetween(2, 4)).toBe(3);
  });

  it('searches a project\'s tasks and keeps the search in the address', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.type(screen.getByLabelText('Search tasks (/)'), 'Task 2');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'GET' && /\/projects\/p-1\/tasks\?q=Task\+2$/.test(c.url))).toBe(true));
    expect(window.location.search).toBe('?q=Task+2');
  });

  it('groups the list by priority and opens with filters from a shared link', async () => {
    window.history.replaceState(null, '', '/?assignee=me&group=priority');
    state.tasks = [{ ...task(1, 'todo'), priority: 3 }, task(2, 'in_progress')];
    const { container } = tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    expect(state.calls.some((c) => c.method === 'GET' && c.url.endsWith('/projects/p-1/tasks?assignees=me'))).toBe(true);
    expect(screen.getByRole('button', { name: /Group: Priority/ })).toBeInTheDocument();
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(expect.arrayContaining([expect.stringMatching(/, 1 tasks$/)]));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows tasks on a calendar by due date and lists the undated ones', async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    window.history.replaceState(null, '', '/?view=calendar');
    state.tasks = [{ ...task(1, 'todo'), dueDate: today }, task(2, 'in_progress')];
    tab(<ProjectTasks />);
    expect(await screen.findByRole('region', { name: /^Calendar, / })).toBeInTheDocument();
    const undated = await screen.findByRole('region', { name: 'No due date, 1' });
    expect(within(undated).getByText('Task 2')).toBeInTheDocument();
    expect(screen.getByText('Task 1')).toBeInTheDocument();
  });

  it('creates several tasks in a row with "Add another" and lists the shortcuts', async () => {
    tab(<ProjectTasks />);
    await screen.findByText('Task 1');
    await userEvent.keyboard('?');
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.keyboard('c');
    const dialog = await screen.findByRole('dialog', { name: 'New task' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Add another after this one' }));
    await userEvent.type(within(dialog).getByLabelText('Title'), 'First one');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create task/ }));
    await waitFor(() => expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/tasks'))?.body).toMatchObject({ title: 'First one' }));
    // still open, ready for the next
    await waitFor(() => expect(within(dialog).getByLabelText('Title')).toHaveValue(''));
    expect(screen.getByRole('dialog', { name: 'New task' })).toBeInTheDocument();
  });

  it('follows and stops following a task from its page', async () => {
    mount(<TaskPage taskKey="ENG-1" />);
    await userEvent.click(await screen.findByRole('button', { name: /Following/ }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/tasks/t-1/followers/me'))).toBe(true));
  });

  it('edits a project from its chips, with number keys in the status menu', async () => {
    state.project = project('owner');
    const { container } = tab(<ProjectOverview />);
    await userEvent.click(await screen.findByRole('button', { name: 'Status' }));
    await screen.findByPlaceholderText('Find…');
    await userEvent.keyboard('2');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/projects/p-1'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ status: 'active' });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows progress, milestones and recent activity in the side panel, and hides it on request', async () => {
    state.progress = {
      scope: 4, started: 1, completed: 2, targetDate: null, byLabel: [], byMilestone: [],
      byAssignee: [{ id: 'm-1', name: 'Amara Okafor', scope: 4, completed: 2 }],
      series: [{ day: '2026-11-01', scope: 3, completed: 0 }, { day: '2026-11-02', scope: 4, completed: 2 }],
    };
    state.activity = [{ id: 'e1', kind: 'event', action: 'work.project_created', actorId: 'm-1', actorName: 'Amara Okafor', at: '2026-11-01T00:00:00Z', body: '', details: {}, health: null, mine: true }];
    tab(<ProjectOverview />);
    const panel = await screen.findByRole('complementary', { name: 'Project details' });
    expect(await within(panel).findByRole('img', { name: 'Burn-up: 2 of 4 tasks completed' })).toBeInTheDocument();
    expect(within(panel).getByText('2 / 4')).toBeInTheDocument();
    expect(within(panel).getByText(/created the project/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Hide details/ }));
    expect(screen.queryByRole('complementary', { name: 'Project details' })).not.toBeInTheDocument();
  });

  it('lists the project history by month and posts a comment', async () => {
    state.activity = [
      { id: 'c1', kind: 'comment', action: 'work.project_commented', actorId: 'm-2', actorName: 'Kofi Mensah', at: '2026-11-03T00:00:00Z', body: 'Ready for review', details: {}, health: null, mine: false },
      { id: 'e2', kind: 'event', action: 'work.project_updated', actorId: 'm-1', actorName: 'Amara Okafor', at: '2026-11-02T00:00:00Z', body: '', details: { changes: [{ field: 'status', from: 'planned', to: 'active' }] }, health: null, mine: true },
    ];
    const { container } = tab(<ProjectActivityTab />);
    expect(await screen.findByText('Ready for review')).toBeInTheDocument();
    expect(screen.getByText(/changed the status from Planned to Active/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /November 2026/ })).toBeInTheDocument();
    const box = screen.getByRole('textbox', { name: 'Comment' });
    // The editor asks where a click landed; jsdom has no layout to answer with.
    document.elementFromPoint = (() => null) as typeof document.elementFromPoint;
    await userEvent.click(box);
    await userEvent.type(box, 'Looks good');
    await userEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/projects/p-1/comments'))).toBe(true));
    expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/comments'))!.body).toEqual({ body: 'Looks good' });
    expect(await axeViolations(container)).toEqual([]);
  });
});
