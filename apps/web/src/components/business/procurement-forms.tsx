'use client';

import { rows, useDepartments, usePeople } from '@/components/records/parts';
import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import {
  addCostCentre,
  addInvoice,
  addVendor,
  costCentres,
  decideOrder,
  orders,
  requestOrder,
  setInvoiceStatus,
  updateCostCentre,
  updateInvoice,
  updateVendor,
  vendors,
  type CostCentre,
  type Invoice,
  type PurchaseOrder,
  type Vendor,
} from '@/lib/business';
import { fromCents, moneyIn, percentFromBp, taxOn, toBp, toCents } from '@/lib/money';
import { financeSettings, fxRates } from '@/lib/operations';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

type Close = { onClose: () => void; onSaved: () => void };

export function VendorForm({ vendor, onClose, onSaved }: Close & { vendor?: Vendor }) {
  return (
    <RecordForm
      title={vendor ? 'Edit vendor' : 'New vendor'}
      submitLabel={vendor ? 'Save' : 'Add vendor'}
      initial={vendor && { name: vendor.name, contactEmail: vendor.contactEmail, notes: vendor.notes }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'contactEmail', label: 'Contact email', type: 'email', maxLength: 254 },
        { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000, placeholder: 'Account number, payment terms' },
      ]}
      onSubmit={async (v) => { await (vendor ? updateVendor(vendor.id, v) : addVendor(v)); onSaved(); }}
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
        { key: 'ownerId', label: 'Owner', type: 'select', required: true, options: people.options },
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
function useMoney() {
  const settings = useData('finance-settings', () => financeSettings(), null);
  const rates = useData('fx-rates', () => fxRates(), []);
  const home = settings.data?.homeCurrency ?? 'USD';
  const currencies = settings.data?.currencies?.length ? settings.data.currencies : [home];
  return { home, options: currencies.map((c) => ({ value: c, label: c })), rate: (c: string) => (c === home ? null : rows(rates.data).find((r) => r.currency === c)) };
}

/** Net, tax and gross worked out as it is typed, and the gross in the home currency at today's rate. */
function Totals({ amount, taxRate, currency, money: m }: { amount?: string; taxRate?: string; currency?: string; money: ReturnType<typeof useMoney> }) {
  const net = toCents(amount);
  if (net == null || net <= 0) return null;
  const bp = toBp(taxRate) ?? 0;
  const t = taxOn(net, bp);
  const cur = currency || m.home;
  const r = m.rate(cur);
  return (
    <div role="status" className="rounded-md bg-secondary px-3 py-2 text-sm">
      <p className="tabular-nums text-foreground">{moneyIn(net, cur)} + {moneyIn(t, cur)} tax = <strong>{moneyIn(net + t, cur)}</strong></p>
      {cur !== m.home && <p className="text-xs text-muted-foreground">{r ? `About ${moneyIn(Math.round((net + t) * r.rateToHome), m.home)} at ${r.rateToHome} (${r.source === 'override' ? 'set by finance' : 'ECB'})` : `No rate for ${cur} yet: finance has to add one first.`}</p>}
    </div>
  );
}

const moneyFields = (m: ReturnType<typeof useMoney>): FormFieldSpec[] => [
  { key: 'amount', label: 'Amount before tax', type: 'money', required: true, half: true },
  { key: 'currency', label: 'Currency', type: 'select', required: true, half: true, options: m.options },
  { key: 'taxRate', label: 'Tax rate, %', type: 'number', min: 0, max: 100, half: true, placeholder: '0', hint: 'VAT or sales tax, if the vendor charges it.' },
];

