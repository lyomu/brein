'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, DataList, type DataColumn } from '@company-brain/design-system';

import { ActionMenu, StatusBadge, useAct, words } from '@/components/records/parts';
import { setInvoiceStatus, type Invoice, type PurchaseOrder } from '@/lib/business';
import { shortDate } from '@/lib/dates';

import { TwoAmounts, useHomeCurrency } from '@/components/operations/ops-parts';

import { DecideOrder, DisputeInvoice, InvoiceForm, PayInvoice } from './procurement-forms';

const options = (list: string[]) => list.map((s) => ({ value: s, label: words(s) }));
export const ORDER_STATUS: Record<string, string> = { submitted: 'Waiting', rejected: 'Declined' };
const unpaid = (i: Invoice) => i.status !== 'paid';
export const isLate = (i: Invoice, today = new Date().toLocaleDateString('en-CA')) => unpaid(i) && !!i.dueOn && i.dueOn < today;

export function OrdersTable({ orders, reload, showVendor = true, empty }: { orders: PurchaseOrder[]; reload: () => Promise<void>; showVendor?: boolean; empty?: React.ReactNode }) {
  const [deciding, setDeciding] = useState<{ order: PurchaseOrder; approve: boolean } | null>(null);
  const home = useHomeCurrency();
  const columns: DataColumn<PurchaseOrder>[] = [
    { key: 'number', header: 'Order', sort: (o) => o.number, cell: (o) => <Link href={`/operations/procurement/orders/${o.id}`} className="font-medium text-foreground hover:underline">{o.reference}</Link> },
    { key: 'what', header: 'For', className: 'max-w-72', cell: (o) => <span className="line-clamp-2 whitespace-normal">{o.description}</span> },
    ...(showVendor ? [{ key: 'vendor', header: 'Vendor', sort: (o: PurchaseOrder) => o.vendorName.toLowerCase(), cell: (o: PurchaseOrder) => o.vendorName }, { key: 'centre', header: 'Cost centre', sort: (o: PurchaseOrder) => o.costCentreName, cell: (o: PurchaseOrder) => o.costCentreName }] : []),
    { key: 'who', header: 'Asked for by', sort: (o) => o.requesterName, cell: (o) => <><span className="block">{o.requesterName}</span><span className="block text-xs text-muted-foreground">{shortDate(o.requestedOn)}</span></> },
    { key: 'status', header: 'Status', sort: (o) => o.status, cell: (o) => <StatusBadge status={o.status} label={ORDER_STATUS[o.status]} /> },
    { key: 'amount', header: 'Amount', align: 'right', sort: (o) => o.homeAmountCents, cell: (o) => <TwoAmounts cents={o.amountCents + o.taxCents} currency={o.currency} homeCents={o.homeAmountCents} home={home} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (o) => o.canDecide && (
        <div className="flex justify-end gap-2">
          <Button size="sm" aria-label={`Approve ${o.reference}`} onClick={() => setDeciding({ order: o, approve: true })}>Approve</Button>
          <Button size="sm" variant="outline" aria-label={`Decline ${o.reference}`} onClick={() => setDeciding({ order: o, approve: false })}>Decline</Button>
        </div>
      ),
    },
  ];
  return (
    <>
      <DataList
        label="Purchase orders"
        rows={orders}
        rowKey={(o) => o.id}
        columns={columns}
        search={(o) => `${o.reference} ${o.description} ${o.vendorName} ${o.costCentreName} ${o.requesterName}`}
        filters={[{ key: 'status', label: 'Status', options: [{ value: 'submitted', label: 'Waiting' }, { value: 'rejected', label: 'Declined' }, ...options(['approved', 'received', 'closed', 'cancelled'])], matches: (o, v) => o.status === v }]}
        empty={empty}
      />
      {deciding && <DecideOrder {...deciding} onClose={() => setDeciding(null)} onSaved={() => void reload()} />}
    </>
  );
}

