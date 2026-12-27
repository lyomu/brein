import { contractDocument, crmInvoiceDocument, orderDocument, quoteDocument } from '@/lib/documents/business-docs';
import { businessFileName, businessPdfDefinition } from '@/lib/documents/business-pdf';
import type { Contract, CrmInvoice, PurchaseOrder, Quote } from '@/lib/business';

const quote = {
  id: 'q1', number: 3, reference: 'Q-0003', title: 'Annual plan', status: 'sent', opportunityId: 'o1', opportunityName: 'Annual plan', opportunityStage: 'proposal', customerId: 'k1', customerName: 'Northwind',
  recipient: { name: 'Sara Lind', email: 'sara@northwind.example', jobTitle: 'Buyer' }, validUntil: '2027-01-31', taxRateBp: 750, notes: 'Thanks', terms: '30 days',
  lines: [{ id: 'l1', productId: null, description: 'Seat 🎉', quantity: 3, unitPriceCents: 1999, discountBp: 1000, totalCents: 5397 }],
  subtotalCents: 5997, discountCents: 600, taxCents: 405, totalCents: 5802, createdByName: 'Amara', createdOn: '2026-12-20', sentAt: '2026-12-21T10:00:00Z', decidedAt: null,
} as unknown as Quote;

const order = {
  id: 'p1', number: 12, reference: 'PO-12', vendorId: 'v1', vendorName: 'Acme', costCentreId: 'c1', costCentreName: 'ENG Engineering', description: 'New starters', amountCents: 230100, status: 'approved',
  requestedBy: 'm1', requesterName: 'Kofi', decisionNote: '', invoicedCents: 0, canDecide: false, requestedOn: '2026-12-01', decidedByName: 'Tomas', currency: 'EUR', fxRate: 1.1,
  taxRateBp: 0, taxCents: 40000, homeAmountCents: 0, waitingOn: null, costCentreOwnerId: 'm2', expectedOn: '2026-12-15', deliveryAddress: '1 High Street', vendorReference: 'Q-77', notes: '',
  receivedAt: null, canEdit: false, canReceive: true, canCancel: true,
  lines: [
    { id: 'a', description: 'Laptop', quantity: 2, unitPriceCents: 100000, taxRateBp: 2000, receivedQuantity: 0, netCents: 200000, taxCents: 40000, invoicedQuantity: 0, invoicedCents: 0 },
    { id: 'b', description: 'Dock', quantity: 2, unitPriceCents: 15050, taxRateBp: 0, receivedQuantity: 0, netCents: 30100, taxCents: 0, invoicedQuantity: 0, invoicedCents: 0 },
  ],
} as unknown as PurchaseOrder;

const invoice = {
  ...quote, id: 'i1', number: 1, reference: 'INV-0001', status: 'paid', overdue: false, billTo: { name: 'Northwind', email: 'ap@northwind.example', phone: '', address: '2 Low Road', contactName: 'Sara Lind', contactEmail: '' },
  quoteId: 'q1', quoteNumber: 3, quoteReference: 'Q-0003', contractId: null, contractTitle: null, issuedOn: '2026-12-22', dueOn: '2027-01-21', paidOn: '2026-12-30', paymentReference: 'FPS-9', currency: 'GBP',
} as unknown as CrmInvoice;

type Def = ReturnType<typeof businessPdfDefinition>;
const text = (def: Def) => JSON.stringify(def.content);

describe('business documents as PDFs', () => {
  it('lays a quote out as a document, with our own footer and no web address', () => {
    const def = businessPdfDefinition(quoteDocument(quote, 'Acme Inc.', 'USD'), 'en-GB');
    expect(def.pageSize).toBe('A4');
    expect(def.footer(1, 2).text).toBe('Q-0003 · page 1 of 2');
    const all = text(def);
    expect(all).toContain('Acme Inc.');
    expect(all).toContain('Sara Lind');
    expect(all).toContain('"Seat"'); // the emoji is dropped: the font has none
    expect(all).toContain('10%'); // the line's discount
    expect(all).toContain('Tax (7.5%)');
    expect(all).toContain('$58.02');
    expect(all).toContain('30 days');
    expect(all).not.toMatch(/https?:\/\//);
    expect(businessFileName(quoteDocument(quote, 'Acme Inc.', 'USD'))).toBe('Q-0003 Annual plan.pdf');
  });

  it('shows an order to its vendor line by line, with tax per line and where to deliver', () => {
    const doc = orderDocument(order, 'Acme Inc.', { address: '9 Vendor Way', taxId: 'GB123' });
    const all = text(businessPdfDefinition(doc, 'en-US'));
    expect(businessPdfDefinition(doc, 'en-US').pageSize).toBe('LETTER');
    expect(doc.number).toBe('PO-12');
    expect(all).toContain('Laptop');
    expect(all).toContain('20%');
    expect(all).toContain('Tax ID GB123');
    expect(all).toContain('1 High Street');
    expect(all).toContain('Q-77');
    expect(all).toContain('€2,701.00'); // 2,301 + 400 tax
  });

  it('addresses an invoice to the customer and says when it was paid', () => {
    const doc = crmInvoiceDocument(invoice, 'Acme Inc.');
    expect(doc.number).toBe('INV-0001');
    expect(doc.to.lines).toContain('Attn: Sara Lind');
    expect(doc.meta).toContainEqual(['Quote', 'Q-0003']);
    expect(doc.meta.find(([k]) => k === 'Status')?.[1]).toMatch(/^Paid /);
    expect(text(businessPdfDefinition(doc))).toContain('£58.02');
  });

  it('prints a contract as its value, period and renewal', () => {
    const contract = { id: 'k1', customerId: 'c1', customerName: 'Contoso', title: 'Support', valueCents: 120000, startsOn: '2026-01-01', endsOn: '2026-12-31', status: 'active', opportunityId: null, opportunityName: null, notes: '', autoRenew: true, noticeDays: 60, renewedFromId: null, createdOn: '2025-12-01', renewedById: null } as unknown as Contract;
    const all = text(businessPdfDefinition(contractDocument(contract, 'Acme Inc.', 'USD')));
    expect(all).toContain('Contract value');
    expect(all).toContain('$1,200.00');
    expect(all).toContain("60 days' notice");
  });
});
