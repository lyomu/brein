import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ReportsPage } from '@/components/insights/reports-page';

import { choose } from './choose';
import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/catalogue')) return json([{ key: 'tasks', label: 'Tasks', groups: ['status', 'kind'], measures: ['count'], hasDates: true }]);
    if (method === 'GET' && url.endsWith('/reports')) return json([{ id: 'r1', name: 'Tasks by status', dataset: 'tasks', groupBy: 'status', measure: 'count', fromDate: null, toDate: null, mine: true, shared: false, schedule: null }]);
    if (url.endsWith('/r1/run')) return json({ name: 'Tasks by status', groupBy: 'status', measure: 'count', rows: [{ label: 'todo', value: 4 }] });
    return json({});
  }) as typeof fetch;
});

describe('Reports', () => {
  it('runs a saved report and schedules it, with no accessibility problems', async () => {
    const { container } = render(<ReportsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run Tasks by status' }));
    expect(await screen.findByText('todo')).toBeInTheDocument();
    await choose(screen.getByLabelText('Schedule for Tasks by status'), 'Weekly');
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/r1/schedule') && JSON.stringify(c.body).includes('weekly'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
