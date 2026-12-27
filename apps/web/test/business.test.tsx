import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CrmImport } from '@/components/business/crm-import';
import { CrmPage } from '@/components/business/crm-page';
import { QuotePage } from '@/components/business/quote-page';
import { CustomerPage } from '@/components/business/customer-page';
import { ProcurementPage } from '@/components/business/procurement-page';
import { InvoicePage, OrderPage, VendorPage } from '@/components/business/procurement-records';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[], permissions: [] as string[] }));
const ALL = ['members.view', 'finance.manage', 'crm.manage', 'org.manage'];
vi.hoisted(() => {
  const data: Record<string, unknown> = {
    '/orders': [{ id: 'p1', number: 7, reference: 'PO-7', vendorId: 'v1', vendorName: 'Acme', costCentreId: 'c1', costCentreName: 'Engineering', description: 'Monitors', amountCents: 50000, status: 'submitted', requestedBy: 'm2', requesterName: 'Kofi Mensah', requestedOn: '2026-12-01', decidedByName: null, decisionNote: '', invoicedCents: 0, canDecide: true }],
    '/vendors': [{ id: 'v1', name: 'Acme', contactEmail: 'sales@acme.example', status: 'active', notes: 'Net 30' }],
    '/cost-centres': [{ id: 'c1', code: 'ENG', name: 'Engineering', ownerId: 'm1', ownerName: 'Tomas Herrera', active: true, departmentId: null, departmentName: null, yearlyBudgetCents: 100000 }],
    '/invoices': [{ id: 'i1', vendorId: 'v1', vendorName: 'Acme', poId: 'p1', poNumber: 7, poReference: 'PO-7', number: 'INV-9', reference: 'BILL-0009', amountCents: 60000, status: 'received', receivedOn: '2026-01-02', dueOn: '2026-01-10', paidOn: null, overOrder: true, note: '' }],
    '/crm/leads': [{ id: 'l1', name: 'Dana Brooks', company: 'Northwind', email: '', source: '', status: 'qualified', ownerId: 'm1', ownerName: 'Amara Okafor', customerId: null }],
    '/crm/pipeline': { prospectingCents: 0, proposalCents: 0, negotiationCents: 0, wonCents: 0, lostCents: 0, weightedCents: 0 },
    '/crm/opportunities': [{ id: 'o1', customerId: 'k1', customerName: 'Northwind', name: 'Yearly plan', amountCents: 900000, stage: 'proposal', ownerId: 'm1', ownerName: 'Amara Okafor', expectedClose: null, probability: 30, ownProbability: null, lostReason: '', notes: '', closedOn: null }],
    '/crm/customers/k1': { id: 'k1', name: 'Northwind', website: 'northwind.example', notes: '', ownerId: 'm1', ownerName: 'Amara Okafor', createdOn: '2026-02-01', openOpportunities: 1, openCents: 900000, wonCents: 0, onboardingDone: 0, onboardingTotal: 0, archived: false, email: 'ap@northwind.example', phone: '', address: '', industry: 'Retail', invoicedCents: 0, paidCents: 0, outstandingCents: 0 },
    '/crm/customers/k1/contacts': [{ id: 'n1', name: 'Sara Lind', email: 'sara@northwind.example', phone: '', jobTitle: 'Buyer', main: true }],
    '/crm/customers/k1/follow-ups': { items: [], hidden: 0 },
    '/crm/products': [{ id: 'pr1', name: 'Seat', code: 'S-1', description: '', unitPriceCents: 1999, active: true, used: true }],
    '/crm/quotes/q1': {
      id: 'q1', number: 3, reference: 'Q-0003', title: 'Yearly plan', status: 'draft', opportunityId: 'o1', opportunityName: 'Yearly plan', opportunityStage: 'proposal', customerId: 'k1', customerName: 'Northwind',
      recipient: { name: 'Sara Lind', email: 'sara@northwind.example', jobTitle: 'Buyer' }, validUntil: '2027-01-31', taxRateBp: 750, notes: '', terms: '',
      lines: [{ id: 'ql1', productId: 'pr1', description: 'Seat', quantity: 3, unitPriceCents: 1999, discountBp: 1000, totalCents: 5397 }],
      subtotalCents: 5997, discountCents: 600, taxCents: 405, totalCents: 5802, createdByName: 'Amara Okafor', createdOn: '2026-12-20', sentAt: null, decidedAt: null,
    },
    'import': { kind: 'leads', saved: false, created: 1, skipped: 1, errors: 0, rows: [{ line: 2, label: 'Sam Lee', action: 'create', message: '' }, { line: 3, label: 'Dana Brooks', action: 'skip', message: 'A lead with this email already exists.' }] },
  };
  const order = (data['/orders'] as Record<string, unknown>[])[0]!;
  data['/orders/p1'] = {
    ...order, currency: 'USD', fxRate: 1, taxRateBp: 0, taxCents: 0, homeAmountCents: 50000, waitingOn: 'owner', costCentreOwnerId: 'm1', expectedOn: null, deliveryAddress: '', vendorReference: '', notes: '',
    receivedAt: null, canEdit: false, canReceive: false, canCancel: false,
    lines: [{ id: 'pl1', description: 'Monitor', quantity: 2, unitPriceCents: 25000, taxRateBp: 0, receivedQuantity: 0, netCents: 50000, taxCents: 0, invoicedQuantity: 0, invoicedCents: 0 }],
  };
  data['/invoices/i1'] = {
    ...(data['/invoices'] as Record<string, unknown>[])[0]!, currency: 'USD', fxRate: 1, taxRateBp: 0, taxCents: 0, homeAmountCents: 60000, issuedOn: '2026-01-01', paymentMethod: '', paymentReference: '',
    lines: [{ id: 'il1', poLineId: 'pl1', description: 'Monitor', quantity: 2, unitPriceCents: 30000, taxRateBp: 0, netCents: 60000, taxCents: 0 }],
  };
  data['/crm/quotes/q2'] = { ...(data['/crm/quotes/q1'] as object), id: 'q2', status: 'sent', sentAt: '2026-12-21T10:00:00Z' };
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
    if (path?.startsWith('/crm/import/')) return json(data['import']);
    return json({});
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, tenant: { name: 'Acme Inc.' }, permissions: state.permissions }), can: (me: { permissions: string[] }, p: string) => me.permissions.includes(p) }));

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
    ['invoice', <InvoicePage key="i" id="i1" />, 'BILL-0009 · INV-9'],
  ])('opens one %s on its own page', async (_, page, title) => {
    const { container } = render(page);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Customers', () => {
  it('converts a lead into a new customer with a first deal', async () => {
    const { container } = render(<CrmPage tab="leads" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Convert Dana Brooks' }));
    const dialog = await screen.findByRole('dialog');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.type(within(dialog).getByLabelText(/First opportunity/), 'Pilot');
    await userEvent.type(within(dialog).getByLabelText(/Value/), '500');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Convert' }));
    await waitFor(() => expect(sent('POST', '/crm/leads/l1/convert')).toEqual({ customerId: null, opportunity: { name: 'Pilot', amountCents: 50000, expectedClose: null } }));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('asks why when a deal is lost', async () => {
    render(<CrmPage tab="opportunities" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Yearly plan' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Move to lost/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Mark lost' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Why was it lost/), 'Chose a competitor');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark lost' }));
    await waitFor(() => expect(sent('PATCH', '/crm/opportunities/o1')).toEqual({ status: 'lost', reason: 'Chose a competitor' }));
  });

  it('edits a draft quote with totals worked out as the API does', async () => {
    const { container } = render(<QuotePage id="q1" />);
    expect(await screen.findByText('$58.02')).toBeInTheDocument(); // 5,397 plus 7.5% tax of 405
    expect(await axeViolations(container)).toEqual([]);
    const quantity = screen.getByLabelText('Quantity');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '1.5');
    expect(screen.getByLabelText('Amount for line 1')).toHaveTextContent('$26.99'); // 2,998.5 rounds to 2,999, less 300
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(sent('PUT', '/crm/quotes/q1')).toMatchObject({ taxRateBp: 750, lines: [{ productId: 'pr1', quantity: 1.5, unitPriceCents: 1999, discountBp: 1000 }] }));
  });

  it('shows a sent quote as a document and marks it accepted and won', async () => {
    const { container } = render(<QuotePage id="q2" />);
    const doc = await screen.findByRole('article', { name: 'Quote Q-0003' });
    expect(within(doc).getByText('Sara Lind')).toBeInTheDocument();
    expect(within(doc).getByText('sara@northwind.example')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print or save as PDF/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /Accepted/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark accepted' }));
    await waitFor(() => expect(sent('POST', '/crm/quotes/q2/accept')).toEqual({ markWon: true }));
  });

  it('previews an import before saving it', async () => {
    const { container } = render(<CrmImport onClose={() => {}} onDone={() => {}} />);
    await userEvent.upload(screen.getByLabelText('File'), new File(['Name,Email\r\nSam Lee,sam@n.example\r\n'], 'leads.csv', { type: 'text/csv' }));
    expect(await screen.findByText(/1 row will be added, 1 skipped/)).toBeInTheDocument();
    expect(sent('POST', '/crm/import/leads')).toMatchObject({ save: false });
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 row' }));
    await waitFor(() => expect(state.calls.filter((c) => c.url.endsWith('/crm/import/leads')).at(-1)?.body).toMatchObject({ save: true }));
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
