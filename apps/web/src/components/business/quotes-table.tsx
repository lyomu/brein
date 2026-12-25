'use client';

import Link from 'next/link';
import { DataList, type DataColumn } from '@company-brain/design-system';

import { StatusBadge, words } from '@/components/records/parts';
import { quoteNumber, type QuoteSummary } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { money } from '@/lib/money';

const STATUSES = ['draft', 'sent', 'accepted', 'declined', 'expired'].map((s) => ({ value: s, label: words(s) }));

export const quoteHref = (id: string) => `/operations/customers/quotes/${id}`;

/** Quotes, newest first. On a customer's own page the customer column is left out. */
export function QuotesTable({ quotes, showCustomer = false, empty }: { quotes: QuoteSummary[]; showCustomer?: boolean; empty?: React.ReactNode }) {
  const columns: DataColumn<QuoteSummary>[] = [
    { key: 'number', header: 'Quote', sort: (q) => q.number, cell: (q) => <Link href={quoteHref(q.id)} className="font-medium text-foreground hover:underline">{quoteNumber(q.number)}</Link> },
    {
      key: 'title',
      header: 'Title',
      sort: (q) => q.title.toLowerCase(),
      cell: (q) => (
        <>
          {q.title}
          {q.opportunityName !== q.title && <span className="block text-xs text-muted-foreground">{q.opportunityName}</span>}
        </>
      ),
    },
    ...(showCustomer ? [{ key: 'customer', header: 'Customer', sort: (q: QuoteSummary) => q.customerName.toLowerCase(), cell: (q: QuoteSummary) => <Link href={`/operations/customers/${q.customerId}`} className="hover:underline">{q.customerName}</Link> }] : []),
    { key: 'status', header: 'Status', sort: (q) => q.status, cell: (q) => <StatusBadge status={q.status} /> },
    { key: 'valid', header: 'Valid until', sort: (q) => q.validUntil ?? null, cell: (q) => shortDate(q.validUntil) || '–' },
    { key: 'total', header: 'Total', align: 'right', sort: (q) => q.totalCents, cell: (q) => money(q.totalCents) },
  ];
  return (
    <DataList
      label="Quotes"
      rows={quotes}
      rowKey={(q) => q.id}
      columns={columns}
      initialSort={{ key: 'number', desc: true }}
      search={showCustomer ? (q) => `${quoteNumber(q.number)} ${q.title} ${q.customerName} ${q.opportunityName}` : undefined}
      filters={showCustomer ? [{ key: 'status', label: 'Status', options: STATUSES, matches: (q, v) => q.status === v }] : undefined}
      empty={empty}
    />
  );
}
