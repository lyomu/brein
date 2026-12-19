import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CrmPage } from '@/components/business/crm-page';
import { ProcurementPage } from '@/components/business/procurement-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (method === 'GET' && url.endsWith('/orders')) return json([{ id: 'p1', number: 7, vendorName: 'Acme', costCentreName: 'Engineering', description: 'Monitors', amountCents: 50000, status: 'submitted', requesterName: 'Kofi Mensah', decisionNote: '', invoicedCents: 0, canDecide: true }]);
    if (method === 'GET' && url.endsWith('/vendors')) return json([{ id: 'v1', name: 'Acme', contactEmail: '', status: 'active', notes: '' }]);
    if (method === 'GET' && url.endsWith('/cost-centres')) return json([{ id: 'c1', code: 'ENG', name: 'Engineering', ownerName: 'Tomas Herrera', active: true }]);
    if (method === 'GET' && url.endsWith('/invoices')) return json([]);
    if (method === 'GET' && url.endsWith('/crm/leads')) return json([{ id: 'l1', name: 'Dana Brooks', company: 'Northwind', email: '', source: '', status: 'qualified', ownerName: 'Amara Okafor', customerId: null }]);
    if (method === 'GET' && url.endsWith('/crm/pipeline')) return json({ prospectingCents: 0, proposalCents: 0, negotiationCents: 0, wonCents: 0, lostCents: 0 });
    return json(method === 'GET' ? [] : {});
  }) as typeof fetch;
});
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: ['members.view', 'finance.manage', 'crm.manage'] }), can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p) }));

describe('Procurement', () => {
  it('lets a decider approve an order, with no accessibility problems', async () => {
    const { container } = render(<ProcurementPage />);
    expect(await screen.findByText(/PO-7/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve PO-7' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/orders/p1/decision') && JSON.stringify(c.body).includes('"approve":true'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Customers', () => {
  it('converts a lead into a customer, with no accessibility problems', async () => {
    const { container } = render(<CrmPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Convert Dana Brooks' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/crm/leads/l1/convert'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
