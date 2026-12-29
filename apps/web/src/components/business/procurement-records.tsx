'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Badge, Button, Icon, List, ListRow, Page, Section, StatGroup, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { ActionMenu, Facts, RecordLayout, rows, StatusBadge, useAct } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { RecordForm } from '@/components/records/record-form';
import { addOrderAssets, invoice, invoices, order, orderAssets, orders, setOrderStatus, setVendorStatus, vendors, type Invoice, type PurchaseOrder } from '@/lib/business';
import { orderDocument } from '@/lib/documents/business-docs';
import { shortDate } from '@/lib/dates';
import { useHomeCurrency } from '@/components/operations/ops-parts';
import { moneyIn, percentFromBp } from '@/lib/money';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { DocumentButtons } from './document-buttons';
import { CancelOrder, canInvoice, DecideOrder, InvoiceForm, OrderForm, PAYMENT_METHODS, ReceiveOrder, VendorForm } from './procurement-forms';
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
  const po = useData(`order-${id}`, () => order(id), null as PurchaseOrder | null);
  const inv = useData(finance ? 'invoices' : null, () => invoices(), []);
  const vendor = rows(useData('vendors', () => vendors(), []).data).find((x) => x.id === po.data?.vendorId);
  const act = useAct(po.reload);
  const [open, setOpen] = useState<'approve' | 'decline' | 'edit' | 'receive' | 'cancel' | 'invoice' | null>(null);
  const o = po.data;
  const back = crumb('orders', 'Purchase orders');
  if (!o) return <Waiting what="Order" loaded={po.data !== null || !!po.error} error={po.error} back={back} />;
  const reload = async () => { await Promise.all([po.reload(), inv.reload()]); };
  const close = () => setOpen(null);
  const pdf = () => orderDocument(o, me.tenant.name, vendor);
  return (
    <Page
      title={o.reference}
      breadcrumb={back}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} label={ORDER_STATUS[o.status]} /> {o.description}</span>}
      actions={
        <>
          {o.canDecide && <Button size="sm" onClick={() => setOpen('approve')}>Approve</Button>}
          {o.canDecide && <Button size="sm" variant="outline" onClick={() => setOpen('decline')}>Decline</Button>}
          {o.canReceive && <Button size="sm" onClick={() => setOpen('receive')}><Icon name="inventory_2" size={16} /> Receive</Button>}
          <DocumentButtons build={pdf} />
          <ActionMenu
            label="Order actions"
            actions={[
              { label: 'Edit', icon: 'edit', hidden: !o.canEdit, onSelect: () => setOpen('edit') },
              { label: 'Close order', icon: 'task_alt', hidden: !finance || !(o.status === 'approved' || o.status === 'received'), onSelect: () => void act(() => setOrderStatus(o.id, 'closed'), 'Order closed.') },
              { label: 'Cancel order', icon: 'cancel', hidden: !o.canCancel, onSelect: () => setOpen('cancel') },
            ]}
          />
        </>
      }
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Vendor', value: <Link href={`/operations/procurement/vendors/${o.vendorId}`} className="hover:underline">{o.vendorName}</Link> },
                  ...(o.vendorReference ? [{ label: "Vendor's reference", value: o.vendorReference }] : []),
                  { label: 'Cost centre', value: o.costCentreName },
                  { label: 'Total', value: moneyIn(o.amountCents + o.taxCents, o.currency) },
                  ...(o.currency !== home ? [{ label: `In ${home}`, value: `${moneyIn(o.homeAmountCents, home)} at ${o.fxRate}` }] : []),
                  ...(o.status === 'submitted' && o.waitingOn ? [{ label: 'Waiting on', value: o.waitingOn === 'owner' ? 'The cost centre owner' : o.waitingOn === 'finance' ? 'Finance' : 'A manager' }] : []),
                  { label: 'Asked for by', value: `${o.requesterName}, ${shortDate(o.requestedOn)}` },
                  ...(o.decidedByName ? [{ label: 'Decided by', value: o.decidedByName }] : []),
                  ...(o.expectedOn ? [{ label: 'Needed by', value: shortDate(o.expectedOn) }] : []),
                  ...(o.receivedAt ? [{ label: 'Received', value: shortDate(o.receivedAt) }] : []),
                ]}
              />
            </Section>
            {o.deliveryAddress && <Section title="Deliver to" size="card"><p className="whitespace-pre-line text-sm">{o.deliveryAddress}</p></Section>}
            <RecordFiles type="order" id={o.id} canEdit={finance || o.requestedBy === me.user.membershipId} title="Quotes and files" />
          </>
        }
      >
        <StatGroup className="md:grid-cols-3" stats={[{ label: 'Amount before tax', value: moneyIn(o.amountCents, o.currency) }, { label: 'Invoiced before tax', value: moneyIn(o.invoicedCents, o.currency) }, { label: 'Left', value: moneyIn(o.amountCents - o.invoicedCents, o.currency), sub: o.invoicedCents > o.amountCents ? 'More was invoiced than ordered' : undefined }]} />
        <Section title="Lines">
          <OrderLinesTable order={o} />
        </Section>
        {o.notes && <Section title="Notes"><FormattedText text={o.notes} /></Section>}
        {o.decisionNote && <Section title={`Note from ${o.decidedByName ?? 'the decision'}`}><FormattedText text={o.decisionNote} /></Section>}
        {finance && (
          <Section title="Invoices" actions={canInvoice(o) && <Button size="sm" variant="outline" onClick={() => setOpen('invoice')}><Icon name="add" size={16} /> New invoice</Button>}>
            <InvoicesTable invoices={rows(inv.data).filter((i) => i.poId === o.id)} reload={reload} showVendor={false} empty={<p className="text-sm text-muted-foreground">No invoices for this order yet.</p>} />
          </Section>
        )}
        {finance && (o.status === 'received' || o.status === 'closed') && <OrderAssets order={o} />}
      </RecordLayout>
      {(open === 'approve' || open === 'decline') && <DecideOrder order={o} approve={open === 'approve'} onClose={close} onSaved={() => void po.reload()} />}
      {open === 'edit' && <OrderForm order={o} onClose={close} onSaved={() => void po.reload()} />}
      {open === 'receive' && <ReceiveOrder order={o} onClose={close} onSaved={() => { toast('Received.'); void po.reload(); }} />}
      {open === 'cancel' && <CancelOrder order={o} onClose={close} onSaved={() => void po.reload()} />}
      {open === 'invoice' && <InvoiceForm order={o} onClose={close} onSaved={() => void reload()} />}
    </Page>
  );
}

