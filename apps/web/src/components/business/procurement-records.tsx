'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Icon, List, ListRow, Page, Section, StatGroup } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { ActionMenu, Facts, RecordLayout, rows, StatusBadge, useAct } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { RecordForm } from '@/components/records/record-form';
import { addOrderAssets, invoices, orderAssets, orders, setOrderStatus, setVendorStatus, vendors, type PurchaseOrder } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { useHomeCurrency } from '@/components/operations/ops-parts';
import { moneyIn, percentFromBp } from '@/lib/money';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { DecideOrder, InvoiceForm, VendorForm } from './procurement-forms';
import { InvoicesTable, isLate, ORDER_STATUS, OrdersTable, useInvoiceActions } from './procurement-tables';

const crumb = (tab: string, label: string) => <Link href={`/operations/procurement?tab=${tab}`} className="hover:underline">{label}</Link>;

/** What to show while a record loads, or when it isn't there or isn't yours to see. */
function Waiting({ what, loaded, error, back }: { what: string; loaded: boolean; error: string | null; back: React.ReactNode }) {
  return <Page title={loaded || error ? what : 'Loading…'} breadcrumb={back}>{(loaded || error) && <p role="alert" className="text-sm text-muted-foreground">{error ?? `This ${what.toLowerCase()} doesn't exist, or you can't open it.`}</p>}</Page>;
}

export function OrderPage({ id }: { id: string }) {
  const me = useMe();
  const home = useHomeCurrency();
  const finance = can(me, 'finance.manage');
  const po = useData('orders', () => orders(), []);
  const inv = useData(finance ? 'invoices' : null, () => invoices(), []);
  const act = useAct(po.reload);
  const [deciding, setDeciding] = useState<boolean | null>(null);
  const [billing, setBilling] = useState(false);
  const o = rows(po.data).find((x) => x.id === id);
  const back = crumb('orders', 'Purchase orders');
  if (!o) return <Waiting what="Order" loaded={!!po.data} error={po.error} back={back} />;
  return (
    <Page
      title={`PO-${o.number}`}
      breadcrumb={back}
      actions={
        <>
          {o.canDecide && <Button size="sm" onClick={() => setDeciding(true)}>Approve</Button>}
          {o.canDecide && <Button size="sm" variant="outline" onClick={() => setDeciding(false)}>Decline</Button>}
          {finance && o.status === 'approved' && <Button size="sm" onClick={() => void act(() => setOrderStatus(o.id, 'received'))}>Mark received</Button>}
          {finance && (o.status === 'approved' || o.status === 'received') && <Button size="sm" variant="outline" onClick={() => void act(() => setOrderStatus(o.id, 'closed'))}>Close order</Button>}
        </>
      }
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Status', value: <StatusBadge status={o.status} label={ORDER_STATUS[o.status]} /> },
                  { label: 'Vendor', value: <Link href={`/operations/procurement/vendors/${o.vendorId}`} className="hover:underline">{o.vendorName}</Link> },
                  { label: 'Cost centre', value: o.costCentreName },
                  { label: 'Tax', value: o.taxRateBp ? `${moneyIn(o.taxCents, o.currency)} (${percentFromBp(o.taxRateBp)}%)` : 'None' },
                  { label: 'Total', value: moneyIn(o.amountCents + o.taxCents, o.currency) },
                  ...(o.currency !== home ? [{ label: `In ${home}`, value: `${moneyIn(o.homeAmountCents, home)} at ${o.fxRate}` }] : []),
                  ...(o.status === 'submitted' && o.waitingOn ? [{ label: 'Waiting on', value: o.waitingOn === 'owner' ? 'The cost centre owner' : o.waitingOn === 'finance' ? 'Finance' : 'A manager' }] : []),
                  { label: 'Asked for by', value: `${o.requesterName}, ${shortDate(o.requestedOn)}` },
                  ...(o.decidedByName ? [{ label: 'Decided by', value: o.decidedByName }] : []),
                ]}
              />
            </Section>
            <RecordFiles type="order" id={o.id} canEdit={finance || o.requestedBy === me.user.membershipId} title="Quotes and files" />
          </>
        }
      >
        <StatGroup className="md:grid-cols-3" stats={[{ label: 'Amount before tax', value: moneyIn(o.amountCents, o.currency) }, { label: 'Invoiced before tax', value: moneyIn(o.invoicedCents, o.currency) }, { label: 'Left', value: moneyIn(o.amountCents - o.invoicedCents, o.currency), sub: o.invoicedCents > o.amountCents ? 'More was invoiced than ordered' : undefined }]} />
        <Section title="What it is for"><FormattedText text={o.description} /></Section>
        {o.decisionNote && <Section title={`Note from ${o.decidedByName ?? 'the decision'}`}><FormattedText text={o.decisionNote} /></Section>}
        {finance && (
          <Section title="Invoices" actions={o.status !== 'rejected' && <Button size="sm" variant="outline" onClick={() => setBilling(true)}><Icon name="add" size={16} /> New invoice</Button>}>
            <InvoicesTable invoices={rows(inv.data).filter((i) => i.poId === o.id)} reload={async () => { await Promise.all([inv.reload(), po.reload()]); }} showVendor={false} empty={<p className="text-sm text-muted-foreground">No invoices for this order yet.</p>} />
          </Section>
        )}
        {finance && (o.status === 'received' || o.status === 'closed') && <OrderAssets order={o} />}
      </RecordLayout>
      {deciding !== null && <DecideOrder order={o} approve={deciding} onClose={() => setDeciding(null)} onSaved={() => void po.reload()} />}
      {billing && <InvoiceForm vendorId={o.vendorId} onClose={() => setBilling(false)} onSaved={() => { void inv.reload(); void po.reload(); }} />}
    </Page>
  );
}

