import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { WorkflowEditor } from '@/components/workflows/workflow-editor';
import { addStep, ordered, removeStep } from '@/lib/workflow-graph';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const rule = { id: 'r1', name: 'New starter', enabled: false, trigger: 'task.created', conditions: [], actions: [], webhookToken: null, publishedVersion: null, draftVersion: 1, schedule: null, nextRunAt: null, stepCount: 0, lastRunAt: null, lastRunStatus: null };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    state.calls.push({ method, url, body });
    if (url.endsWith('/automation/rules/r1')) return json(rule);
    if (url.endsWith('/automation/rules/r1/graph')) return json({ version: 1, status: 'draft', graph: { start: null, steps: [] }, problems: [{ stepId: null, message: 'Add at least one step.' }] });
    if (url.endsWith('/automation/rules/r1/draft') && method === 'PUT') return json({ version: 1, status: 'draft', graph: body.graph, problems: [] });
    if (url.endsWith('/automation/rules/r1/publish')) return json({ ...rule, publishedVersion: 1, draftVersion: null, enabled: true });
    if (url.endsWith('/automation/catalog')) return json({ triggers: [{ id: 'task.created', label: 'A task is created', fields: ['title', 'assigneeId', 'projectId'] }], actions: ['notify', 'create_task', 'webhook'] });
    if (url.includes('/members')) return json([{ membershipId: 'm2', name: 'Kofi Mensah', kind: 'member', status: 'active' }]);
    return json([]);
  }) as typeof fetch;
});

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: ['org.manage'] }), can: () => true }));

beforeEach(() => { state.calls = []; });

describe('workflow editor', () => {
  it('builds a step in the list view, saves it as a draft and publishes it', async () => {
    const { container } = render(<WorkflowEditor id="r1" />);
    expect(await screen.findByRole('heading', { name: 'New starter' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();

    await userEvent.click(screen.getByRole('tab', { name: 'List' }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Add the first step' })).getByRole('button', { name: /Do something/ }));
    const panel = screen.getByRole('complementary', { name: 'Step settings' });
    await userEvent.type(within(panel).getByLabelText('Message'), 'Welcome {{{{title}}');

    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/draft'))).toBe(true), { timeout: 3000 });
    const saved = state.calls.filter((c) => c.method === 'PUT').at(-1)!.body as { graph: { start: string; steps: { id: string; type: string; config: { message: string } }[] } };
    expect(saved.graph.start).toBe(saved.graph.steps[0]!.id);
    expect(saved.graph.steps[0]).toMatchObject({ type: 'action', config: { type: 'notify', message: 'Welcome {{title}}' } });
    expect(await axeViolations(container)).toEqual([]);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/publish'))).toBe(true));
  });

  it('adds a step on an arrow and removes it again, keeping the path joined up', () => {
    let g = addStep({ start: null, steps: [] }, 'condition').graph;
    const check = g.steps[0]!.id;
    g = addStep(g, 'action', { id: check, exit: 'yes' }).graph;
    const act = g.steps[1]!.id;
    const wait = addStep(g, 'wait', { id: check, exit: 'yes' });
    expect(wait.graph.steps.find((s) => s.id === check)!.yes).toBe(wait.id);
    expect(wait.graph.steps.find((s) => s.id === wait.id)!.next).toBe(act);
    expect(ordered(wait.graph).map((s) => s.type)).toEqual(['condition', 'wait', 'action']);
    const back = removeStep(wait.graph, check);
    expect(back.start).toBe(wait.id);
    expect(back.steps.some((s) => s.id === check)).toBe(false);
  });
});
