import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BillingPage } from '@/components/admin/billing-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    return json({ configured: true, canManage: true, plan: 'trial', status: 'past_due', seatsBilled: 5, seatsUsed: 3, currentPeriodEnd: null, monthlyCents: 0, paymentStage: 'read_only', paymentDay: 9,
      plans: [{ key: 'team', name: 'Team', seatPriceCents: 800, aiAllowanceCents: 1000, selfServe: true, summary: 'Everything.' }], invoices: [{ id: 'i1', description: 'Team, January', amountCents: 2400, status: 'paid', createdAt: '2026-01-31T00:00:00Z' }] });
  }) as typeof fetch;
});

describe('Billing', () => {
  it('shows the plan, warns about late payment and subscribes, with no accessibility problems', async () => {
    const { container } = render(<BillingPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t go through/);
    expect(screen.getByRole('alert')).toHaveTextContent(/read-only/);
    expect(screen.getByText(/Team, January/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Seats to pay for'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Choose Team' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/billing/subscribe') && JSON.stringify(c.body).includes('"seats":5'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
