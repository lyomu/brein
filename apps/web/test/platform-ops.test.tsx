import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { OperationsPanel } from '@/components/platform/operations-panel';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/operations')) {
      return json([{ id: 'w1', slug: 'demo', name: 'Demo Co', plan: 'team', status: 'active', seatLimit: 5, licenceExpiresAt: null, flags: {}, deletionRequestedAt: null, deleteAfter: null, members: 3, tasks: 12, aiCostMicros: 1500000, aiCalls: 4, lastActive: null, outboxPending: 0, outboxDead: 0, integrationsFailing: 0 }]);
    }
    if (url.endsWith('/health')) return json({ schemaVersion: '33', database: true, workspaces: 1, suspended: 0, outboxPending: 0, outboxDead: 0, integrationsFailing: 0, notes: [] });
    if (url.endsWith('/features')) return json([{ key: 'studio', description: 'AI studio' }]);
    if (method !== 'GET') return new Response(null, { status: 204 });
    return json({});
  }) as typeof fetch;
});

describe('Platform operations', () => {
  it('shows usage and saves a seat limit and a feature switch', async () => {
    const { container } = render(<OperationsPanel />);
    expect(await screen.findByText('Demo Co')).toBeInTheDocument();
    expect(screen.getByText(/12 tasks/)).toBeInTheDocument();
    const seats = screen.getByLabelText('Seat limit for Demo Co');
    await userEvent.clear(seats);
    await userEvent.type(seats, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Save plan' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/tenants/w1/plan') && JSON.stringify(c.body).includes('"seatLimit":8'))).toBe(true));
    await userEvent.click(screen.getByLabelText('studio for Demo Co'));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/tenants/w1/features') && JSON.stringify(c.body).includes('"studio":false'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
