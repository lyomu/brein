import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CrmInvoicePage } from '@/components/business/crm-invoices';
import { ContractPage } from '@/components/business/crm-records';
import { DocumentButtons } from '@/components/business/document-buttons';
import { LineItems, LineTotals, linesTotals, newLine, purchaseLinesBody, type LineDraft } from '@/components/business/line-items';
import { OrderForm, ReceiveOrder } from '@/components/business/procurement-forms';
import type { PurchaseOrder } from '@/lib/business';

import nextConfig from '../next.config';
import { axeViolations } from '../../../packages/design-system/test/axe';
import { choose } from './choose';

const pdf = vi.hoisted(() => ({ download: vi.fn(async () => {}), print: vi.fn(async () => {}) }));
vi.mock('@/lib/documents/business-pdf', () => ({ downloadBusinessPdf: pdf.download, printBusinessPdf: pdf.print }));

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const invoice = {
    id: 'ci1', number: 4, reference: 'INV-0004', title: 'Annual plan', status: 'draft', overdue: false, customerId: 'k1', customerName: 'Northwind',
    billTo: { name: 'Northwind', email: 'ap@northwind.example', phone: '', address: '2 Low Road', contactName: 'Sara Lind', contactEmail: 'sara@northwind.example' },
    quoteId: 'q1', quoteNumber: 3, quoteReference: 'Q-0003', contractId: null, contractTitle: null, opportunityId: 'o1', opportunityName: 'Annual plan', issuedOn: null, dueOn: null, paidOn: null, paymentReference: '',
    currency: 'USD', taxRateBp: 1000, notes: '', terms: '30 days', subtotalCents: 10000, discountCents: 0, taxCents: 1000, totalCents: 11000, createdByName: 'Amara', createdOn: '2026-12-22',
    lines: [{ id: 'x1', productId: null, description: 'Seat', quantity: 5, unitPriceCents: 2000, discountBp: 0, totalCents: 10000 }],
  };
  const data: Record<string, unknown> = {
    '/vendors': [{ id: 'v1', name: 'Acme', contactEmail: '', status: 'active', notes: '', phone: '', website: '', address: '', taxId: '', paymentTermsDays: 30, defaultCurrency: null }],
    '/cost-centres': [{ id: 'c1', code: 'ENG', name: 'Engineering', ownerId: 'm1', ownerName: 'Tomas', active: true, departmentId: null, departmentName: null, yearlyBudgetCents: null }],
    '/crm/invoices/ci1': invoice,
    '/crm/invoices/ci2': { ...invoice, id: 'ci2', status: 'issued', issuedOn: '2026-12-22', dueOn: '2027-01-21' },
    '/crm/contracts/k9': { id: 'k9', customerId: 'k1', customerName: 'Northwind', title: 'Support', valueCents: 120000, startsOn: '2026-01-01', endsOn: '2026-12-31', status: 'active', opportunityId: null, opportunityName: null, notes: 'Signed by Dana', autoRenew: true, noticeDays: 60, renewedFromId: null, createdOn: '2025-12-01', renewedById: null },
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const path = url.split('/api/v1/business')[1];
    if (method === 'GET') return json(path !== undefined && path in data ? data[path] : []);
    return json({ id: 'new' });
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm1', name: 'Amara Okafor' }, tenant: { name: 'Acme Inc.' }, permissions: ['finance.manage', 'crm.manage'] }), can: () => true }));

const sent = (method: string, path: string) => state.calls.find((c) => c.method === method && c.url.endsWith(path))?.body;
beforeEach(() => { state.calls = []; pdf.download.mockClear(); pdf.print.mockClear(); });

function Harness({ kind, start }: { kind: 'sales' | 'purchase'; start: LineDraft[] }) {
  const [lines, setLines] = useState(start);
  return (
    <>
      <LineItems kind={kind} lines={lines} onChange={setLines} currency="USD" />
      <LineTotals totals={linesTotals(kind, lines, kind === 'sales' ? 1000 : 0)} currency="USD" taxRateBp={kind === 'sales' ? 1000 : undefined} />
    </>
  );
}

describe('line items', () => {
  it('works purchase tax out line by line, and adds, moves and removes lines', async () => {
    const { container } = render(<Harness kind="purchase" start={[newLine({ description: 'Laptop', quantity: '2', price: '1000', tax: '20' })]} />);
    expect(screen.getByLabelText('Totals')).toHaveTextContent('Total$2,400.00');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /Add line/ }));
    const descriptions = screen.getAllByLabelText('Description');
    await userEvent.type(descriptions[1]!, 'Dock');
    await userEvent.type(screen.getAllByLabelText('Unit price')[1]!, '150.50');
    expect(screen.getByLabelText('Totals')).toHaveTextContent('Subtotal$2,150.50');
    expect(screen.getByLabelText('Totals')).toHaveTextContent('Total$2,550.50'); // no tax on the dock
    await userEvent.click(screen.getByRole('button', { name: 'Move line 2 up' }));
    expect(screen.getAllByLabelText('Description')[0]).toHaveValue('Dock');
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 1' }));
    expect(screen.getAllByLabelText('Description')).toHaveLength(1);
    expect(screen.getByLabelText('Totals')).toHaveTextContent('Total$2,400.00');
  });

  it('takes sales tax once, on the total after discounts', () => {
    const lines = [newLine({ description: 'Seat', quantity: '3', price: '19.99', discount: '10' }), newLine({ description: 'Setup', quantity: '1.5', price: '3.33' })];
    expect(linesTotals('sales', lines, 750)).toEqual({ subtotal: 6497, discount: 600, tax: 442, total: 6339 }); // as the API works it out
    expect(purchaseLinesBody([newLine({ poLineId: 'pl1', description: ' Dock ', quantity: '2', price: '10', tax: '5' })])).toEqual([{ poLineId: 'pl1', description: 'Dock', quantity: 2, unitPriceCents: 1000, taxRateBp: 500 }]);
  });
});

