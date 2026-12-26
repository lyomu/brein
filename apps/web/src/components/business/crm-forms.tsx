'use client';

import { toast } from '@company-brain/design-system';

import { RecordForm, type FormFieldSpec } from '@/components/records/record-form';
import { rows } from '@/components/records/parts';
import { ApiError } from '@/lib/api';
import {
  addContract,
  addCustomer,
  addLead,
  addOpportunity,
  convertLead,
  crmOwners,
  saveProduct,
  setContract,
  setStage,
  updateContract,
  updateCustomer,
  updateLead,
  updateOpportunity,
  type Contract,
  type Customer,
  type Lead,
  type Opportunity,
  type Product,
} from '@/lib/business';
import { fromCents, money, percentFromBp, toBp, toCents } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

type Close = { onClose: () => void; onSaved: () => void };

/** Who can own a customer record: only people who can open it. */
function useOwners() {
  const me = useMe();
  const owners = rows(useData('crm-owners', () => crmOwners(), []).data).map((o) => ({ value: o.id, label: o.name }));
  return owners.some((o) => o.value === me.user.membershipId) ? owners : [{ value: me.user.membershipId, label: me.user.name }, ...owners];
}

const ownerField = (options: { value: string; label: string }[]): FormFieldSpec => ({ key: 'ownerId', label: 'Owner', type: 'select', required: true, options });

export function LeadForm({ lead, onClose, onSaved }: Close & { lead?: Lead }) {
  const owners = useOwners();
  return (
    <RecordForm
      title={lead ? 'Edit lead' : 'New lead'}
      description="Someone who might become a customer."
      submitLabel={lead ? 'Save' : 'Add lead'}
      initial={lead && { name: lead.name, company: lead.company, email: lead.email, source: lead.source, ownerId: lead.ownerId }}
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'company', label: 'Company', maxLength: 120 },
        { key: 'email', label: 'Email', type: 'email', maxLength: 254, hint: 'Mail from this address is linked to the lead.' },
        { key: 'source', label: 'Where they came from', maxLength: 60, placeholder: 'Referral, event, website' },
        ...(lead ? [ownerField(owners)] : []),
      ]}
      onSubmit={async (v) => { await (lead ? updateLead(lead.id, v) : addLead(v)); onSaved(); }}
      onClose={onClose}
    />
  );
}

export function CustomerForm({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved: (id: string) => void }) {
  const me = useMe();
  const owners = useOwners();
  return (
    <RecordForm
      title={customer ? 'Edit customer' : 'New customer'}
      description={customer ? undefined : 'A company you sell to. Invoices are addressed with these details.'}
      submitLabel={customer ? 'Save' : 'Add customer'}
      initial={
        customer
          ? { name: customer.name, ownerId: customer.ownerId, website: customer.website, email: customer.email, phone: customer.phone, industry: customer.industry, address: customer.address, notes: customer.notes }
          : { ownerId: me.user.membershipId }
      }
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        ownerField(owners),
        { key: 'website', label: 'Website', maxLength: 200, placeholder: 'example.com', half: true },
        { key: 'industry', label: 'Industry', maxLength: 80, placeholder: 'Retail, healthcare', half: true },
        { key: 'email', label: 'Billing email', type: 'email', maxLength: 254, half: true },
        { key: 'phone', label: 'Phone', maxLength: 40, half: true },
        { key: 'address', label: 'Address', type: 'textarea', maxLength: 500 },
        { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 },
      ]}
      onSubmit={async (v) => {
        if (customer) {
          await updateCustomer(customer.id, v);
          onSaved(customer.id);
        } else onSaved((await addCustomer(v)).id);
      }}
      onClose={onClose}
    />
  );
}