/** What a received order bought, in the asset register, and adding it there. */
function OrderAssets({ order: o }: { order: PurchaseOrder }) {
  const home = useHomeCurrency();
  const a = useData(`order-assets-${o.id}`, () => orderAssets(o.id), []);
  const [adding, setAdding] = useState(false);
  const list = rows(a.data);
  return (
    <Section title="Assets from this order" actions={<Button size="sm" variant="outline" onClick={() => setAdding(true)}><Icon name="add" size={16} /> Add as assets</Button>}>
      {a.error && <p role="alert" className="text-sm text-destructive">{a.error}</p>}
      {a.data && list.length === 0 && <p className="text-sm text-muted-foreground">Nothing from this order is in the asset register yet.</p>}
      {list.length > 0 && (
        <List>
          {list.map((x) => (
            <ListRow
              key={x.id}
              leading={<Icon name="devices" size={18} className="text-muted-foreground" />}
              title={<Link href={`/operations/assets/${x.id}`} className="hover:underline">{x.name}</Link>}
              detail={[x.tag, x.assignedName ?? x.teamName].filter(Boolean).join(' · ')}
              meta={<StatusBadge status={x.status} />}
            />
          ))}
        </List>
      )}
      {adding && (
        <RecordForm
          title={`Add PO-${o.number} to the assets`}
          description={`Each gets the next tag, ${o.vendorName} as supplier and an equal share of the ${moneyIn(Math.round(o.amountCents * Number(o.fxRate)), home)} before tax.`}
          submitLabel="Add assets"
          initial={{ count: '1', name: o.description.slice(0, 120), category: '' }}
          fields={[
            { key: 'name', label: 'Name', required: true, maxLength: 120 },
            { key: 'count', label: 'How many', type: 'number', required: true, min: 1, max: 50, half: true },
            { key: 'category', label: 'Category', maxLength: 40, placeholder: 'monitor', half: true },
          ]}
          onSubmit={async (v) => { await addOrderAssets(o.id, { count: Number(v.count), name: v.name ?? '', category: v.category || undefined }); await a.reload(); }}
          onClose={() => setAdding(false)}
        />
      )}
    </Section>
  );
}

