import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BacklogPage } from '@/components/planning/backlog-page';
import { GalleryPage } from '@/components/planning/gallery-page';
import { TaskExtrasPanel } from '@/components/planning/task-extras-panel';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/backlog')) return json({ items: [
      { id: 't1', key: 'ENG-1', title: 'Payments', kind: 'epic', severity: null, priority: 2, statusKind: 'started', sprintId: null, releaseId: null, epicId: null, epicKey: null },
      { id: 't2', key: 'ENG-2', title: 'Checkout crashes', kind: 'bug', severity: 'high', priority: 3, statusKind: 'unstarted', sprintId: 's1', releaseId: null, epicId: 't1', epicKey: 'ENG-1' }],
      sprints: [{ id: 's1', name: 'Sprint 1', goal: '', startsOn: null, endsOn: null, status: 'active', taskCount: 1, doneCount: 0 }], releases: [] });
    if (url.endsWith('/tasks/bulk')) return json({ changed: 1, skipped: 0 });
    if (url.endsWith('/checklist')) return json([{ id: 'c1', text: 'Write copy', done: false }]);
    if (url.endsWith('/fields')) return json([{ fieldId: 'f1', name: 'Cost', type: 'number', value: '12' }]);
    if (url.endsWith('/repeat')) return json({ freq: 'none', interval: 1 });
    if (url.endsWith('/code')) return json([{ id: 'l1', provider: 'github', kind: 'pull_request', url: 'https://github.com/acme/app/pull/7', title: 'Fix login', state: 'merged' }]);
    if (url.endsWith('/repos')) return json([]);
    if (url.endsWith('/timeline')) return json({ criticalDays: 0, edges: [], tasks: [{ id: 't1', key: 'P-1', title: 'Design', parentId: null, startDate: null, dueDate: null, statusKind: 'started', estimateMinutes: null, assigneeName: 'Kofi Mensah', critical: false }] });
    return json({});
  }) as typeof fetch;
});

describe('engineering and task tools', () => {
  it('shows the backlog and applies a bulk change to ticked items', async () => {
    const { container } = render(<BacklogPage projectId="p1" />);
    expect(await screen.findByText('Checkout crashes')).toBeInTheDocument();
    expect(screen.getByText(/bug \(high\) in ENG-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Select ENG-2'));
    await userEvent.click(screen.getByRole('button', { name: 'Make urgent' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/tasks/bulk') && JSON.stringify(c.body).includes('"priority":4'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows checklist, fields and linked pull requests on a task', async () => {
    const { container } = render(<TaskExtrasPanel taskId="t1" editable />);
    expect(await screen.findByLabelText('Write copy')).toBeInTheDocument();
    expect(screen.getByLabelText('Cost')).toHaveValue('12');
    expect(screen.getByText('Fix login')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Write copy'));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PATCH' && c.url.includes('/checklist/c1'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows tasks as cards', async () => {
    const { container } = render(<GalleryPage projectId="p1" />);
    expect(await screen.findByText('Design')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