export function OpportunityForm({ opportunity, customerId, customers = [], onClose, onSaved }: Close & { opportunity?: Opportunity; customerId?: string; customers?: Customer[] }) {
  const owners = useOwners();
  return (
    <RecordForm
      title={opportunity ? 'Edit opportunity' : 'New opportunity'}
      description="A deal you are working on. Winning it drafts a contract and starts onboarding."
      submitLabel={opportunity ? 'Save' : 'Add opportunity'}
      initial={{
        customerId: customerId ?? '',
        ...(opportunity && {
          name: opportunity.name,
          amount: fromCents(opportunity.amountCents),
          expectedClose: opportunity.expectedClose ?? '',
          ownerId: opportunity.ownerId,
          probability: opportunity.ownProbability == null ? '' : String(opportunity.ownProbability),
          notes: opportunity.notes,
        }),
      }}
      fields={[
        ...(opportunity || customerId ? [] : [{ key: 'customerId', label: 'Customer', type: 'select', required: true, options: customers.map((c) => ({ value: c.id, label: c.name })) } as FormFieldSpec]),
        { key: 'name', label: 'Name', required: true, maxLength: 120, placeholder: 'Yearly plan' },
        { key: 'amount', label: 'Value', type: 'money', required: true, half: true },
        { key: 'expectedClose', label: 'Expected to close', type: 'date', half: true },
        ...(opportunity
          ? [
              ownerField(owners),
              { key: 'probability', label: 'Chance of winning (%)', type: 'number', min: 0, max: 100, hint: `Leave empty to use the stage's usual figure. Now ${opportunity.probability}%.` } as FormFieldSpec,
              { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 } as FormFieldSpec,
            ]
          : []),
      ]}
      onSubmit={async (v) => {
        const body = { name: v.name, amountCents: toCents(v.amount) ?? 0, expectedClose: v.expectedClose || null };
        await (opportunity
          ? updateOpportunity(opportunity.id, { ...body, ownerId: v.ownerId, probability: v.probability ? Number(v.probability) : null, notes: v.notes ?? '' })
          : addOpportunity({ ...body, customerId: customerId ?? v.customerId }));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

export function ContractForm({ contract, customerId, customers = [], onClose, onSaved }: Close & { contract?: Contract; customerId?: string; customers?: Customer[] }) {
  return (
    <RecordForm
      title={contract ? 'Edit contract' : 'New contract'}
      description={contract ? undefined : "It starts as a draft. The customer's owner is reminded before an active contract ends."}
      submitLabel={contract ? 'Save' : 'Add contract'}
      initial={
        contract
          ? { title: contract.title, value: fromCents(contract.valueCents), startsOn: contract.startsOn ?? '', endsOn: contract.endsOn ?? '', autoRenew: contract.autoRenew ? 'yes' : 'no', noticeDays: String(contract.noticeDays), notes: contract.notes }
          : { autoRenew: 'no', noticeDays: '30' }
      }
      fields={[
        ...(contract || customerId ? [] : [{ key: 'customerId', label: 'Customer', type: 'select', required: true, options: customers.map((c) => ({ value: c.id, label: c.name })) } as FormFieldSpec]),
        { key: 'title', label: 'Title', required: true, maxLength: 160 },
        { key: 'value', label: 'Value', type: 'money', required: true },
        { key: 'startsOn', label: 'Starts', type: 'date', half: true },
        { key: 'endsOn', label: 'Ends', type: 'date', half: true },
        { key: 'autoRenew', label: 'Renews by itself', type: 'select', required: true, half: true, options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes, unless notice is given' }] },
        { key: 'noticeDays', label: 'Notice, days', type: 'number', min: 0, max: 365, half: true, hint: 'How long before the end either side must say it stops.' },
        { key: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000 },
      ]}
      onSubmit={async (v) => {
        const body = {
          title: v.title,
          valueCents: toCents(v.value) ?? 0,
          startsOn: v.startsOn || null,
          endsOn: v.endsOn || null,
          autoRenew: v.autoRenew === 'yes',
          noticeDays: v.noticeDays ? Number(v.noticeDays) : 0,
          notes: v.notes ?? '',
        };
        await (contract ? updateContract(contract.id, body) : addContract({ ...body, customerId: customerId ?? v.customerId }));
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

/** Making a contract active needs its dates, so they are asked for here. */
export function ActivateContract({ contract, onClose, onSaved }: Close & { contract: Contract }) {
  return (
    <RecordForm
      title="Start contract"
      description={contract.title}
      submitLabel="Start"
      initial={{ startsOn: contract.startsOn ?? '', endsOn: contract.endsOn ?? '' }}
      fields={[
        { key: 'startsOn', label: 'Starts', type: 'date', required: true, half: true },
        { key: 'endsOn', label: 'Ends', type: 'date', required: true, half: true },
      ]}
      onSubmit={async (v) => {
        await setContract(contract.id, { status: 'active', startsOn: v.startsOn, endsOn: v.endsOn });
        toast('The contract is active.');
        onSaved();
      }}
      onClose={onClose}
    />
  );
}

/** Losing a deal asks why, so the team can learn from it. */
export function LostForm({ opportunity, onClose, onSaved }: Close & { opportunity: Opportunity }) {
  return (
    <RecordForm
      title="Mark as lost"
      description={`${opportunity.name} with ${opportunity.customerName}, worth ${money(opportunity.amountCents)}.`}
      submitLabel="Mark lost"
      fields={[{ key: 'reason', label: 'Why was it lost?', required: true, maxLength: 300, placeholder: 'Price, timing, chose a competitor' }]}
      onSubmit={async (v) => { await setStage(opportunity.id, 'lost', v.reason); onSaved(); }}
      onClose={onClose}
    />
  );
}

/** Turns a lead into a customer: a new one, or one you already have. A first deal can be added at the same time. */
export function ConvertLeadForm({ lead, customers, onClose, onSaved }: { lead: Lead; customers: Customer[]; onClose: () => void; onSaved: (c: Customer) => void }) {
  const name = lead.company || lead.name;
  const match = customers.find((c) => c.name.toLowerCase() === name.toLowerCase());
  return (
    <RecordForm
      title={`Convert ${lead.name}`}
      description={match ? `${match.name} is already a customer, so ${lead.name} is added there as a contact.` : `${lead.name} becomes a contact at the customer.`}
      submitLabel="Convert"
      initial={{ customerId: match?.id ?? 'new' }}
      fields={[
        { key: 'customerId', label: 'Customer', type: 'select', required: true, options: [...(match ? [] : [{ value: 'new', label: `A new customer, “${name}”` }]), ...customers.map((c) => ({ value: c.id, label: c.name }))] },
        { key: 'dealName', label: 'First opportunity', maxLength: 120, placeholder: 'Yearly plan', hint: 'Leave empty to add deals later.' },
        { key: 'amount', label: 'Value', type: 'money', half: true },
        { key: 'expectedClose', label: 'Expected to close', type: 'date', half: true },
      ]}
      onSubmit={async (v) => {
        try {
          onSaved(await convertLead(lead.id, {
            customerId: v.customerId === 'new' ? null : v.customerId,
            opportunity: v.dealName ? { name: v.dealName, amountCents: toCents(v.amount) ?? 0, expectedClose: v.expectedClose || null } : null,
          }));
        } catch (e) {
          if (e instanceof ApiError && e.code === 'customer_exists') throw new Error(`${name} is already a customer. Choose them under Customer.`);
          throw e;
        }
      }}
      onClose={onClose}
    />
  );
}

/** Something you sell, with its usual price, unit and tax. Quotes copy the price when a line is added. */
export function ProductForm({ product, onClose, onSaved }: Close & { product?: Product }) {
  return (
    <RecordForm
      title={product ? 'Edit product' : 'New product'}
      description={product ? 'Changing the price does not change quotes already written.' : 'Something you sell, to pick when writing a quote or an invoice.'}
      submitLabel={product ? 'Save' : 'Add product'}
      initial={
        product
          ? { name: product.name, code: product.code, price: fromCents(product.unitPriceCents), unit: product.unit, tax: percentFromBp(product.taxRateBp), description: product.description, active: product.active ? 'yes' : 'no' }
          : { active: 'yes' }
      }
      fields={[
        { key: 'name', label: 'Name', required: true, maxLength: 120 },
        { key: 'code', label: 'Code', maxLength: 40, half: true, placeholder: 'SKU or plan code' },
        { key: 'price', label: 'Unit price', type: 'money', required: true, half: true },
        { key: 'unit', label: 'Sold by the', maxLength: 30, half: true, placeholder: 'seat, hour, month' },
        { key: 'tax', label: 'Usual tax rate, %', type: 'number', min: 0, max: 100, half: true, hint: 'A quote or invoice with no tax rate yet takes this one.' },
        { key: 'description', label: 'Description', type: 'textarea', maxLength: 1000 },
        ...(product ? [{ key: 'active', label: 'Available on new quotes', type: 'select', required: true, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No, retired' }] } as FormFieldSpec] : []),
      ]}
      onSubmit={async (v) => {
        await saveProduct(product?.id ?? null, { name: v.name, code: v.code, description: v.description, unitPriceCents: toCents(v.price) ?? 0, unit: v.unit ?? '', taxRateBp: toBp(v.tax) ?? 0, active: v.active !== 'no' });
        onSaved();
      }}
      onClose={onClose}
    />
  );
}