const qty = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** Each line as ordered, with how much of it has arrived and how much is invoiced. */
function OrderLinesTable({ order: o }: { order: PurchaseOrder }) {
  return (
    <Table stack>
      <TableHeader>
        <TableRow>
          <TableHead>Item</TableHead>
          <TableHead className="text-right">Ordered</TableHead>
          <TableHead className="text-right">Received</TableHead>
          <TableHead className="text-right">Invoiced</TableHead>
          <TableHead className="text-right">Unit price</TableHead>
          <TableHead className="text-right">Tax</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {o.lines.map((l) => (
          <TableRow key={l.id}>
            <TableCell className="whitespace-normal">{l.description}</TableCell>
            <TableCell className="text-right tabular-nums">{qty(l.quantity)}</TableCell>
            <TableCell className={`text-right tabular-nums ${l.receivedQuantity >= l.quantity ? 'text-foreground' : 'text-muted-foreground'}`}>{qty(l.receivedQuantity)}</TableCell>
            <TableCell className={`text-right tabular-nums ${l.invoicedCents > l.netCents ? 'font-medium text-destructive' : ''}`}>{qty(l.invoicedQuantity)}</TableCell>
            <TableCell className="text-right tabular-nums">{moneyIn(l.unitPriceCents, o.currency)}</TableCell>
            <TableCell className="text-right tabular-nums">{l.taxRateBp ? `${percentFromBp(l.taxRateBp)}%` : '–'}</TableCell>
            <TableCell className="text-right tabular-nums">{moneyIn(l.netCents, o.currency)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
          title={`Add ${o.reference} to the assets`}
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
          <Button size="sm" variant="outline" onClick={() => void act(() => setVendorStatus(id, d.status === 'active' ? 'blocked' : 'active'), d.status === 'active' ? `${d.name} is blocked: no new orders.` : `${d.name} can be ordered from again.`)}>
            <Icon name={d.status === 'active' ? 'block' : 'check'} size={16} /> {d.status === 'active' ? 'Block' : 'Unblock'}
          </Button>
        </>
      )}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Status', value: <StatusBadge status={d.status} /> },
                  { label: 'Contact', value: d.contactEmail && <a href={`mailto:${d.contactEmail}`} className="text-primary hover:underline">{d.contactEmail}</a> },
                  { label: 'Phone', value: d.phone && <a href={`tel:${d.phone}`} className="hover:underline">{d.phone}</a> },
                  { label: 'Website', value: d.website && <a href={d.website.startsWith('http') ? d.website : `https://${d.website}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{d.website}</a> },
                  { label: 'Address', value: d.address && <span className="whitespace-pre-line">{d.address}</span> },
                  { label: 'Tax number', value: d.taxId },
                  { label: 'Payment terms', value: `${d.paymentTermsDays} days` },
                  { label: 'Usual currency', value: d.defaultCurrency ?? home },
                ]}
              />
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
  const one = useData(`invoice-${id}`, () => invoice(id), null as Invoice | null);
  const i = one.data;
  const po = useData(i?.poId ? `order-${i.poId}` : null, () => order(i!.poId!), null as PurchaseOrder | null);
  const home = useHomeCurrency();
  const { next, menu, dialogs } = useInvoiceActions(async () => { await Promise.all([one.reload(), po.reload()]); });
  const back = crumb('invoices', 'Invoices');
  if (!i) return <Waiting what="Invoice" loaded={one.data !== null || !!one.error} error={one.error} back={back} />;
  const step = next(i);
  const ordered = new Map((po.data?.lines ?? []).map((l) => [l.id, l]));
  return (
    <Page
      title={i.number ? `${i.reference} · ${i.number}` : i.reference}
      breadcrumb={back}
      description={`${moneyIn(i.amountCents + i.taxCents, i.currency)} from ${i.vendorName}`}
      actions={<>{step && <Button size="sm" onClick={step.run}>{step.label}</Button>}<ActionMenu label="Invoice actions" actions={menu(i)} /></>}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Status', value: <span className="flex flex-wrap gap-1"><StatusBadge status={i.status} />{i.overOrder && <Badge variant="danger">Over the order</Badge>}</span> },
                  { label: 'Vendor', value: <Link href={`/operations/procurement/vendors/${i.vendorId}`} className="hover:underline">{i.vendorName}</Link> },
                  { label: 'Order', value: i.poId ? <Link href={`/operations/procurement/orders/${i.poId}`} className="hover:underline">{i.poReference}</Link> : 'No order' },
                  ...(i.currency !== home ? [{ label: `In ${home}`, value: `${moneyIn(i.homeAmountCents, home)} at ${i.fxRate}` }] : []),
                  ...(i.issuedOn ? [{ label: 'Issued', value: shortDate(i.issuedOn) }] : []),
                  { label: 'Received', value: shortDate(i.receivedOn) },
                  { label: 'Due', value: i.dueOn && `${shortDate(i.dueOn)}${isLate(i) ? ', overdue' : ''}` },
                  ...(i.paidOn ? [{ label: 'Paid', value: [shortDate(i.paidOn), PAYMENT_METHODS.find((m) => m.value === i.paymentMethod)?.label].filter(Boolean).join(', ') }] : []),
                  ...(i.paymentReference ? [{ label: 'Payment reference', value: i.paymentReference }] : []),
                ]}
              />
            </Section>
            <RecordFiles type="invoice" id={i.id} canEdit title="Invoice files" />
          </>
        }
      >
        <Section title="Lines">
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead className="text-right">Unit price</TableHead>
                <TableHead className="text-right">Tax</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                {i.poId && <TableHead>Against the order</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {i.lines.map((l) => {
                const o = l.poLineId ? ordered.get(l.poLineId) : undefined;
                return (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-normal">{l.description}</TableCell>
                    <TableCell className="text-right tabular-nums">{qty(l.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{moneyIn(l.unitPriceCents, i.currency)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.taxRateBp ? `${percentFromBp(l.taxRateBp)}%` : '–'}</TableCell>
                    <TableCell className="text-right tabular-nums">{moneyIn(l.netCents, i.currency)}</TableCell>
                    {i.poId && (
                      <TableCell className="whitespace-normal text-sm text-muted-foreground">
                        {o ? `${qty(o.invoicedQuantity)} of ${qty(o.quantity)} invoiced, ${qty(o.receivedQuantity)} received` : l.poLineId ? 'On the order' : 'Not on the order'}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <dl className="ml-auto mt-4 grid w-64 grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
            <dt className="text-muted-foreground">Before tax</dt><dd className="text-right">{moneyIn(i.amountCents, i.currency)}</dd>
            <dt className="text-muted-foreground">Tax</dt><dd className="text-right">{moneyIn(i.taxCents, i.currency)}</dd>
            <dt className="border-t border-border pt-1 font-medium">Total</dt><dd className="border-t border-border pt-1 text-right font-semibold">{moneyIn(i.amountCents + i.taxCents, i.currency)}</dd>
          </dl>
        </Section>
        {i.note && <Section title="Note"><FormattedText text={i.note} /></Section>}
      </RecordLayout>
      {dialogs}
    </Page>
  );
}
