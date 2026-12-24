import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CrmPage } from '@/components/business/crm-page';
import { CustomerPage } from '@/components/business/customer-page';
import { ProcurementPage } from '@/components/business/procurement-page';
import { InvoicePage, OrderPage, VendorPage } from '@/components/business/procurement-records';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[], permissions: [] as string[] }));
const ALL = ['members.view', 'finance.manage', 'crm.manage', 'org.manage'];
vi.hoisted(() => {
  const data: Record<string, unknown> = {
    '/orders': [{ id: 'p1', number: 7, vendorId: 'v1', vendorName: 'Acme', costCentreId: 'c1', costCentreName: 'Engineering', description: 'Monitors', amountCents: 50000, status: 'submitted', requestedBy: 'm2', requesterName: 'Kofi Mensah', requestedOn: '2026-12-01', decidedByName: null, decisionNote: '', invoicedCents: 0, canDecide: true }],
    '/vendors': [{ id: 'v1', name: 'Acme', contactEmail: 'sales@acme.example', status: 'active', notes: 'Net 30' }],
    '/cost-centres': [{ id: 'c1', code: 'ENG', name: 'Engineering', ownerId: 'm1', ownerName: 'Tomas Herrera', active: true, departmentId: null, departmentName: null, yearlyBudgetCents: 100000 }],
    '/invoices': [{ id: 'i1', vendorId: 'v1', vendorName: 'Acme', poId: 'p1', poNumber: 7, number: 'INV-9', amountCents: 60000, status: 'received', receivedOn: '2026-01-02', dueOn: '2026-01-10', paidOn: null, overOrder: true, note: '' }],
    '/crm/leads': [{ id: 'l1', name: 'Dana Brooks', company: 'Northwind', email: '', source: '', status: 'qualified', ownerId: 'm1', ownerName: 'Amara Okafor', customerId: null }],
    '/crm/pipeline': { prospectingCents: 0, proposalCents: 0, negotiationCents: 0, wonCents: 0, lostCents: 0 },
    '/crm/opportunities': [{ id: 'o1', customerId: 'k1', customerName: 'Northwind', name: 'Yearly plan', amountCents: 900000, stage: 'proposal', ownerId: 'm1', ownerName: 'Amara Okafor', expectedClose: null }],
    '/crm/customers/k1': { id: 'k1', name: 'Northwind', website: 'northwind.example', notes: '', ownerId: 'm1', ownerName: 'Amara Okafor', createdOn: '2026-02-01', openOpportunities: 1, openCents: 900000, wonCents: 0, onboardingDone: 0, onboardingTotal: 0 },
    '/crm/customers/k1/contacts': [{ id: 'n1', name: 'Sara Lind', email: 'sara@northwind.example', phone: '', jobTitle: 'Buyer', main: true }],
    '/crm/customers/k1/follow-ups': { items: [], hidden: 0 },
  };
  const spent = { orderedCents: 80000, invoicedCents: 60000, paidCents: 20000 };
  data['/spending?year=' + new Date().getFullYear()] = { year: new Date().getFullYear(), ...spent, byVendor: [{ id: 'v1', name: 'Acme', budgetCents: null, ...spent }], byCostCentre: [{ id: 'c1', name: 'ENG Engineering', budgetCents: 100000, ...spent }], byDepartment: [], byMonth: [{ month: 1, invoicedCents: 60000, paidCents: 20000 }] };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const path = url.split('/api/v1/business')[1];
    if (method === 'GET') return json(path !== undefined && path in data ? data[path] : []);
    return json({});
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, permissions: state.permissions }), can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p) }));

const sent = (method: string, path: string) => state.calls.find((c) => c.method === method && c.url.endsWith(path))?.body;
beforeEach(() => { state.calls = []; state.permissions = ALL; });

describe('Procurement', () => {
  it('lets a decider approve an order with a note', async () => {
    const { container } = render(<ProcurementPage />);
    expect(await screen.findByRole('link', { name: 'PO-7' })).toHaveAttribute('href', '/operations/procurement/orders/p1');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Approve PO-7' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Note/), 'Go ahead');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(sent('POST', '/orders/p1/decision')).toMatchObject({ approve: true, note: 'Go ahead' }));
  });

  it('needs a reason to decline', async () => {
    render(<ProcurementPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Decline PO-7' }));
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Decline' })).toBeDisabled();
  });

  it('adds a vendor, and shows an overdue invoice over its order', async () => {
    const { container } = render(<ProcurementPage tab="invoices" />);
    expect(await screen.findByText('Over the order')).toBeInTheDocument();
    expect(screen.getByText(/, overdue/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('tab', { name: 'Vendors' }));
    await userEvent.click(await screen.findByRole('button', { name: /New vendor/ }));
    await userEvent.type(await screen.findByLabelText('Name'), 'PrintWorks');
    await userEvent.click(screen.getByRole('button', { name: 'Add vendor' }));
    await waitFor(() => expect(sent('POST', '/vendors')).toMatchObject({ name: 'PrintWorks' }));
  });

  it('shows spending against the budget, with a CSV link', async () => {
    const { container } = render(<ProcurementPage tab="spending" />);
    expect(await screen.findByText(/80% of/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Export/ })).toHaveAttribute('href', expect.stringContaining('/exports/spending'));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('keeps invoices and spending from people outside finance', async () => {
    state.permissions = ['members.view'];
    render(<ProcurementPage tab="invoices" />);
    await screen.findByRole('link', { name: 'PO-7' });
    expect(screen.queryByRole('tab', { name: 'Invoices' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Spending' })).toBeNull();
    expect(state.calls.some((c) => /\/(invoices|spending|exports)/.test(c.url))).toBe(false);
  });

  it.each([
    ['order', <OrderPage key="o" id="p1" />, 'PO-7'],
    ['vendor', <VendorPage key="v" id="v1" />, 'Acme'],
    ['invoice', <InvoicePage key="i" id="i1" />, 'INV-9'],
  ])('opens one %s on its own page', async (_, page, title) => {
    const { container } = render(page);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Customers', () => {
  it('converts a lead into a customer', async () => {
    const { container } = render(<CrmPage tab="leads" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Convert Dana Brooks' }));
    await waitFor(() => expect(sent('POST', '/crm/leads/l1/convert')).toBeDefined());
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows one customer with contacts, and writes down a call', async () => {
    const { container } = render(<CustomerPage id="k1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Northwind' })).toBeInTheDocument();
    expect(await screen.findByText('sara@northwind.example')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByLabelText('What happened?'), 'Asked for a quote');
    await userEvent.click(screen.getByRole('button', { name: 'Add to history' }));
    await waitFor(() => expect(sent('POST', '/customers/k1/history')).toMatchObject({ kind: 'note', body: 'Asked for a quote' }));
  });
});
