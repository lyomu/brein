import type { Contract, CrmInvoice, PurchaseOrder, Quote } from '@/lib/business';
import { crmInvoiceNumber, orderNumber, quoteNumber } from '@/lib/business';
import { shortDate } from '@/lib/dates';

import type { BusinessDocument } from './business-pdf';

/**
 * Records as printable documents. Kept apart from the PDF writer so pages can build them without loading
 * pdfmake, and so they can be tested on their own.
 */

const STATUS: Record<string, string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
  submitted: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Declined',
  received: 'Received',
  closed: 'Closed',
  cancelled: 'Cancelled',
  issued: 'Issued',
  paid: 'Paid',
  void: 'Void',
  active: 'Active',
  terminated: 'Terminated',
};
const status = (s: string) => STATUS[s] ?? s;
const day = (d: string | null | undefined) => (d ? shortDate(d) : '');

export function quoteDocument(q: Quote, from: string, currency: string): BusinessDocument {
  return {
    kind: 'Quote',
    number: quoteNumber(q.number),
    title: q.title,
    currency,
    from: { name: from },
    to: { label: 'For', name: q.customerName, lines: q.recipient ? [q.recipient.name, q.recipient.jobTitle, q.recipient.email] : [] },
    meta: [
      ['Date', day(q.sentAt ?? q.createdOn)],
      ['Valid until', day(q.validUntil)],
      ['Status', status(q.status)],
    ],
    columns: 'sales',
    lines: q.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, discountBp: l.discountBp, amountCents: l.totalCents })),
    totals: salesTotals(q, q.taxRateBp),
    sections: [
      { title: 'Notes', text: q.notes },
      { title: 'Terms', text: q.terms },
    ],
  };
}

export function crmInvoiceDocument(i: CrmInvoice, from: string): BusinessDocument {
  const b = i.billTo;
  return {
    kind: 'Invoice',
    number: crmInvoiceNumber(i.number),
    title: i.title,
    currency: i.currency,
    from: { name: from },
    to: { label: 'Bill to', name: b.name || i.customerName, lines: [b.contactName ? `Attn: ${b.contactName}` : '', b.address, b.contactEmail || b.email, b.phone] },
    meta: [
      ['Issued', day(i.issuedOn)],
      ['Due', day(i.dueOn)],
      ...(i.quoteNumber ? ([['Quote', quoteNumber(i.quoteNumber)]] as [string, string][]) : []),
      ['Status', i.status === 'paid' && i.paidOn ? `Paid ${day(i.paidOn)}` : status(i.status)],
    ],
    columns: 'sales',
    lines: i.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, discountBp: l.discountBp, amountCents: l.totalCents })),
    totals: salesTotals(i, i.taxRateBp),
    sections: [
      { title: 'Notes', text: i.notes },
      { title: 'Payment terms', text: i.terms },
    ],
  };
}

function salesTotals(d: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number }, taxRateBp: number) {
  return [
    { label: 'Subtotal', cents: d.subtotalCents },
    ...(d.discountCents ? [{ label: 'Discount', cents: -d.discountCents }] : []),
    ...(taxRateBp || d.taxCents ? [{ label: `Tax${taxRateBp ? ` (${(taxRateBp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%)` : ''}`, cents: d.taxCents }] : []),
    { label: 'Total', cents: d.totalCents, strong: true },
  ];
}

export function orderDocument(o: PurchaseOrder, from: string, vendor?: { contactEmail?: string; phone?: string; address?: string; taxId?: string }): BusinessDocument {
  return {
    kind: 'Purchase order',
    number: orderNumber(o.number),
    title: o.description,
    currency: o.currency,
    from: { name: from, lines: [`Cost centre ${o.costCentreName}`, `Requested by ${o.requesterName}`] },
    to: { label: 'Vendor', name: o.vendorName, lines: [vendor?.address ?? '', vendor?.contactEmail ?? '', vendor?.phone ?? '', vendor?.taxId ? `Tax ID ${vendor.taxId}` : ''] },
    meta: [
      ['Date', day(o.requestedOn)],
      ['Deliver by', day(o.expectedOn)],
      ['Your reference', o.vendorReference],
      ['Status', status(o.status)],
    ],
    columns: 'purchase',
    lines: o.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, taxRateBp: l.taxRateBp, amountCents: l.netCents })),
    totals: [
      { label: 'Subtotal', cents: o.amountCents },
      { label: 'Tax', cents: o.taxCents },
      { label: 'Total', cents: o.amountCents + o.taxCents, strong: true },
    ],
    sections: [
      { title: 'Deliver to', text: o.deliveryAddress },
      { title: 'Notes', text: o.notes },
    ],
  };
}

export function contractDocument(c: Contract, from: string, currency: string): BusinessDocument {
  const period = [day(c.startsOn), day(c.endsOn)].filter(Boolean).join(' to ');
  return {
    kind: 'Contract',
    number: c.title,
    title: c.opportunityName ?? '',
    currency,
    from: { name: from },
    to: { label: 'Customer', name: c.customerName },
    meta: [
      ['Starts', day(c.startsOn)],
      ['Ends', day(c.endsOn)],
      ['Status', status(c.status)],
    ],
    lines: [{ description: period ? `${c.title}, ${period}` : c.title, quantity: 1, unitPriceCents: c.valueCents, amountCents: c.valueCents }],
    totals: [{ label: 'Contract value', cents: c.valueCents, strong: true }],
    sections: [
      { title: 'Renewal', text: c.autoRenew ? `Renews automatically unless either side gives ${c.noticeDays} days' notice before it ends.` : c.noticeDays ? `Either side gives ${c.noticeDays} days' notice before it ends.` : 'Ends on its end date unless renewed.' },
      { title: 'Notes', text: c.notes },
    ],
  };
}
