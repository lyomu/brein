'use client';

import { useState } from 'react';
import { Button, Dropdown, Field, FormRow, Icon, Input, Textarea } from '@company-brain/design-system';

import { FormDialog, FormPart } from '@/components/records/form-dialog';
import { shortDate } from '@/lib/dates';
import { rows, useDepartments, usePeople } from '@/components/records/parts';
import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import {
  addCostCentre,
  addInvoice,
  addVendor,
  cancelOrder,
  costCentres,
  decideOrder,
  orders,
  payInvoice,
  receiveOrder,
  requestOrder,
  setInvoiceStatus,
  updateCostCentre,
  updateInvoice,
  updateOrder,
  updateVendor,
  vendors,
  type CostCentre,
  type Invoice,
  type OrderLine,
  type PurchaseOrder,
  type Vendor,
} from '@/lib/business';
import { currentCurrency, fromCents, moneyIn, percentFromBp, rate, toCents } from '@/lib/money';
import { financeSettings, fxRates } from '@/lib/operations';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { draftFrom, LineItems, LineTotals, linesReady, linesTotals, newLine, purchaseLinesBody, type LineDraft } from './line-items';

type Close = { onClose: () => void; onSaved: () => void };

export function VendorForm({ vendor, onClose, onSaved }: Close & { vendor?: Vendor }) {
  const m = useMoney();
  return (
    <RecordForm
      title={vendor ? 'Edit vendor' : 'New vendor'}
      description="Orders and invoices start in its currency; invoices fall due after its payment terms."
      submitLabel={vendor ? 'Save' : 'Add vendor'}
      initial={
        vendor
          ? { name: vendor.name, contactEmail: vendor.contactEmail, phone: vendor.phone, website: vendor.website, address: vendor.address, taxId: vendor.taxId, terms: String(vendor.paymentTermsDays), currency: vendor.defaultCurrency ?? '', notes: vendor.notes }
          : { terms: '30', currency: '' }
      }
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'contactEmail', label: 'Contact email', type: 'email', maxLength: 254, half: true },
        { key: 'phone', label: 'Phone', maxLength: 40, half: true },
        { key: 'website', label: 'Website', maxLength: 200, half: true, placeholder: 'acme.example' },
        { key: 'taxId', label: 'Tax or VAT number', maxLength: 60, half: true },
        { key: 'address', label: 'Address', type: 'textarea', maxLength: 500 },
        { key: 'terms', label: 'Payment terms, days', type: 'number', required: true, min: 0, max: 365, half: true, hint: 'How long after an invoice is issued it falls due.' },
        { key: 'currency', label: 'Usual currency', type: 'select', half: true, options: [{ value: '', label: `The home currency (${m.home})` }, ...m.options] },
        { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000, placeholder: 'Account number, who to call' },
      ]}
      onSubmit={async (v) => {
        const body = { name: v.name, contactEmail: v.contactEmail, phone: v.phone, website: v.website, address: v.address, taxId: v.taxId, paymentTermsDays: Number(v.terms || 30), defaultCurrency: v.currency || null, notes: v.notes };
        await (vendor ? updateVendor(vendor.id, body) : addVendor(body));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

export function CostCentreForm({ centre, onClose, onSaved }: Close & { centre?: CostCentre }) {
  const me = useMe();
  const people = usePeople();
  const departments = useDepartments();
  return (
    <RecordForm
      title={centre ? 'Edit cost centre' : 'New cost centre'}
      description="Its owner decides the orders charged to it."
      submitLabel={centre ? 'Save' : 'Add cost centre'}
      initial={centre ? { code: centre.code, name: centre.name, ownerId: centre.ownerId, departmentId: centre.departmentId ?? '', budget: fromCents(centre.yearlyBudgetCents), active: centre.active ? 'yes' : 'no' } : { ownerId: me.user.membershipId }}
      fields={[
        { key: 'code', label: 'Code', required: true, maxLength: 20, half: true, placeholder: 'ENG' },
        { key: 'budget', label: 'Yearly budget', type: 'money', half: true },
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'ownerId', label: 'Owner', type: 'person', required: true, people: people.pickable },
        { key: 'departmentId', label: 'Department', type: 'select', options: [{ value: '', label: 'No department' }, ...departments] },
        ...(centre ? [{ key: 'active', label: 'Can be used', type: 'select', required: true, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No, keep it for past orders only' }] } as FormFieldSpec] : []),
      ]}
      onSubmit={async (v) => {
        const body = { code: v.code, name: v.name, ownerId: v.ownerId, departmentId: v.departmentId || null, yearlyBudgetCents: toCents(v.budget) };
        await (centre ? updateCostCentre(centre.id, { ...body, active: v.active === 'yes' }) : addCostCentre(body));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

/** The currencies finance allows, the home one, and today's rate for each. */
export function useMoney() {
  const settings = useData('finance-settings', () => financeSettings(), null);
  const rates = useData('fx-rates', () => fxRates(), []);
  const home = settings.data?.homeCurrency ?? currentCurrency();
  // A document can be in the workspace currency or in any currency with a rate (ECB or set by finance).
  const names = new Map((settings.data?.currencyOptions ?? []).map((c) => [c.code, c.name]));
  const currencies = [home, ...rows(rates.data).map((r) => r.currency).filter((c) => c !== home)];
  return {
    home,
    options: [...new Set(currencies)].map((c) => ({ value: c, label: names.has(c) ? `${c} · ${names.get(c)}` : c })),
    rate: (c: string) => (c === home ? null : rows(rates.data).find((r) => r.currency === c)),
  };
}

/** The total in the home currency at today's rate, when the document is in another one. */
function HomeNote({ total, currency, money: m }: { total: number; currency: string; money: ReturnType<typeof useMoney> }) {
  if (currency === m.home || total <= 0) return null;
  const r = m.rate(currency);
  return (
    <p role="status" className="text-xs text-muted-foreground">
      {r ? `About ${moneyIn(Math.round(total * r.rateToHome), m.home)} at ${rate(r.rateToHome)} (${r.source === 'override' ? 'set by finance' : 'ECB'}).` : `No rate for ${currency} yet: finance has to add one first.`}
    </p>
  );
}

const today = () => new Date().toLocaleDateString('en-CA');
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** A new order, or one changed while it waits (its approvals then start again). */
export function OrderForm({ order, onClose, onSaved }: Close & { order?: PurchaseOrder }) {
  const allVendors = rows(useData('vendors', () => vendors(), []).data);
  const v = allVendors.filter((x) => x.status === 'active' || x.id === order?.vendorId);
  const c = rows(useData('cost-centres', () => costCentres(), []).data).filter((x) => x.active || x.id === order?.costCentreId);
  const m = useMoney();
  const [vendorId, setVendorId] = useState(order?.vendorId ?? '');
  const [costCentreId, setCostCentreId] = useState(order?.costCentreId ?? '');
  const [currency, setCurrency] = useState(order?.currency ?? '');
  const [description, setDescription] = useState(order?.description ?? '');
  const [vendorReference, setVendorReference] = useState(order?.vendorReference ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => (order ? order.lines.map(draftFrom) : [newLine()]));
  const [expectedOn, setExpectedOn] = useState(order?.expectedOn ?? '');
  const [deliveryAddress, setDeliveryAddress] = useState(order?.deliveryAddress ?? '');
  const [notes, setNotes] = useState(order?.notes ?? '');
  const cur = currency || m.home;
  const totals = linesTotals('purchase', lines);
  const chooseVendor = (id: string) => {
    setVendorId(id);
    const usual = allVendors.find((x) => x.id === id)?.defaultCurrency;
    if (!order && usual) setCurrency(usual);
  };
  return (
    <FormDialog
      title={order ? `Edit ${order.reference}` : 'New purchase order'}
      description={order ? 'Changing it starts its approvals again.' : "The cost centre's owner decides it; larger orders go to finance or a manager too."}
      submitLabel={order ? 'Save and ask again' : 'Ask for approval'}
      ready={!!vendorId && !!costCentreId && !!description.trim() && linesReady('purchase', lines)}
      onSubmit={async () => {
        const body = { vendorId, costCentreId, description: description.trim(), currency: cur, vendorReference, lines: purchaseLinesBody(lines), expectedOn: expectedOn || null, deliveryAddress, notes };
        await (order ? updateOrder(order.id, body) : requestOrder(body));
        onSaved();
      }}
      onClose={onClose}
    >
      <FormPart title="What and from whom">
        <Field id="po-what" label="What it is for"><Input id="po-what" required autoFocus maxLength={500} placeholder="Laptops for the new starters" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <FormRow>
          <Field id="po-vendor" label="Vendor" className="min-w-48 flex-1" hint={v.length ? undefined : 'Finance adds vendors before anyone can order.'}>
            <Dropdown id="po-vendor" value={vendorId} onChange={chooseVendor} options={[{ value: '', label: 'Choose…', disabled: true }, ...v.map((x) => ({ value: x.id, label: x.name }))]} />
          </Field>
          <Field id="po-centre" label="Cost centre" className="min-w-48 flex-1" hint={c.length ? undefined : 'Finance adds cost centres first.'}>
            <Dropdown id="po-centre" value={costCentreId} onChange={setCostCentreId} options={[{ value: '', label: 'Choose…', disabled: true }, ...c.map((x) => ({ value: x.id, label: `${x.code} ${x.name}` }))]} />
          </Field>
        </FormRow>
        <FormRow>
          <Field id="po-cur" label="Currency"><Dropdown id="po-cur" value={cur} onChange={setCurrency} options={m.options} /></Field>
          <Field id="po-ref" label={<>Vendor&apos;s reference <Optional /></>} className="min-w-48 flex-1"><Input id="po-ref" maxLength={100} placeholder="Their quote number" value={vendorReference} onChange={(e) => setVendorReference(e.target.value)} /></Field>
        </FormRow>
      </FormPart>
      <FormPart title="Lines">
        <LineItems kind="purchase" idPrefix="po" lines={lines} onChange={setLines} currency={cur} />
        <LineTotals totals={totals} currency={cur} />
        <HomeNote total={totals.total} currency={cur} money={m} />
      </FormPart>
      <FormPart title="Delivery">
        <FormRow>
          <Field id="po-when" label={<>Needed by <Optional /></>}><Input id="po-when" type="date" value={expectedOn} onChange={(e) => setExpectedOn(e.target.value)} /></Field>
        </FormRow>
        <Field id="po-where" label={<>Deliver to <Optional /></>}><Textarea id="po-where" rows={2} maxLength={500} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} /></Field>
      </FormPart>
      <FormPart title="Notes">
        <Field id="po-notes" label={<>For the approver and the vendor <Optional /></>}><Textarea id="po-notes" rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </FormPart>
    </FormDialog>
  );
}

const Optional = () => <span className="font-normal text-muted-foreground">(optional)</span>;

/** What is left to invoice on each of an order's lines. */
const leftOn = (l: OrderLine) => Math.max(0, Math.round((l.quantity - l.invoicedQuantity) * 100) / 100);

/** Lines for what is still to be invoiced on an order, each tied to its order line. */
/** An order can be invoiced once it is approved, as the API requires. */
export const canInvoice = (o: PurchaseOrder) => o.status === 'approved' || o.status === 'received' || o.status === 'closed';

export const remainingLines = (o: PurchaseOrder) =>
  o.lines.filter((l) => leftOn(l) > 0).map((l) => newLine({ poLineId: l.id, description: l.description, quantity: String(leftOn(l)), price: fromCents(l.unitPriceCents), tax: percentFromBp(l.taxRateBp) }));

/** An invoice from a vendor, line by line, optionally against one of its orders. order: start from what is left to invoice on it. */
export function InvoiceForm({ invoice, vendorId: fixedVendor, order, onClose, onSaved }: Close & { invoice?: Invoice; vendorId?: string; order?: PurchaseOrder }) {
  const allVendors = rows(useData('vendors', () => vendors(), []).data);
  const po = rows(useData('orders', () => orders(), []).data).filter((o) => canInvoice(o) || o.id === invoice?.poId);
  const m = useMoney();
  const [vendorId, setVendorId] = useState(invoice?.vendorId ?? fixedVendor ?? order?.vendorId ?? '');
  const [number, setNumber] = useState(invoice?.number ?? '');
  const [issuedOn, setIssuedOn] = useState(invoice?.issuedOn ?? today());
  const [dueOn, setDueOn] = useState(invoice?.dueOn ?? '');
  const [poId, setPoId] = useState(invoice?.poId ?? order?.id ?? '');
  const [currency, setCurrency] = useState(invoice?.currency ?? order?.currency ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => (invoice ? invoice.lines.map(draftFrom) : order ? remainingLines(order) : [newLine()]));
  const [note, setNote] = useState(invoice?.note ?? '');
  const vendor = allVendors.find((x) => x.id === vendorId);
  const chosen = po.find((o) => o.id === poId) ?? (order?.id === poId ? order : undefined);
  // An invoice against an order is in the order's currency.
  const cur = chosen?.currency ?? (currency || vendor?.defaultCurrency || m.home);
  const totals = linesTotals('purchase', lines);
  const terms = vendor?.paymentTermsDays ?? 30;
  const pull = () => {
    if (!chosen) return;
    const tied = new Set(lines.map((l) => l.poLineId).filter(Boolean));
    const keep = lines.filter((l) => l.description.trim() || l.price);
    setLines([...keep, ...remainingLines(chosen).filter((l) => !tied.has(l.poLineId))]);
  };
  const chooseOrder = (id: string) => {
    setPoId(id);
    // Lines tied to another order's lines can't stay tied.
    setLines((ls) => ls.map((l) => (l.poLineId ? { ...l, poLineId: '' } : l)));
  };
  return (
    <FormDialog
      title={invoice ? `Edit invoice ${invoice.reference}` : 'New invoice'}
      description={invoice ? `From ${invoice.vendorName}. It can be changed until it is approved.` : 'Finance is reminded three days before it is due.'}
      submitLabel={invoice ? 'Save' : 'Add invoice'}
      ready={!!vendorId && !!number.trim() && linesReady('purchase', lines)}
      onSubmit={async () => {
        const body = { poId: poId || null, number: number.trim() || null, issuedOn: issuedOn || null, dueOn: dueOn || null, currency: cur, lines: purchaseLinesBody(lines), note };
        await (invoice ? updateInvoice(invoice.id, body) : addInvoice({ ...body, vendorId }));
        onSaved();
      }}
      onClose={onClose}
    >
      <FormPart title="From whom">
        <FormRow>
          {!invoice && !fixedVendor && !order && (
            <Field id="inv-vendor" label="Vendor" className="min-w-48 flex-1">
              <Dropdown id="inv-vendor" value={vendorId} onChange={(id) => { setVendorId(id); chooseOrder(''); }} options={[{ value: '', label: 'Choose…', disabled: true }, ...allVendors.map((x) => ({ value: x.id, label: x.name }))]} />
            </Field>
          )}
          <Field id="inv-ours" label="Our number" className="min-w-36"><Input id="inv-ours" readOnly tabIndex={-1} value={invoice?.reference ?? 'Assigned when saved'} className="text-muted-foreground" /></Field>
          <Field id="inv-number" label={<>Supplier's reference <Optional /></>} hint="The number on the supplier's own invoice, for matching and paying it." className="min-w-40 flex-1">
            <Input id="inv-number" autoFocus maxLength={60} value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
        </FormRow>
        <FormRow>
          <Field id="inv-issued" label="Issued"><Input id="inv-issued" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} /></Field>
          <Field id="inv-due" label={<>Due <Optional /></>} hint={dueOn || !issuedOn ? undefined : `Left empty: ${shortDate(addDays(issuedOn, terms))} (${terms} days' terms).`}>
            <Input id="inv-due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
          </Field>
          {!chosen && <Field id="inv-cur" label="Currency"><Dropdown id="inv-cur" value={cur} onChange={setCurrency} options={m.options} /></Field>}
        </FormRow>
        <Field id="inv-po" label={<>Purchase order <Optional /></>} hint="An invoice counts against its order's cost centre, is in the order's currency, and can't bill more than was ordered.">
          <Dropdown
            id="inv-po"
            value={poId}
            onChange={chooseOrder}
            options={[{ value: '', label: 'No order' }, ...po.filter((o) => !vendorId || o.vendorId === vendorId).map((o) => ({ value: o.id, label: `${o.reference} ${o.description.slice(0, 40)}, ${moneyIn(o.amountCents, o.currency)}` }))]}
          />
        </Field>
      </FormPart>
      <FormPart title="Lines">
        {chosen && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{chosen.lines.some((l) => leftOn(l) > 0) ? `${chosen.reference} still has lines to invoice.` : `Everything on ${chosen.reference} is invoiced.`}</span>
            {chosen.lines.some((l) => leftOn(l) > 0) && <Button type="button" size="sm" variant="outline" onClick={pull}><Icon name="playlist_add" size={16} /> Add what is left</Button>}
          </div>
        )}
        <LineItems
          kind="purchase"
          idPrefix="inv"
          lines={lines}
          onChange={setLines}
          currency={cur}
          orderLines={chosen?.lines.map((l) => ({ id: l.id, label: `${l.description.slice(0, 40)} · ${leftOn(l)} left` }))}
        />
        <LineTotals totals={totals} currency={cur} />
        <HomeNote total={totals.total} currency={cur} money={m} />
      </FormPart>
      <Field id="inv-note" label={<>Note <Optional /></>}><Textarea id="inv-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </FormDialog>
  );
}

/** What arrived now, line by line. The order is received once every line is in full. */
export function ReceiveOrder({ order: o, onClose, onSaved }: Close & { order: PurchaseOrder }) {
  const open = o.lines.filter((l) => l.receivedQuantity < l.quantity);
  const left = (l: OrderLine) => Math.round((l.quantity - l.receivedQuantity) * 100) / 100;
  const [now, setNow] = useState<Record<string, string>>(() => Object.fromEntries(open.map((l) => [l.id, String(left(l))])));
  const picked = open.map((l) => ({ lineId: l.id, quantity: Number.parseFloat(now[l.id] ?? '') || 0 })).filter((x) => x.quantity > 0);
  const tooMany = open.some((l) => (Number.parseFloat(now[l.id] ?? '') || 0) > left(l));
  return (
    <FormDialog
      title={`Receive ${o.reference}`}
      description="Say how many of each arrived. Leave a line at 0 if nothing of it came yet."
      submitLabel="Receive"
      ready={picked.length > 0 && !tooMany}
      onSubmit={async () => { await receiveOrder(o.id, picked); onSaved(); }}
      onClose={onClose}
    >
      <ol className="space-y-3">
        {open.map((l) => (
          <li key={l.id} className="flex flex-wrap items-end gap-4 rounded-md border border-border p-3">
            <div className="min-w-48 flex-1 text-sm">
              <p className="font-medium text-foreground">{l.description}</p>
              <p className="text-muted-foreground">{l.receivedQuantity} of {l.quantity} received so far</p>
            </div>
            <Field id={`rcv-${l.id}`} label="Arrived now">
              <Input id={`rcv-${l.id}`} type="number" min={0} max={left(l)} step="0.01" className="w-28" value={now[l.id] ?? ''} onChange={(e) => setNow((s) => ({ ...s, [l.id]: e.target.value }))} />
            </Field>
          </li>
        ))}
      </ol>
      {tooMany && <p role="alert" className="text-sm text-destructive">That is more than is still to come on a line.</p>}
    </FormDialog>
  );
}

export function CancelOrder({ order, onClose, onSaved }: Close & { order: PurchaseOrder }) {
  return (
    <RecordForm
      title={`Cancel ${order.reference}`}
      description="It can't be approved, received or invoiced afterwards. Approvals still waiting are dropped."
      submitLabel="Cancel the order"
      fields={[{ key: 'note', label: 'Why?', type: 'textarea', maxLength: 500 }]}
      onSubmit={async (v) => { await cancelOrder(order.id, v.note); onSaved(); }}
      onClose={onClose}
    />
  );
}

export const PAYMENT_METHODS = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'direct_debit', label: 'Direct debit' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'cash', label: 'Cash' },
  { value: 'other', label: 'Other' },
];

export function PayInvoice({ invoice: i, onClose, onSaved }: Close & { invoice: Invoice }) {
  return (
    <RecordForm
      title={`Mark ${i.reference} paid`}
      description={`${moneyIn(i.amountCents + i.taxCents, i.currency)} to ${i.vendorName}.`}
      submitLabel="Mark paid"
      initial={{ paidOn: today(), method: 'bank_transfer' }}
      fields={[
        { key: 'paidOn', label: 'Paid on', type: 'date', required: true, half: true },
        { key: 'method', label: 'How', type: 'select', required: true, half: true, options: PAYMENT_METHODS },
        { key: 'reference', label: 'Payment reference', maxLength: 100, placeholder: 'From the bank statement' },
      ]}
      onSubmit={async (v) => { await payInvoice(i.id, { paidOn: v.paidOn || null, paymentMethod: v.method ?? '', paymentReference: v.reference ?? '' }); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function DecideOrder({ order, approve, onClose, onSaved }: Close & { order: PurchaseOrder; approve: boolean }) {
  return (
    <RecordForm
      title={`${approve ? 'Approve' : 'Decline'} ${order.reference}`}
      description={`${order.description} for ${moneyIn(order.amountCents + order.taxCents, order.currency)}, asked for by ${order.requesterName}.`}
      submitLabel={approve ? 'Approve' : 'Decline'}
      fields={[{ key: 'note', label: approve ? 'Note' : 'Why not?', type: 'textarea', required: !approve, maxLength: 500 }]}
      onSubmit={async (v) => { await decideOrder(order.id, approve, v.note); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function DisputeInvoice({ invoice, onClose, onSaved }: Close & { invoice: Invoice }) {
  return (
    <RecordForm
      title={`Dispute invoice ${invoice.reference}`}
      description={`${moneyIn(invoice.amountCents + invoice.taxCents, invoice.currency)} from ${invoice.vendorName}. It can't be paid until it is approved again.`}
      submitLabel="Dispute"
      fields={[{ key: 'note', label: 'What is wrong?', type: 'textarea', required: true, maxLength: 1000 }]}
      onSubmit={async (v) => { await setInvoiceStatus(invoice.id, 'disputed', v.note); onSaved(); }}
      onClose={onClose}
    />
  );
}
