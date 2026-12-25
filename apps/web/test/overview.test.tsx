import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { changeText, dueThisWeek, OverviewPage } from '@/components/overview/overview-page';
import { parseEmails } from '@/components/people/invite-dialog';
import { CommandCentre } from '@/components/shell/command-centre';
import { CreateProvider } from '@/components/shell/create';
import { Rail } from '@/components/shell/rail';
import { others } from '@/lib/mail';
import type { WorkTask } from '@/lib/work';

import { axeViolations } from '../../../packages/design-system/test/axe';
import { choose } from './choose';

const state = vi.hoisted(() => {
  const s = { calls: [] as { method: string; path: string; body: Record<string, unknown> }[], pushed: [] as string[], briefings: [] as unknown[], tasks: [] as unknown[] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const path = new URL(url, 'http://localhost').pathname;
    const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (method !== 'GET') {
      const raw = input instanceof Request ? await input.clone().text() : String(init?.body ?? '');
      const body = raw ? JSON.parse(raw) : {};
      s.calls.push({ method, path, body });
      if (path === '/api/v1/invitations') return body.email === 'taken@x.example' ? json({ title: 'x', detail: 'That person is already in this workspace.' }, 409) : json({ invitation: {}, link: `http://x/invite/${body.email}`, mailed: body.email !== 'nomail@x.example' }, 201);
      if (path.endsWith('/tasks')) return json({ key: 'ENG-9' });
      return json({});
    }
    if (path.endsWith('/auth/csrf')) return json({ token: 't' });
    if (path.endsWith('/work/my-tasks')) return json(s.tasks);
    if (path.endsWith('/work/projects')) return json([{ id: 'p1', key: 'ENG', name: 'Billing', status: 'active', access: 'owner', archived: false, labels: [] }, { id: 'p2', key: 'OLD', name: 'Old', status: 'done', access: 'viewer', archived: false, labels: [] }]);
    if (path.endsWith('/work/activity')) return json([{ id: 'e1', actorName: 'Kofi Mensah', taskKey: 'ENG-2', taskTitle: 'Fix login', projectName: 'Billing', field: 'status', oldValue: 'To do', newValue: 'in_review', createdAt: new Date().toISOString() }]);
    if (path.endsWith('/insights/briefings')) return json(s.briefings);
    if (path.includes('/counts')) return json({ inbox: 1, reviews: 6, drafts: 0 });
    return json([]);
  }) as typeof fetch;
  return s;
});
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: (p: string) => state.pushed.push(p) }), useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));

const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA');
const task = (n: number, priority: number, dueDate: string | null) => ({ id: `t${n}`, key: `ENG-${n}`, title: `Task ${n}`, projectName: 'Billing', statusKind: 'started', statusName: 'In progress', priority, dueDate });

const shell = (ui: React.ReactNode) => render(<TooltipProvider><CreateProvider>{ui}</CreateProvider></TooltipProvider>);

