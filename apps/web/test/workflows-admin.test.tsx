import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { WorkflowsAdmin } from '@/components/admin/workflows-admin';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({
  calls: [] as { method: string; url: string; body: Record<string, unknown> | null }[],
  putStatus: 200,
}));
vi.hoisted(() => {
  const statuses = [
    { key: 'backlog', name: 'Backlog', kind: 'backlog' },
    { key: 'todo', name: 'To do', kind: 'unstarted' },
    { key: 'in_progress', name: 'In progress', kind: 'started' },
    { key: 'done', name: 'Done', kind: 'completed' },
    { key: 'cancelled', name: 'Cancelled', kind: 'canceled' },
  ];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : null);
    state.calls.push({ method, url, body: raw ? JSON.parse(String(raw)) : null });
    if (url.endsWith('/work/workflows') && method === 'GET') {
      return json([{ id: 'w-1', name: 'Default', departmentId: null, departmentName: null, isDefault: true, statuses }]);
    }
    if (url.includes('/work/workflows/') && method === 'PUT') {
      if (state.putStatus === 409) return json({ status: 409, code: 'status_in_use', detail: '3 tasks use it.' }, 409);
      return json({ id: 'w-1', name: 'Default', departmentId: null, departmentName: null, isDefault: true, statuses });
    }
    if (url.endsWith('/departments')) return json([{ id: 'd-1', name: 'Design', parentId: null, headId: null, memberCount: 2 }]);
    return json({});
  }) as typeof fetch;
});
vi.mock('@/lib/session', () => ({
  useMe: () => ({ user: { membershipId: 'm-1' }, permissions: ['org.manage'] }),
  can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p),
}));

const puts = () => state.calls.filter((c) => c.method === 'PUT');

function view() {
  return render(
    <TooltipProvider>
      <WorkflowsAdmin />
    </TooltipProvider>,
  );
}

describe('Administration → Workflows', () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.putStatus = 200;
  });

  it('lists the default workflow and passes accessibility checks', async () => {
    const { container } = view();
    expect(await screen.findByLabelText('Status 1 name')).toHaveValue('Backlog');
    expect(screen.getByLabelText('Status 5 name')).toHaveValue('Cancelled');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds a status and saves it without a key', async () => {
    const user = userEvent.setup();
    view();
    await screen.findByLabelText('Status 1 name');
    await user.click(screen.getByRole('button', { name: /add status/i }));
    await user.type(screen.getByLabelText('Status 6 name'), 'Design review');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const statuses = puts()[0]!.body!.statuses as { key?: string; name: string; kind: string }[];
    expect(statuses).toHaveLength(6);
    expect(statuses[5]).toMatchObject({ name: 'Design review', kind: 'started' });
    expect(statuses[5]!.key).toBeUndefined();
    expect(statuses[0]!.key).toBe('backlog');
  });

  it('renames a status and reorders with the arrow buttons', async () => {
    const user = userEvent.setup();
    view();
    const name = await screen.findByLabelText('Status 3 name');
    await user.clear(name);
    await user.type(name, 'Working');
    await user.click(screen.getByRole('button', { name: 'Move Working up' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const statuses = puts()[0]!.body!.statuses as { key: string; name: string }[];
    expect(statuses[1]).toMatchObject({ key: 'in_progress', name: 'Working' });
    expect(statuses[2]).toMatchObject({ key: 'todo', name: 'To do' });
  });

  it('asks where tasks should go when a removed status is in use', async () => {
    const user = userEvent.setup();
    state.putStatus = 409;
    view();
    await screen.findByLabelText('Status 1 name');
    await user.click(screen.getByRole('button', { name: 'Remove In progress' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Move tasks first')).toBeInTheDocument();

    state.putStatus = 200;
    await user.click(within(dialog).getByRole('button', { name: 'Move tasks and save' }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    const moves = puts()[1]!.body!.moves as { key: string; moveTo: string }[];
    expect(moves).toHaveLength(1);
    expect(moves[0]!.key).toBe('in_progress');
    expect(moves[0]!.moveTo).toBeTruthy();
  });
});