export function VendorPage({ id }: { id: string }) {
  const finance = can(useMe(), 'finance.manage');
  const home = useHomeCurrency();
  const v = useData('vendors', () => vendors(), []);
  const po = useData('orders', () => orders(), []);
  const inv = useData(finance ? 'invoices' : null, () => invoices(), []);
  const act = useAct(v.reload);
  const [open, setOpen] = useState<'edit' | 'invoice' | null>(null);
  const d = rows(v.data).find((x) => x.id === id);
  const back = crumb('vendors', 'Vendors');
  if (!d) return <Waiting what="Vendor" loaded={!!v.data} error={v.error} back={back} />;
  const theirs = rows(po.data).filter((o) => o.vendorId === id);
  const bills = rows(inv.data).filter((i) => i.vendorId === id);
  const sum = (list: { homeAmountCents: number }[]) => moneyIn(list.reduce((n, x) => n + x.homeAmountCents, 0), home);
  return (
    <Page
      title={d.name}
      breadcrumb={back}
      actions={finance && (
        <>
          <Button size="sm" variant="outline" onClick={() => setOpen('edit')}><Icon name="edit" size={16} /> Edit</Button>
          <ActionMenu label="Vendor actions" actions={[{ label: d.status === 'active' ? 'Block' : 'Unblock', icon: d.status === 'active' ? 'block' : 'check', onSelect: () => void act(() => setVendorStatus(id, d.status === 'active' ? 'blocked' : 'active')) }]} />
        </>
      )}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts items={[{ label: 'Status', value: <StatusBadge status={d.status} /> }, { label: 'Contact', value: d.contactEmail && <a href={`mailto:${d.contactEmail}`} className="text-primary hover:underline">{d.contactEmail}</a> }]} />
            </Section>
            {d.notes && <Section title="Notes" size="card"><FormattedText text={d.notes} /></Section>}
            {finance && <RecordFiles type="vendor" id={id} canEdit />}
          </>
        }
      >
        {finance && <StatGroup className="md:grid-cols-3" stats={[{ label: 'Orders', value: theirs.length }, { label: 'Paid', value: sum(bills.filter((i) => i.status === 'paid')) }, { label: 'To pay', value: sum(bills.filter((i) => i.status !== 'paid')) }]} />}
        {finance && (
          <Section title="Invoices" actions={<Button size="sm" variant="outline" onClick={() => setOpen('invoice')}><Icon name="add" size={16} /> New invoice</Button>}>
            <InvoicesTable invoices={bills} reload={inv.reload} showVendor={false} empty={<p className="text-sm text-muted-foreground">No invoices from {d.name} yet.</p>} />
          </Section>
        )}
        <Section title="Orders">
          <OrdersTable orders={theirs} reload={po.reload} showVendor={false} empty={<p className="text-sm text-muted-foreground">No orders you can see.</p>} />
        </Section>
      </RecordLayout>
      {open === 'edit' && <VendorForm vendor={d} onClose={() => setOpen(null)} onSaved={() => void v.reload()} />}
      {open === 'invoice' && <InvoiceForm vendorId={id} onClose={() => setOpen(null)} onSaved={() => void inv.reload()} />}
    </Page>
  );
}

export function InvoicePage({ id }: { id: string }) {
  const inv = useData('invoices', () => invoices(), []);
  const home = useHomeCurrency();
  const { next, menu, dialogs } = useInvoiceActions(inv.reload);
  const i = rows(inv.data).find((x) => x.id === id);
  const back = crumb('invoices', 'Invoices');
  if (!i) return <Waiting what="Invoice" loaded={!!inv.data} error={inv.error} back={back} />;
  const step = next(i);
  return (
    <Page
      title={i.number}
      breadcrumb={back}
      description={`${moneyIn(i.amountCents + i.taxCents, i.currency)} from ${i.vendorName}`}
      actions={<>{step && <Button size="sm" onClick={step.run}>{step.label}</Button>}<ActionMenu label="Invoice actions" actions={menu(i)} /></>}
    >
      <RecordLayout aside={<RecordFiles type="invoice" id={i.id} canEdit title="Invoice files" />}>
        <Section title="Details">
          <Facts
            items={[
              { label: 'Status', value: <span className="flex flex-wrap gap-1"><StatusBadge status={i.status} />{i.overOrder && <Badge variant="danger">Over the order</Badge>}</span> },
              { label: 'Vendor', value: <Link href={`/operations/procurement/vendors/${i.vendorId}`} className="hover:underline">{i.vendorName}</Link> },
              { label: 'Order', value: i.poId ? <Link href={`/operations/procurement/orders/${i.poId}`} className="hover:underline">PO-{i.poNumber}</Link> : 'No order' },
              { label: 'Before tax', value: moneyIn(i.amountCents, i.currency) },
              { label: 'Tax', value: i.taxRateBp ? `${moneyIn(i.taxCents, i.currency)} (${percentFromBp(i.taxRateBp)}%)` : 'None' },
              ...(i.currency !== home ? [{ label: `In ${home}`, value: `${moneyIn(i.homeAmountCents, home)} at ${i.fxRate}` }] : []),
              { label: 'Received', value: shortDate(i.receivedOn) },
              { label: 'Due', value: i.dueOn && `${shortDate(i.dueOn)}${isLate(i) ? ', overdue' : ''}` },
              ...(i.paidOn ? [{ label: 'Paid', value: shortDate(i.paidOn) }] : []),
            ]}
          />
        </Section>
        {i.note && <Section title="Note"><FormattedText text={i.note} /></Section>}
      </RecordLayout>
      {dialogs}
    </Page>
  );
}