export function OrderForm({ onClose, onSaved }: Close) {
  const v = rows(useData('vendors', () => vendors(), []).data).filter((x) => x.status === 'active');
  const c = rows(useData('cost-centres', () => costCentres(), []).data).filter((x) => x.active);
  const m = useMoney();
  return (
    <RecordForm
      title="New purchase order"
      description="The cost centre's owner decides it; larger orders go to finance or a manager too."
      submitLabel="Ask for approval"
      initial={{ currency: m.home }}
      fields={[
        { key: 'description', label: 'What do you need?', type: 'textarea', required: true, maxLength: 500 },
        { key: 'vendorId', label: 'Vendor', type: 'select', required: true, options: v.map((x) => ({ value: x.id, label: x.name })), hint: v.length ? undefined : 'Finance adds vendors before anyone can order.' },
        { key: 'costCentreId', label: 'Cost centre', type: 'select', required: true, options: c.map((x) => ({ value: x.id, label: `${x.code} ${x.name}` })), hint: c.length ? undefined : 'Finance adds cost centres first.' },
        ...moneyFields(m),
      ]}
      summary={(f) => <Totals amount={f.amount} taxRate={f.taxRate} currency={f.currency} money={m} />}
      onSubmit={async (f) => { await requestOrder({ description: f.description, vendorId: f.vendorId, costCentreId: f.costCentreId, amountCents: toCents(f.amount) ?? 0, currency: f.currency || m.home, taxRateBp: toBp(f.taxRate) ?? 0 }); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function InvoiceForm({ invoice, vendorId, onClose, onSaved }: Close & { invoice?: Invoice; vendorId?: string }) {
  const v = rows(useData('vendors', () => vendors(), []).data);
  const po = rows(useData('orders', () => orders(), []).data).filter((o) => o.status !== 'rejected');
  const m = useMoney();
  const vendor = invoice?.vendorId ?? vendorId;
  // An invoice against an order is in the order's currency.
  const currencyOf = (f: Record<string, string>) => po.find((o) => o.id === f.poId)?.currency ?? (f.currency || m.home);
  return (
    <RecordForm
      title={invoice ? 'Edit invoice' : 'New invoice'}
      description={invoice ? `From ${invoice.vendorName}. It can be changed until it is approved.` : 'Finance is reminded three days before it is due.'}
      submitLabel={invoice ? 'Save' : 'Add invoice'}
      initial={invoice ? { number: invoice.number, amount: fromCents(invoice.amountCents), currency: invoice.currency, taxRate: percentFromBp(invoice.taxRateBp), dueOn: invoice.dueOn ?? '', poId: invoice.poId ?? '', note: invoice.note } : { vendorId: vendorId ?? '', currency: m.home }}
      fields={[
        ...(vendor ? [] : [{ key: 'vendorId', label: 'Vendor', type: 'select', required: true, options: v.map((x) => ({ value: x.id, label: x.name })) } as FormFieldSpec]),
        { key: 'number', label: 'Invoice number', required: true, maxLength: 60, half: true },
        { key: 'dueOn', label: 'Due', type: 'date', half: true },
        {
          key: 'poId',
          label: 'Purchase order',
          type: 'select',
          options: [{ value: '', label: 'No order' }, ...po.filter((o) => !vendor || o.vendorId === vendor).map((o) => ({ value: o.id, label: `PO-${o.number} ${vendor ? '' : `${o.vendorName}, `}${moneyIn(o.amountCents, o.currency)}` }))],
          hint: 'An invoice counts against the cost centre of its order, and is in the order\'s currency.',
        },
        ...moneyFields(m),
        ...(invoice ? [{ key: 'note', label: 'Note', type: 'textarea', maxLength: 1000 } as FormFieldSpec] : []),
      ]}
      summary={(f) => <Totals amount={f.amount} taxRate={f.taxRate} currency={currencyOf(f)} money={m} />}
      onSubmit={async (f) => {
        const body = { number: f.number, amountCents: toCents(f.amount) ?? 0, dueOn: f.dueOn || null, poId: f.poId || null, currency: currencyOf(f), taxRateBp: toBp(f.taxRate) ?? 0 };
        await (invoice ? updateInvoice(invoice.id, { ...body, note: f.note }) : addInvoice({ ...body, vendorId: vendorId ?? f.vendorId }));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

export function DecideOrder({ order, approve, onClose, onSaved }: Close & { order: PurchaseOrder; approve: boolean }) {
  return (
    <RecordForm
      title={`${approve ? 'Approve' : 'Decline'} PO-${order.number}`}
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
      title={`Dispute invoice ${invoice.number}`}
      description={`${moneyIn(invoice.amountCents + invoice.taxCents, invoice.currency)} from ${invoice.vendorName}. It can't be paid until it is approved again.`}
      submitLabel="Dispute"
      fields={[{ key: 'note', label: 'What is wrong?', type: 'textarea', required: true, maxLength: 1000 }]}
      onSubmit={async (v) => { await setInvoiceStatus(invoice.id, 'disputed', v.note); onSaved(); }}
      onClose={onClose}
    />
  );
}
