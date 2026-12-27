import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RolesPage } from '@/components/admin/roles-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/access/roles') && method === 'GET') return json([
      { key: 'admin', name: 'Admin', description: '', system: true, permissions: ['members.view', 'audit.read'], people: 1 },
      { key: 'custom-auditor', name: 'Auditor', description: 'Reads the audit log', system: false, permissions: ['audit.read'], people: 0 },
    ]);
    if (url.endsWith('/access/requests') && method === 'GET') return json([{ id: 'q1', requesterId: 'm-2', requesterName: 'Kofi Mensah', roleKey: 'admin', roleName: 'Admin', days: 3, reason: 'Covering for Priya', status: 'pending', decidedByName: null, decisionNote: null, createdAt: '2026-12-19T08:00:00Z', mine: false, canDecide: true }]);
    if (url.endsWith('/access/temporary') && method === 'GET') return json([]);
    return json({});
  }) as typeof fetch;
});

const me = vi.hoisted(() => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' }, permissions: ['roles.manage', 'members.view', 'audit.read'] }));
vi.mock('@/lib/session', () => ({ useMe: () => me, can: () => true }));

describe('Roles and permissions', () => {
  it('shows roles and requests, creates a role and approves a request', async () => {
    const { container } = render(<RolesPage />);
    expect(await screen.findByText('Reads the audit log')).toBeInTheDocument();
    expect(await screen.findByText(/Covering for Priya/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Approve Kofi Mensah\'s request' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/requests/q1/decision') && JSON.stringify(c.body).includes('true'))).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'New role' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Reviewer');
    await userEvent.click(screen.getByRole('checkbox', { name: /Read the audit log/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/access/roles') && JSON.stringify(c.body).includes('audit.read'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