describe('Overview', () => {
  it('shows real figures, tasks by priority and what changed', async () => {
    state.tasks = [task(1, 1, iso(2)), task(2, 4, iso(-1)), task(3, 4, null)];
    state.briefings = [{ id: 'b', period: 'daily', body: 'Facts only', facts: 'F1', ai: false, createdAt: new Date().toISOString() }];
    const { container } = shell(<OverviewPage />);
    await screen.findByRole('link', { name: /Task 2/ });
    const figure = (name: RegExp) => screen.getByRole('link', { name });
    await waitFor(() => expect(figure(/^Active projects/)).toHaveTextContent(/1$/));
    expect(figure(/^Due in 7 days/)).toHaveTextContent('1Your tasks');
    expect(figure(/^Overdue/)).toHaveTextContent('1Your tasks');
    await waitFor(() => expect(figure(/^Waiting for you/)).toHaveTextContent('6'));
    expect(within(screen.getByRole('region', { name: 'Urgent, 2' })).getAllByRole('link')[0]).toHaveAttribute('href', '/work/tasks/ENG-2');
    expect(await screen.findByRole('link', { name: /Kofi Mensah moved to In review: Fix login/ })).toHaveAttribute('href', '/work/tasks/ENG-2');
    // a facts-only briefing is not presented as the AI's
    expect(screen.queryByText('Company AI briefing')).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows the latest briefing the AI wrote', async () => {
    state.briefings = [{ id: 'b', period: 'daily', body: 'A steady week [F1].', facts: 'F1: Open tasks = 4', ai: true, createdAt: new Date().toISOString() }];
    shell(<OverviewPage />);
    expect(await screen.findByText('A steady week [F1].')).toBeInTheDocument();
    expect(screen.getByText('F1: Open tasks = 4')).toBeInTheDocument();
  });

  it('counts today and the next six days as this week', () => {
    const today = new Date(2026, 11, 24);
    const due = (d: string | null) => ({ dueDate: d }) as WorkTask;
    expect(dueThisWeek([due('2026-12-23'), due('2026-12-24'), due('2026-12-30'), due('2026-12-31'), due(null)], today)).toBe(2);
  });

  it('says what changed in plain words', () => {
    const a = { id: '', actorName: '', taskKey: '', taskTitle: '', projectName: '', oldValue: null, createdAt: '' };
    expect(changeText({ ...a, field: 'assignee', newValue: 'Priya Raman' })).toBe('gave Priya Raman');
    expect(changeText({ ...a, field: 'created', newValue: 'x' })).toBe('added');
  });

  it("leaves the mailbox's own address out of the people in a conversation", () => {
    expect(others(['Me@x.example', 'dana@y.example'], 'me@x.example')).toEqual(['dana@y.example']);
    expect(others(['me@x.example'], 'me@x.example')).toEqual(['me@x.example']);
  });
});

describe('creating from anywhere', () => {
  it('opens a new task from the + menu', async () => {
    shell(<Rail panelOpen onTogglePanel={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'New task' }));
    const dialog = await screen.findByRole('dialog', { name: 'New task' });
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Call the bank');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /Create task/ })).toBeEnabled()); // the only project you can edit is chosen for you
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: /Create task/ }));
    await waitFor(() => expect(state.calls.find((c) => c.path.endsWith('/projects/p1/tasks'))?.body).toMatchObject({ title: 'Call the bank', assigneeId: 'preview' }));
  });

  it('starts a message, and opens help, from the rail', async () => {
    shell(<Rail panelOpen onTogglePanel={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'New message' }));
    expect(state.pushed).toContain('/communication/dms?new=1');
    await userEvent.click(screen.getByRole('button', { name: 'Help' }));
    const help = await screen.findByRole('dialog', { name: 'Help' });
    expect(within(help).getByText('Keyboard shortcuts')).toBeInTheDocument();
    expect(await axeViolations(help)).toEqual([]);
  });

  it('opens a new project from the search box', async () => {
    shell(<CommandCentre open onOpenChange={() => undefined} />);
    await userEvent.click(await screen.findByRole('option', { name: 'New project' }));
    expect(await screen.findByRole('dialog', { name: 'New project' })).toBeInTheDocument();
  });

  it('invites several people at once and says what happened to each', async () => {
    expect(parseEmails('a@x.example, b@x.example;\nA@x.example')).toHaveLength(2);
    shell(<Rail panelOpen onTogglePanel={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Invite people' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite people' });
    await userEvent.type(within(dialog).getByLabelText('Email addresses'), 'new@x.example, taken@x.example, nomail@x.example');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add job details' }));
    await userEvent.type(within(dialog).getByLabelText('Job title'), 'Analyst');
    await choose(within(dialog).getByLabelText('Access'), 'Manager');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 3 invitations' }));
    expect(await screen.findByText('That person is already in this workspace.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy link for nomail@x.example' })).toBeInTheDocument();
    expect(state.calls.find((c) => c.body.email === 'new@x.example')?.body).toMatchObject({ kind: 'member', role: 'manager', job: { jobTitle: 'Analyst', departmentId: null } });
    await userEvent.click(screen.getByRole('button', { name: 'Try those again' }));
    expect(screen.getByLabelText('Email addresses')).toHaveValue('taken@x.example');
  });
});
