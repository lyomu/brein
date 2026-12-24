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
import { fromCents, money, toCents } from '@/lib/money';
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

export function OrderForm({ onClose, onSaved }: Close) {
  const v = rows(useData('vendors', () => vendors(), []).data).filter((x) => x.status === 'active');
  const c = rows(useData('cost-centres', () => costCentres(), []).data).filter((x) => x.active);
  return (
    <RecordForm
      title="New purchase order"
      description="The cost centre's owner or finance decides it."
      submitLabel="Ask for approval"
      fields={[
        { key: 'description', label: 'What do you need?', type: 'textarea', required: true, maxLength: 500 },
        { key: 'vendorId', label: 'Vendor', type: 'select', required: true, options: v.map((x) => ({ value: x.id, label: x.name })), hint: v.length ? undefined : 'Finance adds vendors before anyone can order.' },
        { key: 'costCentreId', label: 'Cost centre', type: 'select', required: true, half: true, options: c.map((x) => ({ value: x.id, label: `${x.code} ${x.name}` })), hint: c.length ? undefined : 'Finance adds cost centres first.' },
        { key: 'amount', label: 'Amount', type: 'money', required: true, half: true },
      ]}
      onSubmit={async (f) => { await requestOrder({ description: f.description, vendorId: f.vendorId, costCentreId: f.costCentreId, amountCents: toCents(f.amount) ?? 0 }); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function InvoiceForm({ invoice, vendorId, onClose, onSaved }: Close & { invoice?: Invoice; vendorId?: string }) {
  const v = rows(useData('vendors', () => vendors(), []).data);
  const po = rows(useData('orders', () => orders(), []).data).filter((o) => o.status !== 'rejected');
  const vendor = invoice?.vendorId ?? vendorId;
  return (
    <RecordForm
      title={invoice ? 'Edit invoice' : 'New invoice'}
      description={invoice ? `From ${invoice.vendorName}. It can be changed until it is approved.` : 'Finance is reminded three days before it is due.'}
      submitLabel={invoice ? 'Save' : 'Add invoice'}
      initial={invoice ? { number: invoice.number, amount: fromCents(invoice.amountCents), dueOn: invoice.dueOn ?? '', poId: invoice.poId ?? '', note: invoice.note } : { vendorId: vendorId ?? '' }}
      fields={[
        ...(vendor ? [] : [{ key: 'vendorId', label: 'Vendor', type: 'select', required: true, options: v.map((x) => ({ value: x.id, label: x.name })) } as FormFieldSpec]),
        { key: 'number', label: 'Invoice number', required: true, maxLength: 60 },
        { key: 'amount', label: 'Amount', type: 'money', required: true, half: true },
        { key: 'dueOn', label: 'Due', type: 'date', half: true },
        {
          key: 'poId',
          label: 'Purchase order',
          type: 'select',
          options: [{ value: '', label: 'No order' }, ...po.filter((o) => !vendor || o.vendorId === vendor).map((o) => ({ value: o.id, label: `PO-${o.number} ${vendor ? '' : `${o.vendorName}, `}${money(o.amountCents)}` }))],
          hint: 'An invoice counts against the cost centre of its order.',
        },
        ...(invoice ? [{ key: 'note', label: 'Note', type: 'textarea', maxLength: 1000 } as FormFieldSpec] : []),
      ]}
      onSubmit={async (f) => {
        const body = { number: f.number, amountCents: toCents(f.amount) ?? 0, dueOn: f.dueOn || null, poId: f.poId || null };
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
      description={`${order.description} for ${money(order.amountCents)}, asked for by ${order.requesterName}.`}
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
      description={`${money(invoice.amountCents)} from ${invoice.vendorName}. It can't be paid until it is approved again.`}
      submitLabel="Dispute"
      fields={[{ key: 'note', label: 'What is wrong?', type: 'textarea', required: true, maxLength: 1000 }]}
      onSubmit={async (v) => { await setInvoiceStatus(invoice.id, 'disputed', v.note); onSaved(); }}
      onClose={onClose}
    />
  );
}