/** What finance may do with an invoice next. */
export function useInvoiceActions(reload: () => Promise<void>) {
  const act = useAct(reload);
  const [open, setOpen] = useState<{ what: 'edit' | 'dispute' | 'pay'; invoice: Invoice } | null>(null);
  const set = (i: Invoice, status: string) => void act(() => setInvoiceStatus(i.id, status));
  const next = (i: Invoice) => (i.status === 'received' || i.status === 'disputed' ? { label: 'Approve', run: () => set(i, 'approved') } : i.status === 'approved' ? { label: 'Mark paid', run: () => setOpen({ what: 'pay', invoice: i }) } : null);
  const menu = (i: Invoice) => [
    { label: 'Edit', icon: 'edit', hidden: i.status === 'approved' || i.status === 'paid', onSelect: () => setOpen({ what: 'edit', invoice: i }) },
    { label: 'Dispute', icon: 'report', hidden: i.status === 'paid' || i.status === 'disputed', onSelect: () => setOpen({ what: 'dispute', invoice: i }) },
  ];
  const close = () => setOpen(null);
  const dialogs = (
    <>
      {open?.what === 'edit' && <InvoiceForm invoice={open.invoice} onClose={close} onSaved={() => void reload()} />}
      {open?.what === 'dispute' && <DisputeInvoice invoice={open.invoice} onClose={close} onSaved={() => void reload()} />}
      {open?.what === 'pay' && <PayInvoice invoice={open.invoice} onClose={close} onSaved={() => void reload()} />}
    </>
  );
  return { next, menu, dialogs };
}

export function InvoicesTable({ invoices, reload, showVendor = true, empty }: { invoices: Invoice[]; reload: () => Promise<void>; showVendor?: boolean; empty?: React.ReactNode }) {
  const { next, menu, dialogs } = useInvoiceActions(reload);
  const home = useHomeCurrency();
  const columns: DataColumn<Invoice>[] = [
    { key: 'number', header: 'Invoice', sort: (i) => i.reference, cell: (i) => (
      <span>
        <Link href={`/operations/procurement/invoices/${i.id}`} className="font-medium text-foreground hover:underline">{i.reference}</Link>
        {i.number && <span className="block text-xs text-muted-foreground">Supplier ref {i.number}</span>}
      </span>
    ) },
    ...(showVendor ? [{ key: 'vendor', header: 'Vendor', sort: (i: Invoice) => i.vendorName.toLowerCase(), cell: (i: Invoice) => i.vendorName }] : []),
    { key: 'order', header: 'Order', sort: (i) => i.poReference ?? null, cell: (i) => (i.poId ? <Link href={`/operations/procurement/orders/${i.poId}`} className="hover:underline">{i.poReference}</Link> : '–') },
    { key: 'status', header: 'Status', sort: (i) => i.status, cell: (i) => <span className="flex flex-wrap gap-1"><StatusBadge status={i.status} />{i.overOrder && unpaid(i) && <Badge variant="danger">Over the order</Badge>}</span> },
    { key: 'due', header: 'Due', sort: (i) => i.dueOn ?? null, cell: (i) => (i.dueOn ? <span className={isLate(i) ? 'font-medium text-destructive' : undefined}>{shortDate(i.dueOn)}{isLate(i) && ', overdue'}</span> : '–') },
    { key: 'amount', header: 'Amount', align: 'right', sort: (i) => i.homeAmountCents, cell: (i) => <TwoAmounts cents={i.amountCents + i.taxCents} currency={i.currency} homeCents={i.homeAmountCents} home={home} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (i) => (
        <div className="flex justify-end gap-1">
          {next(i) && <Button size="sm" variant="outline" aria-label={`${next(i)!.label} ${i.reference}`} onClick={next(i)!.run}>{next(i)!.label}</Button>}
          <ActionMenu label={`Actions for ${i.reference}`} actions={menu(i)} />
        </div>
      ),
    },
  ];
  return (
    <>
      <DataList
        label="Invoices"
        rows={invoices}
        rowKey={(i) => i.id}
        columns={columns}
        search={(i) => `${i.reference} ${i.number ?? ''} ${i.vendorName} ${i.poReference ?? ''}`}
        filters={[{ key: 'status', label: 'Status', options: [...options(['received', 'approved', 'paid', 'disputed']), { value: 'late', label: 'Overdue' }], matches: (i, v) => (v === 'late' ? isLate(i) : i.status === v) }]}
        empty={empty}
      />
      {dialogs}
    </>
  );
}