describe('purchase orders with lines', () => {
  it('asks for approval with its lines, delivery and reference', async () => {
    render(<OrderForm onClose={() => {}} onSaved={() => {}} />);
    const dialog = await screen.findByRole('dialog', { name: 'New purchase order' });
    await userEvent.type(within(dialog).getByLabelText('What it is for'), 'Monitors');
    await choose(within(dialog).getByLabelText('Vendor'), 'Acme');
    await choose(within(dialog).getByLabelText('Cost centre'), 'ENG Engineering');
    await userEvent.type(within(dialog).getByLabelText(/Vendor's reference/), 'Q-77');
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Monitor');
    await userEvent.type(within(dialog).getByLabelText('Unit price'), '250');
    await userEvent.type(within(dialog).getByLabelText(/Deliver to/), '1 High Street');
    expect(await axeViolations(dialog)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask for approval' }));
    await waitFor(() =>
      expect(sent('POST', '/orders')).toEqual({
        vendorId: 'v1', costCentreId: 'c1', description: 'Monitors', currency: 'USD', vendorReference: 'Q-77', expectedOn: null, deliveryAddress: '1 High Street', notes: '',
        lines: [{ description: 'Monitor', quantity: 1, unitPriceCents: 25000, taxRateBp: 0 }],
      }),
    );
  });

  it('receives what arrived, line by line', async () => {
    const order = { id: 'p1', number: 7, reference: 'PO-7', lines: [{ id: 'a', description: 'Laptop', quantity: 3, receivedQuantity: 1 }, { id: 'b', description: 'Dock', quantity: 2, receivedQuantity: 2 }] } as unknown as PurchaseOrder;
    render(<ReceiveOrder order={order} onClose={() => {}} onSaved={() => {}} />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Dock')).toBeNull(); // all of it is in
    const now = within(dialog).getByLabelText('Arrived now');
    expect(now).toHaveValue(2);
    await userEvent.clear(now);
    await userEvent.type(now, '3');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/more than is still to come/);
    await userEvent.clear(now);
    await userEvent.type(now, '1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Receive' }));
    await waitFor(() => expect(sent('POST', '/orders/p1/receive')).toEqual({ lines: [{ lineId: 'a', quantity: 1 }] }));
  });
});

describe('invoices to customers', () => {
  it('edits a draft and issues it', async () => {
    const { container } = render(<CrmInvoicePage id="ci1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'INV-0004 · Annual plan' })).toBeInTheDocument();
    expect(screen.getByLabelText('Totals')).toHaveTextContent('Total$110.00');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /Save and issue/ }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/crm/invoices/ci1/issue'))).toBe(true));
    expect(sent('PUT', '/crm/invoices/ci1')).toMatchObject({ taxRateBp: 1000, terms: '30 days', lines: [{ description: 'Seat', quantity: 5, unitPriceCents: 2000, discountBp: 0 }] });
  });

  it('shows an issued one as a document, downloads its PDF and records a payment', async () => {
    render(<CrmInvoicePage id="ci2" />);
    const doc = await screen.findByRole('article', { name: 'Invoice INV-0004' });
    expect(within(doc).getByText('Attn: Sara Lind')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Download PDF/ }));
    await waitFor(() => expect(pdf.download).toHaveBeenCalledWith(expect.objectContaining({ kind: 'Invoice', number: 'INV-0004', currency: 'USD' })));
    await userEvent.click(screen.getByRole('button', { name: /Print/ }));
    await waitFor(() => expect(pdf.print).toHaveBeenCalled());
    await userEvent.click(screen.getByRole('button', { name: /Record payment/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Reference/), 'FPS-9');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(sent('POST', '/crm/invoices/ci2/pay')).toEqual({ paidOn: new Date().toLocaleDateString('en-CA'), reference: 'FPS-9' }));
  });
});

describe('contracts', () => {
  it('has its own page with renewal terms', async () => {
    const { container } = render(<ContractPage id="k9" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Support' })).toBeInTheDocument();
    expect(screen.getByText('Renews by itself')).toBeInTheDocument();
    expect(screen.getByText('60 days')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /Renew/ }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/crm/contracts/k9/renew'))).toBe(true));
  });
});

describe('document buttons', () => {
  it('builds the document only when asked', async () => {
    const build = vi.fn(() => ({ kind: 'Quote', number: 'Q-0001', title: 'x', currency: 'USD', from: { name: 'a' }, to: { label: 'For', name: 'b' }, meta: [], lines: [], totals: [], sections: [] }));
    render(<DocumentButtons build={build} />);
    expect(build).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Download PDF/ }));
    await waitFor(() => expect(pdf.download).toHaveBeenCalledTimes(1));
  });
});

describe('CRM address', () => {
  it('sends old customer links to CRM, keeping the rest of the path', async () => {
    expect(await nextConfig.redirects!()).toContainEqual({ source: '/operations/customers/:path*', destination: '/operations/crm/:path*', permanent: true });
  });
});
