import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AgentsPage } from '@/components/agents/agents-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const agent = {
    id: 'a1', name: 'Planner', role: 'Project helper', purpose: 'Keeps plans tidy.', instructions: 'Be brief.', tools: ['my_tasks', 'create_task'], actionLevel: 2,
    shared: true, scheduleHours: 24, dailyRunLimit: 20, maxSteps: 4, delegates: [], status: 'active', ownerId: 'm-1', ownerName: 'Amara Okafor', runsToday: 1,
    createdAt: '2026-12-19T08:00:00Z',
  };
  const run = {
    id: 'r1', agentId: 'a1', agentName: 'Planner', parentRunId: null, depth: 0, trigger: 'manual', actingName: 'Amara Okafor', input: 'Add a task for reeds',
    status: 'ok', result: 'I proposed a task.', problem: null, modelCalls: 2, steps: [{ kind: 'tool', name: 'create_task', ok: true, note: 'proposed' }],
    proposals: 1, createdAt: '2026-12-19T08:05:00Z', finishedAt: '2026-12-19T08:05:02Z',
  };
  const proposal = {
    id: 'p1', agentId: 'a1', agentName: 'Planner', runId: 'r1', tool: 'create_task', input: { title: 'Order oboe reeds' }, summary: 'create task (title: Order oboe reeds)',
    status: 'pending', decidedByName: null, decidedAt: null, comment: null, outcome: null, createdAt: '2026-12-19T08:05:01Z', expiresAt: '2026-12-26T08:05:01Z', canDecide: true,
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/api/v1/agents') && method === 'GET') return json([agent]);
    if (url.endsWith('/agents/a1/runs')) return json([run]);
    if (url.endsWith('/agents/a1/run')) return json(run);
    if (url.endsWith('/agents/a1/stats')) return json({ agentId: 'a1', runs: 3, succeeded: 2, invalid: 1, failed: 0, stopped: 0, averageModelCalls: 2.5, proposals: 2, approved: 1, rejected: 0, pending: 1 });
    if (url.endsWith('/agents/approvals')) return json([proposal]);
    if (url.endsWith('/agents/approvals/p1/decision')) return json({ ...proposal, status: 'approved', outcome: 'Created AGP-1 Order oboe reeds' });
    if (url.endsWith('/ai/skills')) return json({ skills: [], tools: [{ name: 'my_tasks', description: 'Your open tasks.', kind: 'READ' }, { name: 'create_task', description: 'Propose a task.', kind: 'CHANGE' }] });
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, tenant: { id: 't1', slug: 'demo', name: 'Demo' }, permissions: ['agents.manage'] }),
  can: () => true,
}));

describe('Agents', () => {
  it('lists agents, runs one, shows its steps and how it is doing', async () => {
    const { container } = render(<AgentsPage />);
    expect(await screen.findByRole('heading', { name: 'Planner' })).toBeInTheDocument();
    expect(screen.getByText('Reads and proposes changes')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('What should Planner do?'), 'Add a task for reeds');
    await userEvent.click(screen.getByRole('button', { name: 'Run agent' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/agents/a1/run'))).toBe(true));
    expect(state.calls.find((c) => c.url.endsWith('/agents/a1/run'))?.body).toEqual({ input: 'Add a task for reeds' });
    expect((await screen.findAllByText('I proposed a task.')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/tool create_task: proposed/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'How it is doing' }));
    expect(await screen.findByLabelText('Performance')).toHaveTextContent('Proposed 2 changes: 1 approved, 0 rejected, 1 waiting');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows a proposed change and approves it only when the person clicks', async () => {
    const { container } = render(<AgentsPage initialTab="approvals" />);
    expect(await screen.findByText(/create task \(title: Order oboe reeds\)/)).toBeInTheDocument();
    expect(state.calls.some((c) => c.url.endsWith('/decision'))).toBe(false);
    await userEvent.type(screen.getByLabelText('Comment (optional)'), 'Fine');
    await userEvent.click(screen.getByRole('button', { name: /Approve: create task/ }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/approvals/p1/decision'))).toBe(true));
    expect(state.calls.find((c) => c.url.endsWith('/decision'))?.body).toEqual({ approve: true, comment: 'Fine' });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens the new agent form with the tools and its levels', async () => {
    const { container } = render(<AgentsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'New agent' }));
    expect(await screen.findByLabelText('Name')).toBeInTheDocument();
    expect(await screen.findByLabelText(/create_task/)).toBeInTheDocument();
    expect(screen.getByLabelText('What it may do')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
