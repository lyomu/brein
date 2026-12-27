import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BillingPage } from '@/components/admin/billing-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/admin/billing' }));

const base = {
  configured: true, canManage: true, plan: 'trial', status: 'none', seatsBilled: null, seatsUsed: 3, currentPeriodEnd: null, monthlyCents: 0,
  paymentStage: 'none', paymentDay: null, provider: 'paystack', hostedCheckout: true, interval: 'month', yearlyMonths: 10, currency: 'USD',
  cancelAtPeriodEnd: false, paymentMethod: null, pendingPlan: null, contact: { name: null, email: null, address: null, country: null, taxId: null },
  plans: [{ key: 'team', name: 'Team', seatPriceCents: 800, aiAllowanceCents: 1000, selfServe: true, summary: 'Everything.' }],
  invoices: [{ id: 'i1', description: 'Team, January', amountCents: 2400, currency: 'USD', status: 'paid', createdAt: '2026-01-31T00:00:00Z', invoiceUrl: null }],
};

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[], status: {} as Record<string, unknown> }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/billing/checkout')) return json({ url: null, status: state.status });
    return json(state.status);
  }) as typeof fetch;
});

describe('Billing', () => {
  beforeEach(() => {
    state.calls = [];
  });

  it('warns about a late payment and shows invoices in their currency, with no accessibility problems', async () => {
    state.status = { ...base, plan: 'team', status: 'past_due', seatsBilled: 5, paymentStage: 'read_only', paymentDay: 9 };
    const { container } = render(<BillingPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t go through/);
    expect(screen.getByRole('alert')).toHaveTextContent(/read-only/);
    expect(screen.getByText(/Team, January/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Choose Team' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('chooses a plan with the seats wanted, paying through the provider', async () => {
    state.status = base;
    render(<BillingPage />);
    const seats = await screen.findByLabelText('People to pay for');
    await userEvent.clear(seats);
    await userEvent.type(seats, '5');
    await userEvent.click(screen.getByRole('button', { name: 'Choose Team' }));
    await waitFor(() =>
      expect(state.calls.find((c) => c.method === 'POST' && c.url.endsWith('/billing/checkout'))?.body).toMatchObject({ plan: 'team', seats: 5, interval: 'month' }),
    );
  });
});
